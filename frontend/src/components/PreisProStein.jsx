import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline'
import { setsApi } from '../api/client'
import { fehlerText } from '../lib/fehler'
import { steinFarbe, zahl, euro } from '../lib/stein'

/* Preis pro Stein nach Hersteller: links eine scrollbare Herstellerliste, rechts die
   Sets des gewaehlten Herstellers (oder alle Hersteller im Vergleich) als Balken in Cent
   pro Stein. Oben ein Umschalter je Steinart - Diamond-Steine sind pro Stein viel billiger
   als Standard, gemischt wuerden sie jeden Vergleich „gewinnen".
   Durchschnitte sind gewichtet (Gesamtpreis / Gesamtsteine), nicht der Mittelwert der Sets.
   Entwurf: docs/mockup-preis-pro-stein.html (nicht im Repo, enthaelt echte Daten). */

const ALLE = '__alle__'
const LBL = 13 // rem, Spalte fuer die Namen
const WERT = 3.75 // rem, Spalte fuer die Zahl

const cent = (preis, steine) => preis / steine * 100
const gewichtet = (sets) => {
  const steine = sets.reduce((a, s) => a + s.parts_count, 0)
  return steine ? cent(sets.reduce((a, s) => a + s.price, 0), steine) : 0
}
const ct = (n, stellen = 1) =>
  n.toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen })
const steinart = (s) => s.stone_size || 'Ohne Angabe'

