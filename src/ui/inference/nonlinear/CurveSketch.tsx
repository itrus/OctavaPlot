import type { NonlinearModel } from '../../../model/types';

const sigmoid = (z: number): number => 1 / (1 + Math.exp(-z));

/** An example of each curve, for x from 0 to 1 with y from 0 to 1: the shape only, from parameters chosen to show it. */
const EXAMPLES: Record<NonlinearModel, (x: number) => number> = {
  dr4: (x) => 0.15 + 0.75 * sigmoid((x - 0.5) * 18),
  dr3: (x) => 0.1 + 0.8 * sigmoid((x - 0.5) * 9),
  dr5: (x) => 0.12 + 0.8 / (1 + Math.exp(-16 * (x - 0.4))) ** 0.3,
  hyperbola: (x) => x / (0.15 + x),
  expDecay: (x) => 0.12 + 0.82 * Math.exp(-4.5 * x),
  expGrowth: (x) => 0.05 * Math.exp(2.9 * x),
  logistic: (x) => 0.93 * sigmoid((x - 0.5) / 0.1),
  gompertz: (x) => 0.93 * Math.exp(-Math.exp(-8 * (x - 0.35))),
  gaussian: (x) => 0.92 * Math.exp(-((x - 0.5) ** 2) / (2 * 0.14 ** 2)),
  substrate: (x) => (1.6 * x) / (0.08 + x * (1 + x / 0.3)),
  weibull: (x) => 0.93 - 0.8 * Math.exp(-4.5 * x ** 2.5),
  twoPhase: (x) => 0.08 + 0.5 * Math.exp(-18 * x) + 0.38 * Math.exp(-1.6 * x),
  twoSite: (x) => (0.45 * x) / (0.02 + x) + (0.7 * x) / (0.7 + x),
};

const W = 96, H = 52, PAD = 3, STEPS = 48;

/** A small drawing of a curve with its two axes, for the button that chooses it. */
export function CurveSketch({ model }: { model: NonlinearModel }) {
  const f = EXAMPLES[model];
  const points = Array.from({ length: STEPS + 1 }, (_, i) => {
    const x = i / STEPS;
    return `${(PAD + x * (W - 2 * PAD)).toFixed(1)},${(H - PAD - f(x) * (H - 2 * PAD)).toFixed(1)}`;
  }).join(' ');
  return (
    <svg className="curve-sketch" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <path d={`M${PAD} ${PAD}V${H - PAD}H${W - PAD}`} fill="none" stroke="currentColor" strokeOpacity="0.35" />
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" />
    </svg>
  );
}
