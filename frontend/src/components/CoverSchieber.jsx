import { COVER_STUFEN } from '../lib/coverStufen'

/** Schieber fuer die Cover-Groesse, drei Raststufen. */
export function CoverSchieber({ stufe, setzen }) {
  return (
    <label
      className="flex items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5 shadow-s"
      title="Cover-Größe"
    >
      <span className="text-[10.5px] font-semibold tracking-wider text-ink-3 uppercase">Cover</span>
      <span aria-hidden="true" className="h-2.5 w-3 rounded-[2px] border-[1.5px] border-ink-3" />
      <input
        type="range"
        min="0"
        max={COVER_STUFEN.length - 1}
        step="1"
        value={stufe}
        onChange={e => setzen(Number(e.target.value))}
        aria-label="Cover-Größe"
        aria-valuetext={COVER_STUFEN[stufe].name}
        className="w-20 cursor-pointer accent-gold"
      />
      <span aria-hidden="true" className="h-3.5 w-[18px] rounded-[2px] border-[1.5px] border-ink-3" />
      <span className="w-3 font-mono text-[11.5px] font-semibold text-ink-2">{COVER_STUFEN[stufe].kurz}</span>
    </label>
  )
}
