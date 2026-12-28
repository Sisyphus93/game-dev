/** The game's printed marks: pyrometric cones, the maker's backstamp, and the thumb. */

const UP = 'M5.2 1.2 L10.2 26 L1 26 Z';
const DOWN = 'M1 26 C1.6 18 3.6 12.6 8.4 12.2 C12 12 14.2 14.6 15.6 18.6 C13.4 16.6 11.4 17 10.6 19.4 C10 21.4 10 24 10.2 26 Z';

export function MenuCone() {
  return (
    <svg className="cone" viewBox="0 0 16 27" aria-hidden="true">
      <path className="up" d={UP} fill="var(--color-kiln)" />
      <path className="down" d={DOWN} fill="var(--color-kiln)" />
    </svg>
  );
}

/** A cone pack: three witnesses. Standing cones lean toward where they are; spent ones have slumped. */
export function ConePack({ cones, lean, size = 34 }: { cones: boolean[]; lean: number[]; size?: number }) {
  const n = cones.filter(Boolean).length;
  return (
    <svg className="lift" width={size * 1.9} height={size} viewBox="0 0 66 35" role="img" aria-label={`${n} of 3 witness cones found`}>
      <path d="M3 29.5 H63 L60.5 34 H5.5 Z" fill="var(--color-bone)" opacity="0.9" />
      {cones.map((got, i) => (
        <g key={i} transform={`translate(${8 + i * 20} 3.2)`}>
          <g transform={got ? undefined : `rotate(${lean[i] * 24} 5.6 26)`}>
            <path d={got ? DOWN : UP} fill={got ? 'var(--color-kiln)' : 'none'} stroke={got ? 'none' : 'var(--color-bone)'} strokeWidth="1.7" strokeLinejoin="round" />
          </g>
        </g>
      ))}
    </svg>
  );
}

const CRACKS = ['M60 30 L55 41 L62 52 L57 63', 'M34 72 L46 68 L52 76 L61 73', 'M85 50 L76 57 L79 67 L70 78', 'M45 38 L50 47 L43 55'];

/** Underside of a cup: who made it, what of, and how wet it still is. */
export function Backstamp({ level, tick, size = 116, label = true }: { level: number; tick: number; size?: number; label?: boolean }) {
  const low = level < 0.25, col = low ? 'var(--color-kiln)' : 'var(--color-celadon)', y = 91 - level * 62, w = ((tick % 24) / 24) * 40;
  return (
    <svg className="lift" width={size} height={size} viewBox="0 0 120 120" role="img" aria-label={label ? `Moisture ${Math.round(level * 100)} percent` : 'Pell and Daughter, fine bone china'}>
      <defs>
        <path id="bs-t" d="M 14.5 60 A 45.5 45.5 0 0 1 105.5 60" />
        <path id="bs-b" d="M 8.6 60 A 51.4 51.4 0 0 0 111.4 60" />
        <clipPath id="bs-c"><circle cx="60" cy="60" r="31" /></clipPath>
      </defs>
      <circle cx="60" cy="60" r="57" fill="rgb(13 12 11 / 0.34)" stroke="var(--color-bone)" strokeWidth="1.6" />
      <circle cx="60" cy="60" r="38" fill="none" stroke="var(--color-bone)" strokeWidth="1.1" />
      <g fill="var(--color-bone)" fontFamily="var(--font-print)" fontSize="11.4" letterSpacing="0.9">
        <text textAnchor="middle"><textPath href="#bs-t" startOffset="50%">PELL &amp; DAUGHTER</textPath></text>
        <text textAnchor="middle"><textPath href="#bs-b" startOffset="50%">FINE BONE CHINA</textPath></text>
      </g>
      <circle cx="60" cy="60" r="31" fill="rgb(13 12 11 / 0.4)" />
      <g clipPath="url(#bs-c)">
        <path d={`M ${-20 - w} ${y} q 10 ${-3.2 * Math.min(1, level * 6)} 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 t 20 0 V 120 H -60 Z`} fill={col} opacity="0.86" />
      </g>
      <text x="60" y="73.5" textAnchor="middle" fontFamily="var(--font-print)" fontSize="38" fill="var(--color-bone)" stroke="rgb(13 12 11 / 0.55)" strokeWidth="2.4" paintOrder="stroke">6</text>
      <g fill="none" stroke="var(--color-bone)" strokeWidth="1.2" strokeLinejoin="round">
        {CRACKS.map((d, i) => <path key={i} d={d} opacity={level < 0.62 - i * 0.16 ? 0.95 : 0} />)}
      </g>
    </svg>
  );
}

const RIDGES = [
  'M24 27 c-1.6 -3.4 3.6 -6 5.6 -2.6 c1.8 3.4 -2.4 6.8 -5 5.4',
  'M20.4 29.6 c-3 -6.6 4 -12.6 10 -9.6 c6 3.2 5 12 -0.6 14.6',
  'M17 33 c-4.4 -8 -0.6 -17.6 9.6 -17.4 c10 0.2 13.6 10 9.6 18.4',
  'M14.2 37 c-6 -10.4 -1.6 -25 12.2 -25.2 c14 0 18 14 12.6 25.8',
  'M12.6 42.4 c-8.4 -13.6 -3.4 -34 13.8 -34.4 c17.4 0 22.2 18.6 15.4 34.2',
  'M14.6 47.6 c-1.2 -1.4 -2 -2.6 -2.8 -4 M39.6 47.4 c1 -1.6 1.8 -3 2.4 -4.4',
  'M20 36.6 c2.4 4.6 8.8 5 12.4 1 M17.6 40.6 c4 5 13 5.4 17.8 0.4',
  'M18 45.6 c5 4 12.6 4 17.6 0.2 M20.4 50 c4 2 8.6 2 12.8 0',
];

/** Her attention, one ridge at a time. */
export function ThumbMeter({ k, hot, size = 62 }: { k: number; hot: boolean; size?: number }) {
  return (
    <svg className="lift" width={size * 0.86} height={size} viewBox="0 0 53 60" role="img" aria-label={`Her attention ${Math.round(k * 100)} percent`}>
      <path d="M8 44 C1 24 8 4 26.4 4 C45 4 52 24 45 44 C41 55 12 55 8 44 Z" fill={hot ? 'rgb(255 145 82 / 0.2)' : 'rgb(13 12 11 / 0.3)'} />
      <g fill="none" stroke={hot ? 'var(--color-kiln)' : 'var(--color-bone)'} strokeWidth="1.9" strokeLinecap="round">
        {RIDGES.map((d, i) => <path key={i} d={d} opacity={k * RIDGES.length > i + 0.15 ? 1 : 0.17} />)}
      </g>
    </svg>
  );
}
