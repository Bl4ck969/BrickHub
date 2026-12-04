// Entwürfe im Cover-Editor (04.12.2026, Vorlage AllMyMovies).
//
// Gezogene Ecken und ein gezogener Zuschnitt ändern das Bild NICHT sofort —
// sie bleiben als Entwurf auf der Bühne liegen, bis der grüne Haken
// („Entzerren“/„Zuschneiden“) oder Enter sie übernimmt. Andreas in AllMyMovies:
// „sobald du eine Linie änderst, wird das Bild total verzerrt“.
//
// Hier steht nur die reine Rechnung (mit Einheitstest `entwurf.test.js`); den
// Ablauf (Haken, Esc, Strg+Z, Werkzeugwechsel, Fertig) regelt `CoverEditor.jsx`.
//
// Maße: Ein Ecken-Entwurf ist ein Viereck in Pixeln der ANGEZEIGTEN Stufe
// (wie die Bühne es zieht), ein Zuschnitt-Entwurf relativ zu ihr (0…1).

import { bildEcken, eckenAusErgebnis, eckenGueltig } from './geometrie.js'

const VOLL = { x: 0, y: 0, b: 1, h: 1 }

/**
 * Ein gezogenes Viereck, das (auf einen halben Pixel) genau auf den Ecken des
 * angezeigten Bildes liegt, ist kein Entwurf — sonst stünde eine Leiste da,
 * die nichts übernimmt (Review AMM 04.12.2026).
 * @returns das Viereck oder null
 */
export function eckenEntwurfOderNull(v, b, h) {
  if (!v) return null
  const voll = bildEcken(b, h)
  const gleich = v.every((p, i) => Math.abs(p.x - voll[i].x) < 0.5 && Math.abs(p.y - voll[i].y) < 0.5)
  return gleich ? null : v
}

/** Ein Zuschnitt-Entwurf gleich dem Zuschnitt des Rezepts (null = ganzes Bild) ist keiner. */
export function zuschnittEntwurfOderNull(z, aktuell) {
  if (!z) return null
  const a = aktuell ?? VOLL
  const gleich = ['x', 'y', 'b', 'h'].every(k => Math.abs(z[k] - a[k]) < 1e-4)
  return gleich ? null : z
}

/**
 * Rechnet einen Ecken-Entwurf (px der angezeigten Stufe `b`×`h`) in Ecken des
 * Rezepts um (relativ zum begradigten Bild `qb`×`qh`).
 * @param ecken  die Ecken des Rezepts (oder VOLLES_VIERECK)
 * @returns die neuen Ecken oder null, wenn sie hinter der Fluchtlinie oder über
 *          Kreuz lägen — so ein Entwurf wird nicht übernommen
 */
export function eckenAusEntwurf(ecken, b, h, v, qb, qh) {
  const neu = eckenAusErgebnis(ecken, b, h, v)
  if (!neu) return null
  return eckenGueltig(neu.map(n => ({ x: n.x * qb, y: n.y * qh }))) ? neu : null
}

/**
 * Das Rezept mit den offenen Entwürfen — für den Haken und fürs Speichern.
 * Ein Zuschnitt-Entwurf gilt relativ zum ALTEN Ergebnis: Wird zugleich
 * entzerrt, passt er nicht mehr; dann bleibt der Zuschnitt des Rezepts.
 * @param eckenNeu  schon umgerechnete Ecken (`eckenAusEntwurf`) oder null
 */
export function rezeptMitEntwuerfen(r, eckenNeu, zuschnittEntwurf) {
  if (eckenNeu) return { ...r, ecken: eckenNeu }
  if (zuschnittEntwurf) return { ...r, zuschnitt: zuschnittEntwurf }
  return r
}
