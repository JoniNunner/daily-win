# Daily Win

Web-App (PWA) für Daily Wins und Gewohnheiten. Alle Einträge liegen nur auf dem Gerät (IndexedDB), es gibt keinen Server und keine Bibliotheken von Dritten.

- `npm test` prüft die Rechenlogik und das Backup.
- `npm start` startet die App lokal auf http://localhost:8080.
- Nach jeder Änderung `VERSION` in `sw.js` erhöhen, sonst bekommen installierte Apps die neue Fassung nicht.
- App-Name: `manifest.webmanifest` und `<title>` in `index.html`.
- Neuer Hauptbereich: Eintrag in `TABS` und in `pages` in `js/app.js`.
