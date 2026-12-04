// Bildeditor für Front-/Backcover eines Sets (seit Cover-Editor 2.0, 02.12.2026).
//
// Zwei Schritte:
//   1. Startfenster: neues Bild (Datei, Strg+V, Drag & Drop) oder „Vorhandenes
//      Bild bearbeiten". Ein Foto aus der Handykamera (`startDatei`) springt
//      direkt in den Editor.
//   2. `CoverEditor`: rechnet das Bild im Browser (Rezept → Ergebnis). Beim
//      Übernehmen gehen Ergebnis, Rezept und — bei einem neuen Foto — das
//      Original (≤3000 px) an `POST /api/images/speichern`. Der Server prüft,
//      verkleinert und legt ab; er rechnet kein Bild mehr. Die Ecken sucht seit
//      BH-16 ebenfalls der Browser (`sucheEcken`, Web Worker mit opencv.js).
//
// „Vorhandenes Bild bearbeiten" lädt das gespeicherte Original und den Zustand
// von zuletzt. Ein Zustand des alten Editors (Ecken in Pixeln + Drehung) wird
// dabei umgerechnet (`zustandZuRezept`), ein neuer Speicherstand ist das Rezept.
import { useEffect, useRef, useState } from 'react'
import { Modal } from './Modal'
import CoverEditor from './CoverEditor'
import { imagesApi } from '../api/client'
import { fehlerText } from '../lib/fehler'
import { useToast } from '../hooks/useToast'
import { speicherFormular, zustandZuRezept } from '../lib/coverEditor/bearbeitung'
import { sucheEcken } from '../lib/coverEditor/eckenErkennung/eckenSuche'
import { erkennungAusZustand } from '../lib/coverEditor/eckenErkennung/vorschlag'

