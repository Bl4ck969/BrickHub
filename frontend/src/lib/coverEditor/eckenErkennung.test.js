// BH-16: Eckenerkennung v5 (abgespeckte Kopie vom Messplatz, übernommen aus
// AllMyBooks AMB-38) gegen KÜNSTLICHE Bilder mit bekannten Ecken — bewusst
// keine Sammlungsfotos (Echtdaten, das Repo ist öffentlich).
// Läuft mit dem echten opencv.js aus `public/vendor/` (wie im Worker).
// Lauf (aus frontend/): node --test src/lib/coverEditor/
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { before, describe, it, mock } from 'node:test'
import { expect } from './testHilfe.js'
import { findeEcken, STAND, VERFAHREN } from './eckenErkennung/findeEcken.js'
import {
  alsErkennung,
  eckenAufWunsch,
  erkennungAusZustand,
  GUETE_SCHWELLE,
  uebernehmbareEcken,
  vorschlagSetzen,
} from './eckenErkennung/vorschlag.js'
import { _setzeWorkerFabrikFuerTests, sucheEcken, ZEITLIMIT_MS } from './eckenErkennung/eckenSuche.js'
import { LEERES_REZEPT } from './rezept.js'
import { neuerVerlauf, trage, zurueck } from './verlauf.js'

const hier = path.dirname(fileURLToPath(import.meta.url))
const OPENCV = path.join(hier, '..', '..', '..', 'public', 'vendor', 'opencv-5.1.0.js')
const OPENCV_SHA256 = 'efa9e76529df8bf21fd8256be99ee11add2c4ca60a76d76585d58c9cb8ea1f64'

let cv

/** Wie im Worker: opencv.js ist „thenable“ und löst mit sich selbst auf → `then` löschen. */
function ladeOpencv() {
  const code = readFileSync(OPENCV, 'utf8')
  const modul = { exports: {} }
  // Das UMD-Skript als CommonJS ausführen (das Frontend-Paket ist "type": "module").
  new Function('module', 'exports', 'require', '__dirname', '__filename', code)(
    modul, modul.exports, createRequire(OPENCV), path.dirname(OPENCV), OPENCV,
  )
  const roh = modul.exports
  return new Promise(ok => {
    const fertig = m => {
      if (m && 'then' in m) delete m.then
      ok(m)
    }
    if (roh && typeof roh.then === 'function') roh.then(fertig)
    else if (roh && roh.Mat) fertig(roh)
    else roh.onRuntimeInitialized = () => fertig(roh)
  })
}

// ── Künstliche Bilder ── (fester Zufall: jeder Lauf hat dieselben Pixel)
function zufall(saat) {
  let s = saat >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

function innen(pts, x, y) {
  let vz = 0
  for (let i = 0; i < 4; i++) {
    const a = pts[i]
    const b = pts[(i + 1) % 4]
    const k = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)
    if (k === 0) continue
    if (vz === 0) vz = Math.sign(k)
    else if (Math.sign(k) !== vz) return false
  }
  return true
}

/**
 * Holzartiger Tisch, darauf eine Schachtel: heller Grund mit dunklem
 * „Schriftzug“ und farbigem Bildfeld. `ecken` in Pixeln, OL → UL.
 * Ohne `ecken`: das Motiv füllt das ganze Bild (schon zugeschnittenes Produktbild).
 */
