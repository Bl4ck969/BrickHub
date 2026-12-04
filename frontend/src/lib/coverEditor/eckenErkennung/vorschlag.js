// Der Vorschlag der Eckenerkennung (BH-16, übernommen aus AllMyBooks AMB-38):
// prüfen, Schwelle anwenden, im Rezept mitspeichern. Ohne Worker und ohne
// opencv.js — darum auch vom Einlesen gespeicherter Rezepte nutzbar.
//
// Entscheidung Andreas 03.12.2026: KEINE neue Bedienung. Ab der Güte-Schwelle
// legt der Editor die Ecken an das Cover statt aufs ganze Bild, darunter
// bleibt alles wie vorher. Einbau-Notizen: `docs/cover-eckenerkennung.md`.

import { trage } from '../verlauf.js'

/**
 * Ab dieser Güte setzt der Editor die Ecken beim Öffnen selbst. Am Messplatz
 * (Stand 4147643, v5) lagen bei ≥ 0,85 0–2 % der Buch-/Schachtelvorschläge
 * daneben („falsch sicher“), bei schon zugeschnittenen Bildern 0 %. Darunter
 * mischen sich gute und falsche Vorschläge.
 */
export const GUETE_SCHWELLE = 0.85

/** Kurze Texte; dieselbe Grenze prüft der Server (`_pruefe_erkennung` in image_service.py). */
const MAX_TEXT = 40

const istZahl = w => typeof w === 'number' && Number.isFinite(w)
const istObjekt = w => !!w && typeof w === 'object' && !Array.isArray(w)

/**
 * Prüft einen Vorschlag (vom Worker oder aus dem Speicher). Ergebnis
 * `{ ecken: [{x,y}×4] | null, guete, verfahren, stand }` oder `null`, wenn
 * etwas nicht stimmt. Das ist zugleich die Form von `rezept.erkennung`.
 */
export function alsErkennung(w) {
  if (!istObjekt(w)) return null
  if (!istZahl(w.guete) || w.guete < 0 || w.guete > 1) return null
  if (typeof w.verfahren !== 'string' || w.verfahren.length > MAX_TEXT) return null
  if (typeof w.stand !== 'string' || w.stand.length > MAX_TEXT) return null
  let ecken = null
  if (w.ecken !== null && w.ecken !== undefined) {
    if (!Array.isArray(w.ecken) || w.ecken.length !== 4) return null
    ecken = []
    for (const p of w.ecken) {
      if (!istObjekt(p) || !istZahl(p.x) || !istZahl(p.y) || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null
      ecken.push({ x: p.x, y: p.y })
    }
  }
  return { ecken, guete: w.guete, verfahren: w.verfahren, stand: w.stand }
}

/** `rezept.erkennung` aus dem gespeicherten Zustand (JSON-Text der Spalte `<seite>_corners`) — oder `null`. */
export function erkennungAusZustand(text) {
  if (!text) return null
  try {
    const w = JSON.parse(text)
    return istObjekt(w) ? alsErkennung(w.erkennung) : null
  } catch {
    return null
  }
}

/** Liegen die Ecken praktisch auf dem Bildrand (schon zugeschnittenes Bild)? */
function fastVoll(ecken) {
  const voll = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]
  return ecken.every((p, i) => Math.abs(p.x - voll[i].x) < 0.01 && Math.abs(p.y - voll[i].y) < 0.01)
}

/**
 * Die Ecken, die der Editor beim Öffnen von selbst übernimmt — oder `null`
 * (dann bleibt es beim ganzen Bild). Nur ab der Schwelle und nur ein Viereck,
 * das nicht praktisch das ganze Bild ist (ein schon zugeschnittenes Bild
 * bleibt unverstellt).
 */
export function uebernehmbareEcken(e) {
  if (!e || !e.ecken || e.guete < GUETE_SCHWELLE) return null
  return fastVoll(e.ecken) ? null : e.ecken
}

/**
 * Ecken für den Knopf „Automatisch“: Der Nutzer hat ausdrücklich gefragt, also
 * jeder gefundene Vorschlag, auch unter der Schwelle (wie früher die
 * Server-Erkennung, die keine Güte kannte) — außer dem ganzen Bild, das
 * stünde ohnehin schon so da.
 */
export function eckenAufWunsch(e) {
  if (!e || !e.ecken) return null
  return fastVoll(e.ecken) ? null : e.ecken
}

/**
 * Legt die erkannten Ecken in den Verlauf — als EIN Schritt, den „Rückgängig“
 * wieder auf das ganze Bild stellt. Nur solange der Nutzer noch nichts getan
 * hat (kein Schritt vor oder zurück, keine eigenen Ecken, nicht gedreht): Die
 * Antwort kommt erst nach dem Laden von opencv.js, und wessen Arbeit bis dahin
 * begonnen hat, dem wird nichts überschrieben. `fertig` hält das Rezept
 * stimmig (im Editor: `erzwingeFormat`).
 */
export function vorschlagSetzen(v, ecken, fertig, zeit) {
  if (v.vorher.length > 0 || v.nachher.length > 0) return v
  const r = v.jetzt
  if (r.ecken !== null || r.drehung !== 0 || r.spiegeln || r.begradigen !== 0) return v
  return trage(v, fertig({ ...r, ecken }), { zeit })
}
