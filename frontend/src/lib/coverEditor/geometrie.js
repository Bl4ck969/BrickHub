// Rechenkern des Cover-Editors: reine Funktionen ohne DOM und ohne React.
//
// Koordinaten:
// - „relativ" (0..1) im Rezept — überlebt Drehen, Vorschau-Verkleinerung und
// Vollauflösung beim Export.
// - Bildpunkte (px) der jeweiligen Stufe für Rechnung und Zuschnitt.
// - Schirmpunkte (CSS-px, relativ zur Bühne) nur in der Ansicht.
// Ecken-Reihenfolge immer OL, OR, UR, UL (oben links, oben rechts, unten
// rechts, unten links) — die Farben der Oberfläche hängen daran.
//
// Übernommen aus AllMyBooks v1.29.0 (`frontend/src/lib/coverEditor/geometrie.ts`),
// in BrickHub ohne Typen. Die Formen:
//   Punkt {x, y} · Viereck [Punkt×4] · Rechteck {x, y, b, h} · Drehung 0|90|180|270
//   Richtung 'rechts'|'links' · Ansicht {zoom, x, y}: Bildschirm = Bild × zoom + (x, y)
//   Affin [a, b, c, d, e, f] in Canvas-Reihenfolge: x' = a·x + c·y + e, y' = b·x + d·y + f
//   ZuschnittGriff 'ol'|'or'|'ur'|'ul'|'o'|'r'|'u'|'l'|'innen'

const klemme = (w, min, max) => Math.min(max, Math.max(min, w))

export const VOLLES_VIERECK = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
]

// ── Homographie (echte Perspektive) ─────────────────────────────────────────

/** 3×3-Matrix (zeilenweise), die `von[i]` auf `nach[i]` abbildet. */
export function homographie(von, nach) {
  // 8 Gleichungen, 8 Unbekannte (h33 = 1), Gauß mit Spaltenpivot.
  const A = []
  for (let i = 0; i < 4; i++) {
    const { x, y } = von[i]
    const { x: u, y: v } = nach[i]
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  for (let s = 0; s < 8; s++) {
    let p = s
    for (let z = s + 1; z < 8; z++) if (Math.abs(A[z][s]) > Math.abs(A[p][s])) p = z
    ;[A[s], A[p]] = [A[p], A[s]]
    const piv = A[s][s] || 1e-12
    for (let z = 0; z < 8; z++) {
      if (z === s) continue
      const f = A[z][s] / piv
      if (f === 0) continue
      for (let k = s; k < 9; k++) A[z][k] -= f * A[s][k]
    }
  }
  const h = A.map((zeile, i) => zeile[8] / (zeile[i] || 1e-12))
  return [...h, 1]
}

export function abbilden(m, p) {
  const w = m[6] * p.x + m[7] * p.y + m[8]
  return { x: (m[0] * p.x + m[1] * p.y + m[2]) / w, y: (m[3] * p.x + m[4] * p.y + m[5]) / w }
}

const abstand = (a, b) => Math.hypot(a.x - b.x, a.y - b.y)

/**
 * Größe des entzerrten Bildes: die LÄNGERE der gegenüberliegenden Kanten (px).
 * Wie im alten Editor — das Mittel staucht schräg fotografierte Cover, weil
 * die vom Objektiv entferntere Kante kürzer abgebildet wird.
 */
export function zielGroesse(e) {
  return {
    b: Math.max(1, Math.round(Math.max(abstand(e[0], e[1]), abstand(e[3], e[2])))),
    h: Math.max(1, Math.round(Math.max(abstand(e[0], e[3]), abstand(e[1], e[2])))),
  }
}

/**
 * Taugen die Ecken zum Entzerren? Konvex, im Uhrzeigersinn wie OL→OR→UR→UL,
 * und das Ergebnis mindestens `min` px groß. Sonst entstünde ein schwarzes
 * oder winziges Bild (Review 02.12.2026).
 */
export function eckenGueltig(e, min = 10) {
  for (let i = 0; i < 4; i++) {
    const a = e[i]
    const b = e[(i + 1) % 4]
    const c = e[(i + 2) % 4]
    const kreuz = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x)
    if (!(kreuz > 0)) return false
  }
  const g = zielGroesse(e)
  return g.b >= min && g.h >= min
}

