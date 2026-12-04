// Original + Rezept speichern und wieder einlesen (BrickHub, Häppchen 5).
// Lauf (aus frontend/): node --test src/lib/coverEditor/
//
// Was aus der Datenbank kommt, ist fremd: ein Rezept des neuen Editors, ein
// Zustand des alten Editors (`{corners: [[x, y] px], rotation}`) oder Unsinn.
// Der alte Editor entzerrte zuerst und drehte danach das Ergebnis; der neue
// dreht zuerst und legt die Ecken ins gedrehte Bild — `dreheRezept` dreht die
// Ecken mit, das Ergebnis ist dasselbe.
import { describe, it } from 'node:test'
import { expect } from './testHilfe.js'
import { eckenAusErkennung, rezeptAusSpeicher, speicherFormular, zustandZuRezept } from './bearbeitung.js'
import { dreheRezept, LEERES_REZEPT } from './rezept.js'
import { KEIN_LICHT } from './farbe.js'

const nah = (a, b, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps)
const gleicheEcken = (a, b) => a.forEach((p, i) => { nah(p.x, b[i].x); nah(p.y, b[i].y) })

describe('rezeptAusSpeicher — fremde Daten vorsichtig lesen', () => {
  const gut = {
    drehung: 90,
    spiegeln: true,
    begradigen: -3.5,
    ecken: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }],
    zuschnitt: { x: 0, y: 0.1, b: 1, h: 0.8 },
    format: 'original',
    licht: { ...KEIN_LICHT, helligkeit: 12 },
  }

  it('ein vollständiges Rezept kommt unverändert zurück', () => {
    expect(rezeptAusSpeicher(gut)).toEqual(gut)
  })

  it('fehlende Regler bekommen ihre Grundstellung, Geometrie bleibt', () => {
    const r = rezeptAusSpeicher({ drehung: 0, ecken: null, zuschnitt: null })
    expect(r).toEqual(LEERES_REZEPT)
  })

  it('unlesbare Geometrie ergibt kein Rezept statt eines falschen Bildes', () => {
    expect(rezeptAusSpeicher({ ...gut, drehung: 45 })).toBeNull()
    expect(rezeptAusSpeicher({ ...gut, ecken: [{ x: 0, y: 0 }] })).toBeNull()
    expect(rezeptAusSpeicher({ ...gut, zuschnitt: { x: 'a' } })).toBeNull()
    expect(rezeptAusSpeicher(null)).toBeNull()
    expect(rezeptAusSpeicher([1, 2])).toBeNull()
  })

  it('ein unbekanntes Format (z. B. AMB „buch") wird frei', () => {
    expect(rezeptAusSpeicher({ ...gut, format: 'buch' }).format).toBe('frei')
  })
})

