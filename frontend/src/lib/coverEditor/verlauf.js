// Rückgängig/Wiederholen für den Cover-Editor. Rein und unveränderlich.
//
// Zusammenfassen: Einträge derselben Gruppe innerhalb des Fensters ersetzen
// den letzten Schritt, statt einen neuen anzulegen — ein Reglerzug wird so zu
// EINEM Rückgängig-Schritt. Für Ziehen mit der Maus gibt der Aufrufer eine
// Gruppe je Zug und `fenster: Infinity`.

export const FENSTER_MS = 800

export function neuerVerlauf(start) {
  return { vorher: [], jetzt: start, nachher: [], gruppe: null, zeit: 0 }
}

const gleich = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b)

export function trage(v, neu, e, max = 100) {
  if (gleich(neu, v.jetzt)) return v
  const gruppe = e.gruppe ?? null
  const fenster = e.fenster ?? FENSTER_MS
  if (gruppe !== null && gruppe === v.gruppe && e.zeit - v.zeit <= fenster) {
    // Ein Zug, der genau beim Stand davor endet, war keiner — kein leerer
    // Rückgängig-Schritt. Die Gruppe endet damit; der nächste Schritt beginnt
    // eine neue (und `gruppenBasis` liefert dann den richtigen Stand).
    if (v.vorher.length > 0 && gleich(neu, v.vorher[v.vorher.length - 1])) {
      return { vorher: v.vorher.slice(0, -1), jetzt: neu, nachher: [], gruppe: null, zeit: e.zeit }
    }
    return { ...v, jetzt: neu, nachher: [], zeit: e.zeit }
  }
  const vorher = [...v.vorher, v.jetzt]
  if (vorher.length > max) vorher.splice(0, vorher.length - max)
  return { vorher, jetzt: neu, nachher: [], gruppe, zeit: e.zeit }
}

/**
 * Der Stand VOR einer laufenden Gruppe — falls der nächste Eintrag mit
 * `gruppe` zusammengefasst würde; sonst der jetzige. Wer jeden Schritt eines
 * Reglerzugs aus diesem Stand rechnet statt aus dem vorigen Schritt, sammelt
 * keine Rundungs- und Klemmfehler an (Review 02.12.2026, Begradigen).
 */
export function gruppenBasis(v, gruppe, zeit, fenster = FENSTER_MS) {
  const fasstZusammen = gruppe != null && gruppe === v.gruppe && zeit - v.zeit <= fenster && v.vorher.length > 0
  return fasstZusammen ? v.vorher[v.vorher.length - 1] : v.jetzt
}

/**
 * Gruppierung eines Reglers mit Zügen (Ziehen am Begradigen-Regler).
 *
 * - Während eines Zugs: eigene Gruppe ohne Zeitfenster — Pausen trennen nicht.
 * - Eine neue Kennung entsteht erst beim ersten SCHRITT eines Zugs. Ein Zug
 * ohne Wertänderung (zweiter Klick eines Doppelklicks) behält die alte —
 * sonst rechnete der folgende Doppelklick-Schritt (→ 0) von einem schon
 * geklemmten Stand (Review 02.12.2026).
 * - Nach dem Loslassen bleibt die Kennung; Schritte ohne Zug (Doppelklick,
 * Pfeiltasten) gehören mit dem normalen Fenster noch dazu.
 */

export const reglerZug = (name) => ({ name, kennung: name, aktiv: false, neu: false, zaehler: 0 })
export const zugBeginn = (z) => ({ ...z, aktiv: true, neu: true })
export const zugEnde = (z) => ({ ...z, aktiv: false, neu: false })

/** Der nächste Schritt: neuer Zugstand und die Gruppe für `trage`/`gruppenBasis`. */
export function zugSchritt(z) {
  if (!z.aktiv) return [z, { gruppe: z.kennung }]
  const n = z.neu ? { ...z, neu: false, zaehler: z.zaehler + 1, kennung: `${z.name}-${z.zaehler + 1}` } : z
  return [n, { gruppe: n.kennung, fenster: Infinity }]
}

export const kannZurueck = (v) => v.vorher.length > 0
export const kannVor = (v) => v.nachher.length > 0

export function zurueck(v) {
  if (!kannZurueck(v)) return v
  return {
    vorher: v.vorher.slice(0, -1),
    jetzt: v.vorher[v.vorher.length - 1],
    nachher: [v.jetzt, ...v.nachher],
    gruppe: null,
    zeit: v.zeit,
  }
}

export function vor(v) {
  if (!kannVor(v)) return v
  return {
    vorher: [...v.vorher, v.jetzt],
    jetzt: v.nachher[0],
    nachher: v.nachher.slice(1),
    gruppe: null,
    zeit: v.zeit,
  }
}
