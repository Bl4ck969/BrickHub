// Licht & Farbe des Cover-Editors (Häppchen 2, 02.12.2026): eine Rechnung je
// Pixel, die Vorschau UND Export durchlaufen — was man sieht, wird gespeichert.
// Früher übernahm das `ctx.filter` (CSS-Filter); der kennt weder Schatten,
// Wärme noch einzelne Farbtöne, und Safari unterstützte ihn lange nicht.
//
// Reihenfolge je Pixel (fest):
// Weißabgleich (Wärme/Tönung) → Helligkeit → Kontrast [je Kanal, Tabelle]
// → Schatten aufhellen [nach Luminanz, der Farbton bleibt]
// → Sättigung → einzelne Farbtöne [im HSL-Raum]
//
// Alle Regler stehen als ganze Zahlen im Rezept (−100..100, Schatten 0..100).
// Reine Rechnung ohne Leinwand — geprüft in `farbe.test.js`.

export const FARBTOENE = ['rot', 'orange', 'gelb', 'gruen', 'tuerkis', 'blau', 'lila', 'magenta']

/** Mitte jedes Farbtons in Grad; dazwischen wird linear überblendet. */
const MITTE = {
  rot: 0,
  orange: 30,
  gelb: 60,
  gruen: 120,
  tuerkis: 180,
  blau: 225,
  lila: 270,
  magenta: 315,
}

/** Die einfachen Regler (alles außer den Einzelfarben). */

const KEINE_EINZELFARBE = { farbton: 0, saettigung: 0, helligkeit: 0 }

export const KEINE_EINZELFARBEN = Object.fromEntries(FARBTOENE.map(f => [f, KEINE_EINZELFARBE]))

export const KEIN_LICHT = {
  helligkeit: 0,
  kontrast: 0,
  schatten: 0,
  saettigung: 0,
  waerme: 0,
  toenung: 0,
  einzeln: KEINE_EINZELFARBEN,
}

export function einzelfarbeWirksam(e) {
  return e.farbton !== 0 || e.saettigung !== 0 || e.helligkeit !== 0
}

export function einzelnWirksam(l) {
  return FARBTOENE.some(f => einzelfarbeWirksam(l.einzeln[f]))
}

export function lichtWirksam(l) {
  return l.waerme !== 0 || l.toenung !== 0 || farbeOhneWbWirksam(l)
}

function farbeOhneWbWirksam(l) {
  return l.helligkeit !== 0 || l.kontrast !== 0 || l.schatten !== 0 || l.saettigung !== 0 || einzelnWirksam(l)
}

// ── Weißabgleich ──

/** Stärke von Wärme/Tönung bei ±100: Verstärkung je Kanal um ±40 %. */
const WB = 0.4

/**
 * Verstärkung je Kanal [r, g, b]; auf gleiche Luminanz normiert. Ein Kanal
 * über 1 läuft bei Weiß an die Grenze — Weiß wird mit Wärme + also leicht
 * gelblich, nicht neutral. Für „wärmer" gewollt.
 */
export function wbFaktoren(waerme, toenung) {
  const w = (waerme / 100) * WB
  const t = (toenung / 100) * WB
  const r = 1 + w
  const g = 1 - t
  const b = 1 - w
  const n = 0.299 * r + 0.587 * g + 0.114 * b
  return [r / n, g / n, b / n]
}

/**
 * Pipette: Wärme und Tönung, mit denen die Farbe (r, g, b) grau wird.
 * `null`, wenn die Stelle zu dunkel ist, um daraus etwas abzuleiten.
 * Die Werte sind ABSOLUT — die Pipette zweimal auf dieselbe Stelle ergibt
 * dasselbe (gemessen wird vor dem Weißabgleich).
 */
export function weissabgleich(r, g, b) {
  if (r < 8 || g < 8 || b < 8) return null
  // Gesucht: r·(1+a) = b·(1−a) und r·(1+a) = g·(1−c)
  const a = (b - r) / (b + r)
  const c = 1 - ((1 + a) * r) / g
  const auf100 = (x) => Math.max(-100, Math.min(100, Math.round((x / WB) * 100)))
  return { waerme: auf100(a), toenung: auf100(c) }
}