export function PreisProStein() {
  const navigate = useNavigate()
  const [alleSets, setAlleSets] = useState(null)
  const [fehler, setFehler] = useState('')
  const [art, setArt] = useState(ALLE)
  const [hersteller, setHersteller] = useState(null)
  const [suche, setSuche] = useState('')
  const [sortierung, setSortierung] = useState('sets')

  useEffect(() => {
    setsApi.list({})
      .then(res => setAlleSets(res.data.sets.filter(s => s.parts_count > 0 && s.price > 0)))
      .catch(err => setFehler(fehlerText(err, 'Sets konnten nicht geladen werden')))
  }, [])

  // Steinarten mit Anzahl, die groesste zuerst
  const arten = useMemo(() => {
    if (!alleSets) return []
    const m = {}
    alleSets.forEach(s => { m[steinart(s)] = (m[steinart(s)] || 0) + 1 })
    return Object.entries(m).sort((a, b) => b[1] - a[1])
  }, [alleSets])

  const sets = useMemo(
    () => (alleSets || []).filter(s => art === ALLE || steinart(s) === art),
    [alleSets, art],
  )

  const herstellerListe = useMemo(() => {
    const m = {}
    sets.forEach(s => { (m[s.manufacturer || 'Unbekannt'] ||= []).push(s) })
    return Object.entries(m).map(([name, arr]) => ({ name, sets: arr, ct: gewichtet(arr) }))
  }, [sets])

  // Gewaehlter Hersteller hat in dieser Steinart keine Sets mehr -> zurueck auf „Alle"
  const gewaehlt = herstellerListe.find(h => h.name === hersteller) || null
  const gesamt = gewichtet(sets)

  if (fehler) return <p className="text-[12px] text-ink-3">{fehler}</p>
  if (!alleSets) return <p className="py-8 text-center text-[12px] text-ink-3">Lade…</p>
  if (alleSets.length === 0) return null

  const maxListe = Math.max(...herstellerListe.map(h => h.ct), 0)
  const q = suche.trim().toLowerCase()
  const sichtbar = herstellerListe
    .filter(h => h.name.toLowerCase().includes(q))
    .sort((a, b) =>
      sortierung === 'sets' ? b.sets.length - a.sets.length || a.name.localeCompare(b.name, 'de')
        : sortierung === 'ct' ? a.ct - b.ct
          : a.name.localeCompare(b.name, 'de'))

  return (
    <div className="flex flex-col gap-3">
      {/* Grosser Umschalter je Steinart */}
      <div className="flex flex-wrap gap-1 rounded-xl bg-surface-3 p-1" role="tablist" aria-label="Steinart">
        {[[ALLE, alleSets.length], ...arten].map(([name, anzahl]) => {
          const aktiv = art === name
          return (
            <button
              key={name}
              type="button"
              role="tab"
              aria-selected={aktiv}
              onClick={() => setArt(name)}
              className={`flex flex-auto items-center justify-center gap-2 rounded-lg px-3 py-2 text-[13px] whitespace-nowrap
                font-semibold transition-colors
                ${aktiv ? 'bg-surface text-ink shadow-s' : 'text-ink-2 hover:bg-surface-2 hover:text-ink'}`}
            >
              {name !== ALLE && <span className="h-2 w-2 rounded-xs" style={{ background: steinFarbe(name) }} />}
              {name === ALLE ? 'Alle Steinarten' : name}
              <span className="font-mono text-[11px] font-medium text-ink-3">{anzahl}</span>
            </button>
          )
        })}
      </div>

      <div className="grid gap-3 md:grid-cols-[16.5rem_minmax(0,1fr)]">
        {/* Herstellerliste */}
        <div className="flex max-h-[30rem] flex-col overflow-hidden rounded-lg border border-line bg-surface-2">
          <div className="flex flex-col gap-1.5 border-b border-line p-2">
            <div className="relative">
              <MagnifyingGlassIcon className="absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-3" />
              <input
                type="text"
                value={suche}
                onChange={e => setSuche(e.target.value)}
                placeholder="Hersteller suchen…"
                aria-label="Hersteller suchen"
                className="input-field py-1.5 pl-8 text-[13px]"
              />
            </div>
            <div className="flex rounded-md bg-surface-3 p-0.5" role="group" aria-label="Sortierung">
              {[['sets', 'Anzahl'], ['ct', 'ct/Stein'], ['name', 'A–Z']].map(([k, l]) => (
                <button
                  key={k}
                  type="button"
                  aria-pressed={sortierung === k}
                  onClick={() => setSortierung(k)}
                  className={`flex-1 rounded-[5px] py-1 text-[11.5px] font-medium
                    ${sortierung === k ? 'bg-surface text-ink shadow-s' : 'text-ink-2 hover:text-ink'}`}
                >
                  {l}
                </button>
              ))}
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-1 [scrollbar-width:thin]">
            {!q && (
              <ListenZeile
                aktiv={!gewaehlt}
                onClick={() => setHersteller(null)}
                name="Alle Hersteller"
                wert={gesamt}
                unten={`${zahl(sets.length)} Sets · Vergleich der Hersteller`}
              />
            )}
            {sichtbar.map(h => (
              <ListenZeile
                key={h.name}
                aktiv={gewaehlt?.name === h.name}
                onClick={() => setHersteller(h.name)}
                name={h.name}
                wert={h.ct}
                unten={`${h.sets.length} ${h.sets.length === 1 ? 'Set' : 'Sets'}`}
                anteil={maxListe ? h.ct / maxListe : 0}
              />
            ))}
            {sichtbar.length === 0 && <p className="p-2 text-[12px] text-ink-3">Kein Hersteller gefunden</p>}
          </div>
          <div className="border-t border-line px-2.5 py-1.5 text-[10.5px] text-ink-3">
            {sichtbar.length} von {herstellerListe.length} Herstellern
          </div>
        </div>

        {/* Diagramm */}
        <div className="min-w-0">
          {gewaehlt
            ? <HerstellerAnsicht h={gewaehlt} gesamt={gesamt} gruppieren={art === ALLE}
                onSet={s => navigate(`/sets?search=${encodeURIComponent(s.name)}`)} />
            : <VergleichAnsicht liste={herstellerListe} gesamt={gesamt} onWahl={setHersteller} />}
        </div>
      </div>
    </div>
  )
}

function ListenZeile({ aktiv, onClick, name, wert, unten, anteil }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={aktiv}
      className={`relative grid w-full grid-cols-[1fr_auto] gap-x-2 rounded-md py-1.5 pr-2 pl-3 text-left transition-colors
        ${aktiv ? 'bg-gold-soft before:absolute before:top-2 before:bottom-2 before:left-0.5 before:w-[3px] before:rounded-xs before:bg-gold'
          : 'hover:bg-surface-3'}`}
    >
      <span className="truncate text-[13px] font-medium">{name}</span>
      <span className="font-mono text-[11px] text-ink-2">{ct(wert)} ct</span>
      <span className="col-span-2 flex items-center gap-1.5 text-[10.5px] text-ink-3">
        {unten}
        {anteil != null && (
          <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-line">
            <span className="block h-full rounded-full bg-ink-3" style={{ width: `${anteil * 100}%` }} />
          </span>
        )}
      </span>
    </button>
  )
}

