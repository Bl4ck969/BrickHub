// Web Worker der Eckenerkennung (BH-16, übernommen aus AllMyBooks AMB-38).
// Läuft als KLASSISCHER Worker (Vite baut Worker ohne `type: 'module'` als
// IIFE), denn opencv.js ist ein UMD-Skript: Es hängt sich per
// `importScripts` an `self.cv`. In einem Modul-Worker gibt es
// `importScripts` nicht.
//
// opencv.js (15,9 MB) wird erst bei der ersten Anfrage geladen und bleibt
// danach im Speicher. Die Oberfläche wartet nie darauf — der Editor zeigt das
// Bild sofort und setzt die Ecken erst, wenn die Antwort kommt.
//
// ⚠ opencv.js 5.x ist „thenable“ und löst mit SICH SELBST auf: Ein `await`
// auf das Modul (auch das Auflösen eines Promise mit ihm) hängt für immer.
// Darum `then` nach dem ersten Aufruf löschen (wie am Messplatz,
// `messen.html`/`src/ladeOpencvNode.js`).

import { findeEcken, STAND, VERFAHREN } from './findeEcken.js'

/** Fest mit Versionsnummer im Namen — die Datei liegt in `public/vendor/`. */
export const OPENCV_PFAD = '/vendor/opencv-5.1.0.js'

let bereit = null

function ladeOpencv() {
  if (bereit) return bereit
  bereit = new Promise((ok, fehler) => {
    try {
      self.importScripts(OPENCV_PFAD)
    } catch (e) {
      fehler(e)
      return
    }
    const m = self.cv
    const fertig = x => {
      if (x && 'then' in x) delete x.then
      ok(x)
    }
    if (!m) fehler(new Error('opencv.js nicht geladen'))
    else if (typeof m.then === 'function') m.then(fertig)
    else if (m.Mat) fertig(m)
    else m.onRuntimeInitialized = () => fertig(m)
  })
  // Ein gescheitertes Laden nicht für immer merken — der nächste Editor versucht es neu.
  bereit.catch(() => {
    bereit = null
  })
  return bereit
}

self.onmessage = async e => {
  const { id, bild } = e.data
  try {
    const cv = await ladeOpencv()
    const r = findeEcken(cv, bild)
    self.postMessage({ id, ok: true, ecken: r.ecken, guete: r.guete, verfahren: VERFAHREN, stand: STAND })
  } catch (fehler) {
    self.postMessage({ id, ok: false, fehler: String(fehler) })
  }
}
