// Original + Rezept eines im Editor entstandenen Covers (BrickHub, Häppchen 5
// des Cover-Editor-Plans; Vorbild AllMyBooks v1.29.0 `bearbeitung.ts`).
//
// Der Server bekommt beim Übernehmen das fertige Bild, beim ersten Bearbeiten
// eines Fotos zusätzlich das Original (≤ 3000 px) und immer das Rezept. Beim
// erneuten Bearbeiten behält er sein Original — kein zweites Hochladen.
//
// Das Rezept liegt in der Spalte `sets.<seite>_corners`, in der der alte
// Editor `{corners: [[x, y] px], rotation}` ablegte. `zustandZuRezept` liest
// beides.

import { FARBTOENE, KEIN_LICHT, KEINE_EINZELFARBEN } from './farbe.js'
import { eckenGueltig } from './geometrie.js'
import { dreheRezept, LEERES_REZEPT } from './rezept.js'

/** Felder für `POST /api/images/speichern/{set}/{seite}` (multipart). */
export function speicherFormular(bild, quelle, rezept) {
  const form = new FormData()
  form.append('rezept', JSON.stringify(rezept))
  if (quelle) form.append('quelle', quelle, quelle.name)
  form.append('bild', bild, bild.name)
  return form
}

/** Längste Kante des abgelegten Originals — dieselbe Grenze wie im Server (`QUELLE_MAX_KANTE`). */
export const QUELLE_MAX_KANTE = 3000

/**
 * Arbeitsgrundlage für „Übernehmen": das Original auf höchstens 3000 px an der
 * längsten Kante. Aus DIESEM Bild wird das Ergebnis gerechnet und — bei einem
 * neuen Foto — als Original abgelegt. Damit
 *  - braucht der Export kein 12/48-MP-Foto im Speicher (der Server verkleinert
 *    das Ergebnis ohnehin auf 1920 px; iOS scheitert an Leinwänden > ~16 MP),
 *  - sind erstes Speichern und erneutes Bearbeiten praktisch gleich (gleiche
 *    Auflösung, nur JPEG-Verluste des abgelegten Originals).
 * Das Rezept rechnet relativ (0..1) und passt deshalb auch zum verkleinerten Bild.
 * Ist das Bild schon klein genug, kommt es unverändert zurück.
 */
export function arbeitsbild(img, b, h, maxKante = QUELLE_MAX_KANTE) {
  const faktor = Math.min(1, maxKante / Math.max(b, h))
  if (faktor === 1) return { bild: img, b, h }
  const zb = Math.max(1, Math.round(b * faktor))
  const zh = Math.max(1, Math.round(h * faktor))
  const canvas = document.createElement('canvas')
  canvas.width = zb
  canvas.height = zh
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Kein Zeichenkontext')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, 0, 0, zb, zh)
  return { bild: canvas, b: zb, h: zh }
}

/**
 * Das Original zum Ablegen (aus `arbeitsbild`), als JPEG. Die Ausrichtung ist
 * die, die der Editor gesehen hat (der Browser wendet EXIF beim Zeichnen an),
 * Metadaten fallen weg.
 */
export function quelleZumAblegen(arbeit, name, qualitaet = 0.9) {
  let canvas = arbeit.bild
  if (!(canvas instanceof HTMLCanvasElement)) {
    canvas = document.createElement('canvas')
    canvas.width = arbeit.b
    canvas.height = arbeit.h
    const ctx = canvas.getContext('2d')
    if (!ctx) return Promise.reject(new Error('Kein Zeichenkontext'))
    ctx.drawImage(arbeit.bild, 0, 0)
  }
  const dateiname = name.replace(/\.[^.]*$/, '') + '_original.jpg'
  return new Promise((ok, fehler) => {
    canvas.toBlob(
      blob => (blob ? ok(new File([blob], dateiname, { type: 'image/jpeg' })) : fehler(new Error('Original konnte nicht erzeugt werden'))),
      'image/jpeg',
      qualitaet,
    )
  })
}

// ── Gespeichertes Rezept einlesen ──
// Fehlende Regler bekommen ihre Grundstellung, ein unbrauchbares Rezept ergibt
// `null` — dann öffnet der Editor das Original wie ein neues Foto.

const istObjekt = w => typeof w === 'object' && w !== null && !Array.isArray(w)
const istZahl = w => typeof w === 'number' && Number.isFinite(w)
const zahl = (w, vorgabe) => (istZahl(w) ? w : vorgabe)
const klemme01 = w => Math.min(1, Math.max(0, w))

function punkt(w) {
  return istObjekt(w) && istZahl(w.x) && istZahl(w.y) ? { x: w.x, y: w.y } : null
}

/** null = keine Ecken; undefined = unlesbar */
function viereck(w) {
  if (w === null || w === undefined) return null
  if (!Array.isArray(w) || w.length !== 4) return undefined
  const punkte = w.map(punkt)
  return punkte.every(p => p !== null) ? punkte : undefined
}

