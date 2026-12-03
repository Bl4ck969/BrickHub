# Automatische Eckenerkennung im Cover-Editor (BH-16, 03.12.2026)

Fotografiert man eine Schachtel, legt der Cover-Editor beim Öffnen die vier Ecken
von selbst an die Schachtel statt aufs ganze Bild — **ohne neue Bedienung**
(Entscheidung Andreas 03.12.2026: kein Knopf, kein Mockup). Ist sich die Erkennung
nicht sicher genug, bleibt alles wie vorher (Ecken am Bildrand). Der vorhandene
Knopf „Automatisch“ im Abschnitt Ecken nutzt dieselbe Erkennung.

Bis 1.3.x suchte der Server die Ecken in Python (`detect_corners` über `upload-raw`/`redetect`; im Cover-Editor 2.0 kurz `POST /api/images/ecken`, 41 % auf
Anhieb, 38 % gar nichts). Diese Erkennung ist **ersatzlos entfallen** (kein
Rückfall, Entscheidung Andreas). Das Entzerren mit den Ecken bleibt, wie es war.

## Woher der Code kommt

- **Quelle der Wahrheit ist der Messplatz** `E:\Setups\Unraid Tools\Cover-Erkennung`
  (lokales Git, `src/findeEcken.js`, Bericht `ERGEBNIS.md`). Dort wird gemessen
  (`werkzeuge/messen.mjs` → `auswerten.mjs`), hier wird nur kopiert.
- Übernommen aus AllMyBooks (AMB-38, gleicher Tag): `frontend/src/lib/coverEditor/eckenErkennung/`
  - `findeEcken.js` — abgespeckte Kopie nur mit v5, Vermerk „Stand Cover-Erkennung 4147643“
    oben und `STAND`. Bewusst Zeile für Zeile wie am Messplatz. **Neue Fassung:** am
    Messplatz messen, Datei neu kopieren, `STAND` und Vermerk nachziehen, Test laufen lassen.
  - `eckenWorker.js` — Web Worker, lädt opencv.js beim ersten Gebrauch.
  - `eckenSuche.js` — Editor-Seite: Worker starten, Bild übergeben, Zeitlimit 30 s.
  - `vorschlag.js` — Schwelle, Prüfung des Vorschlags, Setzen im Verlauf.
- **opencv.js 5.1.0** (offizieller Build `docs.opencv.org/5.1.0/opencv.js`,
  SHA-256 `efa9e765…1f64`, 15,9 MB) liegt selbst gehostet unter
  `frontend/public/vendor/opencv-5.1.0.js` — kein CDN. Der Test prüft den SHA-256.
  Neue Version = neuer Dateiname (wird ein Jahr `immutable` gecacht) und vorher
  Versionsprüfung.

## Ablauf

1. Neues Foto (oder Original ohne gespeicherten Zustand) → `CoverEditor` nimmt das
   Vorschaubild (≤ 1600 px) als `ImageData` und gibt es an `sucheEcken`.
2. Der Worker lädt opencv.js beim **ersten** Gebrauch (`importScripts`) und rechnet v5.
   Antwort: `{ ecken, guete, verfahren, stand }`.
3. Beim Öffnen: ab **Güte 0,85** (`GUETE_SCHWELLE`) und wenn das Viereck nicht
   praktisch das ganze Bild ist (schon zugeschnittenes Produktbild), setzt der Editor
   die Ecken als **einen Rückgängig-Schritt** — Rückgängig stellt das ganze Bild wieder
   her. Hat der Nutzer bis dahin schon etwas getan, wird nichts überschrieben.
4. Knopf „Automatisch“: jeder Fund, auch unter der Schwelle (der Nutzer hat ausdrücklich
   gefragt; die alte Server-Erkennung kannte keine Güte) — außer dem ganzen Bild.
5. Beim Übernehmen geht der Vorschlag als `rezept.erkennung` mit.

## Fallen und Entscheidungen

- ⚠ **opencv.js braucht `new Function` — CSP.** Der offizielle Build baut beim Start
  Funktionen per `new Function` (Embind, `createNamedFunction`). Mit der Seiten-CSP
  (`script-src 'self' 'wasm-unsafe-eval'`) scheitert er sofort. Darum bekommt **nur**
  die Antwort auf das Worker-Skript (`/assets/eckenWorker-<hash>.js`) eine eigene CSP
  mit `'unsafe-eval'` (`SecurityHeadersMiddleware` in `backend/app/main.py`) — ein
  Worker gilt nach der CSP **seiner** Antwort, nicht nach der der Seite. Die Seite
  bleibt ohne `'unsafe-eval'`. Benennt man den Worker um, die Regel mitziehen — ein
  Wächter im `Dockerfile` (`ls dist/assets/eckenWorker-*.js`) bricht sonst den Bau.
  Das Wasm steckt als data-URI in opencv.js (kein Nachladen, kein `connect-src` nötig).
  Laut Release-Review 1.4.0 (03.12.2026) versucht opencv.js zuerst `fetch(data:…)`; `connect-src 'self'` blockt das
  (Konsole: „Refused to connect to 'data:…'“), danach greift der Rückfall ohne fetch. Die Meldung ist harmlos –
  **nicht** `data:` in die CSP aufnehmen. Ein echter Ausfall steht als `[Eckenerkennung] ausgefallen` in der Konsole.
