// Automatische Eckenerkennung für den Cover-Editor (BH-16, übernommen aus
// AllMyBooks AMB-38) — die Seite des Editors. Die Rechnung läuft im Web Worker
// (`eckenWorker.js`), hier nur: Worker starten, Bild hinüberreichen, Antwort
// prüfen. Schwelle und Prüfung des Vorschlags: `vorschlag.js`.
//
// Jeder Ausfall endet für den Editor als „kein Vorschlag“ (er bleibt wie
// vorher), wird aber in der Konsole gemeldet — sonst wäre eine tote Erkennung
// (z. B. opencv.js nicht ladbar, CSP) von „nichts gefunden“ nicht zu
// unterscheiden. BrickHub hat kein Diagnose-Protokoll wie AllMyBooks.

import { alsErkennung } from './vorschlag.js'

/** Nach dieser Zeit gilt die Erkennung als gescheitert (Laden + Rechnen; gemessen 0,2–0,4 s + ~90 ms am PC). */
export const ZEITLIMIT_MS = 30_000

// Klassischer Worker (kein `type: 'module'`) — siehe Kopf von eckenWorker.js.
// ⚠ `new Worker(new URL(…), …)` muss wörtlich so dastehen, sonst findet Vite den Worker beim Bau nicht.
const standardFabrik = () => new Worker(new URL('./eckenWorker.js', import.meta.url))
let fabrik = standardFabrik

let worker = null
let naechsteId = 1
const offen = new Map()

function melde(art, detail) {
  console.warn('[Eckenerkennung] ausgefallen:', art, detail ?? '')
}

/** Worker beenden und alle offenen Anfragen mit „kein Vorschlag“ schließen; der nächste Aufruf startet neu. */
function verwerfeWorker() {
  const w = worker
  worker = null
  try {
    w?.terminate()
  } catch {
    /* schon weg */
  }
  for (const ok of offen.values()) ok(null)
  offen.clear()
}

function holeWorker() {
  if (worker) return worker
  if (typeof Worker === 'undefined' && fabrik === standardFabrik) return null
  let w
  try {
    w = fabrik()
  } catch (e) {
    melde('Worker startet nicht', e)
    return null
  }
  w.onmessage = e => {
    const d = e.data
    const ok = offen.get(d?.id)
    if (!ok) return
    offen.delete(d.id)
    if (!d.ok) {
      melde('opencv.js nicht geladen', d.fehler)
      ok(null)
      return
    }
    const erkennung = alsErkennung(d)
    if (!erkennung) melde('unbrauchbare Antwort')
    ok(erkennung)
  }
  // Ein Laufzeitfehler im Worker (opencv.js nicht ladbar, Speicher) beendet
  // alle offenen Anfragen — der Editor bleibt wie vorher.
  w.onerror = e => {
    melde('Fehler im Worker', e?.message)
    verwerfeWorker()
  }
  worker = w
  return w
}

/**
 * Sucht die Ecken des Covers im Bild (`ImageData` oder `{ data, width, height }`).
 * Liefert den geprüften Vorschlag (`alsErkennung`) oder `null`, wenn die
 * Erkennung nicht läuft (kein Worker, opencv.js nicht ladbar, Zeitlimit) — nie einen Wurf.
 * ⚠ Der Puffer von `bild.data` wird an den Worker ÜBERTRAGEN und ist danach leer.
 */
export function sucheEcken(bild) {
  const w = holeWorker()
  if (!w) return Promise.resolve(null)
  const id = naechsteId++
  return new Promise(ok => {
    const uhr = setTimeout(() => {
      if (!offen.has(id)) return
      melde('Zeitlimit')
      // Ein hängender Worker (opencv.js lädt nie fertig) würde jedes weitere
      // Bild nur in seine Warteschlange legen — also weg damit, der nächste
      // Aufruf startet einen frischen.
      verwerfeWorker()
    }, ZEITLIMIT_MS)
    offen.set(id, e => {
      clearTimeout(uhr)
      ok(e)
    })
    try {
      w.postMessage({ id, bild: { data: bild.data, width: bild.width, height: bild.height } }, [bild.data.buffer])
    } catch (e) {
      melde('Worker startet nicht', e)
      offen.delete(id)
      clearTimeout(uhr)
      ok(null)
    }
  })
}

/** Nur für Tests: einen Ersatz-Worker einsetzen (`null` = wieder der echte) und den Zustand leeren. */
export function _setzeWorkerFabrikFuerTests(f) {
  verwerfeWorker()
  fabrik = f ?? standardFabrik
}
