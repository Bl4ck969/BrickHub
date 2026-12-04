// Das Rezept: alles, was der Nutzer am Cover einstellt, als reine Daten.
// Das Bild wird bei jeder Änderung aus dem ORIGINAL neu berechnet — es gibt
// kein „Anwenden" mehr, das Zwischenstände überschreibt (Fehlerquelle #163).
//
// Reihenfolge beim Rechnen (fest):
// Orientierung (90°-Schritte, Spiegeln) → Begradigen → Ecken (Perspektive)
// → Zuschnitt → Licht/Farbe.
// `ecken` sind relativ zur begradigten Stufe, `zuschnitt` relativ zur
// entzerrten Stufe.
//
// Übernommen aus AllMyBooks v1.29.0 (`frontend/src/lib/coverEditor/rezept.ts`),
// in BrickHub ohne Typen und ohne „Buch 2:3" — Schachteln haben keine Normgröße.
//
// @typedef {'frei' | 'original'} Format
// @typedef {{ drehung: 0|90|180|270, spiegeln: boolean, begradigen: number,
//   ecken: Viereck|null, zuschnitt: Rechteck|null, format: Format, licht: Licht }} Rezept

import {
  affinAnwenden,
  affinUmkehren,
  begradigungsAffin,
  deckFaktor,
  dreheRechteck,
  dreheViereck,
  spiegleRechteck,
  spiegleViereck,
  VOLLES_VIERECK,
  orientierteGroesse,
  zielGroesse,
} from './geometrie.js'
import { KEIN_LICHT, lichtWirksam } from './farbe.js'

export { KEIN_LICHT, lichtWirksam }

export const LEERES_REZEPT = {
  drehung: 0,
  spiegeln: false,
  begradigen: 0,
  ecken: null,
  zuschnitt: null,
  format: 'frei',
  licht: KEIN_LICHT,
}

export const BEGRADIGEN_MAX = 45

const plus90 = (d, schritt) => (((d + schritt) % 360) + 360) % 360

/** Dreht das SICHTBARE Bild um 90°; Ecken und Zuschnitt drehen mit. */
export function dreheRezept(r, richtung) {
  // Gespiegelt läuft die gespeicherte Drehung andersherum (F·R(+90) = R(−90)·F).
  const schritt = (richtung === 'rechts') !== r.spiegeln ? 90 : -90
  return {
    ...r,
    drehung: plus90(r.drehung, schritt),
    ecken: r.ecken && dreheViereck(r.ecken, richtung),
    zuschnitt: r.zuschnitt && dreheRechteck(r.zuschnitt, richtung),
  }
}

/** Spiegelt das SICHTBARE Bild waagerecht; der Begradigungswinkel kehrt sich um. */
export function spiegleRezept(r) {
  return {
    ...r,
    spiegeln: !r.spiegeln,
    begradigen: r.begradigen === 0 ? 0 : -r.begradigen,
    ecken: r.ecken && spiegleViereck(r.ecken),
    zuschnitt: r.zuschnitt && spiegleRechteck(r.zuschnitt),
  }
}

export function eckenWirksam(e) {
  if (!e) return false
  return e.some((p, i) => Math.abs(p.x - VOLLES_VIERECK[i].x) > 1e-4 || Math.abs(p.y - VOLLES_VIERECK[i].y) > 1e-4)
}

export function zuschnittWirksam(z) {
  if (!z) return false
  return z.x > 1e-4 || z.y > 1e-4 || z.b < 1 - 1e-4 || z.h < 1 - 1e-4
}

/** Seitenverhältnis b/h des Formats; `original` folgt der entzerrten Stufe. */
export function formatVerhaeltnis(f, b, h) {
  if (f === 'original') return b / h
  return null
}

export function istVeraendert(r) {
  return (
    r.drehung !== 0 ||
    r.spiegeln ||
    r.begradigen !== 0 ||
    eckenWirksam(r.ecken) ||
    zuschnittWirksam(r.zuschnitt) ||
    lichtWirksam(r.licht)
  )
}

const klemme = (w, min, max) => Math.min(max, Math.max(min, w))

