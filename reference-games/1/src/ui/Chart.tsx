import { memo } from 'react';
import { mouthSlots } from '../game/scan/jaw';
import { LETTERS, type ToothKind } from '../game/scan/teeth';

const INK = '#ece3cc';
const PENCIL = '#d8352b';

/** Occlusal outlines, as a dentist would draw them. */
const OUTLINE: Record<ToothKind, string> = {
  i1: 'M-.3-.08C-.2-.19.2-.19.3-.08C.27.13.12.2 0 .2S-.27.13-.3-.08Z',
  i2: 'M-.25-.07C-.16-.17.16-.17.25-.07C.22.13.1.19 0 .19S-.22.13-.25-.07Z',
  c: 'M0-.25C.18-.2.28-.08.27.04C.24.2.1.25 0 .25S-.24.2-.27.04C-.28-.08-.18-.2 0-.25Z',
  m1: 'M-.33-.2C-.2-.32.2-.32.33-.2C.4-.05.4.12.32.23C.18.33-.18.33-.32.23C-.4.12-.4-.05-.33-.2Z',
  m2: 'M-.4-.24C-.22-.38.22-.38.4-.24C.47-.05.47.13.39.27C.2.39-.2.39-.39.27C-.47.13-.47-.05-.4-.24Z',
};
const slots = mouthSlots();
const NUM = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const word = (n: number) => NUM[n] ?? String(n);

/** Red wax pencil, slightly out of register, re-drawn on threes. */
export const Pencil = () => (
  <svg width="0" height="0" className="absolute" aria-hidden>
    <defs>
      {[3, 11, 27].map((seed, i) => (
        <filter key={seed} id={`pencil${i}`} x="-20%" y="-20%" width="140%" height="140%">
          <feTurbulence type="fractalNoise" baseFrequency="0.09" numOctaves="2" seed={seed} result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.4" result="d" />
          <feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="1" seed={seed + 40} result="g" />
          <feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -3.2 2.5" result="m" />
          <feComposite in="d" in2="m" operator="in" />
        </filter>
      ))}
    </defs>
  </svg>
);

/**
 * Her mouth, charted. The positions come from the same function that seats the
 * teeth in her jaw, so the chart is always true. T is the gap.
 */
export const Odontogram = memo(function Odontogram({ freed, size = 150 }: { freed: string; size?: number }) {
  const left = 19 - freed.length;
  const tooth = (upper: boolean) => slots.map((s, i) => {
    const l = LETTERS[upper ? i : 19 - i], y = upper ? -(s.z + 1.55) : s.z + 1.55, rot = (upper ? -s.a : s.a + Math.PI) * -57.3;
    const gone = freed.includes(l), you = l === 'T';
    return (
      <g key={l} transform={`translate(${s.x} ${y})`}>
        <path d={OUTLINE[s.kind]} transform={`rotate(${upper ? rot : -rot})`} fill={gone || you ? 'none' : 'rgba(236,227,204,.2)'} stroke={INK} strokeWidth={0.045} strokeOpacity={gone ? 0.4 : you ? 0.75 : 0.95} strokeDasharray={you ? '.1 .09' : undefined} />
        {!gone && <text x={0} y={0.13} textAnchor="middle" fontSize={0.37} fill={you ? PENCIL : INK} fontFamily="'Old Standard'" fontWeight={700}>{l}</text>}
        {gone && <path className="boil" d="M-.42-.36C-.1-.05.1.1.44.38M.4-.4C.12-.1-.12.06-.4.42" stroke={PENCIL} strokeWidth={0.115} strokeLinecap="round" fill="none" />}
      </g>
    );
  });
  return (
    <svg viewBox="-2.75 -4.05 5.5 8.1" width={size * 0.68} height={size} role="img" aria-label={`She has ${word(left)} teeth left`}>
      {tooth(true)}{tooth(false)}
      <text x="0" y="-.62" textAnchor="middle" fontSize=".56" fontStyle="italic" fill={INK} fontFamily="'Old Standard'">She has</text>
      <text x="0" y="1.02" textAnchor="middle" fontSize="2.15" fill={PENCIL} fontFamily="'Reenie Beanie'">{left}</text>
    </svg>
  );
});

/** T in section: enamel, dentine, pulp. The thread round the neck is the dash. */
export const Section = memo(function Section({ layers, dash, size = 84 }: { layers: number; dash: number; size?: number }) {
  const outer = 'M12 34C8 20 14 9 23 11C28 12 30 16 35 15C41 13 45 8 52 11C61 14 62 26 57 36C54 42 56 50 57 60C58 70 54 78 50 78C45 78 45 62 42 54C40 49 36 48 33 49C29 51 28 58 27 66C26 74 24 79 20 78C15 77 14 66 15 56C16 48 14 41 12 34Z';
  const mid = 'M18 33C15 22 19 16 24 17C29 18 31 21 35 20C40 19 45 15 50 17C55 20 55 27 51 35C49 41 51 50 52 60C52 66 51 71 50 71C48 71 48 60 45 51C42 44 36 43 32 44C26 46 25 53 23 62C22 68 22 72 20.500 71C19 70 19 62 20 54C21 46 20 40 18 33Z';
  const pulp = 'M25 30C24 25 27 23 30 25C33 27 37 27 40 25C44 23 47 26 45 31C44 37 46 46 49 60C45 50 42 40 35 40C28 40 25 48 21.500 61C23 48 26 38 25 30Z';
  return (
    <svg viewBox="4 4 62 78" width={size * 0.8} height={size} role="img" aria-label={`Your tooth has ${layers} of 3 layers left`}>
      <path d={outer} fill={layers > 2 ? 'rgba(236,227,204,.34)' : 'rgba(0,0,0,.25)'} stroke={INK} strokeWidth="1.5" strokeDasharray={layers > 2 ? undefined : '2.5 3'} strokeOpacity={layers > 2 ? 1 : 0.55} />
      <path d={mid} fill={layers > 1 ? 'rgba(201,150,78,.6)' : 'none'} stroke={INK} strokeWidth="1.1" strokeDasharray={layers > 1 ? undefined : '2 3'} strokeOpacity={layers > 1 ? 0.8 : 0.45} />
      <path d={pulp} fill={layers > 0 ? PENCIL : 'none'} stroke={PENCIL} strokeWidth="1" className={layers === 1 ? 'throb' : undefined} />
      <g className="boil"><path d="M13.500 45C24 50 44 49 57 43M14 48C27 53 45 52 56 46C61 48 60 55 64 58" fill="none" stroke={PENCIL} strokeWidth="2.3" strokeLinecap="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - dash} /></g>
    </svg>
  );
});
