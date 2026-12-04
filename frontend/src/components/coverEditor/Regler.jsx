// Abschnitte der Seitenleiste (PC) bzw. des Blatts (Handy). Dieselben
// Bausteine an beiden Stellen — nur die Anordnung unterscheidet sich.
//
// ⚠ Tailwind-Klassen stehen als vollständige Literale da; zusammengesetzte
// Namen fände Tailwind zur Bauzeit nicht.

import { EyeDropperIcon } from '@heroicons/react/24/outline'

import {
  einzelfarbeWirksam,
  FARBTOENE
} from '../../lib/coverEditor/farbe'
import { ECKEN_FARBEN } from './eckenFarben'
import { SymbolLinksDrehen, SymbolRechtsDrehen, SymbolSpiegeln, SymbolZuruecksetzen } from './Symbole'

export function Abschnitt({
  titel,
  onZuruecksetzen,
  zuruecksetzenAktiv = true,
  touch = false,
  zusatz,
  children
}) {
  return (
    <section className="border-b border-rail-line px-3.5 py-3 last:border-b-0">
      <h3 className="mb-2.5 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-rail-ink-3">
        {titel}
        <span className="flex-1" />
        {zusatz}
        {onZuruecksetzen && (
          <button
            type="button"
            onClick={onZuruecksetzen}
            disabled={!zuruecksetzenAktiv}
            title={`${titel}: zurücksetzen`}
            aria-label={`${titel} zurücksetzen`}
            className={`grid place-items-center rounded-md text-rail-ink-3 transition-colors hover:text-rail-accent disabled:opacity-30 disabled:hover:text-rail-ink-3 ${
              touch ? '-my-3 -mr-2 min-h-[44px] min-w-[44px]' : '-m-1.5 p-1.5'
            }`}
          >
            <SymbolZuruecksetzen />
          </button>
        )}
      </h3>
      {children}
    </section>
  )
}

