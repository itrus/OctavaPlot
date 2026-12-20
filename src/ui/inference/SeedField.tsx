import { useState } from 'react';
import { isSeed } from '../../model/inference/estimation/estimationReply';
import { TypedField } from './AnalysisOptions';

/** The seeds chosen in the Options of an analysis, by the analysis. They last for the session only: they are not saved in the project, and a reload starts again from Settings. */
const LOCAL_SEEDS = new Map<string, number>();

/** The seed an analysis uses: its own when one was chosen in its Options, else the one of Settings. */
export const seedFor = (analysisId: string, global: number): number => LOCAL_SEEDS.get(analysisId) ?? global;

/** Remember a seed chosen in Options (the same as the one of Settings: forget it, so that the analysis follows Settings again). */
export function chooseSeed(analysisId: string, seed: number, global: number): void {
  if (seed === global) LOCAL_SEEDS.delete(analysisId);
  else LOCAL_SEEDS.set(analysisId, seed);
}

/** A seed as typed: a whole number from 1 to 2147483647, or null. */
export const parseSeed = (text: string): number | null => {
  const v = Number(text.trim());
  return text.trim() !== '' && isSeed(v) ? v : null;
};

/** The seed of the bootstrap of the Estimation plot, as the Options window asks for it (`text` is what is typed; the window keeps it). */
export function SeedField({ text, onChange, global }: { text: string; onChange: (t: string) => void; global: number }) {
  return (
    <>
      <TypedField label="Estimation plot seed" name="Estimation plot seed" inputMode="numeric" text={text} onChange={onChange} error={parseSeed(text) === null ? 'The seed must be a whole number from 1 to 2147483647.' : null} />
      <p className="muted small">It starts as the seed of Settings ({global}) and is kept for this session only; the project does not store it.</p>
    </>
  );
}

/** The text of the seed field of an Options window, and the seed it holds (null when it is not one). */
export function useSeedField(seed: number): { text: string; setText: (text: string) => void; seed: number | null } {
  const [text, setText] = useState(String(seed));
  return { text, setText, seed: parseSeed(text) };
}

/** The seed in use by an analysis (its own, else Settings'), and how to choose its own: the view runs again with the new one. */
export function useAnalysisSeed(analysisId: string, global: number): [number, (seed: number) => void] {
  const [, setVersion] = useState(0);
  return [seedFor(analysisId, global), (seed) => { chooseSeed(analysisId, seed, global); setVersion((v) => v + 1); }];
}
