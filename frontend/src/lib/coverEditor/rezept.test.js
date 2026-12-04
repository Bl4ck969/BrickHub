// Rezept und Verlauf des Cover-Editors (Häppchen 1, 02.12.2026).
//
// Nimmt die Aussage des alten Wächters #163 mit: Damals ging beim Zurücknehmen
// der Entzerrung die Drehung verloren, weil jeder Schritt das Bild
// überschrieb. Heute ist alles ein Rezept — Zurücknehmen der Ecken lässt
// Drehung, Begradigen und Farben stehen, und Rückgängig nimmt genau einen
// Schritt.
import { describe, it } from 'node:test'
import { expect, jeFall } from './testHilfe.js'
import {
  KEIN_LICHT,
  LEERES_REZEPT,
  dreheRezept,
  eckenWirksam,
  entzerrtGroesse,
  erzwingeFormat,
  formatVerhaeltnis,
  geradeRezept,
  istVeraendert,
  setzeBegradigen,
  spiegleRezept,

} from './rezept.js'
import { affinAnwenden, affinUmkehren, begradigungsAffin, orientierteGroesse, VOLLES_VIERECK } from './geometrie.js'
import { gruppenBasis, kannVor, kannZurueck, neuerVerlauf, reglerZug, trage, vor, zugBeginn, zugEnde, zugSchritt, zurueck } from './verlauf.js'

const nah = (a, b, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps)

describe('Rezept drehen und spiegeln = das sichtbare Bild drehen und spiegeln', () => {
  const [qb, qh] = [400, 250]
  const proben = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 123, y: 77 }, { x: 400, y: 250 }]
  const fall = (r) => begradigungsAffin(qb, qh, r.drehung, r.spiegeln, r.begradigen, 1)

  jeFall([
    [false, 0, 0],
    [true, 90, 8],
    [true, 270, -12],
    [false, 180, 30],
  ])('90° rechts (spiegeln=%s, drehung=%s, begradigen=%s)', (spiegeln, drehung, begradigen) => {
    const r = { ...LEERES_REZEPT, spiegeln, drehung, begradigen }
    const n = dreheRezept(r, 'rechts')
    const { h } = orientierteGroesse(qb, qh, r.drehung)
    for (const p of proben) {
      const alt = affinAnwenden(fall(r), p)
      const neu = affinAnwenden(fall(n), p)
      // im Uhrzeigersinn: (x, y) → (H − y, x)
      nah(neu.x, h - alt.y, 1e-6)
      nah(neu.y, alt.x, 1e-6)
    }
  })

  jeFall([
    [false, 0, 0],
    [true, 90, 8],
    [false, 270, -12],
  ])('Spiegeln (spiegeln=%s, drehung=%s, begradigen=%s)', (spiegeln, drehung, begradigen) => {
    const r = { ...LEERES_REZEPT, spiegeln, drehung, begradigen }
    const n = spiegleRezept(r)
    const { b } = orientierteGroesse(qb, qh, r.drehung)
    for (const p of proben) {
      const alt = affinAnwenden(fall(r), p)
      const neu = affinAnwenden(fall(n), p)
      nah(neu.x, b - alt.x, 1e-6)
      nah(neu.y, alt.y, 1e-6)
    }
  })

  it('Ecken und Zuschnitt drehen mit, Farben bleiben', () => {
    const r = {
      ...LEERES_REZEPT,
      ecken: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.2 }, { x: 0.8, y: 0.9 }, { x: 0.2, y: 0.8 }],
      zuschnitt: { x: 0.1, y: 0.2, b: 0.5, h: 0.6 },
      licht: { ...KEIN_LICHT, helligkeit: 10, kontrast: -5, saettigung: 20 },
    }
    const n = dreheRezept(r, 'links')
    expect(n.ecken[0]).toEqual({ x: 0.2, y: 1 - 0.9 })
    expect(n.zuschnitt.b).toBeCloseTo(0.6)
    expect(n.licht).toEqual(r.licht)
  })
})