function bild(w, h, ecken, saat) {
  const r = zufall(saat)
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      let rgb
      if (ecken === null) {
        // Illustration bis an den Rand (Verlauf + Wolken), Titel oben.
        // ⚠ Kein einfarbiger Rahmen um ein Bildfeld — das sähe aus wie ein Bild auf hellem Tisch.
        const u = x / w
        const v = y / h
        const wolke = 25 * Math.sin(u * 9 + Math.sin(v * 7) * 2) * Math.cos(v * 5)
        rgb = [70 + 120 * v + wolke, 110 + 60 * u + wolke * 0.5, 170 - 80 * v]
        if (v > 0.06 && v < 0.14 && u > 0.12 && u < 0.88 && Math.floor(u * 40) % 3 !== 0) rgb = [245, 240, 230]
        const n = (r() - 0.5) * 12
        rgb = rgb.map(c => c + n)
      } else if (innen(ecken, x + 0.5, y + 0.5)) {
        const u = (x - ecken[0].x) / (ecken[1].x - ecken[0].x)
        const v = (y - ecken[0].y) / (ecken[3].y - ecken[0].y)
        if (u > 0.15 && u < 0.85 && v > 0.3 && v < 0.7) rgb = [40 + 60 * u, 90, 150 - 50 * v]
        else if (v > 0.08 && v < 0.18 && u > 0.1 && u < 0.9 && Math.floor(u * 40) % 3 !== 0) rgb = [30, 30, 35]
        else rgb = [232, 226, 210]
        const n = (r() - 0.5) * 10
        rgb = rgb.map(c => c + n)
      } else {
        const maser = 18 * Math.sin(y * 0.09 + Math.sin(x * 0.01) * 3)
        const n = (r() - 0.5) * 16
        rgb = [130 + maser + n, 88 + maser * 0.7 + n, 52 + maser * 0.4 + n]
      }
      data[i] = rgb[0]
      data[i + 1] = rgb[1]
      data[i + 2] = rgb[2]
      data[i + 3] = 255
    }
  }
  return { data, width: w, height: h }
}

/** Größter Abstand einer Ecke zur Soll-Ecke in % der Bilddiagonale (wie `auswerten.mjs`). */
function fehler(ist, soll, w, h) {
  const diag = Math.hypot(w, h)
  return Math.max(...ist.map((p, i) => (Math.hypot(p.x * w - soll[i].x, p.y * h - soll[i].y) / diag) * 100))
}

describe('opencv.js im Repo', () => {
  it('ist der offizielle Build 5.1.0 (SHA-256 wie auf der Karte)', () => {
    const ist = createHash('sha256').update(readFileSync(OPENCV)).digest('hex')
    expect(ist).toBe(OPENCV_SHA256)
  })
})

describe('findeEcken v5 an künstlichen Bildern', () => {
  before(async () => {
    cv = await ladeOpencv()
  })
  const W = 1200
  const H = 1600
  const faelle = [
    { name: 'gerade von oben', ecken: [{ x: 260, y: 300 }, { x: 940, y: 300 }, { x: 940, y: 1320 }, { x: 260, y: 1320 }] },
    { name: 'schräg fotografiert (Perspektive)', ecken: [{ x: 300, y: 260 }, { x: 900, y: 320 }, { x: 960, y: 1330 }, { x: 220, y: 1270 }] },
    { name: 'leicht gedreht', ecken: [{ x: 330, y: 230 }, { x: 960, y: 300 }, { x: 870, y: 1380 }, { x: 240, y: 1310 }] },
  ]

  for (const f of faelle) {
    it(`${f.name}: Ecken sitzen (≤ 1,5 %), Güte über der Schwelle`, () => {
      const r = findeEcken(cv, bild(W, H, f.ecken, 7))
      expect(r.ecken).not.toBeNull()
      expect(fehler(r.ecken, f.ecken, W, H)).toBeLessThanOrEqual(1.5)
      expect(r.guete).toBeGreaterThanOrEqual(GUETE_SCHWELLE)
      expect(uebernehmbareEcken(alsErkennung({ ...r, verfahren: VERFAHREN, stand: STAND }))).not.toBeNull()
    })
  }

  it('schon zugeschnittenes Produktbild: der Editor verstellt nichts', () => {
    const r = findeEcken(cv, bild(W, H, null, 11))
    const e = alsErkennung({ ...r, verfahren: VERFAHREN, stand: STAND })
    expect(uebernehmbareEcken(e)).toBeNull()
    expect(eckenAufWunsch(e) === null || r.guete < GUETE_SCHWELLE).toBe(true)
  })

  it('leerer Tisch ohne Schachtel: kein übernehmbarer Vorschlag', () => {
    const r = findeEcken(cv, bild(800, 600, [{ x: -10, y: -10 }, { x: -5, y: -10 }, { x: -5, y: -5 }, { x: -10, y: -5 }], 3))
    expect(uebernehmbareEcken(alsErkennung({ ...r, verfahren: VERFAHREN, stand: STAND }))).toBeNull()
  })
})