describe('zustandZuRezept — neuer und alter Zustand aus der Spalte `*_corners`', () => {
  const [b, h] = [1000, 800]
  const pxEcken = [[100, 80], [900, 40], [950, 760], [50, 720]]
  const relEcken = pxEcken.map(([x, y]) => ({ x: x / b, y: y / h }))

  it('leer oder kaputt ergibt null', () => {
    expect(zustandZuRezept(null, b, h)).toBeNull()
    expect(zustandZuRezept('', b, h)).toBeNull()
    expect(zustandZuRezept('{kein json', b, h)).toBeNull()
    expect(zustandZuRezept('42', b, h)).toBeNull()
  })

  it('ein Rezept des neuen Editors wird gelesen wie `rezeptAusSpeicher`', () => {
    const r = { ...LEERES_REZEPT, drehung: 180, ecken: relEcken }
    expect(zustandZuRezept(JSON.stringify(r), b, h)).toEqual(r)
  })

  it('alter Zustand ohne Drehung: Ecken werden relativ', () => {
    const r = zustandZuRezept(JSON.stringify({ corners: pxEcken, rotation: 0 }), b, h)
    expect(r.drehung).toBe(0)
    gleicheEcken(r.ecken, relEcken)
  })

  it('alter Zustand −90°: wie „90° nach links drehen" mit den Ecken', () => {
    const r = zustandZuRezept(JSON.stringify({ corners: pxEcken, rotation: -90 }), b, h)
    const soll = dreheRezept({ ...LEERES_REZEPT, ecken: relEcken }, 'links')
    expect(r.drehung).toBe(soll.drehung)
    gleicheEcken(r.ecken, soll.ecken)
  })

  it('alter Zustand 180° und 90°', () => {
    const r180 = zustandZuRezept(JSON.stringify({ corners: pxEcken, rotation: 180 }), b, h)
    const s180 = dreheRezept(dreheRezept({ ...LEERES_REZEPT, ecken: relEcken }, 'rechts'), 'rechts')
    expect(r180.drehung).toBe(180)
    gleicheEcken(r180.ecken, s180.ecken)
    expect(zustandZuRezept(JSON.stringify({ corners: pxEcken, rotation: 90 }), b, h).drehung).toBe(90)
  })

  it('freie alte Winkel werden auf 90° gerundet (−89° → −90°)', () => {
    const r = zustandZuRezept(JSON.stringify({ corners: pxEcken, rotation: -89 }), b, h)
    expect(r.drehung).toBe(270)
    expect(r.begradigen).toBe(0)
  })

  it('ohne oder mit kaputten Ecken bleibt die Drehung, Ecken entfallen', () => {
    expect(zustandZuRezept(JSON.stringify({ corners: null, rotation: 90 }), b, h)).toEqual({ ...LEERES_REZEPT, drehung: 90 })
    expect(zustandZuRezept(JSON.stringify({ corners: [[1, 2]], rotation: 0 }), b, h)).toEqual(LEERES_REZEPT)
  })

  it('Ecken außerhalb des Bildes werden an den Rand geklemmt', () => {
    const r = zustandZuRezept(JSON.stringify({ corners: [[-20, -5], [1100, 0], [1000, 900], [0, 800]], rotation: 0 }), b, h)
    expect(r.ecken[0]).toEqual({ x: 0, y: 0 })
    expect(r.ecken[1]).toEqual({ x: 1, y: 0 })
    expect(r.ecken[2]).toEqual({ x: 1, y: 1 })
  })
})

describe('eckenAusErkennung — Antwort der automatischen Erkennung', () => {
  it('vier relative Punkte werden ein Viereck', () => {
    const e = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]
    expect(eckenAusErkennung(e)).toEqual(e)
  })

  it('nichts gefunden, falsche Anzahl oder über Kreuz ergibt null', () => {
    expect(eckenAusErkennung(null)).toBeNull()
    expect(eckenAusErkennung([{ x: 0, y: 0 }])).toBeNull()
    expect(eckenAusErkennung([{ x: 0.9, y: 0.1 }, { x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }])).toBeNull()
  })
})

describe('speicherFormular — Felder wie der Server sie erwartet', () => {
  const bild = new File(['b'], 'cover.jpg', { type: 'image/jpeg' })
  const quelle = new File(['q'], 'cover_original.jpg', { type: 'image/jpeg' })
  const rezept = { ...LEERES_REZEPT, drehung: 90 }

  it('neues Foto: Bild, Original und Rezept', () => {
    const f = speicherFormular(bild, quelle, rezept)
    expect(f.get('bild').name).toBe('cover.jpg')
    expect(f.get('quelle').name).toBe('cover_original.jpg')
    expect(JSON.parse(f.get('rezept'))).toEqual(rezept)
  })

  it('erneut bearbeiten: kein Original — der Server behält seins', () => {
    const f = speicherFormular(bild, null, rezept)
    expect(f.has('quelle')).toBe(false)
    expect(f.has('rezept')).toBe(true)
  })
})
