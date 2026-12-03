// Automatische Eckenerkennung für Cover-Fotos (OpenCV.js 5.1.0), Fassung v5.
//
// ⚠ Stand Cover-Erkennung 4147643 (Messplatz `E:\Setups\Unraid Tools\Cover-Erkennung`,
//   `src/findeEcken.js`). DER MESSPLATZ IST DIE QUELLE DER WAHRHEIT: Änderungen an der
//   Erkennung dort machen, mit `werkzeuge/auswerten.mjs` messen und dann hierher kopieren
//   (Vermerk oben nachziehen). Hier nur v5 mit seinen Hilfen; v1–v3, v6, der KI-Bonus
//   und der Messcode bleiben am Messplatz. Die Rechnung ist Zeile für Zeile die dortige,
//   damit sich beide Fassungen vergleichen lassen — darum bewusst JavaScript.
//
//   findeEcken(cv, bild, optionen) -> { ecken: [{x,y} x4] | null, guete: 0..1, info }
//   bild = { data: RGBA (Uint8ClampedArray), width, height }  (wie ImageData)
//   ecken relativ 0..1, Reihenfolge oben-links, oben-rechts, unten-rechts, unten-links
//   (= rezept.ecken des Editors). guete: wie sicher (Schwelle im Editor: GUETE_SCHWELLE).
//   optionen.parameter: Abweichungen von V5_STANDARD, z. B. { innenkante: true } für DVD-Hüllen
//   (Einlegeblatt statt Hülle, wie `messen.mjs --param`) — BrickHub nutzt das nicht.
//   BrickHub (BH-16, 03.12.2026): übernommen aus AllMyBooks (AMB-38), dieselbe Datei.
//   Einbau-Notizen: docs/cover-eckenerkennung.md.

export const STAND = '4147643'
export const VERFAHREN = 'v5'

export function findeEcken(cv, bild, optionen = {}) {
  const mats = []
  const merke = (m) => { mats.push(m); return m }
  try {
    return v5(cv, bild, merke, optionen)
  } finally {
    for (const m of mats) { try { m.delete() } catch { /* schon frei */ } }
  }
}

// ── Hilfen ──────────────────────────────────────────────────────────────────

/** RGBA -> verkleinertes RGB-Mat mit langer Kante <= kante. -> { rgb, w, h } */
function arbeitsbild(cv, bild, merke, kante) {
  const roh = merke(cv.matFromImageData ? cv.matFromImageData(bild)
    : cv.matFromArray(bild.height, bild.width, cv.CV_8UC4, bild.data))
  const f = Math.min(1, kante / Math.max(bild.width, bild.height))
  const w = Math.round(bild.width * f), h = Math.round(bild.height * f)
  const klein = merke(new cv.Mat())
  cv.resize(roh, klein, new cv.Size(w, h), 0, 0, cv.INTER_AREA)
  const rgb = merke(new cv.Mat())
  cv.cvtColor(klein, rgb, cv.COLOR_RGBA2RGB)
  return { rgb, w, h }
}

export function ordne(pts) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4, cy = pts.reduce((s, p) => s + p[1], 0) / 4
  return [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx))
}

function flaeche(pts) {
  let s = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % pts.length]
    s += x1 * y2 - x2 * y1
  }
  return Math.abs(s) / 2
}

function istKonvex(pts) {
  let vz = 0
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % 4], [cx, cy] = pts[(i + 2) % 4]
    const k = (bx - ax) * (cy - by) - (by - ay) * (cx - bx)
    if (k === 0) return false
    if (vz === 0) vz = Math.sign(k); else if (Math.sign(k) !== vz) return false
  }
  return true
}

function relativ(pts, w, h) {
  const k = (v) => Math.min(1, Math.max(0, v))
  return ordne(pts).map(([x, y]) => ({ x: k(x / w), y: k(y / h) }))
}

// ── Linien-Suche (v2-Grundlage) ─────────────────────────────────────────────

const V2_STANDARD = {
  kante: 640, blur: 5, canny: [40, 120], houghSchwelle: 30, minLaenge: 0.08, luecke: 8,
  jeFamilie: 14, minAbstand: 0.15, minFlaeche: 0.08, flaechenGewicht: 0.35, toleranz: 2,
  farbe: true,
}

