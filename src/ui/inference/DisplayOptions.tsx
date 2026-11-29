import { STARS_CONVENTIONS, STARS_INFO } from '../../model/inference/display';
import { PRECISION_MAX, PRECISION_MIN } from '../../model/inference/report';
import type { StarsConvention } from '../../model/types';

/** The options every analysis calculated by R shares: the Shapiro-Wilk tests (of the values, and of their logarithms), the asterisks of the P values and the significant digits of the numbers. */
export interface DisplayChoice {
  normality: boolean;
  lognormality: boolean;
  stars: StarsConvention;
  precision: number;
}

const DIGITS = Array.from({ length: PRECISION_MAX - PRECISION_MIN + 1 }, (_, i) => PRECISION_MIN + i);

/** `shapiro` false leaves out the two Shapiro-Wilk checkboxes (a correlation has no such test). */
export function DisplayOptions({ value, onChange, shapiro = true }: { value: DisplayChoice; onChange: (next: DisplayChoice) => void; shapiro?: boolean }) {
  return (
    <>
      {shapiro && (
        <>
          <label className="choice-label">
            <input type="checkbox" checked={value.normality} onChange={(e) => onChange({ ...value, normality: e.target.checked })} /> Normality test (Shapiro-Wilk, for information)
          </label>
          <label className="choice-label">
            <input type="checkbox" checked={value.lognormality} onChange={(e) => onChange({ ...value, lognormality: e.target.checked })} /> Lognormality test (Shapiro-Wilk of the logarithms, for information; needs all values above 0)
          </label>
        </>
      )}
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
