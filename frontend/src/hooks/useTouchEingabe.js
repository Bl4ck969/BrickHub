import { useEffect, useState } from 'react'

/**
 * Bedient dieses Gerät sich mit dem Finger statt mit der Maus? (Aus AllMyBooks.)
 * Der Cover-Editor macht Griffe und Knöpfe dann 44 px groß.
 *
 * ⚠ **Kein `'ontouchstart' in window`.** Das meldet auf jedem Notebook mit
 * Touchscreen `true` und ist eine Aussage über die Fähigkeit des Geräts, nicht
 * über die Art, wie es gerade bedient wird. `(pointer: coarse)` fragt nach dem
 * PRIMÄREN Zeiger.
 */
const ABFRAGE = '(pointer: coarse)'

function grobenZeigerPruefen() {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  return window.matchMedia(ABFRAGE).matches
}

export function useTouchEingabe() {
  const [grob, setGrob] = useState(grobenZeigerPruefen)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const abfrage = window.matchMedia(ABFRAGE)
    const melde = () => setGrob(abfrage.matches)
    // Ein Convertible wechselt zwischen Stift/Finger und Maus, ohne die Seite
    // neu zu laden. Ohne Hörer bliebe der Wert vom ersten Rendern stehen.
    abfrage.addEventListener?.('change', melde)
    return () => abfrage.removeEventListener?.('change', melde)
  }, [])

  return grob
}
