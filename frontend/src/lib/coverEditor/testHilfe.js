// Kleines `expect` für `node --test` — BrickHub hat kein Testframework im
// Frontend (siehe `src/lib/fehler.test.js`). Die Tests des Cover-Editors sind
// aus AllMyBooks (vitest) übernommen; mit diesem Helfer bleiben ihre Aussagen
// wörtlich gleich. Nur, was die Tests brauchen.
import assert from 'node:assert/strict'
import { it } from 'node:test'

function pruefer(wert, nicht = false) {
  const soll = (ok, text) => {
    if (ok === nicht) assert.fail(`${nicht ? 'nicht ' : ''}${text} — Wert: ${JSON.stringify(wert)}`)
  }
  const tiefGleich = soll2 => {
    try {
      assert.deepStrictEqual(wert, soll2)
      return true
    } catch {
      return false
    }
  }
  const m = {
    toBe: s => soll(Object.is(wert, s), `gleich ${JSON.stringify(s)}`),
    toEqual: s => soll(tiefGleich(s), `tief gleich ${JSON.stringify(s)}`),
    toBeNull: () => soll(wert === null, 'null'),
    toBeCloseTo: (s, stellen = 2) => soll(Math.abs(wert - s) < 10 ** -stellen / 2, `nahe ${s} (${stellen} Stellen)`),
    toBeGreaterThan: s => soll(wert > s, `> ${s}`),
    toBeGreaterThanOrEqual: s => soll(wert >= s, `>= ${s}`),
    toBeLessThan: s => soll(wert < s, `< ${s}`),
    toBeLessThanOrEqual: s => soll(wert <= s, `<= ${s}`),
    toContain: s => soll(wert.includes(s), `enthält ${JSON.stringify(s)}`),
    toHaveLength: s => soll(wert.length === s, `Länge ${s}`),
    toMatch: s => soll(typeof s === 'string' ? wert.includes(s) : s.test(wert), `passt auf ${s}`),
  }
  return m
}

/** Ersatz für vitests `it.each(fälle)(name, fn)`; `%s` im Namen wird der Reihe nach ersetzt. */
export const jeFall = faelle => (name, fn) => {
  for (const fall of faelle) {
    const args = Array.isArray(fall) ? fall : [fall]
    let i = 0
    it(name.replace(/%s/g, () => String(args[i++])), () => fn(...args))
  }
}

export function expect(wert) {
  return Object.assign(pruefer(wert), { not: pruefer(wert, true) })
}