/**
 * Entzerrt das Viereck `ecken` (px im Quellbild) auf ein Rechteck b×h.
 * Rückwärts-Abbildung je Zielpixel mit bilinearer Abtastung; außerhalb wird
 * der Rand wiederholt (die Ecken dürfen auf der Bildkante liegen).
 */
export function entzerrePixel(q, ecken, b, h) {
  const m = homographie(
    [{ x: 0, y: 0 }, { x: b, y: 0 }, { x: b, y: h }, { x: 0, y: h }],
    ecken,
  )
  const raus = new Uint8ClampedArray(b * h * 4)
  const { data, width: qb, height: qh } = q
  const xMax = qb - 1
  const yMax = qh - 1
  let o = 0
  for (let v = 0; v < h; v++) {
    const vy = v + 0.5
    for (let u = 0; u < b; u++) {
      const ux = u + 0.5
      const w = m[6] * ux + m[7] * vy + m[8]
      let x = (m[0] * ux + m[1] * vy + m[2]) / w - 0.5
      let y = (m[3] * ux + m[4] * vy + m[5]) / w - 0.5
      x = x < 0 ? 0 : x > xMax ? xMax : x
      y = y < 0 ? 0 : y > yMax ? yMax : y
      const x0 = x | 0
      const y0 = y | 0
      const x1 = x0 < xMax ? x0 + 1 : x0
      const y1 = y0 < yMax ? y0 + 1 : y0
      const fx = x - x0
      const fy = y - y0
      const i00 = (y0 * qb + x0) * 4
      const i10 = (y0 * qb + x1) * 4
      const i01 = (y1 * qb + x0) * 4
      const i11 = (y1 * qb + x1) * 4
      for (let k = 0; k < 4; k++) {
        const oben = data[i00 + k] + (data[i10 + k] - data[i00 + k]) * fx
        const unten = data[i01 + k] + (data[i11 + k] - data[i01 + k]) * fx
        // Uint8ClampedArray rundet beim Zuweisen selbst
        raus[o + k] = oben + (unten - oben) * fy
      }
      o += 4
    }
  }
  return raus
}

// ── Drehen und Spiegeln relativer Koordinaten ───────────────────────────────

const dreheRel = (p, r) =>
  r === 'rechts' ? { x: 1 - p.y, y: p.x } : { x: p.y, y: 1 - p.x }

/** Dreht das Viereck mit dem Bild um 90° und ordnet die Ecken neu (Index 0 bleibt oben links). */
export function dreheViereck(v, r) {
  const f = (p) => dreheRel(p, r)
  return r === 'rechts' ? [f(v[3]), f(v[0]), f(v[1]), f(v[2])] : [f(v[1]), f(v[2]), f(v[3]), f(v[0])]
}

export function spiegleViereck(v) {
  const f = (p) => ({ x: 1 - p.x, y: p.y })
  return [f(v[1]), f(v[0]), f(v[3]), f(v[2])]
}

export function dreheRechteck(q, r) {
  return r === 'rechts'
    ? { x: 1 - (q.y + q.h), y: q.x, b: q.h, h: q.b }
    : { x: q.y, y: 1 - (q.x + q.b), b: q.h, h: q.b }
}

export function spiegleRechteck(q) {
  return { ...q, x: 1 - q.x - q.b }
}

// ── Orientierung + Begradigen als eine affine Abbildung ─────────────────────

/** Vergrößerung, damit ein um `grad` gedrehtes b×h-Bild die Fläche b×h ganz bedeckt. */
export function deckFaktor(b, h, grad) {
  const t = (Math.abs(grad) * Math.PI) / 180
  if (t === 0) return 1
  const c = Math.cos(t)
  const s = Math.sin(t)
  return Math.max((b * c + h * s) / b, (b * s + h * c) / h)
}

