// Rechenkern des Cover-Editors (Häppchen 1, 02.12.2026): reine Funktionen,
// deshalb hier ohne Leinwand prüfbar. Was die Oberfläche daraus macht, zeigt
// erst die Handprobe.
import { describe, it } from 'node:test'
import { expect, jeFall } from './testHilfe.js'
import {
  abbilden,
  affinAnwenden,
  affinUmkehren,
  begradigungsAffin,
  deckFaktor,
  dreheRechteck,
  dreheViereck,
  eckenGueltig,
  einpassen,
  entzerrePixel,
  homographie,
  lupenPlatz,
  naechsterPunkt,
  pinch,
  rechteckMitVerhaeltnis,
  spiegleRechteck,
  spiegleViereck,
  verschiebeKante,
  zielGroesse,
  zieheZuschnitt,
  zoomeUm,
  zuBild,
  zuSchirm,
  zuschnittGriff,

} from './geometrie.js'

const nah = (a, b, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps)

describe('Homographie', () => {
  const rechteck = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 150 }, { x: 0, y: 150 }]
  const schraeg = [{ x: 30, y: 20 }, { x: 410, y: 5 }, { x: 460, y: 600 }, { x: 10, y: 560 }]

  it('bildet die vier Ecken exakt aufeinander ab', () => {
    const m = homographie(rechteck, schraeg)
    rechteck.forEach((p, i) => {
      const q = abbilden(m, p)
      nah(q.x, schraeg[i].x, 1e-6)
      nah(q.y, schraeg[i].y, 1e-6)
    })
  })

  it('ist eine echte Perspektive: die Rechteckmitte landet im Diagonalenschnitt, nicht im Eckenmittel', () => {
    // Genau hier unterscheidet sich die alte bilineare Rechnung — sie legte die
    // Mitte auf den Durchschnitt der Ecken, und Linien im Bild bogen sich.
    const m = homographie(rechteck, schraeg)
    const mitte = abbilden(m, { x: 50, y: 75 })
    const [a, b, c, d] = schraeg
    // Schnitt der Diagonalen a–c und b–d
    const t =
      ((b.x - a.x) * (d.y - b.y) - (b.y - a.y) * (d.x - b.x)) /
      ((c.x - a.x) * (d.y - b.y) - (c.y - a.y) * (d.x - b.x))
    nah(mitte.x, a.x + t * (c.x - a.x), 1e-6)
    nah(mitte.y, a.y + t * (c.y - a.y), 1e-6)
    const eckenMittel = { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 }
    expect(Math.hypot(mitte.x - eckenMittel.x, mitte.y - eckenMittel.y)).toBeGreaterThan(1)
  })

  it('Zielgröße = die LÄNGERE gegenüberliegender Kanten (wie im alten Editor)', () => {
    expect(zielGroesse(rechteck)).toEqual({ b: 100, h: 150 })
    // Trapez: oben 60, unten 100 breit; links/rechts gleich hoch
    const trapez = [{ x: 20, y: 0 }, { x: 80, y: 0 }, { x: 100, y: 150 }, { x: 0, y: 150 }]
    expect(zielGroesse(trapez).b).toBe(100)
    expect(zielGroesse([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }])).toEqual({ b: 1, h: 1 })
  })
})

describe('eckenGueltig', () => {
  const gut = [{ x: 10, y: 10 }, { x: 200, y: 20 }, { x: 190, y: 300 }, { x: 5, y: 290 }]
  it('ein ordentliches Viereck taugt', () => {
    expect(eckenGueltig(gut)).toBe(true)
  })
  it('alle Ecken auf einem Punkt taugen nicht', () => {
    expect(eckenGueltig([{ x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 }, { x: 5, y: 5 }])).toBe(false)
  })
  it('über Kreuz (Schleife) taugt nicht', () => {
    expect(eckenGueltig([gut[0], gut[1], gut[3], gut[2]])).toBe(false)
  })
  it('gegen den Uhrzeigersinn (gespiegelt) taugt nicht', () => {
    expect(eckenGueltig([gut[0], gut[3], gut[2], gut[1]])).toBe(false)
  })
  it('drei Ecken auf einer Linie taugen nicht', () => {
    expect(eckenGueltig([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }, { x: 0, y: 100 }])).toBe(false)
  })
  it('ein Ergebnis unter 10 px taugt nicht', () => {
    expect(eckenGueltig([{ x: 0, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 100 }, { x: 0, y: 100 }])).toBe(false)
  })
})