function kantenbild(cv, rgb, merke, p) {
  const weich = merke(new cv.Mat())
  cv.GaussianBlur(rgb, weich, new cv.Size(p.blur, p.blur), 0)
  const aus = merke(new cv.Mat())
  if (p.farbe) {
    const kanaele = merke(new cv.MatVector())
    cv.split(weich, kanaele)
    for (let i = 0; i < 3; i++) {
      const k = kanaele.get(i); merke(k)
      const e = merke(new cv.Mat())
      cv.Canny(k, e, p.canny[0], p.canny[1])
      if (i === 0) e.copyTo(aus); else cv.bitwise_or(aus, e, aus)
    }
  } else {
    const grau = merke(new cv.Mat())
    cv.cvtColor(weich, grau, cv.COLOR_RGB2GRAY)
    cv.Canny(grau, aus, p.canny[0], p.canny[1])
  }
  return aus
}

function stuetzKarte(cv, kanten, merke, tol) {
  const d = merke(new cv.Mat())
  const kern = merke(cv.Mat.ones(2 * tol + 1, 2 * tol + 1, cv.CV_8U))
  cv.dilate(kanten, d, kern)
  return { data: d.data, w: d.cols, h: d.rows }
}

function findeLinien(cv, kanten, w, h, merke, p) {
  const seg = merke(new cv.Mat())
  const minL = p.minLaenge * Math.min(w, h)
  cv.HoughLinesP(kanten, seg, 1, Math.PI / 180, p.houghSchwelle, minL, p.luecke)
  const diag = Math.hypot(w, h)
  const segmente = []
  const anzahl = seg.data32S.length / 4   // OpenCV 5: 1 x N (früher N x 1) – darum über die Daten zählen
  for (let i = 0; i < anzahl; i++) {
    const [x1, y1, x2, y2] = seg.data32S.subarray(i * 4, i * 4 + 4)
    let th = Math.atan2(y2 - y1, x2 - x1); if (th < 0) th += Math.PI; if (th >= Math.PI) th -= Math.PI
    const phi = th + Math.PI / 2
    let rho = x1 * Math.cos(phi) + y1 * Math.sin(phi)
    segmente.push({ th, rho, len: Math.hypot(x2 - x1, y2 - y1) })
  }
  segmente.sort((a, b) => b.len - a.len)
  // Bündeln: gleiche Richtung (±2°) und gleicher Abstand (±1 % Diagonale)
  const geraden = []
  for (const s of segmente) {
    const g = geraden.find((g) => {
      let dth = Math.abs(g.th - s.th); let rho = s.rho
      if (dth > Math.PI / 2) { dth = Math.PI - dth; rho = -rho }   // Richtung über 0/180° gekippt
      return dth < (2 * Math.PI) / 180 && Math.abs(g.rho - rho) < 0.01 * diag
    })
    if (g) g.gewicht += s.len; else geraden.push({ th: s.th, rho: s.rho, gewicht: s.len })
  }
  geraden.sort((a, b) => b.gewicht - a.gewicht)
  const waag = [], senk = []
  for (const g of geraden) {
    const nahWaag = Math.abs(Math.sin(g.th)) < Math.SQRT1_2
    const ziel = nahWaag ? waag : senk
    if (ziel.length < p.jeFamilie) ziel.push(g)
  }
  return { waag, senk }
}

function schnitt(g1, g2) {
  const a1 = Math.cos(g1.th + Math.PI / 2), b1 = Math.sin(g1.th + Math.PI / 2)
  const a2 = Math.cos(g2.th + Math.PI / 2), b2 = Math.sin(g2.th + Math.PI / 2)
  const det = a1 * b2 - a2 * b1
  if (Math.abs(det) < 1e-9) return null
  return [(g1.rho * b2 - g2.rho * b1) / det, (a1 * g2.rho - a2 * g1.rho) / det]
}

/** Anteil der Strecke a->b, der auf (aufgeweiteten) Kantenpixeln liegt. */
function seitenStuetze(a, b, st) {
  const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2))
  let treffer = 0, gezaehlt = 0
  for (let i = 0; i <= n; i++) {
    const x = Math.round(a[0] + (b[0] - a[0]) * i / n), y = Math.round(a[1] + (b[1] - a[1]) * i / n)
    if (x < 0 || y < 0 || x >= st.w || y >= st.h) continue
    gezaehlt++
    if (st.data[y * st.w + x]) treffer++
  }
  return gezaehlt ? treffer / (n + 1) : 0
}

// ── Formregeln + Bildrand als Kandidat (v3-Grundlage) ───────────────────────

