-- ============================================================
--  YOLI — Supabase schema
--  Τρέξε ΟΛΟ αυτό στο Supabase → SQL Editor → New query → Run
--  (Είναι ασφαλές να το ξανατρέξεις· χρησιμοποιεί IF NOT EXISTS / CREATE OR REPLACE)
-- ============================================================

-- ---------- 1. PROFILES (δημόσιο προφίλ κάθε χρήστη) ----------
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Χρήστης',
  avatar_url   text,
  about        text default 'Γεια! Χρησιμοποιώ το Yoli.',
  show_about     boolean not null default true,   -- ορατότητα «λίγα λόγια» στους άλλους
  last_seen      timestamptz,                      -- τελευταία δραστηριότητα (heartbeat)
  show_last_seen boolean not null default true,    -- εμφάνιση «τελευταία φορά online»
  read_receipts  boolean not null default true,    -- αποστολή/λήψη ✓✓ (αμοιβαίο)
  phone        text,                                -- κινητό τηλέφωνο
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
-- (για υπάρχουσες βάσεις: πρόσθεσε στήλες αν λείπουν)
alter table public.profiles add column if not exists show_about boolean not null default true;
alter table public.profiles add column if not exists last_seen timestamptz;
alter table public.profiles add column if not exists show_last_seen boolean not null default true;
alter table public.profiles add column if not exists read_receipts boolean not null default true;
alter table public.profiles add column if not exists phone text;

-- Δημιουργία profile αυτόματα μόλις εγγραφεί νέος χρήστης (με όνομα + τηλέφωνο)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, display_name, phone)
  values (new.id,
          coalesce(new.raw_user_meta_data->>'display_name', split_part(new.email,'@',1)),
          new.raw_user_meta_data->>'phone');
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------- 2. CONVERSATIONS (συνομιλίες: direct ή group) ----------
create table if not exists public.conversations (
  id          uuid primary key default gen_random_uuid(),
  type        text not null default 'direct' check (type in ('direct','group')),
  name        text,                       -- μόνο για group
  avatar_url  text,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- 3. MEMBERS (ποιος ανήκει σε ποια συνομιλία) ----------
create table if not exists public.conversation_members (
  conversation_id uuid references public.conversations(id) on delete cascade,
  user_id         uuid references public.profiles(id) on delete cascade,
  role            text not null default 'member' check (role in ('member','admin')),
  last_read_at    timestamptz default now(),
  joined_at       timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists idx_members_user on public.conversation_members(user_id);

-- ============================================================
--  HELPER: είναι ο τρέχων χρήστης μέλος της συνομιλίας;
--  (ΠΡΕΠΕΙ να οριστεί ΠΡΙΝ από τα policies που τη χρησιμοποιούν)
-- ============================================================
create or replace function public.is_member(conv uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.conversation_members
    where conversation_id = conv and user_id = auth.uid()
  );
$$;

-- ---------- 4. MESSAGES ----------
create table if not exists public.messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id       uuid references public.profiles(id) on delete set null,
  content         text,
  type            text not null default 'text' check (type in ('text','image','file','audio','call')),
  attachment_url  text,
  attachment_name text,
  attachment_size bigint,
  reply_to        uuid references public.messages(id) on delete set null,  -- απάντηση σε μήνυμα
  edited_at       timestamptz,                                             -- πότε επεξεργάστηκε
  deleted         boolean not null default false,                          -- soft delete
  created_at      timestamptz not null default now()
);
create index if not exists idx_messages_conv on public.messages(conversation_id, created_at);
-- (για υπάρχουσες βάσεις)
alter table public.messages add column if not exists reply_to uuid references public.messages(id) on delete set null;
alter table public.messages add column if not exists edited_at timestamptz;
alter table public.messages add column if not exists deleted boolean not null default false;

-- Επιτρέπεται στον αποστολέα να επεξεργάζεται/διαγράφει (soft) τα δικά του
drop policy if exists msg_update on public.messages;
create policy msg_update on public.messages for update to authenticated
  using (sender_id = auth.uid()) with check (sender_id = auth.uid());

-- ---------- 4β. ΑΝΤΙΔΡΑΣΕΙΣ (reactions) ----------
create table if not exists public.message_reactions (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  emoji      text not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, emoji)
);
create index if not exists idx_react_msg on public.message_reactions(message_id);
alter table public.message_reactions enable row level security;
drop policy if exists react_select on public.message_reactions;
create policy react_select on public.message_reactions for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.is_member(m.conversation_id)));
drop policy if exists react_insert on public.message_reactions;
create policy react_insert on public.message_reactions for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.messages m where m.id = message_id and public.is_member(m.conversation_id)));
drop policy if exists react_delete on public.message_reactions;
create policy react_delete on public.message_reactions for delete to authenticated using (user_id = auth.uid());

