import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { POTENCY50, POTENCY_BADREF50, POTENCY_DR3_50, POTENCY_HYPERBOLA50, POTENCY_NOTPARALLEL50, POTENCY_THREE50, POTENCY_WEIGHTED50, REF50, TEST50 } from '../__tests__/curveResultReplies';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearRScript } from '../rScript';
import { normalPotency, potencyFor } from './potency';
import { potencyNotes, potencySheet, potencyTables } from './potencyText';

const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { ref: 'Reference', test: 'Test', flat: 'Flatter' };
const input = (ids: string[]) => ({ series: ids.map((id) => ({ id, label: id, incomplete: 0, x: REF50.x, y: id === 'ref' ? REF50.y : TEST50.y })), empty: [] as string[], xLabel: 'X', pooled: false, refusal: null });

describe('the relative potency read from R', () => {
  it('matches a shared nls fit made by hand in R (Bottom, Top, Hill shared; LogEC50 for each)', () => {
    // R by hand: nls(y ~ b + (tp - b) / (1 + 10^((l[g] - x) * h))) on the two series; potency = 10^(l1 - l2), delta method on vcov, t on 15 df.
    const row = readNl(POTENCY50).potency!.rows[0];
    expect(row.id).toBe('test');
    expect(row.df).toBe(15);
    expect(row.ratio!.value).toBeCloseTo(3.190671, 5);
    expect(row.ratioInterval![0].value).toBeCloseTo(2.90293, 4);
    expect(row.ratioInterval![1].value).toBeCloseTo(3.506932, 4);
    expect(row.ec50Reference!.value / row.ec50Test!.value).toBeCloseTo(row.ratio!.value, 8);
    expect(row.parallel!.df1).toBe(3);
    expect(row.parallel!.df2).toBe(12);
    expect(row.parallel!.p!.value).toBeGreaterThan(0.9);
  });
  it('rejects parallelism for a curve with another Hill slope, and keeps a row for each test series', () => {
    expect(readNl(POTENCY_NOTPARALLEL50).potency!.rows[0].parallel!.p!.value).toBeLessThan(1e-6);
    expect(readNl(POTENCY_THREE50).potency!.rows.map((r) => r.id)).toEqual(['test', 'flat']);
  });
  it('has the three-parameter curve with 2 degrees of freedom for the test of parallelism', () => {
    const r = readNl(POTENCY_DR3_50).potency!.rows[0];
    expect(r.parallel!.df1).toBe(2);
    expect(r.ratio!.value).toBeCloseTo(3.19, 1);
  });
  it('is refused with a message for an unknown reference, weights and a curve that is not dose-response', () => {
    for (const [reply, code] of [[POTENCY_BADREF50, 'options.potency.reference'], [POTENCY_WEIGHTED50, 'options.potency'], [POTENCY_HYPERBOLA50, 'options.potency']] as const) {
      const r = readNonlinearReply(reply);
      expect(r.ok).toBe(false);
      expect(JSON.stringify(reply)).toContain(code);
    }
  });
  it('has no potency when none was asked for', () => {
    expect(readNl({ ...(POTENCY50 as object), potency: undefined }).potency).toBeUndefined();
  });
});