describe('entzerrePixel', () => {
  const quelle = (b, h, f) => {
    const data = new Uint8ClampedArray(b * h * 4)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < b; x++) {
        const i = (y * b + x) * 4
        data[i] = f(x, y)
        data[i + 1] = 0
        data[i + 2] = 0
        data[i + 3] = 255
      }
    return { data, width: b, height: h }
  }

  it('Ecken = Bildecken gibt das Bild unverändert zurück', () => {
    const q = quelle(6, 4, (x, y) => x * 40 + y)
    const raus = entzerrePixel(q, [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }], 6, 4)
    expect(Array.from(raus)).toEqual(Array.from(q.data))
  })

  it('ein Ausschnitt-Viereck schneidet genau diesen Bereich aus', () => {
    const q = quelle(8, 8, (x, y) => (x >= 4 && y >= 4 ? 200 : 10))
    const raus = entzerrePixel(q, [{ x: 4, y: 4 }, { x: 8, y: 4 }, { x: 8, y: 8 }, { x: 4, y: 8 }], 4, 4)
    for (let i = 0; i < 16; i++) expect(raus[i * 4]).toBe(200)
    for (let i = 0; i < 16; i++) expect(raus[i * 4 + 3]).toBe(255)
  })
})

describe('Drehen und Spiegeln relativer Ecken und Rechtecke', () => {
  const v = [{ x: 0.1, y: 0.2 }, { x: 0.8, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.2, y: 0.7 }]

  it('rechts drehen: die bisherige untere linke Ecke wird oben links', () => {
    const r = dreheViereck(v, 'rechts')
    expect(r[0]).toEqual({ x: 1 - 0.7, y: 0.2 })
    expect(r[1]).toEqual({ x: 1 - 0.2, y: 0.1 })
  })

  it('viermal rechts und rechts+links ergeben wieder das Ausgangsviereck', () => {
    let r = v
    for (let i = 0; i < 4; i++) r = dreheViereck(r, 'rechts')
    r.forEach((p, i) => { nah(p.x, v[i].x); nah(p.y, v[i].y) })
    const hz = dreheViereck(dreheViereck(v, 'rechts'), 'links')
    hz.forEach((p, i) => { nah(p.x, v[i].x); nah(p.y, v[i].y) })
  })

  it('Spiegeln tauscht links und rechts, zweimal ist neutral', () => {
    const s = spiegleViereck(v)
    expect(s[0]).toEqual({ x: 1 - 0.8, y: 0.1 })
    const ss = spiegleViereck(s)
    ss.forEach((p, i) => { nah(p.x, v[i].x); nah(p.y, v[i].y) })
  })

  it('Rechtecke drehen mit und tauschen Breite und Höhe', () => {
    const r = { x: 0.1, y: 0.2, b: 0.3, h: 0.5 }
    const d = dreheRechteck(r, 'rechts')
    nah(d.x, 1 - 0.7); nah(d.y, 0.1); nah(d.b, 0.5); nah(d.h, 0.3)
    const zurueck = dreheRechteck(d, 'links')
    nah(zurueck.x, r.x); nah(zurueck.y, r.y); nah(zurueck.b, r.b); nah(zurueck.h, r.h)
    const s = spiegleRechteck(r)
    nah(s.x, 0.6); nah(s.b, 0.3)
  })
})