const mal = (m, n) => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
]
const verschiebung = (x, y) => [1, 0, 0, 1, x, y]
const drehungAffin = (grad) => {
  const t = (grad * Math.PI) / 180
  const c = Math.cos(t)
  const s = Math.sin(t)
  return [c, s, -s, c, 0, 0]
}
const skalierung = (sx, sy) => [sx, 0, 0, sy, 0, 0]

export function orientierteGroesse(qb, qh, d) {
  return d === 90 || d === 270 ? { b: qh, h: qb } : { b: qb, h: qh }
}

/**
 * Quellbild (qb×qh) → begradigte Stufe (orientierte Größe × `skal`).
 * Reihenfolge: Drehung um 90°-Schritte, dann Spiegeln, dann Begradigen um
 * die Mitte mit Deckfaktor (keine leeren Ecken). Positive Winkel = im
 * Uhrzeigersinn, wie am Schirm.
 */
export function begradigungsAffin(
  qb,
  qh,
  drehung,
  spiegeln,
  begradigen,
  skal,
) {
  const { b, h } = orientierteGroesse(qb, qh, drehung)
  const s = deckFaktor(b, h, begradigen) * skal
  let m = verschiebung((b * skal) / 2, (h * skal) / 2)
  m = mal(m, drehungAffin(begradigen))
  m = mal(m, skalierung(spiegeln ? -s : s, s))
  m = mal(m, drehungAffin(drehung))
  return mal(m, verschiebung(-qb / 2, -qh / 2))
}

export function affinAnwenden(m, p) {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] }
}

export function affinUmkehren(m) {
  const det = m[0] * m[3] - m[1] * m[2]
  const a = m[3] / det
  const b = -m[1] / det
  const c = -m[2] / det
  const d = m[0] / det
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])]
}

// ── Ansicht ─────────────────────────────────────────────────────────────────

export function einpassen(bb, bh, fb, fh, rand) {
  const zoom = Math.max(0.001, Math.min((fb - 2 * rand) / bb, (fh - 2 * rand) / bh))
  return { zoom, x: (fb - bb * zoom) / 2, y: (fh - bh * zoom) / 2 }
}

/** Schirmpunkt → Bildpunkt. Die EINE Umrechnung; Aufrufer liefern Punkte relativ zur Bühne. */
export function zuBild(a, sx, sy) {
  return { x: (sx - a.x) / a.zoom, y: (sy - a.y) / a.zoom }
}

export function zuSchirm(a, p) {
  return { x: p.x * a.zoom + a.x, y: p.y * a.zoom + a.y }
}

/** Zoomt um `faktor`, der Bildpunkt unter (px, py) bleibt stehen. */
export function zoomeUm(a, faktor, px, py, min, max) {
  const zoom = klemme(a.zoom * faktor, min, max)
  const q = zuBild(a, px, py)
  return { zoom, x: px - q.x * zoom, y: py - q.y * zoom }
}

/** Zwei Finger: Abstand → Zoom, der Bildpunkt unter der Startmitte folgt der aktuellen Mitte. */
export function pinch(start, a0, b0, a1, b1, min, max) {
  const d0 = Math.max(1, abstand(a0, b0))
  const zoom = klemme((start.zoom * abstand(a1, b1)) / d0, min, max)
  const q = zuBild(start, (a0.x + b0.x) / 2, (a0.y + b0.y) / 2)
  return { zoom, x: (a1.x + b1.x) / 2 - q.x * zoom, y: (a1.y + b1.y) / 2 - q.y * zoom }
}

// ── Treffer, Lupe, Kanten ───────────────────────────────────────────────────

export function naechsterPunkt(punkte, p, radius) {
  let best = null
  let bestD = radius
  punkte.forEach((q, i) => {
    const d = abstand(q, p)
    if (d <= bestD) {
      best = i
      bestD = d
    }
  })
  return best
}

