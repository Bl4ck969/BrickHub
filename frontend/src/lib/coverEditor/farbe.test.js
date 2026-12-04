// Licht & Farbe des Cover-Editors (Häppchen 2, 02.12.2026) — die Rechnung je
// Pixel, die Vorschau und Export gemeinsam durchlaufen (`lib/coverEditor/farbe.ts`).
// Geprüft wird an kleinen Pixelreihen ohne Leinwand; wie es am Bildschirm
// aussieht, zeigt die Handprobe.

import { describe, it } from 'node:test'
import { expect } from './testHilfe.js'
import {
  autoLicht,
  farbeAnwenden,
  FARBTOENE,
  KEIN_LICHT,
  lichtWirksam,
  mittelwert,
  schattenKurve,
  ton,
  weissabgleich,

} from './farbe.js'

/** Pixelreihe aus [r, g, b]-Werten (Alpha 255). */
function pixel(...farben) {
  const d = new Uint8ClampedArray(farben.length * 4)
  farben.forEach(([r, g, b], i) => d.set([r, g, b, 255], i * 4))
  return d
}
const lies = (d, i = 0) => [d[i * 4], d[i * 4 + 1], d[i * 4 + 2], d[i * 4 + 3]]
const mit = (teil) => ({ ...KEIN_LICHT, ...teil })
const einzeln = (f, teil) =>
  mit({ einzeln: { ...KEIN_LICHT.einzeln, [f]: { ...KEIN_LICHT.einzeln[f], ...teil } } })
const angewendet = (l, ...farben) => {
  const d = pixel(...farben)
  farbeAnwenden(d, l)
  return d
}
const istGrau = ([r, g, b], toleranz = 1) => Math.max(r, g, b) - Math.min(r, g, b) <= toleranz

describe('Licht & Farbe — neutral heißt unberührt', () => {
  it('ohne Regler bleibt jedes Byte, wie es war', () => {
    const roh = [[0, 0, 0], [255, 255, 255], [12, 200, 77], [128, 64, 250]]
    expect(angewendet(KEIN_LICHT, ...roh)).toEqual(pixel(...roh))
    expect(lichtWirksam(KEIN_LICHT)).toBe(false)
  })

  it('jeder einzelne Regler gilt als wirksam', () => {
    for (const feld of ['helligkeit', 'kontrast', 'schatten', 'saettigung', 'waerme', 'toenung'])
      expect(lichtWirksam(mit({ [feld]: 5 })), feld).toBe(true)
    for (const f of FARBTOENE) expect(lichtWirksam(einzeln(f, { helligkeit: -3 })), f).toBe(true)
  })

  it('Alpha bleibt stehen', () => {
    const d = new Uint8ClampedArray([100, 120, 140, 77])
    farbeAnwenden(d, mit({ helligkeit: 40, saettigung: 30, waerme: 20 }))
    expect(d[3]).toBe(77)
  })
})

describe('Licht — Helligkeit, Kontrast, Schatten', () => {
  it('Helligkeit hebt die Mitten, Schwarz und Weiß bleiben', () => {
    const d = angewendet(mit({ helligkeit: 50 }), [0, 0, 0], [128, 128, 128], [255, 255, 255])
    expect(lies(d, 0).slice(0, 3)).toEqual([0, 0, 0])
    expect(lies(d, 1)[0]).toBeGreaterThan(150)
    expect(lies(d, 2).slice(0, 3)).toEqual([255, 255, 255])
    expect(lies(angewendet(mit({ helligkeit: -50 }), [128, 128, 128]))[0]).toBeLessThan(100)
  })

  it('Kontrast spreizt um die Mitte, Mittelgrau bleibt', () => {
    expect(ton(0.5, 0, 60)).toBeCloseTo(0.5)
    expect(ton(0.3, 0, 60)).toBeLessThan(0.3)
    expect(ton(0.7, 0, 60)).toBeGreaterThan(0.7)
    expect(ton(0.3, 0, -60)).toBeGreaterThan(0.3)
  })

  it('Schatten hellt Dunkles stark auf, Helles kaum, Schwarz gar nicht', () => {
    const dunkel = schattenKurve(0.15, 100) - 0.15
    const hell = schattenKurve(0.85, 100) - 0.85
    expect(dunkel).toBeGreaterThan(0.1)
    expect(hell).toBeLessThan(0.01)
    expect(schattenKurve(0, 100)).toBe(0)
  })

  it('Schatten verändert den Farbton nicht (alle Kanäle im selben Verhältnis)', () => {
    const [r, g, b] = lies(angewendet(mit({ schatten: 80 }), [60, 30, 15]))
    expect(r).toBeGreaterThan(60)
    expect(r / g).toBeCloseTo(2, 1)
    expect(r / b).toBeCloseTo(4, 0)
  })
})

