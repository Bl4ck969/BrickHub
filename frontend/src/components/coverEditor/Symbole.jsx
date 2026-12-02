// Eigene Symbole des Cover-Editors (wo Heroicons keins hat). Strichstärke und
// Stil wie Heroicons „outline", damit beide nebeneinander gleich aussehen.

function Svg({ className = 'h-5 w-5', children }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  )
}

export const SymbolEcken = ({ className }) => (
  <Svg className={className}>
    <path d="M4 6 20 4l-2 16L6 18z" />
    <circle cx="4" cy="6" r="1.6" />
    <circle cx="20" cy="4" r="1.6" />
    <circle cx="18" cy="20" r="1.6" />
    <circle cx="6" cy="18" r="1.6" />
  </Svg>
)

export const SymbolZuschnitt = ({ className }) => (
  <Svg className={className}>
    <path d="M6 2v14a2 2 0 0 0 2 2h14" />
    <path d="M18 22V8a2 2 0 0 0-2-2H2" />
  </Svg>
)

export const SymbolHand = ({ className }) => (
  <Svg className={className}>
    <path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12m0-6.5v-1a1.5 1.5 0 0 1 3 0V12m0-5.5a1.5 1.5 0 0 1 3 0V13m0-3.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-2a7 7 0 0 1-5.6-2.8L3.6 15a1.6 1.6 0 0 1 2.4-2l2 2" />
  </Svg>
)

export const SymbolLinksDrehen = ({ className }) => (
  <Svg className={className}>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
  </Svg>
)

export const SymbolRechtsDrehen = ({ className }) => (
  <Svg className={className}>
    <path d="m15 14 5-5-5-5" />
    <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
  </Svg>
)

export const SymbolSpiegeln = ({ className }) => (
  <Svg className={className}>
    <path d="M12 3v18" />
    <path d="M8 7 3 12l5 5V7zM16 7l5 5-5 5V7z" />
  </Svg>
)

export const SymbolZuruecksetzen = ({ className = 'h-4 w-4' }) => (
  <Svg className={className}>
    <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
    <path d="M3 3v5h5" />
  </Svg>
)

export const SymbolEinpassen = ({ className }) => (
  <Svg className={className}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </Svg>
)

export const SymbolDrehen = ({ className }) => (
  <Svg className={className}>
    <path d="M20 11a8 8 0 1 0-2.3 5.7" />
    <path d="M20 4v7h-7" />
  </Svg>
)

/** Drei überlappende Kreise — einzelne Farbtöne */
export const SymbolFarbtoene = ({ className }) => (
  <Svg className={className}>
    <circle cx="8.5" cy="9" r="4.5" />
    <circle cx="15.5" cy="9" r="4.5" />
    <circle cx="12" cy="15.5" r="4.5" />
  </Svg>
)
