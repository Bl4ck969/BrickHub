// AMB-34 (eine Ansicht): Ecken werden im ENTZERRTEN Ergebnis gezogen und über
// die Homographie zurück ins begradigte Bild gerechnet (`eckenAusErgebnis`).
import { describe, it } from 'node:test'
import { expect } from './testHilfe.js'
import { abbilden, bildEcken, eckenAusErgebnis, homographie, VOLLES_VIERECK } from './geometrie.js'

const nah = (a, b) => {
  expect(a.x).toBeCloseTo(b.x, 6)
  expect(a.y).toBeCloseTo(b.y, 6)
}

describe('eckenAusErgebnis', () => {
  it('ohne Zug bleiben die Ecken genau, wie sie waren', () => {
    const ecken = [
      { x: 0.1, y: 0.05 },
      { x: 0.85, y: 0.12 },
      { x: 0.9, y: 0.95 },
      { x: 0.05, y: 0.88 },
    ]
    const neu = eckenAusErgebnis(ecken, 400, 600, bildEcken(400, 600))
    neu.forEach((p, i) => nah(p, ecken[i]))
  })

  it('ohne Ecken (volles Bild) ist das Ergebnis das begradigte Bild selbst: Ziel/Größe = relative Lage', () => {
    const ziel = bildEcken(200, 300)
    ziel[0] = { x: 50, y: 30 }
    const neu = eckenAusErgebnis(VOLLES_VIERECK, 200, 300, ziel)
    nah(neu[0], { x: 0.25, y: 0.1 })
    // die anderen drei bleiben in den Bildecken
    nah(neu[1], { x: 1, y: 0 })
    nah(neu[2], { x: 1, y: 1 })
    nah(neu[3], { x: 0, y: 1 })
  })

  it('eine gezogene Ecke landet dort im Original, wo der gezeigte Bildpunkt herkommt', () => {
    const ecken = [
      { x: 0.2, y: 0.1 },
      { x: 0.8, y: 0.15 },
      { x: 0.85, y: 0.9 },
      { x: 0.1, y: 0.85 },
    ]
    const b = 300
    const h = 450
    const ziel = bildEcken(b, h)
    ziel[2] = { x: 240, y: 380 }
    const neu = eckenAusErgebnis(ecken, b, h, ziel)
    // Vergleich: dieselbe Abbildung, die das Entzerren benutzt (Ergebnis → Original)
    const m = homographie(bildEcken(b, h), ecken)
    nah(neu[2], abbilden(m, { x: 240, y: 380 }))
    nah(neu[0], ecken[0])
  })

  it('über das Bild hinaus gezogen wird an den Rand des Originals geklemmt', () => {
    const ziel = bildEcken(100, 100)
    ziel[0] = { x: -500, y: -500 }
    const neu = eckenAusErgebnis(VOLLES_VIERECK, 100, 100, ziel)
    expect(neu[0]).toEqual({ x: 0, y: 0 })
  })

  it('hinter der Fluchtlinie gezogen: null statt Ecken auf der Gegenseite (Review AMB-34)', () => {
    // Stark entzerrt: oben schmal, unten breit. Unterhalb des Ergebnisses
    // liegt die Fluchtlinie — ein Ziel dahinter spränge im Original nach oben.
    const trapez = [
      { x: 0.4, y: 0 },
      { x: 0.6, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ]
    const ziel = bildEcken(100, 100)
    ziel[2] = { x: 100, y: 400 }
    expect(eckenAusErgebnis(trapez, 100, 100, ziel)).toBeNull()
    // Gegenprobe: knapp unter dem Bild geht es noch
    ziel[2] = { x: 100, y: 110 }
    expect(eckenAusErgebnis(trapez, 100, 100, ziel)).not.toBeNull()
  })

  it('entartete Ausgangsecken (alle auf einem Punkt): null statt NaN-Ecken', () => {
    const punkt = [
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
      { x: 0.5, y: 0.5 },
    ]
    const ziel = bildEcken(1, 1)
    ziel[0] = { x: 0.2, y: 0.3 }
    const neu = eckenAusErgebnis(punkt, 1, 1, ziel)
    if (neu) for (const p of neu) expect(Number.isFinite(p.x) && Number.isFinite(p.y)).toBe(true)
  })

  it('die Klemme schließt 0 und 1 ein: Ecken genau auf der Bildkante bleiben möglich (randlose Cover)', () => {
    const ziel = bildEcken(100, 100)
    ziel[2] = { x: 900, y: 900 }
    ziel[1] = { x: 100, y: 0 }
    const neu = eckenAusErgebnis(VOLLES_VIERECK, 100, 100, ziel)
    expect(neu[2]).toEqual({ x: 1, y: 1 })
    expect(neu[1].x).toBeCloseTo(1, 9)
    expect(neu[1].y).toBeCloseTo(0, 9)
  })
})
