// Die Bühne des Cover-Editors: zeigt das Bild, nimmt Maus, Finger und Rad
// entgegen und zeichnet Ecken, Zuschnitt und Lupe darüber.
//
// Alles läuft über Pointer Events — Maus, Stift und Finger auf einem Weg:
// - links/Finger auf einem Griff (Ecke, Kantenmitte, Zuschnitt) = ziehen
// - links/Finger auf freier Fläche, mittlere oder rechte Taste, Leertaste +
//   Ziehen = verschieben (das Kontextmenü ist unterdrückt)
// - zweiter Finger = Zoom zum Fingermittelpunkt + verschieben; eine laufende
//   Ein-Finger-Geste endet dabei
// - Rad = Zoom zum Zeiger, Doppelklick/-tipp = einpassen
// Die EINE Umrechnung Zeiger → Bühne steht in `punkt`, die Bühne → Bild in
// `zuBild` (geometrie.ts, mit Einheitstest).
//
// EINE Ansicht (AMB-34, Andreas' Handprobe 02.12.2026): Die Bühne zeigt in
// JEDEM Werkzeug dasselbe Bild — das entzerrte Ergebnis mit Licht & Farbe,
// der Zuschnitt als abgedunkelter Rand. Das Werkzeug bestimmt nur, was Ziehen
// bewirkt. Früher zeigte jedes Werkzeug ein eigenes Bild (Ecken: Original,
// Zuschnitt: entzerrt mit Rahmen, Hand: zugeschnitten), und der Zuschnitt
// „erschien" erst beim Wechsel auf die Hand.
// - Ecken: Griffe auf den Ecken des ERGEBNISSES. Während des Ziehens bleibt
//   das Bild stehen, ein Viereck zeigt, was übrig bleibt; beim Loslassen
//   rechnet `eckenAusErgebnis` die neuen Ecken im Original aus (ein Schritt
//   im Verlauf), und das Bild wird neu entzerrt.
// - Zuschnitt: der Rahmen ist immer zu sehen, Griffe nur in diesem Werkzeug.

import { useEffect, useLayoutEffect, useRef, useState  } from 'react'
import { EyeIcon, MagnifyingGlassMinusIcon, MagnifyingGlassPlusIcon } from '@heroicons/react/24/outline'
import {
  abbilden,
  bildEcken,
  eckenAusErgebnis,
  eckenGueltig,
  einpassen,
  homographie,
  kantenMitten,
  lupenPlatz,
  naechsterPunkt,
  pinch,
  zieheZuschnitt,
  zoomeUm,
  zuBild,
  zuSchirm,
  zuschnittGriff
} from '../../lib/coverEditor/geometrie'
import { ECKEN_FARBEN, ECKEN_KURZ } from './eckenFarben'
import { SymbolEinpassen } from './Symbole'

const AKZENT = '#f0b429' // rail-accent
const BUEHNE_GRUND = '#0c121d' // = rail-ground (Leinwand braucht den Wert selbst)

const GRIFF_CURSOR = {
  ol: 'nwse-resize',
  ur: 'nwse-resize',
  or: 'nesw-resize',
  ul: 'nesw-resize',
  o: 'ns-resize',
  u: 'ns-resize',
  l: 'ew-resize',
  r: 'ew-resize',
  innen: 'move'
}

let zugZaehler = 0