describe('Farbe — Sättigung, Wärme, Tönung, Pipette', () => {
  it('Sättigung −100 macht grau, +50 macht bunter; Grau bleibt grau', () => {
    expect(istGrau(lies(angewendet(mit({ saettigung: -100 }), [200, 50, 50])))).toBe(true)
    const [r, g] = lies(angewendet(mit({ saettigung: 50 }), [150, 100, 100]))
    expect(r - g).toBeGreaterThan(50)
    expect(istGrau(lies(angewendet(mit({ saettigung: 80 }), [90, 90, 90])), 0)).toBe(true)
  })

  it('Wärme + nimmt Blau zurück und gibt Rot dazu; Tönung + nimmt Grün zurück', () => {
    const [r,, b] = lies(angewendet(mit({ waerme: 50 }), [120, 120, 120]))
    expect(r).toBeGreaterThan(b + 20)
    const [r2, g2, b2] = lies(angewendet(mit({ toenung: 50 }), [120, 120, 120]))
    expect(g2).toBeLessThan(Math.min(r2, b2) - 10)
  })

  it('die Pipette macht genau die angeklickte Farbe grau', () => {
    for (const farbe of [[200, 180, 150], [150, 170, 210], [190, 160, 185], [120, 140, 110]]) {
      const wb = weissabgleich(...farbe)
      expect(wb, `${farbe}`).not.toBeNull()
      expect(istGrau(lies(angewendet(mit(wb), farbe)), 3), `${farbe} → ${JSON.stringify(wb)}`).toBe(true)
    }
  })

  it('die Pipette lässt Grau in Ruhe und lehnt zu dunkle Stellen ab', () => {
    expect(weissabgleich(128, 128, 128)).toEqual({ waerme: 0, toenung: 0 })
    expect(weissabgleich(3, 5, 4)).toBeNull()
  })

  it('der Mittelwert der Pipette mittelt um den Punkt und bleibt im Bild', () => {
    // 3×1 Bild: Rot, Grün, Blau
    const d = { data: pixel([255, 0, 0], [0, 255, 0], [0, 0, 255]), width: 3, height: 1 }
    expect(mittelwert(d, 1, 0, 1)).toEqual([85, 85, 85])
    expect(mittelwert(d, 0, 0, 0)).toEqual([255, 0, 0])
  })
})

describe('Einzelne Farbtöne', () => {
  it('Gelb entsättigen macht Gelb grau und lässt Blau unberührt', () => {
    const d = angewendet(einzeln('gelb', { saettigung: -100 }), [220, 220, 40], [40, 60, 220])
    expect(istGrau(lies(d, 0), 2)).toBe(true)
    expect(lies(d, 1).slice(0, 3)).toEqual([40, 60, 220])
  })

  it('Graue Pixel bleiben von jeder Einzelfarbe unberührt', () => {
    const alle = mit({
      einzeln: Object.fromEntries(FARBTOENE.map(f => [f, { farbton: 80, saettigung: 80, helligkeit: 80 }])),
    })
    const roh = [[0, 0, 0], [100, 100, 100], [255, 255, 255]]
    expect(angewendet(alle, ...roh)).toEqual(pixel(...roh))
  })

  it('Farbton schiebt Rot in Richtung Orange, Helligkeit hellt nur diese Farbe auf', () => {
    const [r, g, b] = lies(angewendet(einzeln('rot', { farbton: 100 }), [220, 30, 30]))
    expect(g).toBeGreaterThan(80)
    expect(g).toBeGreaterThan(b + 40)
    expect(r).toBeGreaterThan(200)
    const hell = angewendet(einzeln('blau', { helligkeit: 100 }), [30, 60, 200], [200, 40, 40])
    expect(lies(hell, 0)[0]).toBeGreaterThan(60)
    expect(lies(hell, 1).slice(0, 3)).toEqual([200, 40, 40])
  })

  it('zwischen zwei Mitten wirken beide anteilig (Rot→Orange bei 15°)', () => {
    // Farbton ~15°: halb Rot, halb Orange
    const farbe = [220, 85, 30]
    const nurRot = lies(angewendet(einzeln('rot', { saettigung: -100 }), farbe))
    const beide = lies(angewendet(mit({ einzeln: { ...KEIN_LICHT.einzeln, rot: { farbton: 0, saettigung: -100, helligkeit: 0 }, orange: { farbton: 0, saettigung: -100, helligkeit: 0 } } }), farbe))
    expect(istGrau(nurRot, 2)).toBe(false)
    expect(istGrau(beide, 2)).toBe(true)
  })
})

describe('Auto-Licht', () => {
  /** Graustufen gleichmäßig von `von` bis `bis`. */
  const verlauf = (von, bis) =>
    pixel(...Array.from({ length: 256 }, (_, i) => {
      const v = Math.round(von + ((bis - von) * i) / 255)
      return [v, v, v]
    }))

  it('ein volles Bild bleibt fast unverändert', () => {
    const a = autoLicht(verlauf(0, 255))
    expect(Math.abs(a.helligkeit)).toBeLessThanOrEqual(6)
    expect(Math.abs(a.kontrast)).toBeLessThanOrEqual(6)
    expect(a.schatten).toBe(0)
  })

  it('ein flaues Bild bekommt Kontrast', () => {
    expect(autoLicht(verlauf(80, 170)).kontrast).toBeGreaterThan(30)
  })

  it('ein dunkles Bild wird heller', () => {
    const a = autoLicht(verlauf(0, 110))
    expect(a.helligkeit).toBeGreaterThan(10)
  })

  it('ein leeres Bild ändert nichts', () => {
    expect(autoLicht(new Uint8ClampedArray(0))).toEqual({ helligkeit: 0, kontrast: 0, schatten: 0 })
  })
})