function Kennzahl({ titel, wert, einheit }) {
  return (
    <div className="min-w-24 rounded-lg border border-line px-2.5 py-1.5">
      <div className="text-[10px] font-semibold tracking-wider text-ink-3 uppercase">{titel}</div>
      <div className="truncate font-display text-[17px] font-bold tabular-nums">
        {wert}<small className="ml-1 font-sans text-[11px] font-medium text-ink-3">{einheit}</small>
      </div>
    </div>
  )
}

function Kopf({ titel, untertitel, children }) {
  return (
    <>
      <div className="flex flex-wrap items-baseline gap-x-2.5">
        <h3 className="font-display text-[17px] font-bold text-heading">{titel}</h3>
        <span className="text-[11.5px] text-ink-3">{untertitel}</span>
      </div>
      <div className="my-2.5 flex flex-wrap gap-2">{children}</div>
    </>
  )
}

function VergleichAnsicht({ liste, gesamt, onWahl }) {
  const arr = [...liste].sort((a, b) => a.ct - b.ct)
  if (arr.length === 0) return null
  const g = arr[0]
  const t = arr.at(-1)
  return (
    <>
      <Kopf titel="Alle Hersteller" untertitel={`${arr.length} Hersteller · Klick auf einen Balken wählt ihn aus`}>
        <Kennzahl titel="Ø Sammlung" wert={ct(gesamt)} einheit="ct/Stein" />
        <Kennzahl titel="Günstigster" wert={g.name} einheit={`${ct(g.ct)} ct`} />
        <Kennzahl titel="Teuerster" wert={t.name} einheit={`${ct(t.ct)} ct`} />
      </Kopf>
      <Balken
        zeilen={arr.map(h => ({
          schluessel: h.name,
          label: `${h.name} (${h.sets.length})`,
          wert: h.ct,
          tipp: `${h.name}: ${h.sets.length} Sets, ${zahl(h.sets.reduce((a, s) => a + s.parts_count, 0))} Steine, Ø ${ct(h.ct)} ct pro Stein`,
          klick: () => onWahl(h.name),
        }))}
        refs={[{ wert: gesamt, label: 'Ø Sammlung', gestrichelt: true }]}
      />
    </>
  )
}

function HerstellerAnsicht({ h, gesamt, gruppieren, onSet }) {
  const sortiert = [...h.sets].sort((a, b) => cent(a.price, a.parts_count) - cent(b.price, b.parts_count))
  const gruppen = {}
  sortiert.forEach(s => { (gruppen[gruppieren ? steinart(s) : ''] ||= []).push(s) })
  const mitKoepfen = gruppieren && Object.keys(gruppen).length > 1
  const zeilen = []
  Object.entries(gruppen).sort((a, b) => b[1].length - a[1].length).forEach(([name, arr]) => {
    if (mitKoepfen) zeilen.push({ gruppe: name, schluessel: 'g-' + name, text: `${name} · Ø ${ct(gewichtet(arr))} ct` })
    arr.forEach(s => {
      const w = cent(s.price, s.parts_count)
      zeilen.push({
        schluessel: s.id,
        label: s.name,
        wert: w,
        tipp: `${s.name}: ${euro(s.price)} für ${zahl(s.parts_count)} Steine = ${ct(w, 2)} ct pro Stein · ${steinart(s)} · ${s.status || '–'}`,
        klick: () => onSet(s),
      })
    })
  })
  const erst = cent(sortiert[0].price, sortiert[0].parts_count)
  const letzt = cent(sortiert.at(-1).price, sortiert.at(-1).parts_count)
  return (
    <>
      <Kopf titel={h.name} untertitel={`${h.sets.length} ${h.sets.length === 1 ? 'Set' : 'Sets'} · Klick auf ein Set öffnet es unter „Sets"`}>
        <Kennzahl titel="Ø pro Stein" wert={ct(h.ct)} einheit="ct" />
        <Kennzahl titel="Ø Sammlung" wert={ct(gesamt)} einheit="ct" />
        <Kennzahl titel="Günstigstes" wert={ct(erst)} einheit="ct" />
        <Kennzahl titel="Teuerstes" wert={ct(letzt)} einheit="ct" />
      </Kopf>
      <Balken
        zeilen={zeilen}
        refs={[
          { wert: h.ct, label: `Ø ${h.name}` },
          { wert: gesamt, label: 'Ø Sammlung', gestrichelt: true },
        ]}
      />
    </>
  )
}