describe('Begradigen nimmt Ecken und Zuschnitt mit (Review 02.12.2026)', () => {
  const [qb, qh] = [400, 250]
  // Welcher Quellpunkt liegt unter einem relativen Punkt der begradigten Stufe?
  const quellpunkt = (r, p) => {
    const { b, h } = orientierteGroesse(qb, qh, r.drehung)
    return affinAnwenden(affinUmkehren(begradigungsAffin(qb, qh, r.drehung, r.spiegeln, r.begradigen, 1)), { x: p.x * b, y: p.y * h })
  }
  const innen = {
    ...dreheRezept(LEERES_REZEPT, 'rechts'),
    ecken: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: 0.32 }, { x: 0.68, y: 0.7 }, { x: 0.31, y: 0.69 }],
  }

  it('jede Ecke bleibt auf demselben Bildinhalt', () => {
    const neu = setzeBegradigen(innen, 9, qb, qh)
    expect(neu.begradigen).toBe(9)
    neu.ecken.forEach((p, i) => {
      const a = quellpunkt(innen, innen.ecken[i])
      const b = quellpunkt(neu, p)
      nah(a.x, b.x, 1e-6)
      nah(a.y, b.y, 1e-6)
    })
  })

  it('der Zuschnitt wandert mit, solange keine Ecken wirken — sonst bleibt er relativ zur entzerrten Stufe', () => {
    const z = { x: 0.4, y: 0.4, b: 0.2, h: 0.2 }
    const ohne = setzeBegradigen({ ...LEERES_REZEPT, zuschnitt: z }, 10, qb, qh)
    expect(ohne.zuschnitt).not.toEqual(z)
    const mitte = quellpunkt(ohne, { x: ohne.zuschnitt.x + ohne.zuschnitt.b / 2, y: ohne.zuschnitt.y + ohne.zuschnitt.h / 2 })
    const alt = quellpunkt(LEERES_REZEPT, { x: 0.5, y: 0.5 })
    nah(mitte.x, alt.x, 1e-6)
    nah(mitte.y, alt.y, 1e-6)
    expect(setzeBegradigen({ ...innen, zuschnitt: z }, 10, qb, qh).zuschnitt).toEqual(z)
  })

  it('nicht wirkende Ecken (volles Viereck) bleiben voll — sonst wirkten sie plötzlich schief', () => {
    const voll = { ...LEERES_REZEPT, ecken: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }
    const neu = setzeBegradigen(voll, 5, qb, qh)
    expect(neu.ecken).toEqual(voll.ecken)
    expect(eckenWirksam(neu.ecken)).toBe(false)
  })

  it('randnahe Ecken bleiben im Bild (geklemmt), der Winkel bleibt in ±45°', () => {
    const rand = { ...LEERES_REZEPT, ecken: [{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.05 }, { x: 0.95, y: 0.95 }, { x: 0.05, y: 0.95 }] }
    const neu = setzeBegradigen(rand, 80, qb, qh)
    expect(neu.begradigen).toBe(45)
    for (const p of neu.ecken) {
      expect(p.x).toBeGreaterThanOrEqual(0)
      expect(p.x).toBeLessThanOrEqual(1)
      expect(p.y).toBeGreaterThanOrEqual(0)
      expect(p.y).toBeLessThanOrEqual(1)
    }
  })
})

