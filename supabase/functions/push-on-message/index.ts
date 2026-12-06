// Supabase Edge Function: στέλνει Web Push σε όλα τα μέλη μιας συνομιλίας
// όταν μπαίνει νέο μήνυμα. Καλείται από Database Webhook (messages → INSERT).
//
// Deploy:  supabase functions deploy push-on-message --no-verify-jwt
// Secrets: supabase secrets set VAPID_PUBLIC_KEY=... VAPID_PRIVATE_KEY=... VAPID_SUBJECT=mailto:you@example.com
//          (SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY υπάρχουν αυτόματα)
import { createClient } from 'jsr:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const admin = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
);

webpush.setVapidDetails(
  Deno.env.get('VAPID_SUBJECT') || 'mailto:admin@yoli.app',
  Deno.env.get('VAPID_PUBLIC_KEY')!,
  Deno.env.get('VAPID_PRIVATE_KEY')!,
);

Deno.serve(async (req) => {
  try {
    const body = await req.json();
    const msg = body.record || body; // Database Webhook -> { record }
    if (!msg?.conversation_id || msg.deleted) return new Response('skip', { status: 200 });

    // Όνομα αποστολέα + τίτλος συνομιλίας
    const { data: sender } = await admin.from('profiles').select('display_name').eq('id', msg.sender_id).single();
    const { data: conv } = await admin.from('conversations').select('type, name').eq('id', msg.conversation_id).single();

    // Παραλήπτες = μέλη εκτός αποστολέα
    const { data: members } = await admin.from('conversation_members')
      .select('user_id').eq('conversation_id', msg.conversation_id).neq('user_id', msg.sender_id);
    const ids = (members ?? []).map((m) => m.user_id);
    if (!ids.length) return new Response('no members', { status: 200 });

    const { data: subs } = await admin.from('push_subscriptions').select('subscription, user_id').in('user_id', ids);
    if (!subs?.length) return new Response('no subs', { status: 200 });

    const title = conv?.type === 'group' ? (conv?.name || 'Ομάδα') : (sender?.display_name || 'Yoli');
    const preview = msg.type === 'text' ? (msg.content || '')
      : msg.type === 'image' ? '📷 Φωτογραφία' : msg.type === 'audio' ? '🎵 Ηχητικό' : '📎 Αρχείο';
    const body2 = conv?.type === 'group' ? `${sender?.display_name || 'Μέλος'}: ${preview}` : preview;
    const payload = JSON.stringify({ title, body: body2, convId: msg.conversation_id, url: './', tag: msg.conversation_id });

    await Promise.all((subs).map(async (row) => {
      try { await webpush.sendNotification(row.subscription, payload); }
      catch (e) {
        // 404/410 -> άκυρη συνδρομή, καθάρισέ την
        if (e?.statusCode === 404 || e?.statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('user_id', row.user_id).eq('subscription', row.subscription);
        }
      }
    }));

    return new Response('ok', { status: 200 });
  } catch (e) {
    return new Response('error: ' + (e?.message || e), { status: 200 });
  }
});