/** Linke obere Ecke der Lupe: in der Bühnenecke gegenüber dem gehaltenen Punkt. */
export function lupenPlatz(p, bb, bh, groesse, rand) {
  return {
    x: p.x < bb / 2 ? bb - groesse - rand : rand,
    y: p.y < bh / 2 ? bh - groesse - rand : rand,
  }
}

/** Kante k (0 oben, 1 rechts, 2 unten, 3 links) samt beider Ecken verschieben, im Bild bleibend. */
export function verschiebeKante(v, k, dx, dy) {
  const i = k
  const j = (k + 1) % 4
  const xs = [v[i].x, v[j].x]
  const ys = [v[i].y, v[j].y]
  const ddx = klemme(dx, -Math.min(...xs), 1 - Math.max(...xs))
  const ddy = klemme(dy, -Math.min(...ys), 1 - Math.max(...ys))
  const neu = [...v]
  neu[i] = { x: v[i].x + ddx, y: v[i].y + ddy }
  neu[j] = { x: v[j].x + ddx, y: v[j].y + ddy }
  return neu
}

export function kantenMitten(v) {
  return [0, 1, 2, 3].map(k => {
    const a = v[k]
    const b = v[(k + 1) % 4]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  })
}

/**
 * Ecken im ERGEBNIS ziehen (AMB-34, eine Ansicht): Die Griffe liegen auf den
 * Ecken des entzerrten Bildes (b×h px). `ziel` sagt, wohin die vier Ecken des
 * Ergebnisses gezogen wurden (px desselben Bildes, auch außerhalb). Zurück
 * kommen die neuen Ecken im begradigten Bild (relativ, 0..1) — über die
 * Homographie des JETZIGEN Ergebnisses rückwärts.
 *
 * Unverändert gelassene Ziele (= die Bildecken) bilden exakt auf die alten
 * Ecken ab; nur die gezogene Ecke wandert. Außerhalb des begradigten Bildes
 * wird an den Rand geklemmt, wie beim Ziehen im Original.
 *
 * `null`, wenn sich das nicht sinnvoll zurückrechnen lässt: ein Ziel hinter
 * der Fluchtlinie der Perspektive (w ≤ 0 — der Punkt spränge auf die
 * Gegenseite und die Klemme an den falschen Rand, Review AMB-34) oder
 * entartete Ausgangsecken (NaN).
 */
export function eckenAusErgebnis(ecken, b, h, ziel) {
  const m = homographie(bildEcken(b, h), ecken)
  const neu = []
  for (const p of ziel) {
    const w = m[6] * p.x + m[7] * p.y + m[8]
    if (!(w > 0)) return null
    const q = abbilden(m, p)
    if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) return null
    neu.push({ x: klemme(q.x, 0, 1), y: klemme(q.y, 0, 1) })
  }
  return neu
}

/** Die vier Ecken eines b×h-Bildes in der Reihenfolge OL, OR, UR, UL. */
export function bildEcken(b, h) {
  return [
    { x: 0, y: 0 },
    { x: b, y: 0 },
    { x: b, y: h },
    { x: 0, y: h },
  ]
}

// ── Zuschnitt (in px der entzerrten Stufe bzw. am Schirm) ───────────────────

export function zuschnittGriff(r, p, radius) {
  const l = r.x
  const o = r.y
  const re = r.x + r.b
  const u = r.y + r.h
  const ecken = [
    ['ol', { x: l, y: o }],
    ['or', { x: re, y: o }],
    ['ur', { x: re, y: u }],
    ['ul', { x: l, y: u }],
  ]
  const e = naechsterPunkt(ecken.map(x => x[1]), p, radius)
  if (e !== null) return ecken[e][0]
  const imX = p.x >= l - radius && p.x <= re + radius
  const imY = p.y >= o - radius && p.y <= u + radius
  if (imX && Math.abs(p.y - o) <= radius) return 'o'
  if (imX && Math.abs(p.y - u) <= radius) return 'u'
  if (imY && Math.abs(p.x - l) <= radius) return 'l'
  if (imY && Math.abs(p.x - re) <= radius) return 'r'
  if (p.x > l && p.x < re && p.y > o && p.y < u) return 'innen'
  return null
}