const V3_STANDARD = { ...V2_STANDARD, maxParallel: 18, minWinkel: 55, randStuetze: 0.45, rand: true }

function richtung(a, b) { return Math.atan2(b[1] - a[1], b[0] - a[0]) }
function winkelDiff(a, b) {   // ungerichtete Linien, 0..90°
  let d = Math.abs(a - b) % Math.PI; if (d > Math.PI / 2) d = Math.PI - d; return d * 180 / Math.PI
}
function istRandSeite(a, b, w, h) {
  const nah = (v, z) => Math.abs(v - z) < 1.5
  return (nah(a[0], 0) && nah(b[0], 0)) || (nah(a[0], w - 1) && nah(b[0], w - 1)) ||
         (nah(a[1], 0) && nah(b[1], 0)) || (nah(a[1], h - 1) && nah(b[1], h - 1))
}

// ── v4: Hintergrundmodell (grobe Lage) ──────────────────────────────────────
// Hintergrund: Farben des Bildrands (Tisch, Boden) per k-means. Ein gutes Viereck enthält
// innen wenig Hintergrund und lässt außen wenig Vordergrund liegen.

const V4_STANDARD = { ...V3_STANDARD, regionGewicht: 1, bgSchwelle: 28, k: 5, innenkante: false,
  innenMin: 0.004, innenMax: 0.09, innenStuetze: 0.6, jeFamilie: 16 }

// Am Messplatz ruft v5 die grobe Stufe immer mit innenkante: false; die Innenkante
// (DVD-Hüllen) wirkt nur in der Feinjustierung. Darum fehlt hier v4s eigener Innenkanten-Schritt.
function v4grob(cv, bild, merke, p) {
  const { rgb, w, h } = arbeitsbild(cv, bild, merke, p.kante)
  const kanten = kantenbild(cv, rgb, merke, p)
  const linien = findeLinien(cv, kanten, w, h, merke, { ...p, jeFamilie: 200 })
  const kandidaten = { waag: linien.waag.slice(0, p.jeFamilie), senk: linien.senk.slice(0, p.jeFamilie) }
  if (p.rand) {
    kandidaten.waag.push({ th: 0, rho: 0, rand: true }, { th: 0, rho: h - 1, rand: true })
    kandidaten.senk.push({ th: Math.PI / 2, rho: 0, rand: true }, { th: Math.PI / 2, rho: -(w - 1), rand: true })
  }
  const stuetze = stuetzKarte(cv, kanten, merke, p.toleranz)
  const region = p.regionGewicht > 0 ? hintergrund(cv, rgb, merke, w, h, p) : null
  const best = besteVierecke4(kandidaten, w, h, stuetze, region, p)
  if (!best) return { ecken: null, guete: 0, info: {} }
  return { ecken: relativ(best.pts, w, h), guete: best.guete,
    info: { score: +best.score.toFixed(3), stuetze: +best.stuetze.toFixed(2), region: +(best.region ?? 1).toFixed(2) } }
}

/** Raster von Stichproben (ca. 48 px lange Kante): Koordinaten im Arbeitsbild + "ist Hintergrund". */
function hintergrund(cv, rgb, merke, w, h, p) {
  const f = 48 / Math.max(w, h)
  const gw = Math.max(8, Math.round(w * f)), gh = Math.max(8, Math.round(h * f))
  const klein = merke(new cv.Mat())
  cv.resize(rgb, klein, new cv.Size(gw, gh), 0, 0, cv.INTER_AREA)
  const d = klein.data
  // Randproben (äußerster Ring) -> k-means (einfach, deterministisch)
  const rand = []
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    if (x === 0 || y === 0 || x === gw - 1 || y === gh - 1) { const i = (y * gw + x) * 3; rand.push([d[i], d[i + 1], d[i + 2]]) }
  }
  const zentren = kmeans(rand, p.k)
  const punkte = []
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
    const i = (y * gw + x) * 3
    let min = Infinity
    for (const c of zentren) min = Math.min(min, Math.hypot(d[i] - c[0], d[i + 1] - c[1], d[i + 2] - c[2]))
    punkte.push({ x: (x + 0.5) / gw * w, y: (y + 0.5) / gh * h, bg: min < p.bgSchwelle })
  }
  return punkte
}

