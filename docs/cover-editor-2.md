# Cover-Editor 2.0 (seit Dezember 2026)

Der Bildeditor rechnet das Cover **im Browser**. Vorlage ist der Editor von AllMyBooks v1.29.0
(Häppchen 5 des Cover-Editor-Plans); BrickHub hat eine eigene Kopie in JSX.

## Grundsatz: Rezept statt Rechenschritte

Jede Einstellung ist Teil eines **Rezepts** (`frontend/src/lib/coverEditor/rezept.js`), reine Daten mit
relativen Koordinaten (0…1). Das Bild wird bei jeder Änderung aus dem Original neu berechnet — in fester
Reihenfolge: Ausrichtung (90°/Spiegeln) → Begradigen → Ecken (Entzerrung) → Zuschnitt → Licht & Farbe.
Vorschau und Ergebnis laufen durch **dieselbe** Rechnung (`render.js`); was man sieht, wird gespeichert.

| Modul (`lib/coverEditor/`) | Aufgabe |
|---|---|
| `geometrie.js` | Homographie, Ecken prüfen, Rechtecke |
| `rezept.js` | Rezept ändern (drehen, spiegeln, Format), Ecken wirksam? |
| `verlauf.js` | Rückgängig/Wiederholen, Ziehen als ein Schritt |
| `farbe.js` | Licht, Farbe, einzelne Farbtöne, Weißabgleich |
| `render.js` | Stufen und Export (JPEG 0,92) |
| `bearbeitung.js` | Speicherformular, Original verkleinern (≤3000 px), alten Zustand umrechnen |
| `entwurf.js` | Entwürfe: gezogene Ecken/Zuschnitt umrechnen, „gleich dem Ausgang“ erkennen |

Tests: `cd frontend && node --test src/lib/coverEditor/*.test.js` (Node-eigener Testläufer, kein vitest).

## Entwurf mit Haken (seit 04.12.2026)

Gezogene Ecken und ein gezogener Zuschnitt ändern das Bild **nicht sofort** — sie bleiben als **Entwurf**
auf der Bühne liegen. Übernommen wird erst mit dem grünen Haken („Entzerren“ bzw. „Zuschneiden“) oder
**Enter**. Vorlage ist AllMyMovies (Andreas dort: jede gezogene Linie verzerrte das Bild sofort).

- **Verwerfen**, **Esc**, **Strg+Z** und der Rückgängig-Knopf nehmen zuerst den Entwurf zurück, erst danach
  einen Schritt des Verlaufs bzw. schließen den Editor.
- **Werkzeugwechsel** und **Übernehmen/Fertig** übernehmen einen offenen Entwurf („so, wie es jetzt aussieht“).
- Ein Entwurf gleich dem Ausgangszustand ist keiner (keine Leiste). Ändert sich das Bild darunter anders als
  über den Haken (Rückgängig, Drehen, Begradigen, Auto-Ecken), verfällt er; Licht & Farbe lassen ihn stehen.
  Umgesetzt als abgeleiteter Zustand: Der Entwurf merkt sich die entzerrte Stufe, auf der er gezogen wurde.
- Auch die **Pfeiltasten** (Feinjustage der gewählten Ecke) arbeiten am Entwurf.
- Leiste: Handy unten links, PC unten mittig über der Zoomleiste; am Touchgerät 44 px hoch.
  Farbe `rail-ok` (Token in `index.css`).
- Nach einem Zuschnitt zeigt das Zuschnitt-Werkzeug **„Zuschnitt aufheben“** (ganzes Bild, Format frei).
- Die Lupe ist seitdem etwas größer (136 px Touch / 156 px Maus, vorher 112/128).

## Server

Der Server rechnet kein Bild mehr. Er:

- sucht **keine Ecken mehr**: Seit BH-16 (03.12.2026) läuft die Erkennung im Browser (Web Worker mit
  opencv.js, `lib/coverEditor/eckenErkennung/`), `POST /api/images/ecken` ist entfallen. Alles dazu:
  `docs/cover-eckenerkennung.md`.
- legt ab (`POST /api/images/speichern/{id}/{seite}`): Ergebnis (verkleinert auf 1920×1080 bzw. 1080×1920),
  Vorschaubild (400 px), bei einem neuen Foto das Original (≤3000 px, ohne Metadaten) und das Rezept
  (Spalte `<seite>_corners`, keine Migration).
- liefert zum erneuten Bearbeiten Original und Zustand (`GET /api/images/bearbeitung/{id}/{seite}`).

`POST /api/images/upload` (rembg) bleibt unverändert, hat aber keinen Aufrufer in der Oberfläche.

⚠ **CSP `img-src` braucht `blob:`** (`main.py`, `_CSP`): Der Editor lädt das Foto als
`URL.createObjectURL(file)` in ein `new Image()`. Fehlt `blob:`, bleibt jedes Foto im Editor ungeladen –
neues Foto wie „Vorhandenes Bild bearbeiten“ (BH-17, erst auf der Testinstanz aufgefallen: Der
Vite-Dev-Server setzt keine CSP). Wächter: `backend/tests/test_vendor_csp.py`.

**Alte Zustände** (`{"corners": [[x, y] in Pixeln], "rotation": Grad}` des Editors bis 1.3.x) rechnet der
Browser beim Öffnen um (`zustandZuRezept`); gespeichert wird danach das Rezept.

Die **versteckte Nachbearbeitung** des alten Editors (Kontrast 1,1, Helligkeit/Sättigung 1,05,
Schärfen) gibt es nicht mehr — sonst sähe das Ergebnis anders aus als die Vorschau.

## Aufräumen nach dem Release: alte Vorschau-Dateien

Der alte Editor legte bei jeder Vorschau eine Datei `Preview - <Seite> - …` ab, die in keiner
Datenbankspalte steht. Mit 2.0 entstehen keine neuen; die alten sind Ballast (gezählt 02.12.2026 am Unraid:
**212 Dateien, ~230 MB**). Gelöscht wird erst **nach** dem Release und nach Andreas' OK:

```bash
# zählen
find /mnt/user/appdata/brickhub/data/uploads -type f -name 'Preview - *cover - *' | wc -l
# löschen (zeigt jede Datei an)
find /mnt/user/appdata/brickhub/data/uploads -type f -name 'Preview - *cover - *' -print -delete
```

## Farben

Der Editor ist in beiden Modi dunkel wie die Seitenleiste: Tokens `rail-*` in `index.css`
(`rail-ground`, `rail-2`, `rail-3`, `rail-line-2`, `rail-ink-3` kamen dafür dazu), Akzent `rail-accent`.
Der grüne Haken des Entwurfs nutzt `rail-ok`/`rail-ok-2`.