describe('Ein Reglerzug Begradigen sammelt keine Fehler an (Review 02.12.2026)', () => {
  const [qb, qh] = [1000, 1500]
  const zug = (start, winkel) => {
    let v = neuerVerlauf(start)
    let t = 1000
    for (const w of winkel) {
      const basis = gruppenBasis(v, 'begradigen', t)
      v = trage(v, setzeBegradigen(basis, w, qb, qh), { gruppe: 'begradigen', zeit: t })
      t += 16
    }
    return v
  }
  const hinUndZurueck = [...Array.from({ length: 100 }, (_, i) => (i + 1) / 10), ...Array.from({ length: 100 }, (_, i) => (99 - i) / 10)]

  it('0° → 10° → 0° in 0,1°-Schritten: randnahe Ecken stehen wieder genau dort', () => {
    const start = { ...LEERES_REZEPT, ecken: [{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.06 }, { x: 0.94, y: 0.95 }, { x: 0.05, y: 0.94 }] }
    const v = zug(start, hinUndZurueck)
    expect(v.jetzt).toEqual(start)
    expect(v.vorher).toHaveLength(0)
  })

  it('0° → 10° → 0°: der Zuschnitt wächst nicht', () => {
    const start = { ...LEERES_REZEPT, zuschnitt: { x: 0.25, y: 0.25, b: 0.5, h: 0.5 } }
    expect(zug(start, hinUndZurueck).jetzt).toEqual(start)
  })

  it('viele kleine Schritte ergeben dasselbe wie ein großer', () => {
    const start = {
      ...LEERES_REZEPT,
      ecken: [{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.06 }, { x: 0.94, y: 0.95 }, { x: 0.05, y: 0.94 }],
    }
    const klein = zug(start, Array.from({ length: 80 }, (_, i) => (i + 1) / 10)).jetzt
    expect(klein).toEqual(setzeBegradigen(start, 8, qb, qh))
  })

  it('ein Zuschnitt im Randstreifen wird nie leer', () => {
    const z = setzeBegradigen({ ...LEERES_REZEPT, zuschnitt: { x: 0.3, y: 0, b: 0.4, h: 0.05 } }, 15, qb, qh).zuschnitt
    expect(z.b).toBeGreaterThan(0.3)
    expect(z.h).toBeGreaterThan(0.04)
    expect(z.y).toBeGreaterThanOrEqual(0)
  })

  it('Doppelklick auf die Spur (zwei Klicks, dann → 0): Ecken wieder am Start, Verlauf leer', () => {
    // Bildet nach, was der Editor tut: Kennungen über `zugBeginn/zugSchritt/zugEnde`.
    const start = { ...LEERES_REZEPT, ecken: [{ x: 0.05, y: 0.05 }, { x: 0.95, y: 0.06 }, { x: 0.94, y: 0.95 }, { x: 0.05, y: 0.94 }] }
    let v = neuerVerlauf(start)
    let z = reglerZug('begradigen')
    const schritt = (w, zeit) => {
      const [neu, e] = zugSchritt(z)
      z = neu
      v = trage(v, setzeBegradigen(gruppenBasis(v, e.gruppe, zeit, e.fenster), w, qb, qh), { ...e, zeit })
    }
    z = zugBeginn(z) // erster Klick: Sprung auf 30°
    schritt(30, 1000)
    z = zugEnde(z)
    expect(v.jetzt.ecken).not.toEqual(start.ecken)
    z = zugBeginn(z) // zweiter Klick: Wert gleich, kein Schritt
    z = zugEnde(z)
    schritt(0, 1300) // dblclick → 0, ohne Zug
    expect(v.jetzt).toEqual(start)
    expect(v.vorher).toHaveLength(0)
  })

  it('zugSchritt: neue Kennung nur beim ersten Schritt eines Zugs, ohne Zug das normale Fenster', () => {
    let z = reglerZug('r')
    expect(zugSchritt(z)[1]).toEqual({ gruppe: 'r' })
    z = zugBeginn(z)
    const [z1, e1] = zugSchritt(z)
    expect(e1).toEqual({ gruppe: 'r-1', fenster: Infinity })
    expect(zugSchritt(z1)[1]).toEqual({ gruppe: 'r-1', fenster: Infinity })
    const nachher = zugEnde(z1)
    expect(zugSchritt(nachher)[1]).toEqual({ gruppe: 'r-1' })
    const leererZug = zugEnde(zugBeginn(nachher))
    expect(zugSchritt(leererZug)[1]).toEqual({ gruppe: 'r-1' })
    expect(zugSchritt(zugBeginn(leererZug))[1]).toEqual({ gruppe: 'r-2', fenster: Infinity })
  })

  it('gruppenBasis: nur innerhalb der laufenden Gruppe der Stand davor', () => {
    let v = neuerVerlauf(0)
    v = trage(v, 1, { zeit: 100 })
    expect(gruppenBasis(v, 'g', 200)).toBe(1)
    v = trage(v, 2, { gruppe: 'g', zeit: 200 })
    expect(gruppenBasis(v, 'g', 300)).toBe(1)
    expect(gruppenBasis(v, 'anders', 300)).toBe(2)
    expect(gruppenBasis(v, 'g', 200 + 5000)).toBe(2)
    expect(gruppenBasis(v, undefined, 300)).toBe(2)
  })
})