function rechteck(w) {
  if (w === null || w === undefined) return null
  if (!istObjekt(w) || !istZahl(w.x) || !istZahl(w.y) || !istZahl(w.b) || !istZahl(w.h)) return undefined
  return { x: w.x, y: w.y, b: w.b, h: w.h }
}

function einzelfarbe(w) {
  const r = istObjekt(w) ? w : {}
  return { farbton: zahl(r.farbton, 0), saettigung: zahl(r.saettigung, 0), helligkeit: zahl(r.helligkeit, 0) }
}

function licht(w) {
  if (!istObjekt(w)) return KEIN_LICHT
  const einzeln = istObjekt(w.einzeln) ? w.einzeln : {}
  return {
    helligkeit: zahl(w.helligkeit, KEIN_LICHT.helligkeit),
    kontrast: zahl(w.kontrast, KEIN_LICHT.kontrast),
    schatten: zahl(w.schatten, KEIN_LICHT.schatten),
    saettigung: zahl(w.saettigung, KEIN_LICHT.saettigung),
    waerme: zahl(w.waerme, KEIN_LICHT.waerme),
    toenung: zahl(w.toenung, KEIN_LICHT.toenung),
    einzeln: Object.fromEntries(FARBTOENE.map(f => [f, f in einzeln ? einzelfarbe(einzeln[f]) : KEINE_EINZELFARBEN[f]])),
  }
}

const DREHUNGEN = [0, 90, 180, 270]
const FORMATE = ['frei', 'original']

export function rezeptAusSpeicher(w) {
  if (!istObjekt(w)) return null
  const drehung = DREHUNGEN.find(d => d === w.drehung)
  const ecken = viereck(w.ecken)
  const zuschnitt = rechteck(w.zuschnitt)
  // Geometrie, die sich nicht lesen lässt, ist kein „Regler auf null" — das
  // Bild sähe anders aus als das gespeicherte. Dann lieber gar kein Rezept.
  if (drehung === undefined || ecken === undefined || zuschnitt === undefined) return null
  return {
    drehung,
    spiegeln: w.spiegeln === true,
    begradigen: zahl(w.begradigen, LEERES_REZEPT.begradigen),
    ecken,
    zuschnitt,
    format: FORMATE.find(f => f === w.format) ?? LEERES_REZEPT.format,
    licht: licht(w.licht),
  }
}

/**
 * Zustand des ALTEN Editors: Ecken in Pixeln des Originals (b×h), danach
 * wurde das entzerrte Bild um `rotation` Grad gedreht (positiv = im
 * Uhrzeigersinn). Freie Winkel werden auf 90°-Schritte gerundet — lokal kam
 * nur −89° einmal vor; der Rest ist mit „Begradigen" schnell nachgestellt.
 */
function altZustand(w, b, h) {
  const px = Array.isArray(w.corners) && w.corners.length === 4 && w.corners.every(p => Array.isArray(p) && istZahl(p[0]) && istZahl(p[1]))
    ? w.corners
    : null
  let r = { ...LEERES_REZEPT, ecken: px ? px.map(([x, y]) => ({ x: klemme01(x / b), y: klemme01(y / h) })) : null }
  const schritte = ((Math.round(zahl(w.rotation, 0) / 90) % 4) + 4) % 4
  for (let i = 0; i < schritte; i++) r = dreheRezept(r, 'rechts')
  return r
}

/** Inhalt der Spalte `<seite>_corners` (JSON-Text) → Rezept; `b`×`h` = Größe des Originals. */
export function zustandZuRezept(text, b, h) {
  if (!text) return null
  let w
  try {
    w = JSON.parse(text)
  } catch {
    return null
  }
  if (!istObjekt(w)) return null
  if ('drehung' in w) return rezeptAusSpeicher(w)
  if ('corners' in w || 'rotation' in w) return altZustand(w, b, h)
  return null
}

/**
 * Antwort der automatischen Eckenerkennung (relativ 0..1, OL, OR, UR, UL) →
 * Viereck fürs Rezept. Über Kreuz oder unvollständig = nichts gefunden.
 * Letzte Prüfung der Ecken aus `eckenErkennung/` (BH-16), bevor sie ins Rezept gehen.
 */
export function eckenAusErkennung(w) {
  const v = viereck(w)
  if (!v) return null
  const geklemmt = v.map(p => ({ x: klemme01(p.x), y: klemme01(p.y) }))
  // Geprüft in einem gedachten 1000er-Bild: Prüfung braucht Pixel, das Verhältnis spielt für Kreuz/Fläche keine Rolle.
  return eckenGueltig(geklemmt.map(p => ({ x: p.x * 1000, y: p.y * 1000 }))) ? geklemmt : null
}