/** Größtes mittiges Rechteck mit Verhältnis b/h (null = ganzes Bild). */
export function rechteckMitVerhaeltnis(bb, bh, v) {
  if (!v) return { x: 0, y: 0, b: bb, h: bh }
  let b = bb
  let h = b / v
  if (h > bh) {
    h = bh
    b = h * v
  }
  return { x: (bb - b) / 2, y: (bh - h) / 2, b, h }
}

/**
 * Zieht den Zuschnitt um (dx, dy) am Griff. Bleibt im Bild (bb×bh), nie
 * kleiner als `min`; mit Verhältnis v = b/h bleibt die Gegenecke (bzw. die
 * Gegenkante samt Mitte) fest.
 */
export function zieheZuschnitt(
  s,
  griff,
  dx,
  dy,
  bb,
  bh,
  v,
  min,
) {
  if (griff === 'innen') {
    return { ...s, x: klemme(s.x + dx, 0, bb - s.b), y: klemme(s.y + dy, 0, bh - s.h) }
  }
  const links = griff === 'l' || griff === 'ol' || griff === 'ul'
  const rechts = griff === 'r' || griff === 'or' || griff === 'ur'
  const oben = griff === 'o' || griff === 'ol' || griff === 'or'
  const unten = griff === 'u' || griff === 'ul' || griff === 'ur'

  if (!v) {
    let l = s.x
    let r = s.x + s.b
    let o = s.y
    let u = s.y + s.h
    if (links) l = klemme(l + dx, 0, r - min)
    if (rechts) r = klemme(r + dx, l + min, bb)
    if (oben) o = klemme(o + dy, 0, u - min)
    if (unten) u = klemme(u + dy, o + min, bh)
    return { x: l, y: o, b: r - l, h: u - o }
  }

  const minB = Math.max(min, min * v)
  if ((links || rechts) && (oben || unten)) {
    // Ecke: Gegenecke fest
    const ax = links ? s.x + s.b : s.x
    const ay = oben ? s.y + s.h : s.y
    const px = (links ? s.x : s.x + s.b) + dx
    const py = (oben ? s.y : s.y + s.h) + dy
    let b = Math.max(Math.abs(px - ax), Math.abs(py - ay) * v)
    const maxB = links ? ax : bb - ax
    const maxH = oben ? ay : bh - ay
    b = klemme(b, Math.min(minB, maxB, maxH * v), Math.min(maxB, maxH * v))
    const h = b / v
    return { x: links ? ax - b : ax, y: oben ? ay - h : ay, b, h }
  }
  if (links || rechts) {
    // senkrechte Kante: Gegenkante und senkrechte Mitte fest
    const ax = links ? s.x + s.b : s.x
    const my = s.y + s.h / 2
    const maxB = Math.min(links ? ax : bb - ax, 2 * Math.min(my, bh - my) * v)
    const b = klemme(s.b + (links ? -dx : dx), Math.min(minB, maxB), maxB)
    const h = b / v
    return { x: links ? ax - b : ax, y: my - h / 2, b, h }
  }
  // waagerechte Kante: Gegenkante und waagerechte Mitte fest
  const ay = oben ? s.y + s.h : s.y
  const mx = s.x + s.b / 2
  const maxH = Math.min(oben ? ay : bh - ay, (2 * Math.min(mx, bb - mx)) / v)
  const h = klemme(s.h + (oben ? -dy : dy), Math.min(minB / v, maxH), maxH)
  const b = h * v
  return { x: mx - b / 2, y: oben ? ay - h : ay, b, h }
}