describe('Drehen zurücksetzen', () => {
  it('holt Ecken und Zuschnitt auf den ursprünglichen Bildinhalt zurück — auch nach Begradigen', () => {
    // So, wie der Editor es tut: erst Ecken, dann begradigen, drehen, spiegeln.
    // ⚠ Ecken liegen hier bewusst INNEN: Randnahe Ecken, die ein früherer,
    // abgeschlossener Begradigen-Zug an den Rand geklemmt hat, holt auch das
    // Zurücksetzen nicht zurück (dokumentiert an `setzeBegradigen`). Innerhalb
    // EINES Zugs prüft das der Block „Ein Reglerzug …" mit randnahen Ecken.
    const start = {
      ...LEERES_REZEPT,
      ecken: [{ x: 0.3, y: 0.3 }, { x: 0.7, y: 0.32 }, { x: 0.68, y: 0.7 }, { x: 0.31, y: 0.69 }],
      zuschnitt: { x: 0.1, y: 0.2, b: 0.5, h: 0.6 },
    }
    const [qb, qh] = [400, 250]
    const verdreht = dreheRezept(spiegleRezept(dreheRezept(setzeBegradigen(start, 7, qb, qh), 'rechts')), 'rechts')
    const g = geradeRezept(verdreht, qb, qh)
    expect(g.drehung).toBe(0)
    expect(g.spiegeln).toBe(false)
    expect(g.begradigen).toBe(0)
    g.ecken.forEach((p, i) => { nah(p.x, start.ecken[i].x); nah(p.y, start.ecken[i].y) })
    nah(g.zuschnitt.x, 0.1); nah(g.zuschnitt.y, 0.2); nah(g.zuschnitt.b, 0.5); nah(g.zuschnitt.h, 0.6)
  })
})

