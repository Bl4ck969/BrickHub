// Cover-Editor 2.0 für BrickHub (Häppchen 5 des Cover-Editor-Plans, 02.12.2026).
// Übernommen aus AllMyBooks v1.29.0 (`CoverCropEditor.tsx`) samt den
// Nachbesserungen aus der AMB-Handprobe: EINE Ansicht für alle Werkzeuge, Ecken
// im entzerrten Ergebnis ziehen, Licht & Farbe überall sichtbar, robuste Ecken.
//
// Grundsatz: Es gibt kein „Anwenden" mehr. Jede Einstellung ist Teil eines
// REZEPTS (`lib/coverEditor/rezept.js`), und das Bild wird bei jeder Änderung
// aus dem ORIGINAL neu berechnet — im Browser, mit derselben Formel für
// Vorschau und Ergebnis. Der Server prüft, verkleinert und legt nur noch ab.
//
// Aufbau:
//   PC (ab lg): Werkzeuge links · Bühne · Seitenleiste mit allen Reglern rechts
//   Handy:      Bühne · Blatt mit den Reglern des gewählten Reiters · Reiter unten
// Der Editor legt sich selbst als Vollbild-Ebene über die Seite (Portal).
// Farben: in beiden Modi dunkel wie die Seitenleiste (`rail-*` in index.css).
//
// BrickHub anders als AMB: Die Seite (Front-/Backcover) legt der Aufrufer
// fest, es gibt keinen Umschalter; Formate nur „Frei" und „Wie Bild";
// „Automatisch" sucht die Ecken (`onEckenSuchen`, seit BH-16 im Browser per
// Web Worker und opencv.js, docs/cover-eckenerkennung.md).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUturnLeftIcon,
  ArrowUturnRightIcon,
  CheckIcon,
  EyeIcon,
  SunIcon,
  SwatchIcon,
  XMarkIcon
} from '@heroicons/react/24/outline'
import { useTouchEingabe } from '../hooks/useTouchEingabe'
import {
  bildEcken,
  eckenGueltig,
  orientierteGroesse,
  rechteckMitVerhaeltnis,
  VOLLES_VIERECK
} from '../lib/coverEditor/geometrie'
import {
  dreheRezept,
  eckenWirksam,
  entzerrtGroesse,
  erzwingeFormat,
  formatVerhaeltnis,
  geradeRezept,
  LEERES_REZEPT,
  setzeBegradigen,
  spiegleRezept,
  zuschnittWirksam
} from '../lib/coverEditor/rezept'
import {
  autoLicht,
  einzelnWirksam,
  KEINE_EINZELFARBEN,
  mittelwert,
  weissabgleich
} from '../lib/coverEditor/farbe'
import { arbeitsbild, eckenAusErkennung, quelleZumAblegen } from '../lib/coverEditor/bearbeitung'
import {
  eckenAusEntwurf as eckenAusEntwurfRechnung,
  eckenEntwurfOderNull,
  rezeptMitEntwuerfen,
  zuschnittEntwurfOderNull
} from '../lib/coverEditor/entwurf'
import { eckenAufWunsch, uebernehmbareEcken, vorschlagSetzen } from '../lib/coverEditor/eckenErkennung/vorschlag'
import { exportiere, stufeBegradigt, stufeEntzerrt, stufeFarbe, vorschauFaktor } from '../lib/coverEditor/render'
import {
  gruppenBasis,
  kannVor,
  kannZurueck,
  neuerVerlauf,
  reglerZug,
  trage,
  vor,
  zugBeginn,
  zugEnde,
  zugSchritt,
  zurueck
} from '../lib/coverEditor/verlauf'
import Buehne from './coverEditor/Buehne'
import {
  Abschnitt,
  Bedienhilfe,
  InhaltDrehen,
  InhaltEcken,
  InhaltEinzelfarben,
  InhaltFarbe,
  InhaltLicht,
  InhaltZuschnitt
} from './coverEditor/Regler'
import { SymbolDrehen, SymbolEcken, SymbolFarbtoene, SymbolHand, SymbolZuschnitt } from './coverEditor/Symbole'

/** Was ein Ziehen im Bild bewirkt (PC: Werkzeugleiste links). */

/** Reiter am Handy: wählt das Blatt UND das Werkzeug. */

const REITER = [
  { r: 'drehen', text: 'Drehen', werkzeug: 'ansicht' },
  { r: 'ecken', text: 'Ecken', werkzeug: 'ecken' },
  { r: 'zuschnitt', text: 'Zuschnitt', werkzeug: 'zuschnitt' },
  { r: 'licht', text: 'Licht', werkzeug: 'ansicht' },
  { r: 'farbe', text: 'Farbe', werkzeug: 'ansicht' },
  { r: 'einzeln', text: 'Farbtöne', werkzeug: 'ansicht' },
]

const HINWEISE = {
  ecken: 'Bildecken auf die Ecken des Covers ziehen, dann „Entzerren“ (Enter) · Kantenmitte zieht beide Ecken · Pfeiltasten = Feinjustage der gewählten Ecke',
  zuschnitt: 'Rahmen an Ecken und Kanten ziehen, innen verschieben, dann „Zuschneiden“ (Enter)',
  ansicht: 'Ziehen verschiebt, Mausrad zoomt'
}
/** Tastenkürzel für die Werkzeuge (Groß- und Kleinschreibung gleich). */
const WERKZEUG_TASTE = { e: 'ecken', c: 'zuschnitt', h: 'ansicht' }
const HINWEIS_PIPETTE = {
  maus: 'Weißabgleich: auf eine Stelle klicken, die weiß oder grau sein soll · Esc bricht ab',
  finger: 'Weißabgleich: auf eine Stelle tippen, die weiß oder grau sein soll'
}

/**
 * @param file         das Bild (neues Foto oder das gespeicherte Original)
 * @param titel        z. B. „Frontcover bearbeiten"; `untertitel` = Hersteller – Set
 * @param startRezept  Rezept von zuletzt, oder `(b, h) => Rezept|null` (braucht die
 *                     Bildgröße, z. B. um einen Zustand des alten Editors umzurechnen)
 * @param neuesFoto    true: beim Übernehmen geht das Original mit (≤3000 px)
 * @param eckenBeimStart  true: ohne Start-Ecken einmal von selbst suchen (neues Foto,
 *                     oder ein Original ohne gespeicherten Zustand)
 * @param onEckenSuchen  (ImageData des gedrehten Vorschaubilds) => Promise<Erkennung|null>
 *                     (`sucheEcken` aus `lib/coverEditor/eckenErkennung/`; null = Ausfall)
 * @param startErkennung  gespeicherter `rezept.erkennung` beim erneuten Bearbeiten (bleibt erhalten)
 * @param onConfirm    async ({ bild, quelle, rezept }) — wirft mit lesbarer Meldung, wenn
 *                     das Speichern scheitert; der Editor bleibt dann offen
 */