describe('the table and the notes', () => {
  const res = readNl(POTENCY_THREE50).potency!;
  it('has a column for each test series, the ratio, its interval and the verdict on parallelism', () => {
    const sheet = potencySheet(res, labels, 0.95, 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Test', 'Flatter']);
    expect(sheet.corner).toContain('Reference');
    expect(sheet.rows[0].cells[0]).toBe('3.191');
    expect(sheet.rows[1].cells[0]).toBe('2.903 to 3.507');
    expect(sheet.rows.find((r) => r.key === 'verdict')!.cells).toEqual(['Not rejected', 'No']);
  });
  it('warns of the curve that is not parallel, and says nothing for a parallel one', () => {
    const notes = potencyNotes(res, labels);
    expect(notes).toHaveLength(1);
    expect(notes[0].label).toBe('Flatter');
    expect(notes[0].text).toContain('Not parallel');
    expect(potencyTables(res, labels, 0.95)[0].note).toContain('One test curve is not parallel');
    expect(potencyTables(readNl(POTENCY50).potency, labels, 0.95)[0].note).not.toContain('not parallel to the reference');
    expect(potencyTables(undefined, labels, 0.95)).toEqual([]);
  });
  it('explains a series that could not be fitted', () => {
    const notes = potencyNotes({ reference: 'ref', rows: [{ id: 'test', unavailable: 'the shared fit did not converge' }] }, labels);
    expect(notes[0].text).toBe('No relative potency: the shared fit did not converge.');
    expect(potencySheet({ reference: 'ref', rows: [{ id: 'test', unavailable: 'x' }] }, labels, 0.95).rows[0].cells).toEqual(['']);
  });
});

describe('the settings', () => {
  it('are normalised and checked against the table', () => {
    expect(normalPotency({ reference: 'ref' })).toEqual({ reference: 'ref' });
    expect(normalPotency({ reference: '' })).toBeUndefined();
    expect(normalPotency('ref')).toBeUndefined();
    expect(potencyFor({ reference: 'ref' }, ['ref', 'test'])).toEqual({ reference: 'ref' });
    expect(potencyFor({ reference: 'gone' }, ['ref', 'test'])).toBeUndefined();
    expect(potencyFor({ reference: 'ref' }, ['ref'])).toBeUndefined();
  });
  it('go into the request only for a dose-response curve without weights or constraints', () => {
    const base = { model: 'dr4' as const, xScale: 'log10' as const, potency: { reference: 'ref' } };
    expect(nonlinearRequest(base, 0.95, input(['ref', 'test']))!.options).toMatchObject({ potency: { reference: 'ref' } });
    expect(nonlinearRequest({ ...base, weighting: '1/y' }, 0.95, input(['ref', 'test']))!.options).not.toHaveProperty('potency');
    expect(nonlinearRequest({ ...base, constraints: { top: { fixed: 100 } } }, 0.95, input(['ref', 'test']))!.options).not.toHaveProperty('potency');
    expect(nonlinearRequest({ ...base, model: 'hyperbola', xScale: 'conc' }, 0.95, input(['ref', 'test']))!.options).not.toHaveProperty('potency');
    expect(nonlinearRequest({ ...base, potency: { reference: 'gone' } }, 0.95, input(['ref', 'test']))!.options).not.toHaveProperty('potency');
  });
  it('are kept in the project, survive a save, are dropped for the wrong model, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const a = setNonlinearTest('n', { model: 'dr4', xScale: 'log10', potency: { reference: 's1' } }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(a.analyses?.find((x) => x.id === 'n')?.nonlinear?.potency).toEqual({ reference: 's1' });
    expect(setNonlinearTest('n', { model: 'dr4', xScale: 'log10', potency: { reference: 's1' } }, 0.95)(a)).toBe(a);
    expect(setNonlinearTest('n', { model: 'hyperbola', xScale: 'conc', potency: { reference: 's1' } }, 0.95)(a).analyses?.find((x) => x.id === 'n')?.nonlinear?.potency).toBeUndefined();
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'n')?.nonlinear?.potency).toEqual({ reference: 's1' });
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; nonlinear: { potency: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'n')!.nonlinear.potency = 5;
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/potency could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'n')?.nonlinear?.potency).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has the shared fit, the ratio and the test of parallelism in base R', () => {
    const req = nonlinearRequest({ model: 'dr4', xScale: 'log10', potency: { reference: 'ref' } }, 0.95, input(['ref', 'test']))!;
    const script = nonlinearRScript(req, { ref: 'Reference', test: 'Test' }, 'T', 'X');
    expect(script).toContain('Relative potency');
    expect(script).toContain('ref <- "Reference"');
    expect(script).toContain('lec[g]');
    expect(script).toContain('Parallelism');
    expect(script).not.toMatch(/library\((?!lmtest)/);
    const plain = nonlinearRequest({ model: 'dr4', xScale: 'log10' }, 0.95, input(['ref', 'test']))!;
    expect(nonlinearRScript(plain, { ref: 'Reference', test: 'Test' }, 'T', 'X')).not.toContain('Relative potency');
  });
});