describe('Vorschlag prüfen und übernehmen', () => {
  const ecken = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }]
  const ok = { ecken, guete: 0.9, verfahren: 'v5', stand: '4147643' }
  const voll = [{ x: 0.005, y: 0 }, { x: 1, y: 0.003 }, { x: 0.996, y: 1 }, { x: 0, y: 0.999 }]

  it('beim Öffnen erst ab der Schwelle', () => {
    expect(uebernehmbareEcken({ ...ok, guete: GUETE_SCHWELLE - 0.01 })).toBeNull()
    expect(uebernehmbareEcken({ ...ok, guete: GUETE_SCHWELLE })).toEqual(ecken)
  })

  it('auf Knopfdruck auch unter der Schwelle, aber nie das ganze Bild', () => {
    expect(eckenAufWunsch({ ...ok, guete: 0.2 })).toEqual(ecken)
    expect(eckenAufWunsch({ ...ok, ecken: null })).toBeNull()
    expect(eckenAufWunsch({ ...ok, ecken: voll })).toBeNull()
  })

  it('Ecken praktisch am Bildrand: nichts übernehmen', () => {
    expect(uebernehmbareEcken({ ...ok, ecken: voll, guete: 0.99 })).toBeNull()
  })

  it('weist unbrauchbare Antworten zurück', () => {
    expect(alsErkennung(null)).toBeNull()
    expect(alsErkennung([ok])).toBeNull()
    expect(alsErkennung({ ...ok, guete: Number.NaN })).toBeNull()
    expect(alsErkennung({ ...ok, guete: 1.5 })).toBeNull()
    expect(alsErkennung({ ...ok, ecken: ecken.slice(0, 3) })).toBeNull()
    expect(alsErkennung({ ...ok, ecken: [...ecken.slice(0, 3), { x: 2, y: 0 }] })).toBeNull()
    expect(alsErkennung({ ...ok, stand: 'x'.repeat(41) })).toBeNull()
    expect(alsErkennung({ ...ok, ecken: null })).toEqual({ ...ok, ecken: null })
    // fremde Felder fallen weg (der Server nähme sie nicht)
    expect(alsErkennung({ ...ok, id: 3, ok: true, ecken: [{ ...ecken[0], z: 1 }, ...ecken.slice(1)] })).toEqual(ok)
  })

  const fertig = r => r

  it('setzt die Ecken als EINEN Rückgängig-Schritt', () => {
    const v = vorschlagSetzen(neuerVerlauf(LEERES_REZEPT), ecken, fertig, 1)
    expect(v.jetzt.ecken).toEqual(ecken)
    expect(zurueck(v).jetzt.ecken).toBeNull()
  })

  it('überschreibt nichts, wenn der Nutzer schon etwas getan hat', () => {
    const gedreht = trage(neuerVerlauf(LEERES_REZEPT), { ...LEERES_REZEPT, drehung: 90 }, { zeit: 1 })
    expect(vorschlagSetzen(gedreht, ecken, fertig, 2)).toBe(gedreht)
    const zurueckGedreht = zurueck(gedreht)
    expect(vorschlagSetzen(zurueckGedreht, ecken, fertig, 3)).toBe(zurueckGedreht)
    const mitEcken = neuerVerlauf({ ...LEERES_REZEPT, ecken })
    expect(vorschlagSetzen(mitEcken, ecken, fertig, 4)).toBe(mitEcken)
  })

  it('erneut bearbeiten: der gespeicherte Vorschlag wird gelesen, Unlesbares nicht', () => {
    expect(erkennungAusZustand(JSON.stringify({ ...LEERES_REZEPT, ecken, erkennung: ok }))).toEqual(ok)
    expect(erkennungAusZustand(JSON.stringify({ ...LEERES_REZEPT, erkennung: { ...ok, guete: 'hoch' } }))).toBeNull()
    expect(erkennungAusZustand(JSON.stringify({ corners: [[1, 2]], rotation: 0 }))).toBeNull()
    expect(erkennungAusZustand('{kaputt')).toBeNull()
    expect(erkennungAusZustand(null)).toBeNull()
  })
})

