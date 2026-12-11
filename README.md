# Splitty

> **Good times together, fair splits forever.**

Web app mobile-first in tempo reale per gestire spese condivise, spese automatiche e semiautomatiche, lista della spesa, profilo utente in stile WhatsApp e resoconto di chi deve cosa a chi tra coppie, coinquilini, famiglie e amici.

## Pubblicazione automatica su GitHub Pages (GitHub Actions)

Il repository include già i workflow pronti in `.github/workflows/`:

- `ci.yml`: esegue controllo TypeScript (`npm run lint`), controllo delle regole Firestore (`npm run lint:rules`) e build Vite (`npm run build`) ad ogni push o pull request.
- `deploy-pages.yml`: compila e pubblica automaticamente Splitty su **GitHub Pages** ad ogni push su `main` / `master` (o tramite avvio manuale **Run workflow**).
- `deploy-firebase.yml`: workflow manuale opzionale per pubblicare anche su **Firebase Hosting**.

### Passaggi per pubblicare su GitHub Pages

1. Carica il progetto in un repository su GitHub (branch `main`).
2. Su GitHub apri **Settings → Pages** e in **Build and deployment → Source** seleziona **GitHub Actions**.
3. Attendi il completamento del workflow **Deploy to GitHub Pages** nella tab **Actions** per ottenere il link pubblico `https://<tuo-username>.github.io/<nome-repo>/`.
4. **Importante per il Login Google:** nella [Firebase Console](https://console.firebase.google.com/) apri **Authentication → Settings → Authorized domains** e aggiungi `<tuo-username>.github.io` tra i domini autorizzati.

### Variabili opzionali su GitHub

Il file `firebase-applet-config.json` contiene già la configurazione client Firebase dell'app. Se desideri collegare un altro progetto Firebase senza modificare il codice, puoi aggiungere in **Settings → Secrets and variables → Actions → Variables**:

- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_FIRESTORE_DATABASE_ID`

Per il workflow opzionale `deploy-firebase.yml`, aggiungi invece il secret `FIREBASE_SERVICE_ACCOUNT`.

## Sviluppo locale

```bash
npm install
npm run dev
```

Controlli prima del push:

```bash
npm run lint
npm run lint:rules
npm run build
```