-- ---------- 4γ. PUSH SUBSCRIPTIONS (για push με κλειστό app) ----------
create table if not exists public.push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles(id) on delete cascade,
  subscription jsonb not null,
  created_at   timestamptz not null default now(),
  unique (user_id, subscription)
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_all on public.push_subscriptions;
create policy push_all on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Ενημέρωση conversations.updated_at σε κάθε νέο μήνυμα (για ταξινόμηση λίστας)
create or replace function public.bump_conversation()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end; $$;
drop trigger if exists on_message_insert on public.messages;
create trigger on_message_insert after insert on public.messages
  for each row execute function public.bump_conversation();

-- ============================================================
--  ROW LEVEL SECURITY
-- ============================================================
alter table public.profiles              enable row level security;
alter table public.conversations         enable row level security;
alter table public.conversation_members  enable row level security;
alter table public.messages              enable row level security;

-- PROFILES: όλοι οι συνδεδεμένοι βλέπουν όλα τα προφίλ (για να βρίσκεις οικογένεια),
-- αλλά καθένας επεξεργάζεται μόνο το δικό του.
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (true);
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated using (id = auth.uid());
drop policy if exists profiles_insert on public.profiles;
create policy profiles_insert on public.profiles for insert to authenticated with check (id = auth.uid());

-- CONVERSATIONS: βλέπεις μόνο όσες είσαι μέλος· φτιάχνεις νέες.
drop policy if exists conv_select on public.conversations;
create policy conv_select on public.conversations for select to authenticated using (public.is_member(id));
drop policy if exists conv_insert on public.conversations;
create policy conv_insert on public.conversations for insert to authenticated with check (created_by = auth.uid());
drop policy if exists conv_update on public.conversations;
create policy conv_update on public.conversations for update to authenticated using (public.is_member(id));

-- MEMBERS: βλέπεις μέλη συνομιλιών όπου ανήκεις· μπορείς να προσθέτεις μέλη σε συνομιλίες σου.
drop policy if exists mem_select on public.conversation_members;
create policy mem_select on public.conversation_members for select to authenticated using (public.is_member(conversation_id));
drop policy if exists mem_insert on public.conversation_members;
create policy mem_insert on public.conversation_members for insert to authenticated
  with check (user_id = auth.uid() or public.is_member(conversation_id));
drop policy if exists mem_update on public.conversation_members;
create policy mem_update on public.conversation_members for update to authenticated using (user_id = auth.uid());
drop policy if exists mem_delete on public.conversation_members;
create policy mem_delete on public.conversation_members for delete to authenticated using (user_id = auth.uid() or public.is_member(conversation_id));

-- MESSAGES: διαβάζεις/στέλνεις μόνο σε συνομιλίες όπου ανήκεις.
drop policy if exists msg_select on public.messages;
create policy msg_select on public.messages for select to authenticated using (public.is_member(conversation_id));
drop policy if exists msg_insert on public.messages;
create policy msg_insert on public.messages for insert to authenticated
  with check (sender_id = auth.uid() and public.is_member(conversation_id));