describe('Orientierung und Begradigen als eine Abbildung', () => {
  it('90° rechts: die linke obere Quellecke landet oben rechts', () => {
    const m = begradigungsAffin(200, 100, 90, false, 0, 1)
    const p = affinAnwenden(m, { x: 0, y: 0 })
    nah(p.x, 100); nah(p.y, 0)
  })

  it('Spiegeln: die linke obere Quellecke landet oben rechts', () => {
    const m = begradigungsAffin(200, 100, 0, true, 0, 1)
    const p = affinAnwenden(m, { x: 0, y: 0 })
    nah(p.x, 200); nah(p.y, 0)
  })

  it('Vorschau-Faktor skaliert die Ausgabe mit', () => {
    const m = begradigungsAffin(200, 100, 0, false, 0, 0.5)
    const p = affinAnwenden(m, { x: 200, y: 100 })
    nah(p.x, 100); nah(p.y, 50)
  })

  jeFall([3, -7.5, 20, 45])('Begradigen um %s° lässt keine leeren Ecken', grad => {
    const [qb, qh] = [300, 200]
    const m = begradigungsAffin(qb, qh, 0, false, grad, 1)
    const zurueck = affinUmkehren(m)
    for (const e of [{ x: 0, y: 0 }, { x: qb, y: 0 }, { x: qb, y: qh }, { x: 0, y: qh }]) {
      const q = affinAnwenden(zurueck, e)
      expect(q.x).toBeGreaterThanOrEqual(-1e-6)
      expect(q.y).toBeGreaterThanOrEqual(-1e-6)
      expect(q.x).toBeLessThanOrEqual(qb + 1e-6)
      expect(q.y).toBeLessThanOrEqual(qh + 1e-6)
    }
  })

  it('der Deckfaktor ist 1 ohne Drehung und gleich für Hoch- und Querformat', () => {
    expect(deckFaktor(300, 200, 0)).toBe(1)
    nah(deckFaktor(300, 200, 12), deckFaktor(200, 300, 12))
  })
})

describe('Ansicht: Einpassen, Zoom zum Punkt, Zwei-Finger', () => {
  it('Einpassen zentriert und lässt den Rand frei', () => {
    const a = einpassen(1000, 500, 800, 600, 20)
    nah(a.zoom, 0.76)
    nah(a.x, 20)
    nah(a.y, (600 - 500 * 0.76) / 2)
  })

  it('Zeiger→Bild und Bild→Zeiger sind Umkehrungen', () => {
    const a = { zoom: 2.5, x: -40, y: 13 }
    const p = zuBild(a, 123, 456)
    const s = zuSchirm(a, p)
    nah(s.x, 123); nah(s.y, 456)
  })

  it('Zoom hält den Bildpunkt unter dem Zeiger fest', () => {
    const a = { zoom: 1, x: 10, y: 20 }
    const vorher = zuBild(a, 300, 200)
    const b = zoomeUm(a, 2, 300, 200, 0.05, 16)
    const nachher = zuBild(b, 300, 200)
    nah(b.zoom, 2); nah(nachher.x, vorher.x); nah(nachher.y, vorher.y)
  })

  it('Zoom bleibt in seinen Grenzen', () => {
    expect(zoomeUm({ zoom: 10, x: 0, y: 0 }, 4, 0, 0, 0.05, 16).zoom).toBe(16)
    expect(zoomeUm({ zoom: 0.1, x: 0, y: 0 }, 0.1, 0, 0, 0.05, 16).zoom).toBe(0.05)
  })

  it('Zwei Finger: Abstand bestimmt den Zoom, der Bildpunkt unter der Mitte wandert mit', () => {
    const start = { zoom: 1, x: 0, y: 0 }
    const a = pinch(start, { x: 100, y: 100 }, { x: 200, y: 100 }, { x: 120, y: 150 }, { x: 320, y: 150 }, 0.05, 16)
    nah(a.zoom, 2)
    const unterMitte = zuBild(a, 220, 150)
    nah(unterMitte.x, 150); nah(unterMitte.y, 100)
  })
})

