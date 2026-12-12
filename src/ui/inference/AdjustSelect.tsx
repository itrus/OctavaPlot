import { ADJUST_CHOICES, ADJUST_INFO } from '../../model/inference/pvalues/adjust';
import type { PAdjust } from '../../model/types';

/** The choice of the adjustment of the p-values for testing several things at once (none, Holm, Bonferroni, Hochberg, Hommel or Benjamini-Hochberg). */
export function AdjustSelect({ value, onChange, what }: { value: PAdjust; onChange: (v: PAdjust) => void; what: string }) {
  return (
    <label className="choice-label">
      <span>Adjust the p-values for {what}</span>
      <select value={value} onChange={(e) => onChange(e.target.value as PAdjust)} aria-label={`Adjust the p-values for ${what}`}>
        <option value="none">{ADJUST_INFO.none.label}</option>
        {ADJUST_CHOICES.map((a) => <option key={a} value={a}>{ADJUST_INFO[a].label}</option>)}
      </select>
    </label>
  );
}
