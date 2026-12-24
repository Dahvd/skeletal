// Small line icons, drawn in the current text color.

const base = (size) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': true,
  focusable: false,
});

export function FlameIcon({ size = 14 }) {
  return (
    <svg {...base(size)} className="icon accent">
      <path d="M12 2c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z" />
    </svg>
  );
}

export function InfoIcon({ size = 18 }) {
  return (
    <svg {...base(size)} className="icon">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7.5v.5" />
    </svg>
  );
}

export function CompassIcon({ size = 16 }) {
  return (
    <svg {...base(size)} className="icon">
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2 5-5 2 2-5z" />
    </svg>
  );
}

/** A soft-bristled excavation brush. */
export function BrushIcon({ size = 16 }) {
  return (
    <svg {...base(size)} className="icon">
      <path d="M10.5 2.5h3v6.5h-3z" />
      <path d="M6.5 9h11v4h-11z" />
      <path d="M7.5 13 6 21M10.5 13l-.5 8M13.5 13l.5 8M16.5 13 18 21" />
    </svg>
  );
}

export function CloseIcon({ size = 18 }) {
  return (
    <svg {...base(size)} className="icon">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}