describe('sucheEcken — der Weg zum Worker', () => {
  /** Ersatz-Worker: `antwort(nachricht, worker)` entscheidet, was zurückkommt. */
  function ersatz(antwort) {
    const w = {
      onmessage: null,
      onerror: null,
      beendet: false,
      postMessage(n) {
        antwort(n, w)
      },
      terminate() {
        w.beendet = true
      },
    }
    return w
  }
  const kleinesBild = () => ({ data: new Uint8ClampedArray(16), width: 2, height: 2 })
  const ecken = [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.8, y: 0.8 }, { x: 0.2, y: 0.8 }]

  it('liefert den geprüften Vorschlag', async () => {
    _setzeWorkerFabrikFuerTests(() =>
      ersatz((n, w) => queueMicrotask(() => w.onmessage({ data: { id: n.id, ok: true, ecken, guete: 0.9, verfahren: 'v5', stand: 's' } }))))
    expect(await sucheEcken(kleinesBild())).toEqual({ ecken, guete: 0.9, verfahren: 'v5', stand: 's' })
  })

  it('opencv.js nicht ladbar, unbrauchbare Antwort, Laufzeitfehler: null statt Wurf', async () => {
    const warn = mock.method(console, 'warn', () => {})
    try {
      _setzeWorkerFabrikFuerTests(() => ersatz((n, w) => queueMicrotask(() => w.onmessage({ data: { id: n.id, ok: false, fehler: 'x' } }))))
      expect(await sucheEcken(kleinesBild())).toBeNull()
      _setzeWorkerFabrikFuerTests(() => ersatz((n, w) => queueMicrotask(() => w.onmessage({ data: { id: n.id, ok: true, guete: 7 } }))))
      expect(await sucheEcken(kleinesBild())).toBeNull()
      let alter
      _setzeWorkerFabrikFuerTests(() => (alter = ersatz((n, w) => queueMicrotask(() => w.onerror({ message: 'kaputt' })))))
      expect(await sucheEcken(kleinesBild())).toBeNull()
      expect(alter.beendet).toBe(true)
      _setzeWorkerFabrikFuerTests(() => {
        throw new Error('kein Worker')
      })
      expect(await sucheEcken(kleinesBild())).toBeNull()
      expect(warn.mock.callCount()).toBeGreaterThanOrEqual(4)
    } finally {
      warn.mock.restore()
    }
  })

  it('Zeitlimit: hängender Worker wird beendet, der nächste Aufruf startet neu', async () => {
    const warn = mock.method(console, 'warn', () => {})
    mock.timers.enable({ apis: ['setTimeout'] })
    try {
      const worker = []
      _setzeWorkerFabrikFuerTests(() => {
        const w = ersatz(() => {})
        worker.push(w)
        return w
      })
      const p = sucheEcken(kleinesBild())
      mock.timers.tick(ZEITLIMIT_MS)
      expect(await p).toBeNull()
      expect(worker[0].beendet).toBe(true)
      const p2 = sucheEcken(kleinesBild())
      expect(worker).toHaveLength(2)
      mock.timers.tick(ZEITLIMIT_MS)
      await p2
    } finally {
      mock.timers.reset()
      warn.mock.restore()
      _setzeWorkerFabrikFuerTests(null)
    }
  })
})