/** Mittelwert der Farbe um (x, y) in einem Quadrat mit Radius `radius` (px). */
export function mittelwert(
  d,
  x,
  y,
  radius = 2,
) {
  const cx = Math.round(x)
  const cy = Math.round(y)
  let r = 0
  let g = 0
  let b = 0
  let n = 0
  for (let j = Math.max(0, cy - radius); j <= Math.min(d.height - 1, cy + radius); j++) {
    for (let i = Math.max(0, cx - radius); i <= Math.min(d.width - 1, cx + radius); i++) {
      const k = (j * d.width + i) * 4
      r += d.data[k]
      g += d.data[k + 1]
      b += d.data[k + 2]
      n++
    }
  }
  return n ? [r / n, g / n, b / n] : [0, 0, 0]
}

// ── Tonwerte ──

/** Helligkeit als Gamma (Lichter laufen nicht aus), Kontrast um die Mitte. x, Ergebnis: 0..1 */
export function ton(x, helligkeit, kontrast) {
  let y = helligkeit === 0 ? x : Math.pow(Math.max(0, x), Math.pow(2, -helligkeit / 100))
  if (kontrast !== 0) y = 0.5 + (y - 0.5) * (1 + kontrast / 100)
  return Math.min(1, Math.max(0, y))
}

/** Aufhellung dunkler Töne: stark in den Schatten, kaum in den Lichtern, Schwarz bleibt schwarz. */
export function schattenKurve(l, schatten) {
  return Math.min(1, l + (schatten / 100) * 2 * l * (1 - l) ** 3)
}

function kanalTabellen(l) {
  const f = wbFaktoren(l.waerme, l.toenung)
  return f.map(k => {
    const t = new Uint8ClampedArray(256)
    for (let v = 0; v < 256; v++) t[v] = ton(Math.min(1, (v / 255) * k), l.helligkeit, l.kontrast) * 255
    return t
  })
}

/** Faktor je Luminanzstufe 0..255 (Luminanz in ganzen Stufen). */
function schattenTabelle(schatten) {
  const t = new Float32Array(256)
  t[0] = 1
  for (let v = 1; v < 256; v++) t[v] = schattenKurve(v / 255, schatten) / (v / 255)
  return t
}

/** Je Grad Farbton: [Δ Farbton in Grad, Δ Sättigung, Δ Helligkeit] (−1..1), überblendet zwischen den Mitten. */
export function farbtonTabelle(einzeln) {
  const t = new Float32Array(360 * 3)
  const mitten = FARBTOENE.map(f => MITTE[f])
  for (let grad = 0; grad < 360; grad++) {
    let i = mitten.length - 1
    for (let k = 0; k < mitten.length; k++) if (mitten[k] <= grad) i = k
    const j = (i + 1) % mitten.length
    const von = mitten[i]
    const bis = j === 0 ? 360 : mitten[j]
    const u = (grad - von) / (bis - von)
    const a = einzeln[FARBTOENE[i]]
    const b = einzeln[FARBTOENE[j]]
    t[grad * 3] = ((a.farbton * (1 - u) + b.farbton * u) / 100) * 30
    t[grad * 3 + 1] = (a.saettigung * (1 - u) + b.saettigung * u) / 100
    t[grad * 3 + 2] = (a.helligkeit * (1 - u) + b.helligkeit * u) / 100
  }
  return t
}

function hueZuKanal(p, q, t) {
  if (t < 0) t += 1
  if (t > 1) t -= 1
  if (t < 1 / 6) return p + (q - p) * 6 * t
  if (t < 1 / 2) return q
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6
  return p
}

/**
 * Wendet das Licht auf RGBA-Daten an (an Ort und Stelle). Alpha bleibt.
 * Ohne wirksame Regler bleibt jedes Byte, wie es ist.
 */