describe('Treffer, Lupe, Kantenmitten', () => {
  it('der nächste Punkt im Radius gewinnt, sonst keiner', () => {
    const pkt = [{ x: 0, y: 0 }, { x: 30, y: 0 }]
    expect(naechsterPunkt(pkt, { x: 20, y: 2 }, 22)).toBe(1)
    expect(naechsterPunkt(pkt, { x: 100, y: 100 }, 22)).toBeNull()
  })

  it('die Lupe sitzt in der Ecke gegenüber dem Punkt', () => {
    expect(lupenPlatz({ x: 10, y: 10 }, 800, 600, 120, 12)).toEqual({ x: 800 - 132, y: 600 - 132 })
    expect(lupenPlatz({ x: 790, y: 590 }, 800, 600, 120, 12)).toEqual({ x: 12, y: 12 })
  })

  it('eine Kantenmitte verschiebt beide Ecken der Kante und hält sie im Bild', () => {
    const v = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]
    const r = verschiebeKante(v, 0, 0, -0.3)
    expect(r[0]).toEqual({ x: 0.1, y: 0 })
    expect(r[1]).toEqual({ x: 0.9, y: 0 })
    expect(r[2]).toEqual(v[2])
  })
})

describe('Zuschnitt', () => {
  const start = { x: 100, y: 100, b: 200, h: 300 }

  it('Griff-Erkennung: Ecke vor Kante vor Innenfläche', () => {
    expect(zuschnittGriff(start, { x: 101, y: 99 }, 15)).toBe('ol')
    expect(zuschnittGriff(start, { x: 200, y: 402 }, 15)).toBe('u')
    expect(zuschnittGriff(start, { x: 200, y: 250 }, 15)).toBe('innen')
    expect(zuschnittGriff(start, { x: 10, y: 10 }, 15)).toBeNull()
  })

  it('Verschieben bleibt im Bild', () => {
    expect(zieheZuschnitt(start, 'innen', 900, -500, 1000, 800, null, 20)).toEqual({ x: 800, y: 0, b: 200, h: 300 })
  })

  it('freie Ecke ändert nur ihre zwei Seiten, nie unter das Minimum', () => {
    expect(zieheZuschnitt(start, 'ur', 50, 20, 1000, 800, null, 20)).toEqual({ x: 100, y: 100, b: 250, h: 320 })
    expect(zieheZuschnitt(start, 'ol', 500, 0, 1000, 800, null, 20)).toEqual({ x: 280, y: 100, b: 20, h: 300 })
  })

  it('mit Seitenverhältnis bleibt das Verhältnis und die Gegenecke fest', () => {
    const r = zieheZuschnitt(start, 'ur', 100, 0, 1000, 800, 2 / 3, 20)
    nah(r.b / r.h, 2 / 3)
    expect(r.x).toBe(100)
    expect(r.y).toBe(100)
  })

  it('mit Seitenverhältnis stößt die Ecke an den Bildrand, ohne das Verhältnis zu brechen', () => {
    const r = zieheZuschnitt(start, 'ur', 5000, 5000, 1000, 800, 2 / 3, 20)
    nah(r.b / r.h, 2 / 3)
    expect(r.y + r.h).toBeLessThanOrEqual(800 + 1e-6)
    expect(r.x + r.b).toBeLessThanOrEqual(1000 + 1e-6)
  })

  it('größtes mittiges Rechteck mit Verhältnis', () => {
    expect(rechteckMitVerhaeltnis(1000, 600, 2 / 3)).toEqual({ x: 300, y: 0, b: 400, h: 600 })
    expect(rechteckMitVerhaeltnis(1000, 600, null)).toEqual({ x: 0, y: 0, b: 1000, h: 600 })
  })
})