export default function Buehne(p) {
  const rahmenRef = useRef(null)
  const canvasRef = useRef(null)
  const [groesse, setGroesse] = useState({ b: 0, h: 0 })
  const [ansicht, setAnsicht] = useState({ zoom: 1, x: 0, y: 0 })
  const [gezogen, setGezogen] = useState(false)
  /** Bildpunkt (px der angezeigten Stufe), den die Lupe vergrößert */
  const [lupe, setLupe] = useState(null)
  /** Laufendes Ziehen an Ecke/Kante: wohin die Ecken des Ergebnisses wandern (px von `bild`). Übernommen erst beim Loslassen. */
  const [zugViereck, setZugViereck] = useState(null)
  const zugViereckRef = useRef(null)
  const setzeZug = (v) => {
    zugViereckRef.current = v
    setZugViereck(v)
  }

  const zeiger = useRef(new Map())
  const geste = useRef(null)
  const tipp = useRef(null)
  const letzterTipp = useRef(null)

  const q = { x: 0, y: 0, b: p.bild?.width ?? 1, h: p.bild?.height ?? 1 }
  const rand = p.touch ? 28 : 36
  // Am Handy liegen die Zoomknöpfe rechts über der Bühne — das Bild wird links
  // davon eingepasst, sonst verdecken sie die Ecke unten rechts.
  const reserveRechts = p.touch ? 56 : 0
  const fit = () => einpassen(q.b, q.h, groesse.b - reserveRechts, groesse.h, rand)
  const zoomMin = fit().zoom * 0.5
  const zoomMax = Math.max(8 / p.skal, fit().zoom * 4)
  const trefferRadius = p.touch ? 26 : 14

  // ── Größe der Bühne ──
  useLayoutEffect(() => {
    const el = rahmenRef.current
    if (!el) return
    const messe = () => setGroesse({ b: el.clientWidth, h: el.clientHeight })
    messe()
    const ro = new ResizeObserver(messe)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // ── Einpassen ──
  // Neu eingepasst wird bei neuem Bild, Drehung, Ecken an/aus (`einpassKennung`)
  // und wenn sich die Bühne ändert — NICHT beim Werkzeugwechsel (dasselbe
  // Bild) und nicht, wenn nur das Ergebnis seine Größe ändert: Jede Ecke
  // ändert die entzerrte Größe, und ein Sprung auf „Einpassen" nach jedem Zug
  // oder Pfeiltastendruck machte genaues Arbeiten in der Vergrößerung
  // unmöglich (Review AMB-34). Nach einem Eckenzug legt `anker` die Ansicht
  // so, dass der losgelassene Griff unter dem Zeiger bleibt.
  // ⚠ Der Anker wird erst verbraucht, wenn danach ein neues Bild kommt.
  // `stufeEntzerrt`/`stufeFarbe` geben ohne Wirkung DASSELBE Objekt zurück —
  // einen Anker also nur setzen, wenn sich die Ecken wirklich ändern (`hoch`).
  const anker = useRef(null)
  const letztePassung = useRef('')
  const passSchluessel = `${p.einpassKennung}|${groesse.b}x${groesse.h}`
  useLayoutEffect(() => {
    if (!p.bild || groesse.b === 0) return
    const a = anker.current
    anker.current = null
    if (a) {
      letztePassung.current = passSchluessel
      const stelle = a.art === 'ecke' ? bildEcken(q.b, q.h)[a.n] : kantenMitten(bildEcken(q.b, q.h))[a.n]
      setAnsicht(v => ({ zoom: v.zoom, x: a.schirm.x - stelle.x * v.zoom, y: a.schirm.y - stelle.y * v.zoom }))
      return
    }
    if (letztePassung.current === passSchluessel) return
    letztePassung.current = passSchluessel
    setAnsicht(fit())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passSchluessel, p.bild, q.b, q.h])

  // Ändert sich das Bild WÄHREND eines Eckenzugs (Rückgängig per Tastatur),
  // passt das gezogene Viereck nicht mehr dazu: verwerfen statt mit falschem
  // Maß übernehmen (Review AMB-34).
  useEffect(() => {
    const g = geste.current
    if (g && (g.art === 'ecke' || g.art === 'kante')) {
      geste.current = null
      setzeZug(null)
      setLupe(null)
    }
  }, [p.bild, p.ecken])

  const mitte = () => ({ x: groesse.b / 2, y: groesse.h / 2 })
  p.steuerung.current = {
    einpassen: () => setAnsicht(fit()),
    einsZuEins: () => setAnsicht(a => zoomeUm(a, 1 / p.skal / a.zoom, mitte().x, mitte().y, zoomMin, zoomMax)),
    zoome: f => setAnsicht(a => zoomeUm(a, f, mitte().x, mitte().y, zoomMin, zoomMax)),
    verschiebe: (dx, dy) => setAnsicht(a => ({ ...a, x: a.x + dx, y: a.y + dy }))
  }

  // ── Umrechnungen ──
  /** Zeiger → Bühnenpunkt. Die einzige Stelle, die die Lage der Leinwand liest. */
  const punkt = (e) => {
    const r = canvasRef.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  /** Ecken des Ergebnisses (bzw. des laufenden Zugs) in px von `bild`. */
  const eckenBild = () => zugViereckRef.current ?? bildEcken(q.b, q.h)
  const eckenSchirm = () => eckenBild().map(e => zuSchirm(ansicht, e))
  const bildPunkt = (s) => zuBild(ansicht, s.x, s.y)
  const zuschnittPx = () => ({
    x: p.zuschnitt.x * q.b,
    y: p.zuschnitt.y * q.h,
    b: p.zuschnitt.b * q.b,
    h: p.zuschnitt.h * q.h
  })
  const zuschnittSchirm = () => {
    const r = zuschnittPx()
    const a = zuSchirm(ansicht, r)
    return { x: a.x, y: a.y, b: r.b * ansicht.zoom, h: r.h * ansicht.zoom }
  }

  // ── Zeichnen ──
  useEffect(() => {
    const c = canvasRef.current
    if (!c || groesse.b === 0) return
    const dpr = window.devicePixelRatio || 1
    const wb = Math.round(groesse.b * dpr)
    const wh = Math.round(groesse.h * dpr)
    if (c.width !== wb || c.height !== wh) {
      c.width = wb
      c.height = wh
    }
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, groesse.b, groesse.h)
    ctx.imageSmoothingQuality = 'high'

    if (p.vorher) {
      const a = einpassen(p.vorher.width, p.vorher.height, groesse.b, groesse.h, rand)
      ctx.drawImage(p.vorher, a.x, a.y, p.vorher.width * a.zoom, p.vorher.height * a.zoom)
      return
    }
    const bild = p.bild
    if (!bild) return

    // Licht & Farbe sind schon im Bild gerechnet (`stufeFarbe`) — kein
    // `ctx.filter`, sonst sähe die Vorschau anders aus als der Export.
    const zeichneBild = (a) => {
      ctx.drawImage(bild, q.x, q.y, q.b, q.h, a.x, a.y, q.b * a.zoom, q.h * a.zoom)
    }
    zeichneBild(ansicht)

    const bildRahmen = { x: ansicht.x, y: ansicht.y, b: q.b * ansicht.zoom, h: q.h * ansicht.zoom }
    const abdunkeln = (loch, deckung = 0.5) => {
      ctx.save()
      ctx.beginPath()
      ctx.rect(bildRahmen.x, bildRahmen.y, bildRahmen.b, bildRahmen.h)
      loch()
      ctx.fillStyle = `rgba(0,0,0,${deckung})`
      ctx.fill('evenodd')
      ctx.restore()
    }
    const drittel = (m) => {
      ctx.save()
      ctx.strokeStyle = 'rgba(255,255,255,0.22)'
      ctx.lineWidth = 1
      ctx.beginPath()
      for (const t of [1 / 3, 2 / 3]) {
        const a = abbilden(m, { x: t, y: 0 })
        const b = abbilden(m, { x: t, y: 1 })
        const c2 = abbilden(m, { x: 0, y: t })
        const d = abbilden(m, { x: 1, y: t })
        ctx.moveTo(a.x, a.y)
        ctx.lineTo(b.x, b.y)
        ctx.moveTo(c2.x, c2.y)
        ctx.lineTo(d.x, d.y)
      }
      ctx.stroke()
      ctx.restore()
    }
    const einheit = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }]

    // Zuschnitt: in JEDEM Werkzeug als abgedunkelter Rand zu sehen — er ist
    // Teil des Ergebnisses. Griffe nur im Zuschnitt-Werkzeug (unten). Beim
    // Ziehen einer Ecke ausgeblendet: dann gilt das Viereck.
    // ⚠ Der Zuschnitt ist RELATIV zum Ergebnis: Ändern sich die Ecken, bleibt
    // der Rahmen relativ stehen und liegt auf anderem Inhalt; nur das Format
    // hält `erzwingeFormat` (rezept.ts). So war es schon vor AMB-34 — es fällt
    // jetzt nur mehr auf, weil der Rahmen immer zu sehen ist.
    const r0 = zuschnittSchirm()
    const zuschnittVoll = p.zuschnitt.x <= 0 && p.zuschnitt.y <= 0 && p.zuschnitt.b >= 1 && p.zuschnitt.h >= 1
    if (p.modus !== 'zuschnitt' && !zugViereck && !zuschnittVoll) {
      abdunkeln(() => ctx.rect(r0.x, r0.y, r0.b, r0.h), 0.72)
      ctx.save()
      ctx.strokeStyle = 'rgba(255,255,255,0.7)'
      ctx.lineWidth = 1
      ctx.strokeRect(r0.x, r0.y, r0.b, r0.h)
      ctx.restore()
    }

    if (p.modus === 'ecken') {
      const s = eckenSchirm()
      if (zugViereck) {
        abdunkeln(() => {
          ctx.moveTo(s[0].x, s[0].y)
          for (let i = 1; i < 4; i++) ctx.lineTo(s[i].x, s[i].y)
          ctx.closePath()
        })
      }
      drittel(homographie(einheit, s))
      ctx.save()
      ctx.setLineDash([9, 5])
      ctx.strokeStyle = AKZENT
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(s[0].x, s[0].y)
      for (let i = 1; i < 4; i++) ctx.lineTo(s[i].x, s[i].y)
      ctx.closePath()
      ctx.stroke()
      ctx.restore()
      // Kantenmitten — ziehbar, verschieben beide Ecken der Kante
      kantenMitten(s).forEach((m, k) => {
        const a = s[k]
        const b = s[(k + 1) % 4]
        ctx.save()
        ctx.translate(m.x, m.y)
        ctx.rotate(Math.atan2(b.y - a.y, b.x - a.x))
        const l = p.touch ? 24 : 18
        const d = p.touch ? 10 : 8
        ctx.beginPath()
        ctx.roundRect(-l / 2, -d / 2, l, d, d / 2)
        ctx.fillStyle = 'rgba(255,255,255,0.9)'
        ctx.strokeStyle = 'rgba(0,0,0,0.45)'
        ctx.lineWidth = 1
        ctx.fill()
        ctx.stroke()
        ctx.restore()
      })
      // farbige Ecken mit Schein und Kürzel
      s.forEach((e, i) => {
        const gewaehlt = p.gewaehlteEcke === i
        const r = (p.touch ? 15 : 11) + (gewaehlt ? 2 : 0)
        const glow = ctx.createRadialGradient(e.x, e.y, r * 0.6, e.x, e.y, r * 2)
        glow.addColorStop(0, ECKEN_FARBEN[i] + '77')
        glow.addColorStop(1, ECKEN_FARBEN[i] + '00')
        ctx.fillStyle = glow
        ctx.beginPath()
        ctx.arc(e.x, e.y, r * 2, 0, Math.PI * 2)
        ctx.fill()
        ctx.beginPath()
        ctx.arc(e.x, e.y, r, 0, Math.PI * 2)
        ctx.fillStyle = ECKEN_FARBEN[i]
        ctx.fill()
        ctx.lineWidth = gewaehlt ? 3.5 : 2.5
        ctx.strokeStyle = '#fff'
        ctx.stroke()
        ctx.fillStyle = '#fff'
        ctx.font = `700 ${p.touch ? 10 : 9}px "IBM Plex Sans", system-ui, sans-serif`
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(ECKEN_KURZ[i], e.x, e.y + 0.5)
      })
    }

    if (p.modus === 'zuschnitt') {
      const r = r0
      abdunkeln(() => ctx.rect(r.x, r.y, r.b, r.h))
      drittel(
        homographie(einheit, [
          { x: r.x, y: r.y },
          { x: r.x + r.b, y: r.y },
          { x: r.x + r.b, y: r.y + r.h },
          { x: r.x, y: r.y + r.h },
        ]),
      )
      ctx.save()
      ctx.strokeStyle = '#fff'
      ctx.lineWidth = 1.5
      ctx.strokeRect(r.x, r.y, r.b, r.h)
      ctx.lineWidth = p.touch ? 5 : 4
      ctx.lineCap = 'round'
      ctx.shadowColor = 'rgba(0,0,0,0.6)'
      ctx.shadowBlur = 3
      const l = Math.min(p.touch ? 24 : 18, r.b / 3, r.h / 3)
      ctx.beginPath()
      for (const [x, y, sx, sy] of [
        [r.x, r.y, 1, 1],
        [r.x + r.b, r.y, -1, 1],
        [r.x + r.b, r.y + r.h, -1, -1],
        [r.x, r.y + r.h, 1, -1],
      ]) {
        ctx.moveTo(x + sx * l, y)
        ctx.lineTo(x, y)
        ctx.lineTo(x, y + sy * l)
      }
      const mx = r.x + r.b / 2
      const my = r.y + r.h / 2
      const k = l / 2
      ctx.moveTo(mx - k, r.y)
      ctx.lineTo(mx + k, r.y)
      ctx.moveTo(mx - k, r.y + r.h)
      ctx.lineTo(mx + k, r.y + r.h)
      ctx.moveTo(r.x, my - k)
      ctx.lineTo(r.x, my + k)
      ctx.moveTo(r.x + r.b, my - k)
      ctx.lineTo(r.x + r.b, my + k)
      ctx.stroke()
      ctx.restore()
    }

    // ── Lupe: nur solange ein Punkt gehalten wird ──
    if (lupe) {
      const L = p.touch ? 112 : 128
      const halt = zuSchirm(ansicht, lupe.punkt)
      const pos = lupenPlatz(halt, groesse.b, groesse.h, L, 12)
      const cx = pos.x + L / 2
      const cy = pos.y + L / 2
      const z = ansicht.zoom * 3
      ctx.save()
      ctx.beginPath()
      ctx.arc(cx, cy, L / 2, 0, Math.PI * 2)
      ctx.clip()
      ctx.fillStyle = BUEHNE_GRUND
      ctx.fillRect(pos.x, pos.y, L, L)
      zeichneBild({ zoom: z, x: cx - lupe.punkt.x * z, y: cy - lupe.punkt.y * z })
      // Fadenkreuz mit offener Mitte — der Punkt selbst bleibt frei sichtbar
      ctx.strokeStyle = lupe.farbe
      ctx.lineWidth = 1.5
      ctx.beginPath()
      ctx.arc(cx, cy, 7, 0, Math.PI * 2)
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        ctx.moveTo(cx + dx * 10, cy + dy * 10)
        ctx.lineTo(cx + dx * 22, cy + dy * 22)
      }
      ctx.stroke()
      ctx.restore()
      ctx.beginPath()
      ctx.arc(cx, cy, L / 2, 0, Math.PI * 2)
      ctx.lineWidth = 3
      ctx.strokeStyle = '#fff'
      ctx.stroke()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.bild, p.vorher, p.modus, p.zuschnitt, p.gewaehlteEcke, p.touch, zugViereck, ansicht, groesse, lupe])

  // ── Rad: Zoom zum Zeiger (nicht passiv, sonst scrollt die Seite mit) ──
  useEffect(() => {
    const c = canvasRef.current
    if (!c) return
    const rad = (e) => {
      e.preventDefault()
      const schritt = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      const f = Math.exp(-schritt * (e.ctrlKey ? 0.01 : 0.0015))
      const s = punkt(e)
      setAnsicht(a => zoomeUm(a, f, s.x, s.y, zoomMin, zoomMax))
    }
    c.addEventListener('wheel', rad, { passive: false })
    return () => c.removeEventListener('wheel', rad)
  })

  // ── Zeiger ──
  const beendeGeste = () => {
    geste.current = null
    setLupe(null)
    setGezogen(false)
  }

  const runter = (e) => {
    if (!p.bild || p.vorher) return
    try {
      // Ziehen läuft weiter, auch wenn der Zeiger die Bühne verlässt.
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // Unbekannte Zeiger-ID (z. B. nachgestellte Ereignisse): ohne Fangen geht es auch.
    }
    const s = punkt(e)
    zeiger.current.set(e.pointerId, s)

    if (zeiger.current.size === 2) {
      // Zweiter Finger: was der erste gerade tat, endet hier — sonst zöge eine
      // Ecke mit, während eigentlich gezoomt wird.
      const [[ia, a], [ib, b]] = [...zeiger.current.entries()]
      geste.current = { art: 'pinch', a: ia, b: ib, a0: a, b0: b, ansicht }
      // Ein angefangenes Ecken-Ziehen verfällt (nichts übernommen).
      setzeZug(null)
      setLupe(null)
      setGezogen(true)
      tipp.current = null
      return
    }
    if (zeiger.current.size > 2) return

    // Pipette: ein Klick/Tipp mit der Haupttaste ins Bild misst dort (beim
    // Loslassen, siehe `hoch`). Rechte und mittlere Taste und Leertaste
    // verschieben weiter.
    if (p.pipette && e.button === 0 && !p.panBereit) {
      const b = zuBild(ansicht, s.x, s.y)
      if (b.x >= 0 && b.y >= 0 && b.x < q.b && b.y < q.h) {
        geste.current = { art: 'pipette', start: s, bild: { x: q.x + b.x, y: q.y + b.y } }
        return
      }
    }

    const jetzt = performance.now()
    const vorTipp = letzterTipp.current
    // Ein Doppeltipp auf einen Griff ist zweimal Greifen, kein Einpassen —
    // sonst spränge die Ansicht beim schnellen Nachfassen einer Ecke.
    const aufGriff =
      (p.modus === 'ecken' &&
        (naechsterPunkt(eckenSchirm(), s, trefferRadius) !== null ||
          naechsterPunkt(kantenMitten(eckenSchirm()), s, trefferRadius) !== null)) ||
      (p.modus === 'zuschnitt' && (zuschnittGriff(zuschnittSchirm(), s, trefferRadius) ?? 'innen') !== 'innen')
    if (!aufGriff && vorTipp && jetzt - vorTipp.t < 320 && Math.hypot(s.x - vorTipp.p.x, s.y - vorTipp.p.y) < 24) {
      letzterTipp.current = null
      setAnsicht(fit())
      geste.current = null
      return
    }
    tipp.current = { t: jetzt, p: s, bewegt: false }

    const pan = () => {
      geste.current = { art: 'pan', start: s, ansicht }
      setGezogen(true)
    }
    if (e.button === 1 || e.button === 2 || p.panBereit) return pan()

    if (p.modus === 'ecken') {
      const es = eckenSchirm()
      const i = naechsterPunkt(es, s, trefferRadius)
      if (i !== null) {
        const aus = bildEcken(q.b, q.h)
        const b = bildPunkt(s)
        geste.current = {
          art: 'ecke',
          i,
          versatz: { x: aus[i].x - b.x, y: aus[i].y - b.y },
          zug: `zug-${++zugZaehler}`
        }
        setzeZug(aus)
        p.onWaehleEcke(i)
        setLupe({ punkt: aus[i], farbe: ECKEN_FARBEN[i] })
        setGezogen(true)
        return
      }
      const k = naechsterPunkt(kantenMitten(es), s, trefferRadius)
      if (k !== null) {
        const aus = bildEcken(q.b, q.h)
        geste.current = { art: 'kante', k, start: bildPunkt(s), aus, zug: `zug-${++zugZaehler}` }
        setzeZug(aus)
        p.onWaehleEcke(null)
        setLupe({ punkt: kantenMitten(aus)[k], farbe: AKZENT })
        setGezogen(true)
        return
      }
      p.onWaehleEcke(null)
    }

    if (p.modus === 'zuschnitt') {
      const griff = zuschnittGriff(zuschnittSchirm(), s, trefferRadius)
      if (griff) {
        geste.current = {
          art: 'zuschnitt',
          griff,
          start: s,
          rect: zuschnittPx(),
          zug: `zug-${++zugZaehler}`
        }
        setGezogen(true)
        return
      }
    }
    pan()
  }

  const bewege = (e) => {
    const s = punkt(e)
    if (!zeiger.current.has(e.pointerId)) {
      zeigeCursor(e.currentTarget, s)
      return
    }
    zeiger.current.set(e.pointerId, s)
    const t = tipp.current
    if (t && Math.hypot(s.x - t.p.x, s.y - t.p.y) > 6) t.bewegt = true
    const g = geste.current
    if (!g) return
    switch (g.art) {
      case 'pipette':
        // Gezogen statt getippt: dann verschiebt es doch.
        if (Math.hypot(s.x - g.start.x, s.y - g.start.y) > 6) {
          geste.current = { art: 'pan', start: g.start, ansicht }
          setGezogen(true)
          setAnsicht({ ...ansicht, x: ansicht.x + s.x - g.start.x, y: ansicht.y + s.y - g.start.y })
        }
        break
      case 'pan':
        setAnsicht({ ...g.ansicht, x: g.ansicht.x + s.x - g.start.x, y: g.ansicht.y + s.y - g.start.y })
        break
      case 'pinch': {
        const a = zeiger.current.get(g.a)
        const b = zeiger.current.get(g.b)
        if (a && b) setAnsicht(pinch(g.ansicht, g.a0, g.b0, a, b, zoomMin, zoomMax))
        break
      }
      // Ecke/Kante: nur das Viereck wandert, das Bild bleibt stehen (sonst
      // liefe das Ziel beim Neu-Entzerren unter dem Finger weg). Übernommen
      // wird beim Loslassen (`hoch`).
      case 'ecke': {
        const b = bildPunkt(s)
        const neu = [...(zugViereckRef.current ?? bildEcken(q.b, q.h))]
        neu[g.i] = { x: b.x + g.versatz.x, y: b.y + g.versatz.y }
        setzeZug(neu)
        setLupe({ punkt: neu[g.i], farbe: ECKEN_FARBEN[g.i] })
        break
      }
      case 'kante': {
        const b = bildPunkt(s)
        const dx = b.x - g.start.x
        const dy = b.y - g.start.y
        const neu = [...g.aus]
        for (const i of [g.k, (g.k + 1) % 4]) neu[i] = { x: g.aus[i].x + dx, y: g.aus[i].y + dy }
        setzeZug(neu)
        setLupe({ punkt: kantenMitten(neu)[g.k], farbe: AKZENT })
        break
      }
      case 'zuschnitt': {
        const dx = (s.x - g.start.x) / ansicht.zoom
        const dy = (s.y - g.start.y) / ansicht.zoom
        const r = zieheZuschnitt(g.rect, g.griff, dx, dy, q.b, q.h, p.verhaeltnis, Math.max(8, 24 / ansicht.zoom))
        p.onZuschnitt({ x: r.x / q.b, y: r.y / q.h, b: r.b / q.b, h: r.h / q.h }, g.zug)
        break
      }
    }
  }

  const hoch = (e) => {
    const g = geste.current
    // `p.pipette`: Wurde sie zwischen Drücken und Loslassen abgebrochen (Esc), misst sie nicht mehr.
    if (g?.art === 'pipette' && p.pipette && e.type === 'pointerup' && zeiger.current.size === 1) p.onPipette(g.bild)
    // Ecke/Kante übernehmen — nur beim echten Loslassen, ein abgebrochener
    // Zeiger (pointercancel) verwirft das Ziehen.
    if (g && (g.art === 'ecke' || g.art === 'kante')) {
      const ziel = zugViereckRef.current
      const aus = bildEcken(q.b, q.h)
      const bewegt = !!ziel && ziel.some((z, i) => z.x !== aus[i].x || z.y !== aus[i].y)
      // Geprüft werden die ZURÜCKGERECHNETEN Ecken (im begradigten Bild), nicht
      // das gezogene Viereck: Hinter der Fluchtlinie ist das Viereck noch
      // konvex, die Ecken im Original aber über Kreuz (Review AMB-34). Über
      // Kreuz nicht übernehmen — das entzerrte Bild wäre Unsinn, und in ihm
      // ließe sich nichts mehr zurechtziehen.
      const neu = e.type === 'pointerup' && ziel && bewegt ? eckenAusErgebnis(p.ecken, q.b, q.h, ziel) : null
      const { b: qb, h: qh } = p.quellGroesse
      // Nur übernehmen, was die Ecken wirklich ändert: Eine Ecke auf der
      // Kante nach außen gezogen klemmt auf dieselbe Stelle zurück. Sonst
      // entstünde ein leerer Rückgängig-Schritt, und der Anker bliebe liegen
      // (das Bild ändert sich nicht, der Einpass-Effekt läuft nicht) und
      // nähme dem nächsten Drehen das Einpassen weg (Review AMB-34, Runde 2).
      // Schwelle wie `eckenWirksam` (rezept.ts): Darunter entzerrt
      // `stufeEntzerrt` gar nicht, das Bild bliebe dasselbe Objekt.
      const geaendert = !!neu && neu.some((n, i) => Math.abs(n.x - p.ecken[i].x) > 1e-4 || Math.abs(n.y - p.ecken[i].y) > 1e-4)
      if (neu && ziel && geaendert && eckenGueltig(neu.map(n => ({ x: n.x * qb, y: n.y * qh })))) {
        // Die Ansicht bleibt stehen: der losgelassene Griff (Ecke bzw.
        // Kantenmitte) liegt nach dem Neu-Entzerren wieder unter dem Zeiger,
        // statt auf „Einpassen" zu springen (Review AMB-34).
        const stelle = g.art === 'ecke' ? ziel[g.i] : kantenMitten(ziel)[g.k]
        anker.current = { art: g.art, n: g.art === 'ecke' ? g.i : g.k, schirm: zuSchirm(ansicht, stelle) }
        p.onEcken(neu, g.zug)
      }
      setzeZug(null)
    }
    zeiger.current.delete(e.pointerId)
    const t = tipp.current
    if (t && !t.bewegt && performance.now() - t.t < 280) letzterTipp.current = { t: performance.now(), p: t.p }
    tipp.current = null
    if (geste.current?.art === 'pinch') {
      // Ein Finger bleibt liegen: er verschiebt weiter, ohne zu springen.
      const rest = [...zeiger.current.entries()][0]
      if (rest) {
        geste.current = { art: 'pan', start: rest[1], ansicht }
        return
      }
    }
    if (zeiger.current.size === 0) beendeGeste()
  }

  const zeigeCursor = (el, s) => {
    let cursor = p.panBereit ? 'grab' : 'default'
    if (!p.panBereit && p.bild && !p.vorher) {
      if (p.pipette) cursor = 'crosshair'
      else if (p.modus === 'ecken') {
        const es = eckenSchirm()
        if (naechsterPunkt(es, s, trefferRadius) !== null || naechsterPunkt(kantenMitten(es), s, trefferRadius) !== null)
          cursor = 'grab'
      } else if (p.modus === 'zuschnitt') {
        const g = zuschnittGriff(zuschnittSchirm(), s, trefferRadius)
        if (g) cursor = GRIFF_CURSOR[g]
      }
    }
    el.style.cursor = cursor
  }

  const prozent = Math.round(ansicht.zoom * p.skal * 100)
  const knopf =
    'inline-flex items-center justify-center gap-1.5 rounded-lg text-rail-ink transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent'

  return (
    <div ref={rahmenRef} className="absolute inset-0 overflow-hidden" style={{ background: BUEHNE_GRUND }}>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label="Cover-Vorschau"
        className="absolute inset-0 h-full w-full touch-none select-none"
        style={{ cursor: gezogen && geste.current?.art === 'pan' ? 'grabbing' : undefined }}
        onPointerDown={runter}
        onPointerMove={bewege}
        onPointerUp={hoch}
        onPointerCancel={hoch}
        onContextMenu={e => e.preventDefault()}
      />

      {p.vorher && (
        <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/70 px-2.5 py-1 text-xs font-semibold text-white">
          Original
        </div>
      )}
      {!p.vorher && p.hinweis && !gezogen && (
        <div className="pointer-events-none absolute left-3 top-3 hidden max-w-[70%] rounded-lg bg-black/60 px-2.5 py-1 text-xs text-rail-ink lg:block">
          {p.hinweis}
        </div>
      )}

      {p.touch ? (
        <div className="absolute bottom-3 right-3 flex flex-col gap-2">
          <button
            type="button"
            aria-label="Original zeigen, solange gedrückt"
            onPointerDown={() => p.onVorher(true)}
            onPointerUp={() => p.onVorher(false)}
            onPointerLeave={() => p.onVorher(false)}
            onPointerCancel={() => p.onVorher(false)}
            onContextMenu={e => e.preventDefault()}
            className={`${knopf} h-11 w-11 border border-white/15 bg-black/65 ${p.vorher ? 'text-rail-accent' : ''}`}
          >
            <EyeIcon className="h-5 w-5" />
          </button>
          <button type="button" aria-label="Vergrößern" onClick={() => p.steuerung.current?.zoome(1.4)}
            className={`${knopf} h-11 w-11 border border-white/15 bg-black/65`}>
            <MagnifyingGlassPlusIcon className="h-5 w-5" />
          </button>
          <button type="button" aria-label="Verkleinern" onClick={() => p.steuerung.current?.zoome(1 / 1.4)}
            className={`${knopf} h-11 w-11 border border-white/15 bg-black/65`}>
            <MagnifyingGlassMinusIcon className="h-5 w-5" />
          </button>
          <button type="button" aria-label="Ganzes Bild zeigen" onClick={() => p.steuerung.current?.einpassen()}
            className={`${knopf} h-11 w-11 border border-white/15 bg-black/65`}>
            <SymbolEinpassen className="h-5 w-5" />
          </button>
        </div>
      ) : (
        <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-0.5 rounded-xl border border-white/15 bg-black/65 p-1 backdrop-blur">
          <button type="button" title="Verkleinern (−)" aria-label="Verkleinern"
            onClick={() => p.steuerung.current?.zoome(1 / 1.25)} className={`${knopf} h-8 w-8`}>
            <MagnifyingGlassMinusIcon className="h-4 w-4" />
          </button>
          <span className="min-w-[52px] text-center text-sm tabular-nums text-white" aria-live="polite">{prozent} %</span>
          <button type="button" title="Vergrößern (+)" aria-label="Vergrößern"
            onClick={() => p.steuerung.current?.zoome(1.25)} className={`${knopf} h-8 w-8`}>
            <MagnifyingGlassPlusIcon className="h-4 w-4" />
          </button>
          <span className="mx-1 h-5 w-px bg-white/15" />
          <button type="button" title="Ganzes Bild zeigen (0 oder Doppelklick)"
            onClick={() => p.steuerung.current?.einpassen()} className={`${knopf} h-8 px-2.5 text-sm`}>
            <SymbolEinpassen className="h-4 w-4" />
            Einpassen
          </button>
          <button type="button" title="Originalgröße (1)" onClick={() => p.steuerung.current?.einsZuEins()}
            className={`${knopf} h-8 px-2.5 text-sm`}>
            1:1
          </button>
        </div>
      )}
    </div>
  )
}
