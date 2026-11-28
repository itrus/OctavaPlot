import { STARS_CONVENTIONS, STARS_INFO } from '../../model/inference/display';
import { PRECISION_MAX, PRECISION_MIN } from '../../model/inference/report';
import type { StarsConvention } from '../../model/types';

/** The options every analysis calculated by R shares: the Shapiro-Wilk tests, the asterisks of the P values and the significant digits of the numbers. */
export interface DisplayChoice {
  normality: boolean;
  stars: StarsConvention;
  precision: number;
}

const DIGITS = Array.from({ length: PRECISION_MAX - PRECISION_MIN + 1 }, (_, i) => PRECISION_MIN + i);

export function DisplayOptions({ value, onChange }: { value: DisplayChoice; onChange: (next: DisplayChoice) => void }) {
  return (
    <>
      <label className="choice-label">
        <input type="checkbox" checked={value.normality} onChange={(e) => onChange({ ...value, normality: e.target.checked })} /> Normality and lognormality tests (Shapiro-Wilk, for information)
      </label>
      <label className="choice-label">
        <span>Asterisks</span>
        <select value={value.stars} onChange={(e) => onChange({ ...value, stars: e.target.value as StarsConvention })} aria-label="Asterisks">
          {STARS_CONVENTIONS.map((c) => <option key={c} value={c}>{STARS_INFO[c].label}</option>)}
        </select>
      </label>
      <label className="choice-label">
        <span>Significant digits</span>
        <select value={value.precision} onChange={(e) => onChange({ ...value, precision: Number(e.target.value) })} aria-label="Significant digits">
          {DIGITS.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
      </label>
    </>
  );
}