- ⚠ **opencv.js 5.x ist „thenable“** und löst mit sich selbst auf: `await cv` hängt
  für immer. Nach dem ersten `then` die Eigenschaft löschen (Worker und Test tun es).
- ⚠ **Klassischer Worker, kein Modul-Worker** (`importScripts` gibt es nur dort).
  Vite baut ihn als IIFE (`dist/assets/eckenWorker-*.js` beginnt mit `(function(){`,
  geprüft am Bau 03.12.2026). Im `vite dev` kann der Worker scheitern — dann bleibt der
  Editor wie vorher.
- **Jeder Ausfall endet als „kein Vorschlag“** (kein Worker, opencv.js nicht ladbar,
  30 s Zeitlimit) und die Meldung „automatische Suche nicht erreichbar“; Einzelheiten
  mit `[Eckenerkennung]` in der Browser-Konsole. Nach Zeitlimit oder Laufzeitfehler
  wird der Worker beendet, der nächste Aufruf startet einen frischen.
- **Speicher:** Der Worker hält opencv.js samt Wasm nach dem ersten Foto bis zum
  Schließen des Tabs (einige Dutzend MB), damit das nächste Foto nicht wieder lädt.
- **Ausliefern gepackt:** BrickHub hat keine allgemeine Kompression. `GET /vendor/<name>.js`
  (`backend/app/vendor.py`) packt die Datei einmal beim ersten Abruf mit gzip
  (~4,5 MB) und hält sie im Speicher; danach ein Jahr Cache. Brotli bewusst nicht
  (neues Paket). BrickHub hat keine APK und keinen Installer — nur das Docker-Image
  wird um 15,9 MB größer.
- **Schwelle 0,85** aus dem Messplatz (Stand 4147643): Schachteln 0–2 % „falsch sicher“,
  schon zugeschnittene Bilder 0 %.
- **Grenze:** Ein zugeschnittenes Bild mit einfarbigem Rahmen um ein Bildfeld sieht aus
  wie ein Bild auf hellem Tisch — dann legt sie die Ecken ans Bildfeld (Rückgängig hilft).

## `rezept.erkennung` (Nutzungsdaten)

```json
"erkennung": { "ecken": [{"x":0.12,"y":0.08}, …4], "guete": 0.91, "verfahren": "v5", "stand": "4147643" }
```

- Gespeichert wird nur ein Vorschlag aus dem **ungedrehten** Bild (Drehen 0, nicht
  gespiegelt, Begradigen 0) — dann sind die Ecken relativ zum Original wie in
  AllMyBooks. Die endgültigen `rezept.ecken` gelten nach dem Drehen; wer auswertet,
  rechnet bei `drehung`/`spiegeln`/`begradigen` ≠ 0 um. Ein „Automatisch“ nach dem
  Drehen setzt Ecken, ändert aber `erkennung` nicht.
- `ecken: null` = nichts gefunden. Unter der Schwelle wird der Vorschlag trotzdem
  gespeichert — genau diese Fälle braucht der Messplatz.
- Die Suche beim Öffnen sperrt „Übernehmen“ nicht (erstes Laden von opencv.js kann auf
  schwacher Leitung dauern). ⚠ Wer übernimmt, bevor sie antwortet, speichert **ohne**
  `erkennung` — diese Fälle fehlen in den Nutzungsdaten. Nur die Suche per Knopf sperrt.
- Liegt außerhalb des Verlaufs: Rückgängig löscht ihn nicht. Der erste Vorschlag bleibt;
  „Vorhandenes Bild bearbeiten“ behält den gespeicherten (`erkennungAusZustand`).
- Der Server prüft das Feld (`_pruefe_erkennung` in `image_service.py`): genau diese vier
  Felder, Zahlen 0..1, Texte ≤ 40 Zeichen. Ein unlesbarer Vorschlag fliegt raus, das
  Cover wird trotzdem gespeichert.

## Tests

- `cd frontend && node --test "src/lib/coverEditor/*.test.js"` — `eckenErkennung.test.js`:
  SHA-256, v5 mit echtem opencv.js an künstlichen Bildern (gerade, schräg, gedreht,
  zugeschnitten, leerer Tisch), Schwelle, Verlauf, Worker-Weg mit Ersatz-Worker.
  ⚠ Node 22 nimmt nur das Glob-Muster, keinen Ordner.
- `cd backend && python -m pytest -q tests/test_cover_speichern.py tests/test_vendor_csp.py`