export function ImageEditor({ open, onClose, setId, side, existingOriginalPath, onFinalized, manufacturer, setName, startDatei }) {
  const toast = useToast()
  /** null = Startfenster; sonst { datei, startRezept, neuesFoto, eckenBeimStart } */
  // Kamerafoto: gleich mit dem Editor beginnen — sonst blitzt einen Frame lang das Startfenster auf.
  const [sitzung, setSitzung] = useState(() =>
    startDatei ? { datei: startDatei, startRezept: null, neuesFoto: true, eckenBeimStart: true } : null)
  const [laedt, setLaedt] = useState(false)
  const [isDragging, setIsDragging] = useState(false)

  // Kein Zurücksetzen beim Öffnen nötig: Die Seite hängt den Editor nur ein,
  // solange er offen ist — jedes Öffnen beginnt mit frischem Zustand.

  const neuesBild = (datei) => {
    if (!datei) return
    setSitzung({ datei, startRezept: null, neuesFoto: true, eckenBeimStart: true })
  }

  /* Foto direkt aus der Handykamera: Die Bearbeitungsseite reicht die Datei
     herein, der Editor öffnet sie wie eine gewählte Datei. Der Ref verhindert,
     dass dieselbe Datei nach dem Schließen noch einmal aufgeht. */
  const startDateiErledigt = useRef(startDatei)
  useEffect(() => {
    if (open && startDatei && startDateiErledigt.current !== startDatei) {
      startDateiErledigt.current = startDatei
      neuesBild(startDatei)
    }
  }, [open, startDatei])

  // ── Strg+V & Drag-Drop (nur im Startfenster) ──
  useEffect(() => {
    // Nicht während „Lade vorhandenes Bild …“ — sonst überschriebe das Laden das eingefügte Bild.
    if (!open || sitzung || laedt) return
    const onPaste = (e) => {
      const items = e.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          e.preventDefault()
          const blob = item.getAsFile()
          if (blob) neuesBild(blob)
          return
        }
      }
    }
    document.addEventListener('paste', onPaste)
    return () => document.removeEventListener('paste', onPaste)
  }, [open, sitzung, laedt])

  const handleDrop = (e) => {
    e.preventDefault()
    setIsDragging(false)
    const file = e.dataTransfer?.files?.[0]
    if (file && file.type.startsWith('image/')) neuesBild(file)
  }
  const handleDragOver = (e) => {
    e.preventDefault()
    setIsDragging(true)
  }
  const handleDragLeave = (e) => {
    // Nur wenn wir den Drop-Bereich wirklich verlassen
    if (!e.currentTarget.contains(e.relatedTarget)) setIsDragging(false)
  }

  // ── Vorhandenes Bild erneut bearbeiten: Original + Zustand von zuletzt ──
  const vorhandenesLaden = async () => {
    setLaedt(true)
    try {
      const { data } = await imagesApi.bearbeitung(setId, side)
      const { data: blob } = await imagesApi.datei(data.original_path)
      const datei = new File([blob], 'original.jpg', { type: blob.type || 'image/jpeg' })
      const zustand = data.zustand
      setSitzung({
        datei,
        // Braucht die Bildgröße (alter Zustand in Pixeln) — der Editor ruft es beim Laden.
        startRezept: (b, h) => zustandZuRezept(zustand, b, h),
        neuesFoto: false,
        // Ein Original ohne gespeicherten Zustand (z. B. per API oder Import abgelegt): Ecken suchen
        eckenBeimStart: !zustand,
        // Der Vorschlag der Erkennung von damals bleibt im Rezept (Nutzungsdaten).
        startErkennung: erkennungAusZustand(zustand),
      })
    } catch (err) {
      toast(fehlerText(err, 'Das gespeicherte Bild konnte nicht geladen werden.'), 'error')
    } finally {
      setLaedt(false)
    }
  }

  const uebernehmen = async ({ bild, quelle, rezept }) => {
    try {
      const { data } = await imagesApi.speichern(setId, side, speicherFormular(bild, quelle, rezept))
      onFinalized(data.thumbnail, data.original)
      toast('Bild gespeichert')
      onClose()
    } catch (err) {
      // Der Editor bleibt offen und zeigt die Meldung — nichts geht verloren.
      throw new Error(fehlerText(err, 'Das Bild konnte nicht gespeichert werden.'), { cause: err })
    }
  }

  const sideLabel = side === 'frontcover' ? 'Frontcover' : 'Backcover'
  const untertitel = [manufacturer, setName].filter(Boolean).join(' – ')

  if (!open) return null

  if (sitzung) {
    return (
      <CoverEditor
        file={sitzung.datei}
        titel={`${sideLabel} bearbeiten`}
        untertitel={untertitel}
        startRezept={sitzung.startRezept}
        neuesFoto={sitzung.neuesFoto}
        eckenBeimStart={sitzung.eckenBeimStart}
        onEckenSuchen={sucheEcken}
        startErkennung={sitzung.startErkennung}
        onConfirm={uebernehmen}
        // Abbrechen führt zurück ins Startfenster — außer beim Kamerafoto,
        // das ohne Startfenster kam.
        onCancel={() => (startDatei ? onClose() : setSitzung(null))}
      />
    )
  }

  const modalTitle = (
    <span className="flex flex-col leading-tight">
      <span>{sideLabel} bearbeiten</span>
      {untertitel && <span className="text-sm font-normal text-ink-3 truncate max-w-[40vw]">{untertitel}</span>}
    </span>
  )

  return (
    <Modal open={open} onClose={onClose} title={modalTitle} size="lg" noBodyPadding>
      {laedt ? (
        <div className="flex-1 flex items-center justify-center p-12">
          <div className="text-center">
            <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-brand-navy mx-auto mb-3" />
            <p className="text-sm text-ink-2">Lade vorhandenes Bild …</p>
          </div>
        </div>
      ) : (
        <div
          className={`flex-1 flex items-center justify-center p-8 transition-colors ${isDragging ? 'bg-surface-2' : ''}`}
          onDrop={handleDrop}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
        >
          {isDragging ? (
            <div className="flex flex-col items-center justify-center w-full max-w-md h-56 border-2 border-dashed border-brand-navy rounded-2xl bg-st-new-bg/50">
              <svg className="w-14 h-14 text-heading mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12" />
              </svg>
              <span className="text-lg font-semibold text-heading">Bild hier ablegen</span>
            </div>
          ) : (
            <div className="flex flex-col items-center w-full">
              <div className="flex flex-col sm:flex-row items-center justify-center gap-6 w-full">
                {existingOriginalPath && (
                  <button
                    type="button"
                    onClick={vorhandenesLaden}
                    className="flex flex-col items-center justify-center w-full max-w-xs h-56 border-2 border-dashed border-st-done rounded-2xl cursor-pointer hover:bg-st-done-bg transition-all group"
                  >
                    <div className="w-14 h-14 rounded-xl bg-st-done-bg flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                      <svg className="w-7 h-7 text-st-done" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                      </svg>
                    </div>
                    <span className="text-base font-semibold text-st-done">Vorhandenes Bild bearbeiten</span>
                    <span className="text-xs text-ink-3 mt-1.5">Alle Einstellungen wie zuletzt</span>
                  </button>
                )}
                <label className={`flex flex-col items-center justify-center w-full ${existingOriginalPath ? 'max-w-xs' : 'max-w-md'} h-56 border-2 border-dashed border-brand-navy rounded-2xl cursor-pointer hover:bg-surface-2 transition-all group`}>
                  <div className="w-14 h-14 rounded-xl bg-st-new-bg flex items-center justify-center mb-3 group-hover:scale-110 transition-transform">
                    <svg className="w-7 h-7 text-heading" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <span className="text-base font-semibold text-heading">Neues Bild hochladen</span>
                  <span className="text-xs text-ink-3 mt-1.5">JPG, PNG, WebP</span>
                  <input type="file" accept="image/*" className="hidden"
                    onChange={e => { if (e.target.files[0]) neuesBild(e.target.files[0]) }} />
                </label>
              </div>
              <p className="text-xs text-ink-3 mt-4 text-center">
                Oder: Bild per <span className="font-mono bg-surface-3 px-1.5 py-0.5 rounded-sm">Strg+V</span> aus der Zwischenablage einfügen · Drag &amp; Drop
              </p>
            </div>
          )}
        </div>
      )}
      <div className="shrink-0 flex justify-start px-6 py-4 border-t border-line bg-surface">
        <button type="button" className="btn-secondary" onClick={onClose}>Abbrechen</button>
      </div>
    </Modal>
  )
}
