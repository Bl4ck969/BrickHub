// Leinwand-Stufen des Cover-Editors. Jede Stufe rechnet aus der vorigen, die
// erste aus dem ORIGINAL — Vorschau (verkleinert) und Export (volle Größe)
// laufen durch dieselben Funktionen, nur mit anderem `skal`.
//
// Node hat keine Leinwand; geprüft sind die Formeln in `geometrie.js`,
// das Bild selbst zeigt die Handprobe.

import { begradigungsAffin, entzerrePixel, orientierteGroesse, zielGroesse } from './geometrie.js'
import { farbeAnwenden, lichtWirksam } from './farbe.js'
import { eckenWirksam, zuschnittWirksam } from './rezept.js'

/** Vorschau-Kante: groß genug für 2× Zoom am Bildschirm, klein genug für flüssiges Ziehen. */
export const VORSCHAU_KANTE = 1600

export function vorschauFaktor(qb, qh, kante = VORSCHAU_KANTE) {
  return Math.min(1, kante / Math.max(qb, qh))
}

function leinwand(b, h) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(b))
  c.height = Math.max(1, Math.round(h))
  return c
}

/** Stufe 1: Orientierung + Begradigen. Größe = orientierte Größe × skal. */
export function stufeBegradigt(
  q,
  qb,
  qh,
  r,
  skal,
) {
  const { b, h } = orientierteGroesse(qb, qh, r.drehung)
  const c = leinwand(b * skal, h * skal)
  const ctx = c.getContext('2d')
  ctx.imageSmoothingQuality = 'high'
  ctx.setTransform(...begradigungsAffin(qb, qh, r.drehung, r.spiegeln, r.begradigen, c.width / b))
  ctx.drawImage(q, 0, 0, qb, qh)
  return c
}

/** Stufe 2: Perspektive. Ohne wirksame Ecken die Eingabe selbst. */
export function stufeEntzerrt(begradigt, ecken) {
  if (!eckenWirksam(ecken)) return begradigt
  const bb = begradigt.width
  const bh = begradigt.height
  const px = ecken.map(p => ({ x: p.x * bb, y: p.y * bh }))
  const { b, h } = zielGroesse(px)
  const quelle = begradigt.getContext('2d').getImageData(0, 0, bb, bh)
  const daten = entzerrePixel(quelle, px, b, h)
  const c = leinwand(b, h)
  c.getContext('2d').putImageData(new ImageData(daten, b, h), 0, 0)
  return c
}

/** Stufe 3: Zuschnitt. Ohne wirksamen Zuschnitt die Eingabe selbst. */
export function stufeZugeschnitten(entzerrt, zuschnitt) {
  if (!zuschnittWirksam(zuschnitt)) return entzerrt
  const sx = zuschnitt.x * entzerrt.width
  const sy = zuschnitt.y * entzerrt.height
  const sb = Math.max(1, zuschnitt.b * entzerrt.width)
  const sh = Math.max(1, zuschnitt.h * entzerrt.height)
  const c = leinwand(sb, sh)
  c.getContext('2d').drawImage(entzerrt, sx, sy, sb, sh, 0, 0, c.width, c.height)
  return c
}

/**
 * Stufe 4: Licht & Farbe — Pixel für Pixel durch `farbeAnwenden`, in der
 * Vorschau wie im Export. Ohne wirksame Regler die Eingabe selbst.
 * `ziel`: vorhandene Leinwand, die überschrieben wird (Vorschau); sonst eine neue.
 */
export function stufeFarbe(c, licht, ziel) {
  if (!lichtWirksam(licht)) return c
  const daten = c.getContext('2d').getImageData(0, 0, c.width, c.height)
  farbeAnwenden(daten.data, licht)
  const n = ziel ?? leinwand(c.width, c.height)
  if (n.width !== c.width) n.width = c.width
  if (n.height !== c.height) n.height = c.height
  n.getContext('2d').putImageData(daten, 0, 0)
  return n
}

/** Das ganze Rezept in voller Auflösung, als JPEG-Datei wie bisher (Qualität 0,92). */
export function exportiere(q, qb, qh, r, name) {
  const fertig = stufeFarbe(stufeZugeschnitten(stufeEntzerrt(stufeBegradigt(q, qb, qh, r, 1), r.ecken), r.zuschnitt), r.licht)
  return new Promise((ok, fehler) => {
    fertig.toBlob(
      blob => (blob ? ok(new File([blob], name, { type: 'image/jpeg' })) : fehler(new Error('Bild konnte nicht erzeugt werden'))),
      'image/jpeg',
      0.92,
    )
  })
}
