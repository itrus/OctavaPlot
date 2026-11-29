import { describe, expect, it } from 'vitest';
import { createExampleProject } from '../model/defaults';
import type { Project } from '../model/types';
import { addAnalysis, addDataTable, setAnalysisResult, setOneSampleTest } from './commands';
import { historyReducer, initialHistory } from './history';
import { parseProject, parseProjectWithNotes, stringifyProject } from './serialize';

const KEY = JSON.stringify({ protocol: 1, procedure: 'one_sample_t', options: { mu: 0 }, input: { design: 'one-sample', groups: [] } });
const REPLY = { status: 'ok', procedure: 'one_sample_t', results: [{ id: 'g1', n: 3 }], provenance: { r: '4.6.0' } };

/** A project with a one-sample test ("os") that has its settings, and a linear regression ("fit"). */
function project(): Project {
  let p = createExampleProject();
  p = addAnalysis('os', p.dataTables[0].id, 'onesample')(p);
  p = setOneSampleTest('os', { procedure: 'one_sample_t', mu: 0, sides: 'two', adjust: 'none' }, 0.95)(p);
  p = addDataTable('xy', 'xy', { sample: true })(p);
  return addAnalysis('fit', 'xy', 'regression')(p);
}
const analysis = (p: Project, id: string) => (p.analyses ?? []).find((a) => a.id === id)!;

describe('the result of R kept with an analysis', () => {
  it('is filed with the request it answers, replaced by another request or another reply, and left alone when both are the same', () => {
    const p = project();
    const first = setAnalysisResult('os', { key: KEY, reply: REPLY })(p);
    expect(analysis(first, 'os').result).toEqual({ key: KEY, reply: REPLY });
    expect(setAnalysisResult('os', { key: KEY, reply: REPLY })(first)).toBe(first);
    const again = setAnalysisResult('os', { key: KEY, reply: { ...REPLY } })(first);
    expect(again).not.toBe(first);
    const other = setAnalysisResult('os', { key: KEY.replace('"mu":0', '"mu":1'), reply: REPLY })(first);
    expect(analysis(other, 'os').result?.key).toContain('"mu":1');
  });

  it('is kept for a linear regression too, and refused for an analysis that is not there', () => {
    const p = project();
    expect(analysis(setAnalysisResult('fit', { key: KEY, reply: REPLY })(p), 'fit').result).toEqual({ key: KEY, reply: REPLY });
    expect(setAnalysisResult('nope', { key: KEY, reply: REPLY })(p)).toBe(p);
  });

  it('is filed without an undo step of its own, and Undo goes over it', () => {
    let state = initialHistory(project());
    state = historyReducer(state, { type: 'commit', label: 'Options', command: setOneSampleTest('os', { procedure: 'wilcoxon_signed_rank', mu: 1, sides: 'two', adjust: 'none' }, 0.9), now: 0 });
    expect(state.past).toHaveLength(1);
    state = historyReducer(state, { type: 'attach', command: setAnalysisResult('os', { key: KEY, reply: REPLY }) });
    expect(state.past).toHaveLength(1);
    expect(state.future).toHaveLength(0);
    expect(analysis(state.present, 'os').result?.key).toBe(KEY);
    // Undo returns to the project before the options (which had no result), Redo to the one with the result.
    state = historyReducer(state, { type: 'undo' });
    expect(analysis(state.present, 'os').result).toBeUndefined();
    state = historyReducer(state, { type: 'redo' });
    expect(analysis(state.present, 'os').result?.key).toBe(KEY);
  });

  it('filing a result that is already there changes nothing (no new project object, so nothing is saved again)', () => {
    const base = initialHistory(setAnalysisResult('os', { key: KEY, reply: REPLY })(project()));
    const next = historyReducer(base, { type: 'attach', command: setAnalysisResult('os', { key: KEY, reply: REPLY }) });
    expect(next).toBe(base);
  });

  it('is copied with a copy of its analysis', async () => {
    const { duplicateAnalysis } = await import('./commands');
    const p = setAnalysisResult('os', { key: KEY, reply: REPLY })(project());
    expect(analysis(duplicateAnalysis('os', 'os2')(p), 'os2').result).toEqual({ key: KEY, reply: REPLY });
  });
});

describe('the result in the file', () => {
  it('is written and read back as it is, with the settings', () => {
    const p = setAnalysisResult('os', { key: KEY, reply: REPLY })(project());
    const back = parseProject(stringifyProject(p));
    expect(analysis(back, 'os').result).toEqual({ key: KEY, reply: REPLY });
    expect(analysis(back, 'os')).toEqual(analysis(p, 'os'));
  });

  it('keeps R\'s special values as they are (a typed number with its reason)', () => {
    const reply = { status: 'ok', results: [{ estimate: { value: { special: 'Inf', reason: 'zero cell' } } }] };
    const back = parseProject(stringifyProject(setAnalysisResult('os', { key: KEY, reply })(project())));
    expect(analysis(back, 'os').result?.reply).toEqual(reply);
  });

  it('is dropped, with a note, when it cannot be read: no request text, a request that is not an object, no reply', () => {
    const env = JSON.parse(stringifyProject(setAnalysisResult('os', { key: KEY, reply: REPLY })(project()))) as { project: { analyses: Array<Record<string, unknown>> } };
    const os = () => env.project.analyses.find((a) => a.id === 'os')!;
    for (const bad of [{ reply: REPLY }, { key: 'not json', reply: REPLY }, { key: '[1]', reply: REPLY }, { key: KEY }, { key: KEY, reply: 'x' }, 'text']) {
      os().result = bad;
      const { project: read, notes } = parseProjectWithNotes(JSON.stringify(env));
      expect(analysis(read, 'os').result).toBeUndefined();
      expect(notes.join(' ')).toMatch(/\.result could not be read and was dropped; the analysis is calculated again/);
    }
  });

  it('an analysis without one has none', () => {
    expect(analysis(parseProject(stringifyProject(project())), 'os').result).toBeUndefined();
  });
});
