import { useState } from 'react';
import { typedNumber } from '../../util/typedNumber';
import { TypedField } from './AnalysisOptions';

/** A confidence level as typed in percent ("95", "97,5", "99.9 %"): a fraction above 0 and below 1, or null. */
export const parseLevel = (text: string): number | null => {
  const v = typedNumber(text.replace(/\s*%$/, ''));
  const level = v === null ? NaN : Math.round(v * 1e6) / 1e8;
  return level > 0 && level < 1 ? level : null;
};

/** The level of an analysis in percent, as typed: 0.95 → "95". */
export const levelText = (level: number): string => String(Math.round(level * 1e8) / 1e6);

/** The text of a level field in a dialog, and the level it holds (null when it is not one). */
export function useLevelField(level: number): { text: string; setText: (text: string) => void; level: number | null } {
  const [text, setText] = useState(levelText(level));
  return { text, setText, level: parseLevel(text) };
}

/** The confidence level: any percentage above 0 and below 100, not only the usual three. */
export function LevelInput({ label = 'Confidence level (%)', text, onChange }: { label?: string; text: string; onChange: (text: string) => void }) {
  return <TypedField label={label} name="Confidence level" text={text} onChange={onChange} error={parseLevel(text) === null ? 'The confidence level must be a percentage above 0 and below 100.' : null} />;
}