/** Waagerechte Balken aus CSS. Ausreisser (mehr als 2,5x der Zweitgroesste) kappen die
    Achse nicht: sie laufen bis zum Rand, bekommen eine Bruchmarke und ihren echten Wert. */
function Balken({ zeilen, refs }) {
  const werte = zeilen.filter(z => !z.gruppe).map(z => z.wert).sort((a, b) => b - a)
  const kappe = werte.length > 2 && werte[0] > 2.5 * werte[1]
  const max = kappe ? werte[1] * 1.3 : Math.max(werte[0] || 0, ...refs.map(r => r.wert)) * 1.05
  const pos = (v) => `${Math.min(v, max) / max * 100}%`
  const spalten = `minmax(0,${LBL}rem) minmax(0,1fr)`

  return (
    <div>
      <div className="max-h-[22rem] overflow-y-auto pr-1 [scrollbar-width:thin]">
        <div className="relative">
          {/* Durchschnittslinien ueber der Balkenspalte */}
          <div
            className="pointer-events-none absolute inset-y-0 z-10"
            style={{ left: `calc(${LBL}rem + 0.625rem)`, right: `${WERT}rem` }}
            aria-hidden="true"
          >
            {refs.filter(r => r.wert <= max).map(r => (
              <span
                key={r.label}
                className={`absolute inset-y-0 w-0 border-l-[1.5px] ${r.gestrichelt ? 'border-dashed border-ink-3' : 'border-ink-2'}`}
                style={{ left: pos(r.wert) }}
              />
            ))}
          </div>
          {zeilen.map(z => z.gruppe ? (
            <div key={z.schluessel} className="flex items-center gap-2 pt-2.5 pb-1 text-[10.5px] font-semibold tracking-wider text-ink-3 uppercase">
              <span className="h-2 w-2 rounded-full" style={{ background: steinFarbe(z.gruppe) }} />
              {z.text}
            </div>
          ) : (
            <button
              key={z.schluessel}
              type="button"
              onClick={z.klick}
              title={z.tipp}
              className="group grid w-full items-center gap-2.5 rounded-md py-[3px] text-left hover:bg-surface-2"
              style={{ gridTemplateColumns: spalten }}
            >
              <span className="truncate text-right text-[12px] text-ink-2 group-hover:text-ink">{z.label}</span>
              <span className="relative h-3.5" style={{ marginRight: `${WERT}rem` }}>
                <span
                  className="absolute inset-y-0 left-0 overflow-hidden rounded-r-[4px] bg-heading transition-colors group-hover:bg-gold"
                  style={{ width: `max(2px, ${pos(z.wert)})` }}
                >
                  {z.wert > max && (
                    <span className="absolute inset-y-0 right-3 w-2.5 skew-x-[-20deg] border-x-2 border-surface" />
                  )}
                </span>
                <span
                  className="absolute top-1/2 -translate-y-1/2 pl-1.5 text-[11.5px] leading-none font-semibold whitespace-nowrap tabular-nums"
                  style={{ left: pos(z.wert) }}
                >
                  {ct(z.wert)}{z.wert > max && ' ›'}
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-ink-3">
        {refs.map(r => (
          <span key={r.label} className="inline-flex items-center gap-1.5">
            <span className={`w-3.5 border-t-2 ${r.gestrichelt ? 'border-dashed border-ink-3' : 'border-ink-2'}`} />
            {r.label} {ct(r.wert)} ct
          </span>
        ))}
        <span className="ml-auto">Cent pro Stein</span>
      </div>
    </div>
  )
}