/**
 * Begradigen auf `grad` stellen. Ecken (und, solange keine Ecken wirken, der
 * Zuschnitt) wandern mit dem Bildinhalt mit — sonst lägen sie nach dem
 * Begradigen auf anderem Inhalt (Review 02.12.2026). `qb`×`qh` = Quellbild.
 *
 * ⚠ Ecken, die dabei aus der Stufe fallen, werden an den Rand geklemmt — der
 * Weg zurück holt sie nicht wieder. Ein Reglerzug rechnet deshalb jeden
 * Schritt aus dem Stand VOR dem Zug (`gruppenBasis`), nicht aus dem vorigen.
 * Ein Zuschnitt behält seine Größe (mit dem Deckfaktor skaliert) und wandert
 * mit seiner Mitte — ein umschließendes Rechteck wüchse mit jedem Schritt.
 */
export function setzeBegradigen(r, grad, qb, qh) {
  const ziel = klemme(grad, -BEGRADIGEN_MAX, BEGRADIGEN_MAX)
  if (ziel === r.begradigen) return r
  const { b, h } = orientierteGroesse(qb, qh, r.drehung)
  const zurueck = affinUmkehren(begradigungsAffin(qb, qh, r.drehung, r.spiegeln, r.begradigen, 1))
  const hin = begradigungsAffin(qb, qh, r.drehung, r.spiegeln, ziel, 1)
  const um = (p) => {
    const q = affinAnwenden(hin, affinAnwenden(zurueck, { x: p.x * b, y: p.y * h }))
    return { x: klemme(q.x / b, 0, 1), y: klemme(q.y / h, 0, 1) }
  }
  const wirken = eckenWirksam(r.ecken)
  let zuschnitt = r.zuschnitt
  if (zuschnitt && !wirken) {
    const z = zuschnitt
    const f = deckFaktor(b, h, ziel) / deckFaktor(b, h, r.begradigen)
    const zb = Math.min(1, z.b * f)
    const zh = Math.min(1, z.h * f)
    const m = um({ x: z.x + z.b / 2, y: z.y + z.h / 2 })
    zuschnitt = { x: klemme(m.x - zb / 2, 0, 1 - zb), y: klemme(m.y - zh / 2, 0, 1 - zh), b: zb, h: zh }
  }
  return {
    ...r,
    begradigen: ziel,
    // Nicht wirkende Ecken (volles Viereck) bleiben, wie sie sind — abgebildet
    // würden sie schief und wirkten plötzlich.
    ecken: wirken ? (r.ecken.map(um)) : r.ecken,
    zuschnitt,
  }
}

/**
 * Drehen, Spiegeln und Begradigen zurück auf null — Ecken und Zuschnitt
 * wandern dabei mit dem Bild zurück, statt auf anderem Inhalt liegen zu bleiben.
 */
export function geradeRezept(r, qb, qh) {
  let n = setzeBegradigen(r, 0, qb, qh)
  if (n.spiegeln) n = spiegleRezept(n)
  while (n.drehung !== 0) n = dreheRezept(n, 'links')
  return n
}

/**
 * Hält den Zuschnitt im gewählten Format. Ändern Ecken oder Drehung die
 * entzerrte Stufe, behielte ein relativer Rahmen sonst seine Zahlen, aber
 * nicht sein Seitenverhältnis (Review 02.12.2026). Fläche und Mitte bleiben.
 */
export function erzwingeFormat(r, qb, qh) {
  const o = orientierteGroesse(qb, qh, r.drehung)
  const { b: eb, h: eh } = entzerrtGroesse(o.b, o.h, r.ecken)
  const v = formatVerhaeltnis(r.format, eb, eh)
  if (!v) return r
  const z = r.zuschnitt ?? { x: 0, y: 0, b: 1, h: 1 }
  const pb = z.b * eb
  const ph = z.h * eh
  if (Math.abs(pb / ph - v) / v < 0.005) return r
  let nh = Math.sqrt((pb * ph) / v)
  let nb = nh * v
  const k = Math.min(1, eb / nb, eh / nh)
  nb *= k
  nh *= k
  const x = klemme((z.x + z.b / 2) * eb - nb / 2, 0, eb - nb)
  const y = klemme((z.y + z.h / 2) * eh - nh / 2, 0, eh - nh)
  return { ...r, zuschnitt: { x: x / eb, y: y / eh, b: nb / eb, h: nh / eh } }
}

/** Größe der entzerrten Stufe aus der begradigten (b×h), ohne zu rechnen. */
export function entzerrtGroesse(b, h, ecken) {
  if (!eckenWirksam(ecken)) return { b, h }
  return zielGroesse(ecken.map(p => ({ x: p.x * b, y: p.y * h })))
}