-- ---------- 5. MEETINGS (προγραμματισμένες συναντήσεις μελέτης) ----------
create table if not exists public.meetings (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  title           text not null,
  starts_at       timestamptz not null,
  created_by      uuid references public.profiles(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index if not exists idx_meetings_conv on public.meetings(conversation_id, starts_at);

alter table public.meetings enable row level security;
drop policy if exists meet_select on public.meetings;
create policy meet_select on public.meetings for select to authenticated using (public.is_member(conversation_id));
drop policy if exists meet_insert on public.meetings;
create policy meet_insert on public.meetings for insert to authenticated with check (created_by = auth.uid() and public.is_member(conversation_id));
drop policy if exists meet_delete on public.meetings;
create policy meet_delete on public.meetings for delete to authenticated using (created_by = auth.uid() or public.is_member(conversation_id));

-- ---------- 6. PROFILE_VIEWS (ποιος είδε το προφίλ σου & πότε) ----------
create table if not exists public.profile_views (
  id         uuid primary key default gen_random_uuid(),
  viewer_id  uuid not null references public.profiles(id) on delete cascade,
  viewed_id  uuid not null references public.profiles(id) on delete cascade,
  viewed_at  timestamptz not null default now()
);
create index if not exists idx_pv_viewed on public.profile_views(viewed_id, viewed_at desc);

alter table public.profile_views enable row level security;
-- Κάθε χρήστης καταγράφει τις δικές του προβολές
drop policy if exists pv_insert on public.profile_views;
create policy pv_insert on public.profile_views for insert to authenticated with check (viewer_id = auth.uid());
-- Βλέπεις μόνο ΠΟΙΟΙ είδαν ΤΟ ΔΙΚΟ σου προφίλ
drop policy if exists pv_select on public.profile_views;
create policy pv_select on public.profile_views for select to authenticated using (viewed_id = auth.uid());

-- ---------- 7. NEIGHBORHOOD (Γειτονιά/Πλατεία: κοινός πίνακας αγγελιών) ----------
create table if not exists public.neighborhood_posts (
  id          uuid primary key default gen_random_uuid(),
  author_id   uuid not null references public.profiles(id) on delete cascade,
  kind        text not null default 'help' check (kind in ('help','offer','event','notice','lost','care')),
  title       text not null,
  body        text,
  area        text,                 -- περιοχή/γειτονιά (ελεύθερο κείμενο)
  lat         double precision,     -- προαιρετική θέση (για χάρτη)
  lng         double precision,
  event_at    timestamptz,          -- μόνο για εκδηλώσεις/συναντήσεις
  created_at  timestamptz not null default now()
);
create index if not exists idx_hood_created on public.neighborhood_posts(created_at desc);

alter table public.neighborhood_posts enable row level security;
-- Όλοι οι συνδεδεμένοι βλέπουν όλες τις αγγελίες της γειτονιάς
drop policy if exists hood_select on public.neighborhood_posts;
create policy hood_select on public.neighborhood_posts for select to authenticated using (true);
drop policy if exists hood_insert on public.neighborhood_posts;
create policy hood_insert on public.neighborhood_posts for insert to authenticated with check (author_id = auth.uid());
drop policy if exists hood_update on public.neighborhood_posts;
create policy hood_update on public.neighborhood_posts for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
drop policy if exists hood_delete on public.neighborhood_posts;
create policy hood_delete on public.neighborhood_posts for delete to authenticated using (author_id = auth.uid());

-- ============================================================
--  REALTIME: ενεργοποίηση broadcast αλλαγών
-- ============================================================
alter publication supabase_realtime add table public.messages;
alter publication supabase_realtime add table public.conversation_members;
alter publication supabase_realtime add table public.meetings;
alter publication supabase_realtime add table public.profile_views;
alter publication supabase_realtime add table public.message_reactions;
alter publication supabase_realtime add table public.neighborhood_posts;

-- ============================================================
--  STORAGE: bucket για συνημμένα (φωτο/αρχεία)  [Φάση 3]
-- ============================================================
insert into storage.buckets (id, name, public)
values ('attachments','attachments', true)
on conflict (id) do nothing;

drop policy if exists att_read on storage.objects;
create policy att_read on storage.objects for select to authenticated
  using (bucket_id = 'attachments');
drop policy if exists att_write on storage.objects;
create policy att_write on storage.objects for insert to authenticated
  with check (bucket_id = 'attachments');
drop policy if exists att_update on storage.objects;
create policy att_update on storage.objects for update to authenticated
  using (bucket_id = 'attachments') with check (bucket_id = 'attachments');
drop policy if exists att_delete on storage.objects;
create policy att_delete on storage.objects for delete to authenticated
  using (bucket_id = 'attachments');

-- ============================================================
--  GRANTS — κανονικά δικαιώματα ρόλων Supabase
--  (Η πρόσβαση στα δεδομένα ελέγχεται από το RLS· χωρίς αυτά τα grants
--   βγαίνει «permission denied for table …» ακόμη κι όταν το RLS επιτρέπει.)
-- ============================================================
grant usage on schema public to anon, authenticated, service_role;
grant all on all tables in schema public to anon, authenticated, service_role;
grant all on all sequences in schema public to anon, authenticated, service_role;
grant all on all functions in schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

-- Τέλος schema.
