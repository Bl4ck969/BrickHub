// Entwürfe im Cover-Editor (04.12.2026). Lauf (aus frontend/): node --test src/lib/coverEditor/
import { describe, it } from 'node:test'
import { expect } from './testHilfe.js'
import { eckenAusEntwurf, eckenEntwurfOderNull, rezeptMitEntwuerfen, zuschnittEntwurfOderNull } from './entwurf.js'
import { VOLLES_VIERECK } from './geometrie.js'
import { LEERES_REZEPT } from './rezept.js'

const B = 800
const H = 600

describe('eckenEntwurfOderNull', () => {
  it('ein Viereck auf den Bildecken ist kein Entwurf (auch mit Rundungsrest)', () => {
    const v = [{ x: 0.2, y: 0 }, { x: 800, y: 0.3 }, { x: 799.8, y: 600 }, { x: 0, y: 600 }]
    expect(eckenEntwurfOderNull(v, B, H)).toBeNull()
  })
  it('eine um einen Pixel versetzte Ecke ist ein Entwurf', () => {
    const v = [{ x: 1, y: 0 }, { x: 800, y: 0 }, { x: 800, y: 600 }, { x: 0, y: 600 }]
    expect(eckenEntwurfOderNull(v, B, H)).toBe(v)
  })
  it('null bleibt null', () => {
    expect(eckenEntwurfOderNull(null, B, H)).toBeNull()
  })
})

describe('zuschnittEntwurfOderNull', () => {
  it('gleich dem Zuschnitt des Rezepts → kein Entwurf', () => {
    const z = { x: 0.1, y: 0.1, b: 0.5, h: 0.5 }
    expect(zuschnittEntwurfOderNull({ ...z }, z)).toBeNull()
  })
  it('ohne Zuschnitt im Rezept zählt das ganze Bild als Ausgang', () => {
    expect(zuschnittEntwurfOderNull({ x: 0, y: 0, b: 1, h: 1 }, null)).toBeNull()
    const z = { x: 0.1, y: 0, b: 0.9, h: 1 }
    expect(zuschnittEntwurfOderNull(z, null)).toBe(z)
  })
})

describe('eckenAusEntwurf', () => {
  it('ohne bisherige Entzerrung entsprechen die Ecken dem Viereck relativ zum Bild', () => {
    const v = [{ x: 80, y: 60 }, { x: 720, y: 60 }, { x: 720, y: 540 }, { x: 80, y: 540 }]
    const e = eckenAusEntwurf(VOLLES_VIERECK, B, H, v, B, H)
    expect(e[0].x).toBeCloseTo(0.1, 6)
    expect(e[0].y).toBeCloseTo(0.1, 6)
    expect(e[2].x).toBeCloseTo(0.9, 6)
    expect(e[2].y).toBeCloseTo(0.9, 6)
  })
  it('über Kreuz gezogen → null (wird nicht übernommen)', () => {
    const v = [{ x: 720, y: 60 }, { x: 80, y: 60 }, { x: 720, y: 540 }, { x: 80, y: 540 }]
    expect(eckenAusEntwurf(VOLLES_VIERECK, B, H, v, B, H)).toBeNull()
  })
})

describe('rezeptMitEntwuerfen', () => {
  const z = { x: 0.1, y: 0.1, b: 0.5, h: 0.5 }
  const e = [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }]
  it('ohne Entwurf bleibt das Rezept dasselbe Objekt', () => {
    expect(rezeptMitEntwuerfen(LEERES_REZEPT, null, null)).toBe(LEERES_REZEPT)
  })
  it('Zuschnitt-Entwurf wird eingesetzt', () => {
    expect(rezeptMitEntwuerfen(LEERES_REZEPT, null, z).zuschnitt).toEqual(z)
  })
  it('neue Ecken gewinnen; ein gleichzeitiger Zuschnitt-Entwurf passt dann nicht mehr und fällt weg', () => {
    const r = rezeptMitEntwuerfen(LEERES_REZEPT, e, z)
    expect(r.ecken).toEqual(e)
    expect(r.zuschnitt).toBe(LEERES_REZEPT.zuschnitt)
  })
})
