# 🚀 Ανάπτυξη Yoli σε κινητό / tablet / PC

Το Yoli είναι **PWA** → εγκαθίσταται σαν εφαρμογή **χωρίς** app store. Για επίσημα stores, δες το Μέρος Β (Capacitor).

---

## Μέρος Α — Online + PWA (δωρεάν, για ΟΛΕΣ τις συσκευές)

### 1. Σύνδεση Supabase (μία φορά)
Δες το [SETUP.md](SETUP.md): φτιάξε δωρεάν project, τρέξε το `supabase/schema.sql`, βάλε **Project URL + anon key** στο `js/config.js`.

### 2. Ανέβασμα online
**Α) GitHub Pages** (ό,τι χρησιμοποιείς ήδη):
```bash
git init && git add -A && git commit -m "Yoli v1"
gh repo create xomagr-eng/yoli --public --source=. --push
# μετά: Settings → Pages → Branch: main / root
```
→ Ζωντανό στο `https://xomagr-eng.github.io/yoli/`

**Β) Netlify Drop** (ιδιωτικό, χωρίς repo): σύρε τον φάκελο στο https://app.netlify.com/drop

### 3. Εγκατάσταση ως εφαρμογή
- **Android:** Chrome → μενού → «Εγκατάσταση εφαρμογής»
- **iPhone/iPad:** Safari → Μοιρασμός → «Προσθήκη στην Αρχική οθόνη»
- **PC/Mac:** Chrome/Edge → εικονίδιο εγκατάστασης στη μπάρα διευθύνσεων

---

## Μέρος Β — App Stores (Capacitor) — χρειάζεται Node.js

Τα αρχεία (`package.json`, `capacitor.config.json`) είναι έτοιμα. Όταν εγκαταστήσεις **Node.js** (https://nodejs.org):

```bash
npm install
npx cap add android      # για Google Play
npx cap add ios          # για App Store (χρειάζεται Mac + Xcode)
npx cap sync
npx cap open android     # ανοίγει Android Studio → Build APK/AAB
npx cap open ios         # ανοίγει Xcode (μόνο σε Mac)
```

**Χρειάζονται λογαριασμοί:**
- Google Play Console — **25€ εφάπαξ**
- Apple Developer — **99$/χρόνο** (+ Mac για build)

> Το `webDir` είναι `.` (ο φάκελος είναι ήδη έτοιμος, χωρίς build-step).
> Για push σε native, αργότερα προσθέτουμε `@capacitor/push-notifications`.