function kmeans(daten, k) {
  if (daten.length <= k) return daten.map((x) => [...x])
  let z = Array.from({ length: k }, (_, i) => [...daten[Math.floor(i * daten.length / k)]])
  for (let it = 0; it < 10; it++) {
    const sum = z.map(() => [0, 0, 0, 0])
    for (const v of daten) {
      let bi = 0, bd = Infinity
      z.forEach((c, i) => { const dd = (v[0] - c[0]) ** 2 + (v[1] - c[1]) ** 2 + (v[2] - c[2]) ** 2; if (dd < bd) { bd = dd; bi = i } })
      const s = sum[bi]; s[0] += v[0]; s[1] += v[1]; s[2] += v[2]; s[3]++
    }
    z = z.map((c, i) => sum[i][3] ? [sum[i][0] / sum[i][3], sum[i][1] / sum[i][3], sum[i][2] / sum[i][3]] : c)
  }
  return z
}

function innerhalb(pts, x, y) {   // konvex, geordnet
  let vz = 0
  for (let i = 0; i < 4; i++) {
    const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % 4]
    const k = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
    if (k === 0) continue
    if (vz === 0) vz = Math.sign(k); else if (Math.sign(k) !== vz) return false
  }
  return true
}

function regionWert(pts, region) {
  let inFg = 0, inN = 0, ausBg = 0, ausN = 0
  for (const q of region) {
    if (innerhalb(pts, q.x, q.y)) { inN++; if (!q.bg) inFg++ } else { ausN++; if (q.bg) ausBg++ }
  }
  const innen = inN ? inFg / inN : 0
  const aussen = ausN >= region.length * 0.03 ? ausBg / ausN : 1
  return innen * aussen
}

function viereckAusLinien(gw1, gw2, gs1, gs2, w, h, p) {
  const ecken = [schnitt(gw1, gs1), schnitt(gw1, gs2), schnitt(gw2, gs2), schnitt(gw2, gs1)]
  if (ecken.some((e) => !e)) return null
  if (ecken.some(([x, y]) => x < -0.02 * w || x > 1.02 * w || y < -0.02 * h || y > 1.02 * h)) return null
  const pts = ordne(ecken).map(([x, y]) => [Math.min(w - 1, Math.max(0, x)), Math.min(h - 1, Math.max(0, y))])
  if (!istKonvex(pts)) return null
  const a = flaeche(pts) / (w * h)
  if (a < p.minFlaeche) return null
  const breite = Math.min(Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), Math.hypot(pts[2][0] - pts[3][0], pts[2][1] - pts[3][1]))
  const hoehe = Math.min(Math.hypot(pts[3][0] - pts[0][0], pts[3][1] - pts[0][1]), Math.hypot(pts[2][0] - pts[1][0], pts[2][1] - pts[1][1]))
  if (breite < p.minAbstand * w || hoehe < p.minAbstand * h) return null
  for (let s = 0; s < 4; s++) {
    const d = winkelDiff(richtung(pts[s], pts[(s + 1) % 4]), richtung(pts[(s + 1) % 4], pts[(s + 2) % 4]))
    if (d < p.minWinkel) return null
  }
  return { pts, a }
}

function seitenWerte(pts, w, h, st, p) {
  return [0, 1, 2, 3].map((s) => {
    const A = pts[s], B = pts[(s + 1) % 4]
    return istRandSeite(A, B, w, h) ? p.randStuetze : seitenStuetze(A, B, st)
  })
}

function besteVierecke4(linien, w, h, st, region, p) {
  const { waag, senk } = linien
  const roh = []
  for (let i = 0; i < waag.length; i++) for (let j = i + 1; j < waag.length; j++) {
    if (winkelDiff(waag[i].th, waag[j].th) > p.maxParallel) continue
    for (let k = 0; k < senk.length; k++) for (let l = k + 1; l < senk.length; l++) {
      if (winkelDiff(senk[k].th, senk[l].th) > p.maxParallel) continue
      const v = viereckAusLinien(waag[i], waag[j], senk[k], senk[l], w, h, p)
      if (!v) continue
      const seiten = seitenWerte(v.pts, w, h, st, p)
      const mittel = seiten.reduce((x, y) => x + y, 0) / 4, min = Math.min(...seiten)
      const stuetze = 0.5 * mittel + 0.5 * min
      roh.push({ ...v, stuetze, seiten, basis: stuetze * Math.pow(v.a, p.flaechenGewicht) })
    }
  }
  if (!roh.length) return null
  roh.sort((x, y) => y.basis - x.basis)
  const grenze = roh[0].basis * 0.6
  let best = null
  for (const c of roh) {
    if (c.basis < grenze) break
    c.region = region ? regionWert(c.pts, region) : 1
    c.score = c.basis * Math.pow(c.region, p.regionGewicht)
    c.guete = c.stuetze * Math.sqrt(c.region)
    if (!best || c.score > best.score) best = c
  }
  return best
}