export default function CoverEditor({
  file,
  titel,
  untertitel,
  startRezept,
  neuesFoto = false,
  eckenBeimStart = neuesFoto,
  onEckenSuchen,
  startErkennung = null,
  onConfirm,
  onCancel,
}) {
  const touch = useTouchEingabe()
  const [quelle, setQuelle] = useState(null)
  // ⚠ Ein Bild, das der Browser nicht dekodieren kann, löst `onload` NIE aus —
  // ohne `onerror` bliebe die Ladeanzeige für immer stehen. Seit „Foto
  // aufnehmen" (`accept="image/*"`) kommen beliebige Kameraformate herein.
  const [ladeFehler, setLadeFehler] = useState(false)
  const [verlauf, setVerlauf] = useState(() => neuerVerlauf(LEERES_REZEPT))
  // Nur der Startwert zählt — ein neues Objekt bei jedem Rendern des Aufrufers
  // darf den Verlauf nicht zurücksetzen. Gelesen wird er beim Laden eines Bildes.
  const startRezeptRef = useRef(startRezept)
  const startErkennungRef = useRef(startErkennung)
  useLayoutEffect(() => {
    startRezeptRef.current = startRezept
    startErkennungRef.current = startErkennung
  })
  const [werkzeug, setWerkzeug] = useState('ecken')
  const [reiter, setReiter] = useState('ecken')
  const [blattZu, setBlattZu] = useState(false)
  const [gewaehlteEcke, setGewaehlteEcke] = useState(null)
  const [vorher, setVorher] = useState(false)
  const [panBereit, setPanBereit] = useState(false)
  const [pipette, setPipette] = useState(false)
  const [farbton, setFarbton] = useState('rot')
  const [rechnet, setRechnet] = useState(false)
  const [exportFehler, setExportFehler] = useState(null)
  const [speichert, setSpeichert] = useState(false)
  /** Ecken-Suche: null | 'laeuft' | 'nichts' | 'fehler' */
  const [eckenSuche, setEckenSuche] = useState(null)
  /** Vorschlag der Eckenerkennung → `rezept.erkennung` beim Übernehmen (außerhalb des Verlaufs: Rückgängig löscht ihn nicht). */
  const [erkennung, setErkennung] = useState(startErkennung ?? null)
  // Die Suche beim Öffnen hält „Übernehmen“ NICHT auf: Beim ersten Foto lädt der
  // Worker erst opencv.js (4,5 MB, bis 30 s Zeitlimit auf schwacher Leitung). Wer
  // vorher übernimmt, speichert ohne Vorschlag. Nur die Suche per Knopf sperrt.
  const [sucheVonSelbst, setSucheVonSelbst] = useState(false)
  const knopfSucheLaeuft = eckenSuche === 'laeuft' && !sucheVonSelbst
  const steuerung = useRef(null)
  // Entwürfe (04.12.2026, Vorlage AllMyMovies): Gezogene Ecken und gezogener
  // Zuschnitt wirken erst nach dem grünen Haken. Andreas dort: „sobald du eine
  // Linie änderst, wird das Bild total verzerrt“. Ecken in px der angezeigten
  // Stufe (wie die Bühne sie zieht), Zuschnitt relativ zu ihr. `lib/coverEditor/entwurf.js`.
  // Gemerkt wird mit der Stufe, auf der gezogen wurde (`auf`) — siehe unten.
  const [eckenEntwurfStand, setEckenEntwurfStand] = useState(null)
  const [zuschnittEntwurfStand, setZuschnittEntwurfStand] = useState(null)
  // Zählt jedes übernommene Entzerren — die Bühne passt dann das neue Ergebnis ein.
  const [entzerrZaehler, setEntzerrZaehler] = useState(0)

  const rezept = verlauf.jetzt
  const { drehung, spiegeln, begradigen, ecken, zuschnitt, format, licht } = rezept
  const beschaeftigt = speichert || rechnet

  // ── Bild laden; ein neues Bild beginnt mit seinem Rezept (sonst leer) und leerem Verlauf ──
  useEffect(() => {
    setQuelle(null)
    setLadeFehler(false)
    setGewaehlteEcke(null)
    setEckenSuche(null)
    setErkennung(startErkennungRef.current ?? null)
    // Kommt ein neues Bild, bevor das alte geladen ist, darf das alte nicht
    // nachträglich gewinnen (Review 02.12.2026).
    let aktiv = true
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onerror = () => {
      if (aktiv) setLadeFehler(true)
    }
    img.onload = () => {
      if (!aktiv) return
      const b = img.naturalWidth
      const h = img.naturalHeight
      const start = startRezeptRef.current
      const r = typeof start === 'function' ? start(b, h) : start
      setVerlauf(neuerVerlauf(r ?? LEERES_REZEPT))
      setQuelle({ img, b, h })
    }
    img.src = url
    return () => {
      aktiv = false
      URL.revokeObjectURL(url)
    }
  }, [file])

  // ── Vorschau-Stufen (verkleinert; der Export rechnet dieselben Stufen in voller Größe) ──
  const skal = quelle ? vorschauFaktor(quelle.b, quelle.h) : 1
  // Das Original EINMAL auf Vorschaugröße bringen; jede Vorschau-Stufe rechnet
  // von dort — sonst verkleinerte jeder Reglerschritt das volle Kamerafoto neu.
  // Zugleich das Bild für „Vorher".
  const original = useMemo(
    () => (quelle ? stufeBegradigt(quelle.img, quelle.b, quelle.h, LEERES_REZEPT, skal) : null),
    [quelle, skal],
  )
  const begradigt = useMemo(
    () => (original ? stufeBegradigt(original, original.width, original.height, { drehung, spiegeln, begradigen }, 1) : null),
    [original, drehung, spiegeln, begradigen],
  )
  const modus = werkzeug
  // EINE Ansicht (AMB-34): Die Bühne zeigt in jedem Werkzeug das entzerrte
  // Ergebnis. Entzerrt wird nur bei einer Änderung des Rezepts — beim Ziehen
  // einer Ecke erst beim Loslassen (die Bühne hält das Ziehen selbst), also
  // nicht bei jedem Zugschritt.
  const entzerrt = useMemo(() => (begradigt ? stufeEntzerrt(begradigt, ecken) : null), [begradigt, ecken])
  // Aus den Maßen des ORIGINALS — wie `erzwingeFormat`; die gerundete Vorschau
  // gäbe ein leicht anderes Verhältnis, und beide zögen am Rahmen.
  const groesseEntzerrt = useMemo(() => {
    if (!quelle) return { b: 1, h: 1 }
    const o = orientierteGroesse(quelle.b, quelle.h, drehung)
    return entzerrtGroesse(o.b, o.h, ecken)
  }, [quelle, drehung, ecken])
  // Licht & Farbe: dieselbe Rechnung wie beim Export, auf der Vorschau.
  // Zwei Leinwände im Wechsel statt einer neuen je Reglerschritt: Jeder
  // Schritt kostete sonst ~8 MB Leinwandspeicher, bis der Müllsammler kommt
  // (Review 02.12.2026). Geschrieben wird immer in die, die gerade NICHT
  // angezeigt wird — gemerkt erst nach dem Commit, damit auch ein verworfener
  // Render die sichtbare nie überschreibt.
  const farbPuffer = useRef([null, null])
  const gezeigt = useRef(null)
  // Licht & Farbe gelten in jedem Werkzeug (Handprobe AMB-34): Die Bühne
  // bekommt immer dieses eine Bild. Die Farbrechnung ist je Bildpunkt
  // (`farbeAnwenden`); der Export färbt nach dem Zuschnitt (`exportiere`) —
  // gleiches Ergebnis, weil Zuschneiden keine Punkte mischt.
  const gefaerbt = useMemo(() => {
    if (!entzerrt) return null
    const puffer = farbPuffer.current
    const i = puffer[0] !== null && puffer[0] === gezeigt.current ? 1 : 0
    const ziel = (puffer[i] ??= document.createElement('canvas'))
    return stufeFarbe(entzerrt, licht, ziel)
  }, [entzerrt, licht])
  useEffect(() => {
    gezeigt.current = gefaerbt
  }, [gefaerbt])
  const verhaeltnis = formatVerhaeltnis(format, groesseEntzerrt.b, groesseEntzerrt.h)
  // Ecken auf einem Punkt oder über Kreuz ergäben ein schwarzes oder winziges
  // Bild — dann nicht übernehmen, sondern sagen, was los ist.
  const eckenOk = useMemo(() => {
    if (!quelle || !eckenWirksam(ecken)) return true
    const o = orientierteGroesse(quelle.b, quelle.h, drehung)
    return eckenGueltig(ecken.map(p => ({ x: p.x * o.b, y: p.y * o.h })))
  }, [quelle, ecken, drehung])

  // ── Rezept ändern (jede Änderung geht in den Verlauf) ──
  // Nach JEDER Änderung bleibt der Zuschnitt im gewählten Format — Ecken oder
  // Drehung ändern die entzerrte Stufe, ein relativer Rahmen verlöre sonst
  // still sein Seitenverhältnis (Review 02.12.2026).
  // Ein Ziehen am Begradigen-Regler ist EIN Schritt, auch mit Pausen > 800 ms;
  // ein Doppelklick (→ 0) direkt danach gehört noch dazu. Regel: `zugSchritt`.
  const begradigenZug = useRef(reglerZug('begradigen'))
  const quelleRef = useRef(quelle)
  useLayoutEffect(() => {
    quelleRef.current = quelle
  })
  // `f` bekommt zusätzlich den Stand vor einer laufenden Gruppe (`basis`) — für
  // Regler, die jeden Schritt von dort rechnen müssen (Begradigen).
  const aendere = useCallback(
    (f, eintrag = {}) =>
      setVerlauf(v => {
        const q = quelleRef.current
        const zeit = Date.now()
        const neu = f(v.jetzt, gruppenBasis(v, eintrag.gruppe, zeit, eintrag.fenster))
        return trage(v, q ? erzwingeFormat(neu, q.b, q.h) : neu, { zeit, ...eintrag })
      }),
    [],
  )
  const rueckgaengig = () => setVerlauf(zurueck)
  const wiederholen = () => setVerlauf(vor)

  // ── Entwürfe übernehmen / verwerfen ──
  // Ein Entwurf gilt nur für das Bild, auf dem er gezogen wurde: Ändert sich das
  // Ergebnis anders als über den Haken (Rückgängig, Drehen, Format, neues Bild),
  // fällt er weg — sonst läge das Viereck auf fremdem Inhalt. Dafür hängt jeder
  // Entwurf an der entzerrten Stufe (neu bei jeder Änderung von Bild, Drehung,
  // Begradigen, Ecken; NICHT bei Licht & Farbe), der Zuschnitt-Entwurf zusätzlich
  // am Zuschnitt des Rezepts. Abgeleitet statt per Effekt zurückgesetzt.
  const eckenEntwurf = eckenEntwurfStand?.auf === entzerrt ? eckenEntwurfStand.v : null
  const zuschnittEntwurf =
    zuschnittEntwurfStand?.auf === entzerrt && zuschnittEntwurfStand.zu === zuschnitt ? zuschnittEntwurfStand.z : null
  const setEckenEntwurf = useCallback((v) => setEckenEntwurfStand(v ? { v, auf: entzerrt } : null), [entzerrt])
  const setZuschnittEntwurf = useCallback(
    (z) => setZuschnittEntwurfStand(z ? { z, auf: entzerrt, zu: zuschnitt } : null),
    [entzerrt, zuschnitt],
  )

  /** Gezogenes Viereck (px der angezeigten Stufe) → Ecken des Rezepts; null = ungültig. */
  const eckenAusEntwurf = (v) =>
    gefaerbt && begradigt
      ? eckenAusEntwurfRechnung(ecken ?? VOLLES_VIERECK, gefaerbt.width, gefaerbt.height, v, begradigt.width, begradigt.height)
      : null
  /** Das Rezept mit allen offenen Entwürfen — für den Haken und fürs Speichern. */
  const mitEntwuerfen = (r) => rezeptMitEntwuerfen(r, eckenEntwurf ? eckenAusEntwurf(eckenEntwurf) : null, zuschnittEntwurf)
  const entwurfOffen = eckenEntwurf ? 'ecken' : zuschnittEntwurf ? 'zuschnitt' : null
  /** Ecken-Entwurf setzen — einer, der genau auf den Bildecken liegt, ist keiner. */
  const setzeEckenEntwurf = useCallback(
    (v) => setEckenEntwurf(gefaerbt ? eckenEntwurfOderNull(v, gefaerbt.width, gefaerbt.height) : null),
    [gefaerbt, setEckenEntwurf],
  )
  /** Zuschnitt-Entwurf setzen — einer gleich dem Zuschnitt des Rezepts ist keiner. */
  const setzeZuschnittEntwurf = useCallback(
    (z) => setZuschnittEntwurf(zuschnittEntwurfOderNull(z, zuschnitt)),
    [zuschnitt, setZuschnittEntwurf],
  )
  const uebernehmeEntwurf = () => {
    if (!entwurfOffen) return
    if (entwurfOffen === 'ecken') {
      // Ungültig geworden (Bild darunter geändert): nicht still „übernehmen“.
      if (!eckenAusEntwurf(eckenEntwurf)) {
        setEckenEntwurf(null)
        return
      }
      setEntzerrZaehler(n => n + 1)
    }
    aendere(r => mitEntwuerfen(r))
    setEckenEntwurf(null)
    setZuschnittEntwurf(null)
    fokusZurueck()
  }
  const verwirfEntwurf = () => {
    setEckenEntwurf(null)
    setZuschnittEntwurf(null)
    fokusZurueck()
  }
  // Die Leiste verschwindet samt Knopf — lag dort der Fokus, ginge er an `body`
  // verloren (Review 04.12.2026). Dann zurück in den Editor.
  const fokusZurueck = () => {
    if (document.activeElement?.closest?.('[data-entwurf-leiste]')) dialogRef.current?.focus()
  }
  /** „Zuschnitt aufheben“: zurück zum ganzen Bild (ein Rückgängig-Schritt; das Format wird frei). */
  const hebeZuschnittAuf = () => aendere(r => ({ ...r, zuschnitt: null, format: 'frei' }))
  const setzeFormat = (f) => {
    const v = formatVerhaeltnis(f, groesseEntzerrt.b, groesseEntzerrt.h)
    aendere(r => {
      if (!v) return { ...r, format: f }
      const px = rechteckMitVerhaeltnis(groesseEntzerrt.b, groesseEntzerrt.h, v)
      return {
        ...r,
        format: f,
        zuschnitt: { x: px.x / groesseEntzerrt.b, y: px.y / groesseEntzerrt.h, b: px.b / groesseEntzerrt.b, h: px.h / groesseEntzerrt.h }
      }
    })
    waehleWerkzeug('zuschnitt')
  }
  const setzeLicht = (feld, w) =>
    aendere(r => ({ ...r, licht: { ...r.licht, [feld]: w } }), { gruppe: `licht-${feld}` })
  const setzeEinzel = (f, feld, w) =>
    aendere(
      r => ({ ...r, licht: { ...r.licht, einzeln: { ...r.licht.einzeln, [f]: { ...r.licht.einzeln[f], [feld]: w } } } }),
      { gruppe: `einzeln-${f}-${feld}` },
    )
  const setzeLichtWerte = (werte) => aendere(r => ({ ...r, licht: { ...r.licht, ...werte } }))

  // Gemessen wird immer VOR Licht & Farbe (entzerrte Stufe) — Pipette und Auto
  // liefern absolute Werte, zweimal angewendet ändert sich nichts.
  const farbQuelle = () => entzerrt
  const onPipette = (pt) => {
    const c = farbQuelle()
    setPipette(false)
    if (!c) return
    const r = 3
    const x0 = Math.max(0, Math.round(pt.x) - r)
    const y0 = Math.max(0, Math.round(pt.y) - r)
    const daten = c.getContext('2d').getImageData(x0, y0, Math.min(2 * r + 1, c.width - x0), Math.min(2 * r + 1, c.height - y0))
    const wb = weissabgleich(...mittelwert(daten, Math.round(pt.x) - x0, Math.round(pt.y) - y0, r))
    if (wb) setzeLichtWerte(wb)
  }
  const automatisch = () => {
    const c = farbQuelle()
    if (!c) return
    const z = zuschnittWirksam(zuschnitt) ? zuschnitt : { x: 0, y: 0, b: 1, h: 1 }
    const x = Math.floor(z.x * c.width)
    const y = Math.floor(z.y * c.height)
    const b = Math.max(1, Math.min(c.width - x, Math.round(z.b * c.width)))
    const h = Math.max(1, Math.min(c.height - y, Math.round(z.h * c.height)))
    setzeLichtWerte(autoLicht(c.getContext('2d').getImageData(x, y, b, h).data))
  }
  // Die Pipette misst im Ergebnis — das zeigt die Bühne in jedem Werkzeug.
  const schaltePipette = (an) => setPipette(an)

  const waehleWerkzeug = (w) => {
    // Ein offener Entwurf gilt als gewollt: Wer das Werkzeug wechselt, hat fertig gezogen.
    if (w !== werkzeug) uebernehmeEntwurf()
    setWerkzeug(w)
    setPipette(false)
    if (w === 'ecken') setReiter('ecken')
    if (w === 'zuschnitt') setReiter('zuschnitt')
  }
  const waehleReiter = (r) => {
    if (r === reiter) {
      setBlattZu(z => !z)
      return
    }
    setReiter(r)
    setBlattZu(false)
    setPipette(false)
    const w = REITER.find(x => x.r === r).werkzeug
    if (w !== werkzeug) uebernehmeEntwurf()
    setWerkzeug(w)
  }

  // ── Übernehmen: dasselbe Rezept in voller Auflösung ──
  const uebernehmen = async () => {
    if (!quelle || beschaeftigt || !eckenOk || knopfSucheLaeuft) return
    // Ein offener Entwurf wird mitgespeichert — „Übernehmen“ heißt: so, wie es
    // jetzt aussieht. Durch `erzwingeFormat` wie jeder Schritt über `aendere`
    // (Review AMM 04.12.2026: sonst passte der alte Zuschnitt nach neuen Ecken
    // nicht mehr zum gewählten Format).
    if (eckenEntwurf && !eckenAusEntwurf(eckenEntwurf)) return
    const rezept = erzwingeFormat(mitEntwuerfen(verlauf.jetzt), quelle.b, quelle.h)
    setRechnet(true)
    setExportFehler(null)
    let teile
    try {
      // Erst den „Wird berechnet"-Zustand zeichnen lassen, dann rechnen.
      await new Promise(ok => requestAnimationFrame(() => setTimeout(ok, 0)))
      // Gerechnet wird aus dem ≤3000-px-Arbeitsbild, nicht aus dem vollen Kamerafoto (Speicher, iOS-Leinwandgrenze).
      const arbeit = arbeitsbild(quelle.img, quelle.b, quelle.h)
      const bild = await exportiere(arbeit.bild, arbeit.b, arbeit.h, rezept, file.name || 'cover.jpg')
      // Ein neues Foto geht als Original mit (≤3000 px, ohne Metadaten) — nur so
      // lässt es sich später mit allen Reglern wie zuletzt erneut bearbeiten.
      // Beim erneuten Bearbeiten behält der Server sein Original.
      const original = neuesFoto ? await quelleZumAblegen(arbeit, file.name || 'cover.jpg') : null
      // Der Vorschlag der Erkennung geht als Nutzungsdaten mit, auch unter der Schwelle.
      teile = { bild, quelle: original, rezept: erkennung ? { ...rezept, erkennung } : rezept }
    } catch {
      setExportFehler('Das Bild konnte nicht berechnet werden. Bitte noch einmal versuchen.')
      return
    } finally {
      setRechnet(false)
    }
    setSpeichert(true)
    try {
      await onConfirm(teile)
    } catch (err) {
      setExportFehler(err?.message || 'Das Bild konnte nicht gespeichert werden.')
    } finally {
      setSpeichert(false)
    }
  }

  // ── Ecken automatisch suchen (seit BH-16 im Browser, docs/cover-eckenerkennung.md) ──
  // Gesucht wird im gedrehten/begradigten VORSCHAUBILD (≤ 1600 px): Die Antwort
  // ist relativ dazu — genau das Maß von `rezept.ecken`.
  const begradigtRef = useRef(null)
  useLayoutEffect(() => {
    begradigtRef.current = begradigt
  })
  const eckenSuchen = async (automatisch = false) => {
    if (!begradigt || !onEckenSuchen || eckenSuche === 'laeuft') return
    const stand = begradigt
    const imOriginal = drehung === 0 && !spiegeln && begradigen === 0
    setEckenSuche('laeuft')
    setSucheVonSelbst(automatisch)
    try {
      const bild = stand.getContext('2d').getImageData(0, 0, stand.width, stand.height)
      const erkennung = await onEckenSuchen(bild)
      // Inzwischen gedreht, gespiegelt oder begradigt? Dann passen die Ecken
      // nicht mehr zum Bild — verwerfen statt falsch setzen.
      if (begradigtRef.current !== stand) {
        setEckenSuche(null)
        return
      }
      // Nutzungsdaten (`rezept.erkennung`): nur ein Vorschlag im ungedrehten
      // Bild — dann sind seine Ecken relativ zum Original wie in AllMyBooks, und
      // der Messplatz kann sie mit dem Endergebnis vergleichen. Der erste bleibt
      // (auch beim erneuten Bearbeiten der gespeicherte).
      if (erkennung && imOriginal) setErkennung(alt => alt ?? erkennung)
      if (!erkennung) {
        setEckenSuche('fehler')
        return
      }
      // Beim Öffnen erst ab der Güte-Schwelle und nie bei einem schon
      // zugeschnittenen Bild; auf Knopfdruck jeder Fund.
      const roh = automatisch ? uebernehmbareEcken(erkennung) : eckenAufWunsch(erkennung)
      const e = roh ? eckenAusErkennung(roh) : null
      if (e && automatisch) {
        // EIN Rückgängig-Schritt zurück aufs ganze Bild; nur, solange der Nutzer
        // noch nichts getan hat (die Antwort kommt erst nach opencv.js).
        setVerlauf(v => {
          const q = quelleRef.current
          return vorschlagSetzen(v, e, r => (q ? erzwingeFormat(r, q.b, q.h) : r), Date.now())
        })
      } else if (e) {
        aendere(r => ({ ...r, ecken: e }))
      }
      setEckenSuche(e ? null : 'nichts')
    } catch {
      setEckenSuche('fehler')
    }
  }
  // Ohne Start-Ecken einmal von selbst suchen, sobald das Vorschaubild steht.
  const autoGesucht = useRef(null)
  useEffect(() => {
    if (!eckenBeimStart || !begradigt || !quelle || autoGesucht.current === quelle) return
    autoGesucht.current = quelle
    if (!eckenWirksam(verlauf.jetzt.ecken)) eckenSuchen(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eckenBeimStart, begradigt, quelle])

  const abbrechen = () => {
    if (!beschaeftigt) onCancel()
  }

  // Seite darunter nicht scrollen; den Wert davor zurückgeben — ein Fenster
  // darunter (Speichern-Dialog) hat ihn womöglich selbst gesetzt.
  useEffect(() => {
    const vorherWert = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = vorherWert
    }
  }, [])

  // Fokus in den Editor holen und dort halten: Sonst bliebe er auf dem Knopf
  // darunter, und Enter löste dort etwas aus (Review 02.12.2026). Beim
  // Schließen geht er dorthin zurück, wo er war.
  const dialogRef = useRef(null)
  useEffect(() => {
    const vorherFokus = document.activeElement
    dialogRef.current?.focus()
    const halte = (e) => {
      const d = dialogRef.current
      if (d && e.target instanceof Node && !d.contains(e.target)) d.focus()
    }
    document.addEventListener('focusin', halte)
    return () => {
      document.removeEventListener('focusin', halte)
      if (vorherFokus?.isConnected) vorherFokus.focus()
    }
  }, [])

  // ── Tastatur ──
  // Wurde zuletzt mit Zeiger (Maus, Finger) oder Tastatur bedient? Chromium
  // zählt jeden Tastendruck als Tastaturbedienung, BEVOR `keydown` ankommt —
  // `:focus-visible` taugt deshalb nicht als Unterscheidung (Review 02.12.2026).
  const zeigerBedient = useRef(true)

  const tastenRef = useRef(() => {})
  // Nach jedem Commit die aktuelle Fassung hinterlegen (der Hörer bleibt derselbe).
  const tasten = (e, runter) => {
    const ziel = e.target
    const imFeld = !!ziel && /^(INPUT|TEXTAREA|SELECT)$/.test(ziel.tagName)
    const taste = e.key
    if (!runter) {
      if (taste === ' ') setPanBereit(false)
      if (taste === 'v' || taste === 'V') setVorher(false)
      return
    }
    if (taste === 'Tab') zeigerBedient.current = false
    if (taste === 'Escape') {
      // Nur der Editor schließt — nicht auch das Fenster darunter.
      e.stopPropagation()
      e.preventDefault()
      // Eine wartende Pipette bricht zuerst ab, dann ein offener Entwurf, erst dann der Editor.
      if (pipette) setPipette(false)
      else if (entwurfOffen) verwirfEntwurf()
      else abbrechen()
      return
    }
    const strg = e.ctrlKey || e.metaKey
    if (strg && (taste === 'z' || taste === 'Z')) {
      e.preventDefault()
      // Ein offener Entwurf ist der jüngste „Schritt“ — Rückgängig nimmt zuerst ihn zurück.
      if (entwurfOffen && !e.shiftKey) verwirfEntwurf()
      else if (e.shiftKey) wiederholen()
      else rueckgaengig()
      return
    }
    if (strg && (taste === 'y' || taste === 'Y')) {
      e.preventDefault()
      wiederholen()
      return
    }
    if (strg || e.altKey || imFeld) return
    if (taste === 'Enter' && entwurfOffen && ziel?.tagName !== 'BUTTON') {
      e.preventDefault()
      uebernehmeEntwurf()
      return
    }
    // Leertaste auf einem per TASTATUR erreichten Knopf drückt den Knopf. Nach
    // einem Mausklick behält Chrome den Fokus dort — dann gilt weiter
    // „Leertaste + Ziehen = verschieben" (Review 02.12.2026).
    if (taste === ' ' && ziel?.tagName === 'BUTTON' && !zeigerBedient.current) return
    if (taste === ' ') {
      e.preventDefault()
      setPanBereit(true)
    } else if (taste === 'v' || taste === 'V') setVorher(true)
    else if (taste === '0') steuerung.current?.einpassen()
    else if (taste === '1') steuerung.current?.einsZuEins()
    else if (taste === '+' || taste === '=') steuerung.current?.zoome(1.25)
    else if (taste === '-' || taste === '−') steuerung.current?.zoome(1 / 1.25)
    else if (WERKZEUG_TASTE[taste.toLowerCase()]) waehleWerkzeug(WERKZEUG_TASTE[taste.toLowerCase()])
    else if (taste.startsWith('Arrow')) {
      e.preventDefault()
      const dx = taste === 'ArrowLeft' ? -1 : taste === 'ArrowRight' ? 1 : 0
      const dy = taste === 'ArrowUp' ? -1 : taste === 'ArrowDown' ? 1 : 0
      const n = e.shiftKey ? 10 : 1
      if (werkzeug === 'ecken' && gewaehlteEcke !== null && gefaerbt) {
        // Ein Vorschau-Pixel je Druck im gezeigten Ergebnis — wie ein Zug mit
        // der Maus wird daraus ein ENTWURF, entzerrt wird erst mit dem Haken.
        // Einen Schritt, der die Ecken über Kreuz legt, nimmt die Taste nicht
        // an (Fluchtlinie mitten im Bild, Review AMB-34 Runde 3).
        const i = gewaehlteEcke
        const v = [...(eckenEntwurf ?? bildEcken(gefaerbt.width, gefaerbt.height))]
        v[i] = {
          x: Math.min(gefaerbt.width, Math.max(0, v[i].x + dx * n)),
          y: Math.min(gefaerbt.height, Math.max(0, v[i].y + dy * n))
        }
        if (eckenAusEntwurf(v)) setzeEckenEntwurf(v)
      } else {
        steuerung.current?.verschiebe(-dx * 20 * n, -dy * 20 * n)
      }
    }
  }
  useLayoutEffect(() => {
    tastenRef.current = tasten
  })
  useEffect(() => {
    // Erfassungsphase am Fenster: vor den Hörern am Dokument (Modal darunter).
    const runter = (e) => tastenRef.current(e, true)
    const hoch = (e) => tastenRef.current(e, false)
    const blur = () => {
      setPanBereit(false)
      setVorher(false)
    }
    window.addEventListener('keydown', runter, true)
    window.addEventListener('keyup', hoch, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', runter, true)
      window.removeEventListener('keyup', hoch, true)
      window.removeEventListener('blur', blur)
    }
  }, [])

  // ── Bühnen-Eingaben ──
  const anzeige = gefaerbt
  const eckenAnzeige = ecken ?? VOLLES_VIERECK
  const zuschnittAnzeige = zuschnitt ?? { x: 0, y: 0, b: 1, h: 1 }

  // ── Abschnitte (PC: alle; Handy: der des Reiters) ──
  const abschnittDrehen = (
    <Abschnitt
      titel="Drehen & Spiegeln" touch={touch}
      onZuruecksetzen={() => aendere(r => geradeRezept(r, quelle?.b ?? 1, quelle?.h ?? 1))}
      zuruecksetzenAktiv={drehung !== 0 || spiegeln || begradigen !== 0}
    >
      <InhaltDrehen
        begradigen={begradigen}
        touch={touch}
        onDrehe={r => aendere(x => dreheRezept(x, r))}
        onDrehe180={() => aendere(x => dreheRezept(dreheRezept(x, 'rechts'), 'rechts'))}
        onSpiegle={() => aendere(spiegleRezept)}
        onBegradigen={w => {
          const [zug, eintrag] = zugSchritt(begradigenZug.current)
          begradigenZug.current = zug
          aendere((r, basis) => (quelle ? setzeBegradigen(basis, w, quelle.b, quelle.h) : r), eintrag)
        }}
        onBegradigenZug={an => {
          begradigenZug.current = an ? zugBeginn(begradigenZug.current) : zugEnde(begradigenZug.current)
        }}
      />
    </Abschnitt>
  )
  const eckenKnopf = onEckenSuchen && (
    <button
      type="button"
      onClick={() => eckenSuchen(false)}
      disabled={!begradigt || eckenSuche === 'laeuft'}
      title="Ecken der Schachtel automatisch suchen"
      className={`rounded-md border border-rail-line px-2 text-[11px] font-semibold normal-case tracking-normal text-rail-ink transition-colors hover:border-rail-line-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent disabled:opacity-50 ${
        touch ? '-my-3 min-h-[44px] min-w-[44px]' : 'h-6'
      }`}
    >
      {eckenSuche === 'laeuft' ? 'Sucht …' : 'Automatisch'}
    </button>
  )
  const eckenMeldung =
    eckenSuche === 'nichts'
      ? 'Keine Schachtelkanten gefunden – Ecken bitte von Hand ziehen.'
      : eckenSuche === 'fehler'
        ? 'Die automatische Suche ist gerade nicht erreichbar – Ecken bitte von Hand ziehen.'
        : null
  const abschnittEcken = (
    <Abschnitt
      titel="Ecken" touch={touch}
      zusatz={eckenKnopf}
      onZuruecksetzen={() => aendere(r => ({ ...r, ecken: null }))}
      zuruecksetzenAktiv={ecken !== null}
    >
      {eckenMeldung && (
        <p role="status" className="mb-2 text-[11px] leading-snug text-rail-accent">
          {eckenMeldung}
        </p>
      )}
      <InhaltEcken
        gewaehlt={gewaehlteEcke}
        touch={touch}
        onWaehle={i => {
          setGewaehlteEcke(i)
          waehleWerkzeug('ecken')
        }}
      />
    </Abschnitt>
  )
  const abschnittZuschnitt = (
    <Abschnitt
      titel="Zuschnitt" touch={touch}
      onZuruecksetzen={() => aendere(r => ({ ...r, zuschnitt: null, format: 'frei' }))}
      zuruecksetzenAktiv={zuschnitt !== null || format !== 'frei'}
    >
      <InhaltZuschnitt format={format} touch={touch} onFormat={setzeFormat} />
    </Abschnitt>
  )
  const autoKnopf = (
    <button
      type="button"
      onClick={automatisch}
      title="Helligkeit, Kontrast und Schatten automatisch einstellen"
      className={`rounded-md border border-rail-line px-2 text-[11px] font-semibold normal-case tracking-normal text-rail-ink transition-colors hover:border-rail-line-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent ${
        touch ? '-my-3 min-h-[44px] min-w-[44px]' : 'h-6'
      }`}
    >
      Auto
    </button>
  )
  const abschnittLicht = (
    <Abschnitt
      titel="Licht" touch={touch}
      zusatz={autoKnopf}
      onZuruecksetzen={() => setzeLichtWerte({ helligkeit: 0, kontrast: 0, schatten: 0 })}
      zuruecksetzenAktiv={licht.helligkeit !== 0 || licht.kontrast !== 0 || licht.schatten !== 0}
    >
      <InhaltLicht licht={licht} touch={touch} onLicht={setzeLicht} />
    </Abschnitt>
  )
  const abschnittFarbe = (
    <Abschnitt
      titel="Farbe" touch={touch}
      onZuruecksetzen={() => setzeLichtWerte({ saettigung: 0, waerme: 0, toenung: 0 })}
      zuruecksetzenAktiv={licht.saettigung !== 0 || licht.waerme !== 0 || licht.toenung !== 0}
    >
      <InhaltFarbe licht={licht} touch={touch} pipette={pipette} onLicht={setzeLicht} onPipette={schaltePipette} />
    </Abschnitt>
  )
  const abschnittEinzeln = (
    <Abschnitt
      titel="Einzelne Farbtöne" touch={touch}
      onZuruecksetzen={() => aendere(r => ({ ...r, licht: { ...r.licht, einzeln: KEINE_EINZELFARBEN } }))}
      zuruecksetzenAktiv={einzelnWirksam(licht)}
    >
      <InhaltEinzelfarben
        einzeln={licht.einzeln}
        gewaehlt={farbton}
        touch={touch}
        onWaehle={setFarbton}
        onWert={(feld, w) => setzeEinzel(farbton, feld, w)}
      />
    </Abschnitt>
  )
  const blatt = {
    drehen: abschnittDrehen,
    ecken: abschnittEcken,
    zuschnitt: abschnittZuschnitt,
    licht: abschnittLicht,
    farbe: abschnittFarbe,
    einzeln: abschnittEinzeln
  }

  // ── Rahmen-Bausteine ──
  const kopfKnopf =
    'items-center justify-center gap-1.5 rounded-lg border border-rail-line bg-rail-3 text-sm text-rail-ink transition-colors hover:border-rail-line-2 disabled:opacity-40 disabled:hover:border-rail-line focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent'
  const kopfGroesse = touch ? 'h-11 min-w-[44px] px-2.5' : 'h-9 min-w-[36px] px-2.5'

  // Die Seite legt der Aufrufer fest (Front-/Backcover) — kein Umschalter.
  const kopfTitel = (
    <span className="flex min-w-0 flex-col leading-tight">
      <span className="truncate text-[15px] font-semibold">{titel}</span>
      {untertitel && <span className="hidden truncate text-xs text-rail-ink-2 sm:block">{untertitel}</span>}
    </span>
  )

  let inhalt
  if (ladeFehler) {
    inhalt = (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
        <p className="text-sm text-rail-ink">Dieses Bild konnte nicht geöffnet werden.</p>
        <p className="max-w-md text-xs text-rail-ink-2">
          Möglich ist ein Format, das dieser Browser nicht darstellt, oder eine beschädigte Datei. Ein Foto im
          JPEG- oder PNG-Format funktioniert sicher.
        </p>
        <button type="button" onClick={onCancel} className="rounded-lg bg-rail-accent px-4 py-2 text-sm font-semibold text-rail hover:brightness-110">
          Schließen
        </button>
      </div>
    )
  } else if (!quelle) {
    inhalt = (
      <div className="flex flex-1 items-center justify-center" aria-label="Bild wird geladen">
        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-rail-accent" />
      </div>
    )
  } else {
    const werkzeugKnopf = (w, titel, symbol) => (
      <button
        type="button"
        onClick={() => waehleWerkzeug(w)}
        title={titel}
        aria-label={titel}
        aria-pressed={werkzeug === w}
        className={`grid h-[42px] w-[42px] place-items-center rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent ${
          werkzeug === w ? 'bg-rail-accent text-rail' : 'text-rail-ink-2 hover:bg-rail-3'
        }`}
      >
        {symbol}
      </button>
    )
    inhalt = (
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <nav className="hidden w-14 flex-col items-center gap-1 border-r border-rail-line bg-rail py-2.5 lg:flex" aria-label="Werkzeuge">
          {werkzeugKnopf('ansicht', 'Ansicht verschieben (H)', <SymbolHand />)}
          {werkzeugKnopf('ecken', 'Ecken / Perspektive (E)', <SymbolEcken />)}
          {werkzeugKnopf('zuschnitt', 'Zuschneiden (C)', <SymbolZuschnitt />)}
        </nav>

        <div className="relative min-h-0 flex-1">
          <Buehne
            bild={anzeige}
            skal={skal}
            modus={modus}
            ecken={eckenAnzeige}
            quellGroesse={{ b: begradigt?.width ?? 1, h: begradigt?.height ?? 1 }}
            einpassKennung={`${file.name}|${file.size}|${file.lastModified}|${drehung}|${eckenWirksam(ecken) ? 'ecken' : 'voll'}|${entzerrZaehler}`}
            zuschnitt={zuschnittAnzeige}
            verhaeltnis={
              // Die Bühne zieht in Pixeln der GERUNDETEN Vorschau — das
              // Verhältnis in deren Maß umrechnen, sonst zöge `erzwingeFormat`
              // bei kleinen Ecken an jedem Zugschritt nach.
              verhaeltnis && entzerrt
                ? (verhaeltnis * (entzerrt.width / entzerrt.height)) / (groesseEntzerrt.b / groesseEntzerrt.h)
                : verhaeltnis
            }
            pipette={pipette}
            onPipette={onPipette}
            vorher={vorher ? original : null}
            touch={touch}
            panBereit={panBereit}
            gewaehlteEcke={gewaehlteEcke}
            onWaehleEcke={setGewaehlteEcke}
            eckenEntwurf={eckenEntwurf}
            onEckenEntwurf={setzeEckenEntwurf}
            zuschnittEntwurf={zuschnittEntwurf}
            onZuschnittEntwurf={setzeZuschnittEntwurf}
            steuerung={steuerung}
            hinweis={!eckenOk ? '' : pipette ? HINWEIS_PIPETTE[touch ? 'finger' : 'maus'] : HINWEISE[werkzeug]}
            onVorher={setVorher}
          />
          {entwurfOffen && (
            <div
              role="group"
              data-entwurf-leiste=""
              aria-label={entwurfOffen === 'ecken' ? 'Entzerren übernehmen' : 'Zuschnitt übernehmen'}
              className="absolute bottom-3 left-3 flex items-center gap-1 rounded-xl border border-white/15 bg-black/75 p-1 shadow-lg backdrop-blur lg:bottom-[4.25rem] lg:left-1/2 lg:-translate-x-1/2"
            >
              <button
                type="button"
                onClick={uebernehmeEntwurf}
                title="Übernehmen (Enter)"
                className={`flex items-center gap-1.5 rounded-lg bg-rail-ok px-3 text-sm font-semibold text-white transition-colors hover:bg-rail-ok-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
                  touch ? 'h-11' : 'h-9'
                }`}
              >
                <CheckIcon className="h-5 w-5" aria-hidden="true" />
                {entwurfOffen === 'ecken' ? 'Entzerren' : 'Zuschneiden'}
              </button>
              <button
                type="button"
                onClick={verwirfEntwurf}
                title="Verwerfen (Esc)"
                className={`flex items-center gap-1.5 rounded-lg px-3 text-sm text-rail-ink transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent ${
                  touch ? 'h-11' : 'h-9'
                }`}
              >
                <XMarkIcon className="h-5 w-5" aria-hidden="true" />
                Verwerfen
              </button>
            </div>
          )}
          {werkzeug === 'zuschnitt' && zuschnittWirksam(zuschnitt) && !zuschnittEntwurf && eckenOk && (
            <button
              type="button"
              onClick={hebeZuschnittAuf}
              title="Zuschnitt aufheben und das ganze Bild zeigen"
              className={`absolute right-3 top-3 flex items-center gap-1.5 rounded-lg border border-white/15 bg-black/70 px-3 text-sm text-rail-ink backdrop-blur transition-colors hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent ${
                touch ? 'h-11' : 'h-9'
              }`}
            >
              <SymbolZuschnitt className="h-4 w-4" />
              Zuschnitt aufheben
            </button>
          )}
          {!eckenOk && (
            <div role="alert" className="pointer-events-none absolute inset-x-3 top-3 rounded-lg bg-rail-accent px-3 py-2 text-xs font-medium text-rail lg:right-auto lg:max-w-md">
              Die Ecken liegen über Kreuz oder zu nah beieinander. Bitte die vier Ecken auf die Ecken des Covers ziehen.
            </div>
          )}
        </div>

        <aside className="hidden w-[300px] overflow-y-auto border-l border-rail-line bg-rail-2 lg:block" aria-label="Einstellungen">
          {abschnittDrehen}
          {abschnittEcken}
          {abschnittZuschnitt}
          {abschnittLicht}
          {abschnittFarbe}
          {abschnittEinzeln}
          <Abschnitt titel="Bedienung">
            <Bedienhilfe />
          </Abschnitt>
        </aside>

        {/* Handy: Blatt + Reiter im Daumenbereich */}
        <div className="lg:hidden">
          {!blattZu && (
            <div className="max-h-[38dvh] overflow-y-auto rounded-t-2xl border-t border-rail-line bg-rail-2">
              <button
                type="button"
                onClick={() => setBlattZu(true)}
                aria-label="Regler einklappen"
                className={`mx-auto block w-full ${touch ? 'h-11' : 'h-6'}`}
              >
                <span className="mx-auto block h-1 w-10 rounded-full bg-rail-line" />
              </button>
              {blatt[reiter]}
            </div>
          )}
          <nav className="grid grid-cols-6 border-t border-rail-line bg-rail pb-[env(safe-area-inset-bottom)]" aria-label="Werkzeuge">
            {REITER.map(x => (
              <button
                key={x.r}
                type="button"
                onClick={() => waehleReiter(x.r)}
                aria-pressed={reiter === x.r}
                className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] ${
                  reiter === x.r ? 'text-rail-accent' : 'text-rail-ink-2'
                }`}
              >
                {x.r === 'drehen' && <SymbolDrehen className="h-6 w-6" />}
                {x.r === 'ecken' && <SymbolEcken className="h-6 w-6" />}
                {x.r === 'zuschnitt' && <SymbolZuschnitt className="h-6 w-6" />}
                {x.r === 'licht' && <SunIcon className="h-6 w-6" />}
                {x.r === 'farbe' && <SwatchIcon className="h-6 w-6" />}
                {x.r === 'einzeln' && <SymbolFarbtoene className="h-6 w-6" />}
                {x.text}
              </button>
            ))}
          </nav>
        </div>
      </div>
    )
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex h-[100dvh] flex-col bg-rail-ground text-rail-ink outline-none"
      ref={dialogRef}
      tabIndex={-1}
      onPointerDownCapture={() => {
        zeigerBedient.current = true
      }}
      role="dialog"
      aria-modal="true"
      aria-label={titel}
    >
      {/* Kopf: immer sichtbar — Übernehmen/Abbrechen sind nie weggescrollt */}
      <header className="flex h-14 shrink-0 items-center gap-1.5 border-b border-rail-line bg-rail px-2 lg:px-3.5">
        <button
          type="button"
          onClick={abbrechen}
          disabled={beschaeftigt}
          aria-label="Abbrechen"
          className={`${kopfKnopf} ${kopfGroesse} inline-flex lg:hidden`}
        >
          <XMarkIcon className="h-5 w-5" />
        </button>
        <h2 className="mr-2 min-w-0">{kopfTitel}</h2>
        <span className="flex-1" />
        <button
          type="button"
          onClick={() => (entwurfOffen ? verwirfEntwurf() : rueckgaengig())}
          disabled={(!kannZurueck(verlauf) && !entwurfOffen) || beschaeftigt}
          title="Rückgängig (Strg+Z)"
          aria-label="Rückgängig"
          className={`${kopfKnopf} ${kopfGroesse} inline-flex`}
        >
          <ArrowUturnLeftIcon className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          onClick={wiederholen}
          disabled={!kannVor(verlauf) || beschaeftigt}
          title="Wiederholen (Strg+Y)"
          aria-label="Wiederholen"
          className={`${kopfKnopf} ${kopfGroesse} inline-flex`}
        >
          <ArrowUturnRightIcon className="h-[18px] w-[18px]" />
        </button>
        <button
          type="button"
          title="Gedrückt halten zeigt das Original (Taste V)"
          aria-label="Original zeigen, solange gedrückt"
          disabled={!quelle}
          onPointerDown={() => setVorher(true)}
          onPointerUp={() => setVorher(false)}
          onPointerLeave={() => setVorher(false)}
          onPointerCancel={() => setVorher(false)}
          onContextMenu={e => e.preventDefault()}
          className={`${kopfKnopf} ${kopfGroesse} hidden sm:inline-flex`}
        >
          <EyeIcon className="h-[18px] w-[18px]" />
          <span className="hidden xl:inline">Vorher</span>
        </button>
        <span className="mx-1 hidden w-2 lg:block" />
        <button
          type="button"
          onClick={abbrechen}
          disabled={beschaeftigt}
          className={`${kopfKnopf} ${kopfGroesse} hidden px-3 lg:inline-flex`}
        >
          Abbrechen
        </button>
        <button
          type="button"
          onClick={() => void uebernehmen()}
          disabled={!quelle || beschaeftigt || !eckenOk || knopfSucheLaeuft}
          className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-rail-accent px-3.5 text-sm font-semibold text-rail transition-colors hover:brightness-110 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${
            touch ? 'h-11' : 'h-9'
          }`}
        >
          {beschaeftigt ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-rail border-t-transparent" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">{rechnet ? 'Wird berechnet …' : 'Wird gespeichert …'}</span>
            </>
          ) : (
            <>
              <span className="sm:hidden">Fertig</span>
              <span className="hidden sm:inline">Übernehmen</span>
            </>
          )}
        </button>
      </header>

      {exportFehler && (
        <div role="alert" className="shrink-0 bg-rail-crit px-4 py-2 text-sm text-rail-crit-ink">
          {exportFehler}
        </div>
      )}

      {inhalt}
    </div>,
    document.body,
  )
}