describe('erzwingeFormat — das Format bleibt nach Dreh- und Eckenänderung (Review 02.12.2026)', () => {
  // BrickHub kennt nur „frei" und „wie Bild" (Schachteln haben keine Normgröße).
  const [qb, qh] = [300, 450]
  const entzerrtPx = (r) => {
    const o = orientierteGroesse(qb, qh, r.drehung)
    return entzerrtGroesse(o.b, o.h, r.ecken)
  }
  const pxVerhaeltnis = (r) => {
    const e = entzerrtPx(r)
    return (r.zuschnitt.b * e.b) / (r.zuschnitt.h * e.h)
  }
  const schraeg = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 0.5 }, { x: 0, y: 0.5 }]

  it('„wie Bild": nach einer Eckenänderung hat der Rahmen wieder das Verhältnis des Ergebnisses, gleiche Mitte, ganz im Bild', () => {
    const start = { ...LEERES_REZEPT, format: 'original', zuschnitt: { x: 0.1, y: 0.1, b: 0.5, h: 0.3 } }
    const mitEcken = { ...start, ecken: schraeg }
    const e = entzerrtPx(mitEcken)
    expect(Math.abs(pxVerhaeltnis(mitEcken) - e.b / e.h)).toBeGreaterThan(0.1)
    const fest = erzwingeFormat(mitEcken, qb, qh)
    nah(pxVerhaeltnis(fest), e.b / e.h, 1e-9)
    const z = fest.zuschnitt
    expect(z.x).toBeGreaterThanOrEqual(0)
    expect(z.y).toBeGreaterThanOrEqual(0)
    expect(z.x + z.b).toBeLessThanOrEqual(1 + 1e-9)
    expect(z.y + z.h).toBeLessThanOrEqual(1 + 1e-9)
    const g = mitEcken.zuschnitt
    nah(z.x + z.b / 2, g.x + g.b / 2, 1e-9)
    nah(z.y + z.h / 2, g.y + g.h / 2, 1e-9)
  })

  it('„wie Bild" dreht mit: nach 90° passt der Rahmen ohne Nachziehen', () => {
    const start = { ...LEERES_REZEPT, format: 'original', zuschnitt: { x: 0.2, y: 0.2, b: 0.4, h: 0.4 } }
    const gedreht = dreheRezept(start, 'rechts')
    expect(erzwingeFormat(gedreht, qb, qh)).toBe(gedreht)
  })

  it('freies Format, kein Rahmen und ein schon passender Rahmen bleiben unberührt', () => {
    const frei = { ...LEERES_REZEPT, zuschnitt: { x: 0.1, y: 0.1, b: 0.3, h: 0.7 } }
    expect(erzwingeFormat(frei, qb, qh)).toBe(frei)
    const ohne = { ...LEERES_REZEPT, format: 'original', zuschnitt: null, ecken: schraeg }
    expect(erzwingeFormat(ohne, qb, qh)).toBe(ohne)
    const passt = { ...LEERES_REZEPT, format: 'original', zuschnitt: { x: 0.1, y: 0.1, b: 0.5, h: 0.5 } }
    expect(erzwingeFormat(passt, qb, qh)).toBe(passt)
  })
})

describe('Rezept – Kleinteile', () => {
  it('Ecken auf den Bildecken wirken nicht', () => {
    expect(eckenWirksam(null)).toBe(false)
    expect(eckenWirksam(VOLLES_VIERECK)).toBe(false)
    expect(eckenWirksam([{ x: 0.01, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }])).toBe(true)
  })

  it('Format: Original folgt dem Bild, frei hat keins, ein unbekanntes (AMB „buch") auch nicht', () => {
    expect(formatVerhaeltnis('buch', 1000, 1000)).toBeNull()
    expect(formatVerhaeltnis('original', 800, 400)).toBe(2)
    expect(formatVerhaeltnis('frei', 800, 400)).toBeNull()
  })

  it('istVeraendert erkennt jede Abweichung, nicht aber das leere Rezept', () => {
    expect(istVeraendert(LEERES_REZEPT)).toBe(false)
    expect(istVeraendert({ ...LEERES_REZEPT, begradigen: 0.5 })).toBe(true)
    expect(istVeraendert({ ...LEERES_REZEPT, ecken: VOLLES_VIERECK })).toBe(false)
    expect(istVeraendert({ ...LEERES_REZEPT, licht: { ...KEIN_LICHT, kontrast: 1 } })).toBe(true)
    expect(istVeraendert({ ...LEERES_REZEPT, licht: { ...KEIN_LICHT, einzeln: { ...KEIN_LICHT.einzeln, blau: { farbton: 0, saettigung: 0, helligkeit: 4 } } } })).toBe(true)
  })
})

describe('#163: Ecken zurücknehmen lässt die Drehung stehen', () => {
  const E1 = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]
  const E2 = [{ x: 0.2, y: 0.1 }, { x: 0.9, y: 0.2 }, { x: 0.8, y: 0.9 }, { x: 0.1, y: 0.8 }]

  it('drehen → Ecken ziehen → Rückgängig: Drehung bleibt, nur der Zug fällt', () => {
    let v = neuerVerlauf (LEERES_REZEPT)
    v = trage(v, dreheRezept(v.jetzt, 'rechts'), { zeit: 0 })
    v = trage(v, { ...v.jetzt, ecken: E1 }, { gruppe: 'zug-1', zeit: 10, fenster: Infinity })
    v = trage(v, { ...v.jetzt, ecken: E2 }, { gruppe: 'zug-1', zeit: 9000, fenster: Infinity })
    const z = zurueck(v)
    expect(z.jetzt.drehung).toBe(90)
    expect(z.jetzt.ecken).toBeNull()
  })

  it('„Ecken zurücksetzen" lässt sich rückgängig machen — die Handarbeit ist nicht verloren', () => {
    let v = neuerVerlauf ({ ...LEERES_REZEPT, drehung: 90, ecken: E2 })
    v = trage(v, { ...v.jetzt, ecken: null }, { zeit: 0 })
    expect(v.jetzt.drehung).toBe(90)
    expect(zurueck(v).jetzt.ecken).toEqual(E2)
  })
})