export function farbeAnwenden(d, l) {
  if (!lichtWirksam(l)) return
  const [tr, tg, tb] = kanalTabellen(l)
  const sch = l.schatten !== 0 ? schattenTabelle(l.schatten) : null
  const s = 1 + l.saettigung / 100
  const hsl = einzelnWirksam(l) ? farbtonTabelle(l.einzeln) : null
  const nurTabellen = !sch && s === 1 && !hsl

  for (let i = 0; i < d.length; i += 4) {
    let r = tr[d[i]]
    let g = tg[d[i + 1]]
    let b = tb[d[i + 2]]
    if (!nurTabellen) {
      if (sch) {
        const f = sch[Math.round(0.299 * r + 0.587 * g + 0.114 * b)]
        r *= f
        g *= f
        b *= f
      }
      if (s !== 1) {
        const y = 0.299 * r + 0.587 * g + 0.114 * b
        r = y + (r - y) * s
        g = y + (g - y) * s
        b = y + (b - y) * s
      }
      if (hsl) {
        r = r < 0 ? 0 : r > 255 ? 255 : r
        g = g < 0 ? 0 : g > 255 ? 255 : g
        b = b < 0 ? 0 : b > 255 ? 255 : b
        const max = r > g ? (r > b ? r : b) : g > b ? g : b
        const min = r < g ? (r < b ? r : b) : g < b ? g : b
        const c = max - min
        // Fast graue Pixel bleiben unberührt (sonst färbte Rauschen sich ein);
        // die volle Wirkung ab 20 % Buntheit.
        if (c >= 1) {
          let h = max === r ? ((g - b) / c) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4
          h *= 60
          if (h < 0) h += 360
          const k = Math.min(1, c / 51)
          const x = (Math.min(359, Math.floor(h))) * 3
          const dh = hsl[x] * k
          const ds = hsl[x + 1] * k
          const dl = hsl[x + 2] * k
          if (dh !== 0 || ds !== 0 || dl !== 0) {
            let L = (max + min) / 510
            let S = c / 255 / (1 - Math.abs(2 * L - 1) || 1)
            S = Math.min(1, Math.max(0, S * (1 + ds)))
            L = dl > 0 ? L + (1 - L) * dl * 0.5 : L + L * dl * 0.5
            const H = (((h + dh) % 360) + 360) % 360 / 360
            const q = L < 0.5 ? L * (1 + S) : L + S - L * S
            const p = 2 * L - q
            r = hueZuKanal(p, q, H + 1 / 3) * 255
            g = hueZuKanal(p, q, H) * 255
            b = hueZuKanal(p, q, H - 1 / 3) * 255
          }
        }
      }
    }
    d[i] = r
    d[i + 1] = g
    d[i + 2] = b
  }
}

// ── Auto ──

/** Helligkeit von 0..255 — dieselbe Gewichtung wie oben. */
const luma = (d, k) => 0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2]

/**
 * „Auto" für Licht: Helligkeit, Kontrast und Schatten aus der Verteilung der
 * Helligkeiten — dunkelste 1 % gegen Schwarz, hellste 1 % gegen Weiß, Mitte
 * gegen Mittelgrau. Kleine Änderungen werden bevorzugt.
 */
export function autoLicht(d) {
  const hist = new Uint32Array(256)
  const pixel = d.length / 4
  const schritt = Math.max(1, Math.floor(pixel / 200_000))
  let n = 0
  for (let p = 0; p < pixel; p += schritt) {
    hist[Math.round(luma(d, p * 4))]++
    n++
  }
  if (n === 0) return { helligkeit: 0, kontrast: 0, schatten: 0 }
  const quantil = (q) => {
    const ziel = q * n
    let summe = 0
    for (let v = 0; v < 256; v++) {
      summe += hist[v]
      if (summe >= ziel) return v / 255
    }
    return 1
  }
  const p1 = quantil(0.01)
  const p25 = quantil(0.25)
  const p50 = quantil(0.5)
  const p99 = quantil(0.99)

  let beste = { helligkeit: 0, kontrast: 0, kosten: Infinity }
  for (let h = -60; h <= 60; h += 2) {
    for (let k = -30; k <= 80; k += 2) {
      const kosten =
        (ton(p1, h, k) - 0.02) ** 2 +
        (ton(p99, h, k) - 0.98) ** 2 +
        0.5 * (ton(p50, h, k) - 0.5) ** 2 +
        5e-6 * (h * h + k * k)
      if (kosten < beste.kosten) beste = { helligkeit: h, kontrast: k, kosten }
    }
  }
  const mitte = ton(p25, beste.helligkeit, beste.kontrast)
  const schatten = mitte < 0.22 ? Math.round(Math.min(50, (0.22 - mitte) * 250)) : 0
  return { helligkeit: beste.helligkeit, kontrast: beste.kontrast, schatten }
}