// ── v5: v4 + Feinjustierung jeder Seite auf höherer Auflösung ────────────────
// Je Seite ~40 Querschnitte senkrecht zur Seite; auf jedem die Stelle des stärksten
// Helligkeitssprungs in Richtung der Seiten-Normalen suchen; durch diese Punkte eine Gerade legen
// (robust: Ausreißer weg, dann Kleinste Quadrate). Mit innenkante: auf jedem Querschnitt die
// innerste Stelle nehmen, deren Sprung mindestens innenAnteil des stärksten erreicht.

// minWinkel 78 statt 55 (Runde 3, 03.12.2026): weniger „daneben“ in allen Quellen, „sitzt“/„≤ 4 %“ unverändert.
// maxParallel bleibt 18 – strenger kostet bei schräg fotografierten Schachteln deutlich.
export const V5_STANDARD = { ...V4_STANDARD, randStuetze: 0.35, flaechenGewicht: 0.25, regionGewicht: 0.5,
  feinKante: 1600, feinSuche: 0.012, feinInnen: 0.02, innenAnteil: 0.45, feinProben: 40, minWinkel: 78 }

function v5(cv, bild, merke, opt) {
  const p = { ...V5_STANDARD, ...(opt.parameter || {}) }
  const grob = v4grob(cv, bild, merke, { ...p, innenkante: false })
  return verfeinere(cv, bild, merke, grob, p)
}

function verfeinere(cv, bild, merke, grob, p) {
  if (!grob.ecken) return grob
  const { rgb, w, h } = arbeitsbild(cv, bild, merke, p.feinKante)
  const grau = merke(new cv.Mat())
  cv.cvtColor(rgb, grau, cv.COLOR_RGB2GRAY)
  cv.GaussianBlur(grau, grau, new cv.Size(3, 3), 0)
  const gx = merke(new cv.Mat()), gy = merke(new cv.Mat())
  cv.Sobel(grau, gx, cv.CV_32F, 1, 0, 3)
  cv.Sobel(grau, gy, cv.CV_32F, 0, 1, 3)
  const G = { x: gx.data32F, y: gy.data32F, grau: grau.data, w, h }
  const pts = grob.ecken.map((e) => [e.x * (w - 1), e.y * (h - 1)])
  const diag = Math.hypot(w, h)
  const mx = pts.reduce((s, q) => s + q[0], 0) / 4, my = pts.reduce((s, q) => s + q[1], 0) / 4
  const geraden = []
  let verfeinert = 0
  for (let s = 0; s < 4; s++) {
    const A = pts[s], B = pts[(s + 1) % 4]
    const g = (istRandSeite(A, B, w, h) ? null : feineGerade(A, B, mx, my, G, diag, p))
    if (g) verfeinert++
    geraden.push(g || geradeDurch(A, B))
  }
  const neu = []
  for (let s = 0; s < 4; s++) {
    const e = schnittPV(geraden[(s + 3) % 4], geraden[s])   // Ecke s liegt zwischen Seite s-1 und Seite s
    if (!e) return grob
    neu.push(e)
  }
  // Sicherheitsnetz: weicht die Feinjustierung zu weit ab, die grobe Lösung behalten
  const weit = neu.some((e, i) => Math.hypot(e[0] - pts[i][0], e[1] - pts[i][1]) > diag * 0.05)
  if (weit || !istKonvex(neu)) return { ...grob, info: { ...grob.info, fein: 'verworfen' } }
  return { ecken: relativ(neu, w - 1, h - 1), guete: grob.guete, info: { ...grob.info, fein: verfeinert } }
}

function geradeDurch(A, B) { return { p: A, v: [B[0] - A[0], B[1] - A[1]] } }

function schnittPV(g1, g2) {   // Geraden als Punkt + Richtung
  const det = g1.v[0] * g2.v[1] - g1.v[1] * g2.v[0]
  if (Math.abs(det) < 1e-9) return null
  const dx = g2.p[0] - g1.p[0], dy = g2.p[1] - g1.p[1]
  const t = (dx * g2.v[1] - dy * g2.v[0]) / det
  return [g1.p[0] + t * g1.v[0], g1.p[1] + t * g1.v[1]]
}