describe('Verlauf: Rückgängig / Wiederholen', () => {
  it('jeder Schritt ist einzeln rückgängig zu machen und zu wiederholen', () => {
    let v = neuerVerlauf(0)
    v = trage(v, 1, { zeit: 0 })
    v = trage(v, 2, { zeit: 5000 })
    expect(kannZurueck(v)).toBe(true)
    v = zurueck(v)
    expect(v.jetzt).toBe(1)
    v = zurueck(v)
    expect(v.jetzt).toBe(0)
    expect(kannZurueck(v)).toBe(false)
    v = vor(v)
    expect(v.jetzt).toBe(1)
    expect(kannVor(v)).toBe(true)
  })

  it('Reglerziehen derselben Gruppe kurz hintereinander ist EIN Schritt', () => {
    let v = neuerVerlauf(0)
    v = trage(v, 1, { gruppe: 'hell', zeit: 0 })
    v = trage(v, 2, { gruppe: 'hell', zeit: 300 })
    v = trage(v, 3, { gruppe: 'hell', zeit: 700 })
    expect(zurueck(v).jetzt).toBe(0)
  })

  it('nach einer Pause oder anderer Gruppe beginnt ein neuer Schritt', () => {
    let v = neuerVerlauf(0)
    v = trage(v, 1, { gruppe: 'hell', zeit: 0 })
    v = trage(v, 2, { gruppe: 'hell', zeit: 2000 })
    v = trage(v, 3, { gruppe: 'kontrast', zeit: 2100 })
    expect(zurueck(v).jetzt).toBe(2)
    expect(zurueck(zurueck(v)).jetzt).toBe(1)
  })

  it('ein Zug mit unbegrenztem Fenster bleibt ein Schritt, auch mit Pausen', () => {
    let v = neuerVerlauf(0)
    v = trage(v, 1, { gruppe: 'zug-1', zeit: 0, fenster: Infinity })
    v = trage(v, 2, { gruppe: 'zug-1', zeit: 9000, fenster: Infinity })
    expect(zurueck(v).jetzt).toBe(0)
  })

  it('ein neuer Schritt nach Rückgängig verwirft das Wiederholen; Gleiches wird nicht eingetragen', () => {
    let v = neuerVerlauf({ a: 1 })
    v = trage(v, { a: 2 }, { zeit: 0 })
    v = zurueck(v)
    v = trage(v, { a: 3 }, { zeit: 10 })
    expect(kannVor(v)).toBe(false)
    const gleich = trage(v, { a: 3 }, { zeit: 20 })
    expect(gleich).toBe(v)
  })

  it('nach Rückgängig fasst dieselbe Gruppe nicht mit dem zurückgenommenen Schritt zusammen', () => {
    let v = neuerVerlauf(0)
    v = trage(v, 1, { gruppe: 'hell', zeit: 0 })
    v = zurueck(v)
    v = trage(v, 5, { gruppe: 'hell', zeit: 100 })
    expect(zurueck(v).jetzt).toBe(0)
  })

  it('der Verlauf ist begrenzt', () => {
    let v = neuerVerlauf(0)
    for (let i = 1; i <= 150; i++) v = trage(v, i, { zeit: i * 10000 }, 100)
    expect(v.vorher.length).toBe(100)
  })
})
