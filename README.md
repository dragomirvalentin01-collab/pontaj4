# Pontaj săptămânal

Aplicație statică pentru GitHub Pages, instalabilă ca PWA pe telefon. Autentificarea se face cu email și parolă Firebase; datele fiecărui utilizator sunt păstrate în Firestore la `users/{uid}/weeks/{YYYY-Www}`.

## Instalare ca PWA

Deschide aplicația publicată în Chrome pe Android și apasă butonul **Instalează** din aplicație sau alege **Instalează aplicația** din meniul Chrome. După instalare, Pontaj apare pe ecranul principal și se deschide în fereastra proprie, fără bara browserului.

## Configurare Firebase

1. Creează un proiect în [Firebase Console](https://console.firebase.google.com/).
2. În **Project settings → General**, adaugă o aplicație web și copiază configurația în `firebase-config.js`.
3. La **Authentication → Sign-in method**, activează **Email/Password**.
4. Creează o bază **Cloud Firestore**.
5. Publică regulile din `firestore.rules` în **Firestore → Rules**.
6. În **Authentication → Settings → Authorized domains**, adaugă domeniul GitHub Pages al aplicației și `localhost` pentru testare locală.
7. Publică fișierele pe ramura `main`; GitHub Pages este configurat să servească rădăcina acesteia.

Nu folosi chei de service account în aplicația web. Configurația Firebase pentru browser este publică; regulile Firestore limitează citirea și scrierea la utilizatorul autentificat.

Pornește local cu `python3 -m http.server 8000`, apoi deschide `http://localhost:8000`.