export function Knopf({
  aktiv = false,
  onClick,
  title,
  touch,
  children
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-pressed={aktiv}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent ${
        touch ? 'min-h-[44px] min-w-[44px]' : 'h-8'
      } ${
        aktiv
          ? 'border-rail-accent text-rail-accent bg-rail-accent/10'
          : 'border-rail-line bg-rail-3 text-rail-ink hover:border-rail-line-2'
      }`}
    >
      {children}
    </button>
  )
}

/** Regler mit Wertanzeige; Doppelklick auf den Regler oder ein Klick/Tipp auf den Wert = zurück auf 0. */
export function Regler({
  name,
  wert,
  min,
  max,
  schritt = 1,
  einheit = '',
  touch,
  onWert,
  onZug
}) {
  const anzeige = `${wert > 0 ? '+' : wert < 0 ? '−' : ''}${Math.abs(wert).toLocaleString('de-DE', {
    maximumFractionDigits: 1
  })}${einheit}`
  return (
    <div className="mt-2.5 first:mt-0">
      <span className="mb-1 flex items-center justify-between text-xs text-rail-ink-2">
        <span>{name}</span>
        <button
          type="button"
          onClick={() => onWert(0)}
          title="Auf 0 zurücksetzen"
          className={`rounded font-semibold tabular-nums text-rail-ink hover:text-rail-accent ${
            touch ? '-my-3 min-h-[44px] min-w-[44px] px-2' : 'px-1'
          }`}
        >
          {anzeige}
        </button>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={schritt}
        value={wert}
        aria-label={name}
        onChange={e => onWert(Number(e.target.value))}
        onDoubleClick={() => onWert(0)}
        onPointerDown={() => {
          if (!onZug) return
          onZug(true)
          // Am Fenster: Endet der Zug neben dem Regler, sähe der Regler das
          // Loslassen der Maus sonst nicht.
          // `blur`: Geht das Loslassen beim Fensterwechsel verloren, endet der
          // Zug trotzdem.
          const ende = () => {
            onZug(false)
            window.removeEventListener('pointerup', ende)
            window.removeEventListener('pointercancel', ende)
            window.removeEventListener('blur', ende)
          }
          window.addEventListener('pointerup', ende)
          window.addEventListener('pointercancel', ende)
          window.addEventListener('blur', ende)
        }}
        className={`w-full accent-rail-accent ${touch ? 'h-11' : 'h-5'}`}
      />
    </div>
  )
}

export function InhaltDrehen({
  begradigen,
  touch,
  onDrehe,
  onDrehe180,
  onSpiegle,
  onBegradigen,
  onBegradigenZug
}) {
  return (
    <>
      <div className="flex flex-wrap gap-1.5">
        <Knopf touch={touch} title="90° nach links drehen" onClick={() => onDrehe('links')}>
          <SymbolLinksDrehen className="h-4 w-4" />
          90°
        </Knopf>
        <Knopf touch={touch} title="90° nach rechts drehen" onClick={() => onDrehe('rechts')}>
          <SymbolRechtsDrehen className="h-4 w-4" />
          90°
        </Knopf>
        <Knopf touch={touch} title="180° drehen" onClick={onDrehe180}>
          180°
        </Knopf>
        <Knopf touch={touch} title="Waagerecht spiegeln" onClick={onSpiegle}>
          <SymbolSpiegeln className="h-4 w-4" />
        </Knopf>
      </div>
      <div className="mt-3">
        <Regler name="Begradigen" wert={begradigen} min={-45} max={45} schritt={0.1} einheit="°" touch={touch} onWert={onBegradigen} onZug={onBegradigenZug} />
      </div>
    </>
  )
}

const ECKEN_NAMEN = ['Oben links', 'Oben rechts', 'Unten rechts', 'Unten links']

export function InhaltEcken({
  gewaehlt,
  touch,
  onWaehle
}) {
  // Reihenfolge der Kacheln wie am Bild: OL OR / UL UR
  return (
    <>
      <div className="grid grid-cols-2 gap-1.5">
        {[0, 1, 3, 2].map(i => (
          <button
            key={i}
            type="button"
            onClick={() => onWaehle(i)}
            aria-pressed={gewaehlt === i}
            className={`flex items-center gap-1.5 rounded-lg px-2 text-xs font-semibold text-white ${
              touch ? 'min-h-[44px]' : 'h-8'
            } ${gewaehlt === i ? 'ring-2 ring-white' : ''}`}
            style={{ background: ECKEN_FARBEN[i] }}
          >
            <span className="h-2 w-2 rounded-full bg-white/90" aria-hidden="true" />
            {ECKEN_NAMEN[i]}
          </button>
        ))}
      </div>
      <p className="mt-2 text-[11px] leading-snug text-rail-ink-3">
        {touch
          ? 'Ecken auf die Ecken des Covers ziehen. Die Lupe zeigt, wo der Punkt liegt.'
          : 'Ecken auf die Ecken des Covers ziehen · Kantenmitte zieht beide Ecken · Pfeiltasten verschieben die gewählte Ecke (Umschalt = 10×)'}
      </p>
    </>
  )
}

const FORMATE = [
  { f: 'frei', text: 'Frei', title: 'Freier Zuschnitt' },
  { f: 'original', text: 'Wie Bild', title: 'Seitenverhältnis des Bildes beibehalten' },
]

export function InhaltZuschnitt({
  format,
  touch,
  onFormat
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {FORMATE.map(x => (
        <Knopf key={x.f} touch={touch} aktiv={format === x.f} title={x.title} onClick={() => onFormat(x.f)}>
          {x.text}
        </Knopf>
      ))}
    </div>
  )
}

export function InhaltLicht({
  licht,
  touch,
  onLicht
}) {
  return (
    <>
      <Regler name="Helligkeit" wert={licht.helligkeit} min={-100} max={100} touch={touch} onWert={w => onLicht('helligkeit', w)} />
      <Regler name="Kontrast" wert={licht.kontrast} min={-100} max={100} touch={touch} onWert={w => onLicht('kontrast', w)} />
      <Regler name="Schatten aufhellen" wert={licht.schatten} min={0} max={100} touch={touch} onWert={w => onLicht('schatten', w)} />
    </>
  )
}

export function InhaltFarbe({
  licht,
  touch,
  pipette,
  onLicht,
  onPipette
}) {
  return (
    <>
      <Knopf touch={touch} aktiv={pipette} title="Weißabgleich: auf eine Stelle klicken, die weiß oder grau sein soll" onClick={() => onPipette(!pipette)}>
        <EyeDropperIcon className="h-4 w-4" />
        Weißabgleich
      </Knopf>
      {pipette && (
        <p className="mt-2 text-[11px] leading-snug text-rail-accent" role="status">
          {touch ? 'Auf eine Stelle tippen' : 'Auf eine Stelle klicken'}, die weiß oder grau sein soll.
        </p>
      )}
      <div className="mt-3">
        <Regler name="Sättigung" wert={licht.saettigung} min={-100} max={100} touch={touch} onWert={w => onLicht('saettigung', w)} />
        <Regler name="Wärme" wert={licht.waerme} min={-100} max={100} touch={touch} onWert={w => onLicht('waerme', w)} />
        <Regler name="Tönung" wert={licht.toenung} min={-100} max={100} touch={touch} onWert={w => onLicht('toenung', w)} />
      </div>
    </>
  )
}

const FARBTON_NAMEN = {
  rot: 'Rot',
  orange: 'Orange',
  gelb: 'Gelb',
  gruen: 'Grün',
  tuerkis: 'Türkis',
  blau: 'Blau',
  lila: 'Lila',
  magenta: 'Magenta'
}

const FARBTON_MUSTER = {
  rot: '#e5484d',
  orange: '#f2994a',
  gelb: '#f5d90a',
  gruen: '#46a758',
  tuerkis: '#12a594',
  blau: '#3e63dd',
  lila: '#8e4ec6',
  magenta: '#d6409f'
}

export function InhaltEinzelfarben({
  einzeln,
  gewaehlt,
  touch,
  onWaehle,
  onWert
}) {
  const e = einzeln[gewaehlt]
  const name = FARBTON_NAMEN[gewaehlt]
  return (
    <>
      {/* Am Handy zwei Reihen: acht Felder à 44 px passen nicht in 375 px. */}
      <div className={`grid gap-1.5 ${touch ? 'grid-cols-4' : 'grid-cols-8'}`} role="group" aria-label="Farbton wählen">
        {FARBTOENE.map(f => (
          <button
            key={f}
            type="button"
            onClick={() => onWaehle(f)}
            aria-pressed={gewaehlt === f}
            aria-label={`${FARBTON_NAMEN[f]}${einzelfarbeWirksam(einzeln[f]) ? ' (geändert)' : ''}`}
            title={FARBTON_NAMEN[f]}
            className={`grid place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rail-accent ${
              touch ? 'min-h-[44px] min-w-[44px]' : 'h-8'
            } ${gewaehlt === f ? 'bg-white/10' : 'hover:bg-white/5'}`}
          >
            <span
              className={`grid h-6 w-6 place-items-center rounded-full ${gewaehlt === f ? 'ring-2 ring-white ring-offset-2 ring-offset-rail-2' : ''}`}
              style={{ background: FARBTON_MUSTER[f] }}
            >
              {einzelfarbeWirksam(einzeln[f]) && <span className="h-1.5 w-1.5 rounded-full bg-white shadow" aria-hidden="true" />}
            </span>
          </button>
        ))}
      </div>
      <div className="mt-3">
        <Regler name={`${name}: Farbton`} wert={e.farbton} min={-100} max={100} touch={touch} onWert={w => onWert('farbton', w)} />
        <Regler name={`${name}: Sättigung`} wert={e.saettigung} min={-100} max={100} touch={touch} onWert={w => onWert('saettigung', w)} />
        <Regler name={`${name}: Helligkeit`} wert={e.helligkeit} min={-100} max={100} touch={touch} onWert={w => onWert('helligkeit', w)} />
      </div>
    </>
  )
}

const Taste = ({ children }) => (
  <kbd className="rounded border border-rail-line bg-rail-3 px-1.5 py-0.5 font-mono text-[11px] text-rail-ink">
    {children}
  </kbd>
)

export function Bedienhilfe() {
  return (
    <div className="space-y-1.5 text-xs text-rail-ink-2">
      <div>Ziehen auf freier Fläche, rechte Taste oder <Taste>Leertaste</Taste> + Ziehen = verschieben</div>
      <div>Mausrad = Zoom zum Zeiger · Doppelklick = einpassen</div>
      <div><Taste>0</Taste> einpassen · <Taste>1</Taste> 1:1 · <Taste>+</Taste>/<Taste>−</Taste> Zoom</div>
      <div><Taste>Strg+Z</Taste> rückgängig · <Taste>Strg+Y</Taste> wiederholen</div>
      <div>Gezogene Ecken/Zuschnitt: <Taste>Enter</Taste> übernehmen · <Taste>Esc</Taste> verwerfen</div>
      <div><Taste>V</Taste> halten = Original · <Taste>E</Taste> Ecken · <Taste>C</Taste> Zuschnitt · <Taste>H</Taste> Ansicht</div>
      <div>Doppelklick auf einen Regler = zurück auf 0</div>
    </div>
  )
}
