import { useState, useCallback } from 'react'

/* Cover-Groesse in drei Stufen; S ist die Groesse von Design 2.0. Die Thumbnails sind
   400 px gross - mehr als L braucht. Gemeinsam fuer „Sets" und „Neue Sets": eine
   gewaehlte Groesse gilt auf beiden Seiten. */
export const COVER_STUFEN = [
  { kurz: 'S', name: 'klein', tabelle: 'h-[58px] w-[76px]', galerie: '176px' },
  { kurz: 'M', name: 'mittel', tabelle: 'h-[87px] w-[114px]', galerie: '240px' },
  { kurz: 'L', name: 'groß', tabelle: 'h-[122px] w-[160px]', galerie: '320px' },
]
const COVER_SPEICHER = 'brickhub-cover-groesse'

function coverStufeLaden() {
  try {
    const n = Number(localStorage.getItem(COVER_SPEICHER))
    return Number.isInteger(n) && n >= 0 && n < COVER_STUFEN.length ? n : 0
  } catch {
    return 0
  }
}

/** Gemerkte Cover-Stufe (localStorage) plus Setzer. */
export function useCoverStufe() {
  const [stufe, setStufe] = useState(coverStufeLaden)
  const setzen = useCallback((n) => {
    setStufe(n)
    try {
      localStorage.setItem(COVER_SPEICHER, String(n))
    } catch {
      // nicht speicherbar - gilt dann nur fuer diese Sitzung
    }
  }, [])
  return [stufe, setzen]
}
