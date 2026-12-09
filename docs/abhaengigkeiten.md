# Abhängigkeiten im Frontend nachziehen

## Lockfile-Bump einer transitiven Entwicklungsabhängigkeit (z. B. Dependabot-Alert)

⚠ **`npm update <paket> --package-lock-only` im Image `node:22-alpine` (npm 10) schreibt
fremde Einträge um.** Beim Bump von cross-spawn (BH-14, 09.12.2026) hat npm 10 neben
cross-spawn auch die optionalen WASM-Pakete von Tailwind (`@emnapi/*`,
`@napi-rs/wasm-runtime`, `@tybys/wasm-util`, `tslib`) aus der obersten Ebene unter
`@tailwindcss/oxide-wasm32-wasi/node_modules/` verschoben – rund 150 geänderte Zeilen, die
mit dem Alert nichts zu tun haben. Das Lockfile stammt offenbar aus einer neueren npm-Fassung.

So bleibt der Diff klein:

1. Mit `npm update` im Container herausfinden, welche Version npm innerhalb des erlaubten
   Bereichs wählt (Zeilen `version`, `resolved`, `integrity` des Pakets im Diff ablesen).
   Prüfen, ob sich die `dependencies` des Pakets geändert haben.
2. Lockfile auf den alten Stand zurück und nur diese drei Zeilen des Pakets von Hand setzen
   (bei geänderten `dependencies` reicht das nicht – dann den ganzen npm-Diff prüfen).
3. Gegenprobe im Container wie im Dockerfile: `npm ci` (bricht bei falscher `integrity` ab),
   installierte Version per `require('<paket>/package.json').version` ausgeben, `npm run build`.

**Paket steht unter `overrides` in `frontend/package.json`** (minimatch, BH-15): Dann reicht
das Lockfile nicht – erst den Bereich im Override heben (sonst wählt npm bei der nächsten
Neuauflösung wieder die alte Fassung), dann Schritt 1–3. Bei minimatch 11.0.3 → 11.0.12
änderte sich auch dessen Abhängigkeit (`@isaacs/nonrecursive-glob-match` `^1.1.0`), also
mussten zwei Pakete von Hand gesetzt werden. Ob nichts fehlt: nach dem Handsetzen im Container
`npm install --package-lock-only` laufen lassen – außer den Tailwind-WASM-Einträgen oben darf
sich nichts ändern (Zeilenenden vorher mit `tr -d '\r'` angleichen, sonst ist jede Zeile anders).

Die Version vorher nach dem Skill `dependency-version-check` prüfen – „behoben in“ aus dem
Alert reicht nicht: cross-spawn 7.1.0 (laut Alert die behobene Fassung) hat selbst wieder eine
HIGH-Lücke (GHSA-w3gc-668g-rf8f, behoben in 7.1.1).
