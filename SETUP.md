# 🚀 Ρύθμιση Yoli (5 λεπτά, δωρεάν)

Για να στέλνει το Yoli πραγματικά μηνύματα, χρειάζεται έναν δωρεάν λογαριασμό **Supabase**
(η «καρδιά» που συνδέει τις συσκευές). Ακολούθησε τα βήματα.

---

## 1. Φτιάξε δωρεάν λογαριασμό Supabase
1. Πήγαινε στο **https://supabase.com** → **Start your project** → σύνδεση με GitHub/Google.
2. **New project**:
   - **Name:** `yoli`
   - **Database Password:** βάλε έναν ισχυρό κωδικό (κράτησέ τον κάπου).
   - **Region:** `Europe (Frankfurt)` ή `Europe (London)` (πιο κοντά στην Ελλάδα = πιο γρήγορο).
3. Πάτα **Create new project** και περίμενε ~2 λεπτά να στηθεί.

---

## 2. Στήσε τη βάση δεδομένων
1. Στο αριστερό μενού: **SQL Editor** → **New query**.
2. Άνοιξε το αρχείο **`supabase/schema.sql`** (μέσα στον φάκελο Yoli), αντίγραψε **όλο** το περιεχόμενο και επικόλλησέ το.
3. Πάτα **Run** (κάτω δεξιά). Πρέπει να δεις «Success».
   > Αυτό φτιάχνει τους πίνακες (χρήστες, συνομιλίες, μηνύματα), τους κανόνες ασφαλείας και τον χώρο για φωτογραφίες.

---

## 3. Πάρε τα «κλειδιά» σύνδεσης
1. Αριστερό μενού: **Project Settings** (⚙️) → **API**.
2. Αντίγραψε δύο πράγματα:
   - **Project URL** (π.χ. `https://abcd1234.supabase.co`)
   - **anon public** key (μεγάλο κείμενο κάτω από «Project API keys»)
   > ⚠️ Χρησιμοποίησε **μόνο** το `anon public`. ΠΟΤΕ το `service_role` (είναι μυστικό).

---

## 4. Βάλε τα κλειδιά στο Yoli
1. Άνοιξε το αρχείο **`js/config.js`**.
2. Αντικατέστησε:
   ```js
   SUPABASE_URL:      'https://abcd1234.supabase.co',   // το δικό σου Project URL
   SUPABASE_ANON_KEY: 'eyJhbGciOi...το_δικό_σου_anon_key...',
   ```
3. Αποθήκευσε.

---

## 5. (Προαιρετικό) Εγγραφή χωρίς επιβεβαίωση email
Για δοκιμές με την οικογένεια, βόλεψε να μη ζητά επιβεβαίωση email:
1. **Authentication** → **Sign In / Providers** → **Email**.
2. Απενεργοποίησε το **«Confirm email»** → **Save**.
   > Έτσι μπαίνεις αμέσως μετά την εγγραφή. (Για προϊόν, αργότερα το ξαναβάζεις.)

---

## 6. Άνοιξε το Yoli
- **Τοπικά:** χρειάζεται μικρός web server (όχι διπλό κλικ, λόγω των modules & του Service Worker).
  Δες παρακάτω «Πώς το τρέχω».
- Κάνε **Εγγραφή** με όνομα + email + κωδικό. Πες στην οικογένεια να κάνει το ίδιο.
- Μόλις εγγραφούν, θα εμφανίζονται στη λίστα «Νέα συνομιλία» (✏️). Ξεκινήστε!

---

## 📞 Κλήσεις πίσω από «δύσκολα» δίκτυα (TURN)
Οι κλήσεις φωνής/βίντεο δουλεύουν με δωρεάν STUN servers στις περισσότερες περιπτώσεις.
Αν κάποια κλήση δεν συνδέεται (αυστηρό NAT κινητής/εταιρικού δικτύου), θα χρειαστεί **TURN server**.
Δωρεάν/φθηνές επιλογές: Metered.ca (δωρεάν πλάνο), ή δικός σου `coturn`. Πρόσθεσέ τον στο `js/calls.js` → `ICE_SERVERS`.

---

## 🖥️ Πώς το τρέχω τοπικά
Χρειάζεσαι έναν απλό server. Αν έχεις Python (συνήθως προεγκατεστημένο):
```bash
cd D:\PROJECTS\Yoli
python -m http.server 5250
```
Άνοιξε: **http://localhost:5250**

## 🌍 Ανέβασμα online (δωρεάν, για να το ανοίγει η οικογένεια από παντού)
Ανέβασε τον φάκελο σε **Netlify Drop** (https://app.netlify.com/drop) — απλό drag & drop —
ή **Cloudflare Pages** / **GitHub Pages**. Παίρνεις έναν σύνδεσμο τύπου `https://yoli.netlify.app`.

---

## 💡 Δωρεάν όρια Supabase (Free plan)
- 500 MB βάση, 1 GB αρχεία, 50.000 ενεργοί χρήστες/μήνα, Realtime.
- Υπεραρκετά για οικογένεια/φίλους. Όταν γίνει προϊόν με πολλούς χρήστες → πληρωμένο πλάνο ή self-host.

---

## 🔔 Push με κλειστό app (προαιρετικό)
Για ειδοποιήσεις ακόμα κι όταν η εφαρμογή είναι **κλειστή** (χρειάζεται Supabase CLI):

1. **Φτιάξε VAPID κλειδιά:**
   ```bash
   npx web-push generate-vapid-keys
   ```
2. Βάλε το **Public Key** στο `js/config.js` → `VAPID_PUBLIC_KEY`.
3. **Deploy** τη συνάρτηση:
   ```bash
   supabase functions deploy push-on-message --no-verify-jwt
   supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:esy@example.com
   ```
4. **Database Webhook:** Supabase → Database → Webhooks → Create:
   - Table: `messages`, Events: **Insert**
   - Type: **Supabase Edge Function** → `push-on-message`
5. Στην εφαρμογή: μενού (⋮) → **🔔 Ειδοποιήσεις push** (μία φορά ανά συσκευή).

*Χωρίς αυτά, δουλεύουν κανονικά οι ειδοποιήσεις όσο το app είναι **ανοιχτό/στο παρασκήνιο** — απλώς όχι με τελείως κλειστή εφαρμογή.*