function feineGerade(A, B, mx, my, G, diag, p) {
  const len = Math.hypot(B[0] - A[0], B[1] - A[1])
  if (len < 10) return null
  const ux = (B[0] - A[0]) / len, uy = (B[1] - A[1]) / len
  let nx = -uy, ny = ux   // Normale; nach außen drehen
  const cx = (A[0] + B[0]) / 2, cy = (A[1] + B[1]) / 2
  if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny }
  const aussen = Math.round(diag * p.feinSuche)
  const innen = Math.round(diag * (p.innenkante ? p.feinInnen : p.feinSuche))
  const treffer = []
  for (let k = 0; k < p.feinProben; k++) {
    const t = 0.08 + 0.84 * k / (p.feinProben - 1)
    const bx = A[0] + (B[0] - A[0]) * t, by = A[1] + (B[1] - A[1]) * t
    const profil = [], helle = []
    let max = 0
    for (let d = -innen; d <= aussen; d++) {
      const x = Math.round(bx + nx * d), y = Math.round(by + ny * d)
      if (x < 1 || y < 1 || x >= G.w - 1 || y >= G.h - 1) { profil.push(0); helle.push(-1); continue }
      const i = y * G.w + x
      const v = Math.abs(G.x[i] * nx + G.y[i] * ny)
      profil.push(v)
      helle.push(G.grau ? G.grau[i] : -1)
      if (v > max) max = v
    }
    if (max < 40) continue   // kein klarer Sprung auf diesem Querschnitt
    let wahl = profil.indexOf(max)
    if (p.innenkante && p.innenStreifen && G.grau) {
      // Streifen-Regel: von der äußeren Kante nach innen die erste deutliche Kante, vor der ein
      // gleichmäßiger Streifen liegt (Plastikrand/Blu-ray-Streifen).
      const aussenJ = wahl
      for (let j = aussenJ - 4; j >= 0; j--) {
        if (!(profil[j] >= max * p.innenAnteil && profil[j] >= profil[Math.max(0, j - 1)] && profil[j] >= profil[j + 1])) continue
        const stueck = helle.slice(j + 2, aussenJ - 1).filter((v) => v >= 0)
        if (stueck.length < 2) continue
        const m = stueck.reduce((a, b) => a + b, 0) / stueck.length
        const sd = Math.sqrt(stueck.reduce((a, b) => a + (b - m) ** 2, 0) / stueck.length)
        if (sd <= p.innenStreifen) { wahl = j; break }
      }
    } else if (p.innenkante) {
      // von der stärksten (äußeren) Kante aus nach innen: nächste lokale Spitze über der Schwelle
      for (let j = wahl - 3; j >= 0; j--) {
        if (profil[j] >= max * p.innenAnteil && profil[j] >= profil[j - 1 < 0 ? 0 : j - 1] && profil[j] >= profil[j + 1]) { wahl = j; break }
      }
    }
    if (wahl < 0) continue
    const d = wahl - innen
    treffer.push([bx + nx * d, by + ny * d, d])
  }
  if (treffer.length < p.feinProben * 0.4) return null
  // Ausreißer: Abstand zum Median-Versatz > 3 px weg, dann Gerade per Kleinste Quadrate (Hauptachse)
  const ds = treffer.map((q) => q[2]).sort((a, b) => a - b)
  const med = ds[Math.floor(ds.length / 2)]
  const gut = treffer.filter((q) => Math.abs(q[2] - med) <= 3)
  if (gut.length < p.feinProben * 0.3) return null
  const sx = gut.reduce((s, q) => s + q[0], 0) / gut.length, sy = gut.reduce((s, q) => s + q[1], 0) / gut.length
  let xx = 0, xy = 0, yy = 0
  for (const [x, y] of gut) { xx += (x - sx) ** 2; xy += (x - sx) * (y - sy); yy += (y - sy) ** 2 }
  const winkel = 0.5 * Math.atan2(2 * xy, xx - yy)
  const v = [Math.cos(winkel), Math.sin(winkel)]
  if (Math.abs(v[0] * ux + v[1] * uy) < Math.cos(5 * Math.PI / 180)) return null   // Richtung kippt -> lieber nicht
  return { p: [sx, sy], v }
}
