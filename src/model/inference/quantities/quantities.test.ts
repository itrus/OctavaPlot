import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, parseProjectWithNotes, stringifyProject } from '../../../state/serialize';
import { createExampleProject } from '../../defaults';
import { ASKED_81, BAD81, FORBIDDEN81, PLAIN81, QUANT81, SERIES_81 } from '../__tests__/curveResultReplies';
import { nonlinearRequest } from '../nonlinear/nonlinear';
import { readNonlinearReply } from '../nonlinear/nonlinearReply';
import { nonlinearRScript } from '../rScript';
import { normalQuantities, parseQuantitiesText, quantitiesToText } from './quantities';
import { quantitiesNotes, quantitiesTables } from './quantitiesText';

const readNl = (reply: unknown) => {
  const r = readNonlinearReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const labels = { a: 'Control', b: 'Drug' };
const input = { series: SERIES_81.map((s) => ({ ...s, label: labels[s.id as 'a'], incomplete: 0 })), empty: [] as string[], xLabel: 'X', pooled: false, refusal: null };

describe('the own quantities read from R', () => {
  it('agree with R run by hand: nls, the gradient of each formula worked out on paper, the covariance of the estimates, t on 5 df', () => {
    const [a, b] = readNl(QUANT81).results;
    const q = (g: typeof a, i: number) => g.quantities![i];
    // Series a: the fit has Bottom 1.4224, Top 99.0845, EC50 1.3566, Hill -0.9652 (R by hand: Span 97.66216, SE 0.7238414; slope 23.56669, SE 0.3370890; ln EC50 0.3049680, SE 0.02080552; ratio 69.6605, SE 23.4761).
    expect(q(a, 0).value!.value).toBeCloseTo(97.66216, 4);
    expect(q(a, 0).se!.value).toBeCloseTo(0.7238414, 5);
    expect(q(a, 0).interval![0].value).toBeCloseTo(95.80147, 3);
    expect(q(a, 0).interval![1].value).toBeCloseTo(99.52285, 3);
    expect(q(a, 0).df).toBe(5);
    expect(q(a, 1).value!.value).toBeCloseTo(69.6605, 2);
    expect(q(a, 1).se!.value).toBeCloseTo(23.4761, 2);
    expect(q(a, 2).value!.value).toBeCloseTo(23.56669, 4);
    expect(q(a, 2).se!.value).toBeCloseTo(0.337089, 5);
    expect(q(a, 3).value!.value).toBeCloseTo(0.304968, 5);
    expect(q(a, 3).se!.value).toBeCloseTo(0.0208055, 6);
    // Series b.
    expect(q(b, 0).value!.value).toBeCloseTo(98.46196, 4);
    expect(q(b, 0).se!.value).toBeCloseTo(1.058189, 5);
    expect(q(b, 3).value!.value).toBeCloseTo(-0.2574772, 5);
    expect(q(b, 3).se!.value).toBeCloseTo(0.03066247, 6);
  });
  it('are in the order asked, and a formula that is not a number at the estimates is unavailable, not a failure of the fit', () => {
    const g = readNl(QUANT81).results[0];
    expect(g.quantities!.map((x) => x.name)).toEqual(ASKED_81.map((x) => x.name));
    expect(g.quantities![4].unavailable).toMatch(/not a finite number/);
    expect(g.coefficients.length).toBe(4);
    expect(quantitiesNotes(readNl(QUANT81).results, labels).map((n) => n.text)).toEqual(['No value of Impossible: the formula is not a finite number at the estimates.', 'No value of Impossible: the formula is not a finite number at the estimates.']);
  });
  it('are absent when not asked for, and a name that is not a parameter, or a function that is not allowed, is a problem of the request', () => {
    expect(readNl(PLAIN81).results[0].quantities).toBeUndefined();
    for (const [reply, text] of [[BAD81, /foo is not a parameter of the curve/], [FORBIDDEN81, /system is not allowed/]] as const) {
      const r = reply as { status: string; errors: Array<{ code: string; message: string }> };
      expect(r.status).toBe('failed');
      expect(r.errors[0].code).toBe('options.quantities[0]');
      expect(r.errors[0].message).toMatch(text);
      expect(readNonlinearReply(reply).ok).toBe(false);
    }
  });
  it('make a table with a column for each series, and no table when none was asked for', () => {
    const t = quantitiesTables(readNl(QUANT81).results, labels, 0.95);
    expect(t).toHaveLength(1);
    expect(t[0].label).toBe('Own quantities');
    expect(t[0].sheet.columns.map((c) => c.label)).toEqual(['Control', 'Drug']);
    expect(t[0].sheet.rows[0].label).toBe('Span = top - bottom');
    expect(t[0].sheet.rows[0].cells).toEqual(['97.66', '98.46']);
    expect(t[0].sheet.rows[2].cells[0]).toBe('95.8 to 99.52');
    expect(t[0].sheet.rows[12].cells).toEqual(['none', 'none']);
    expect(t[0].note).toContain('delta method');
    expect(quantitiesTables(readNl(PLAIN81).results, labels, 0.95)).toEqual([]);
  });
});

describe('the settings', () => {
  it('are 1 to 5 quantities with a name and a formula of names, numbers, signs and brackets, all or nothing', () => {
    expect(normalQuantities([{ name: ' Span ', formula: ' top - bottom ' }])).toEqual([{ name: 'Span', formula: 'top - bottom' }]);
    expect(normalQuantities([])).toBeUndefined();
    expect(normalQuantities(Array.from({ length: 6 }, () => ({ name: 'q', formula: 'top' })))).toBeUndefined();
    expect(normalQuantities([{ name: 'ok', formula: 'top' }, { name: '', formula: 'top' }])).toBeUndefined();
    expect(normalQuantities([{ name: 'q', formula: 'top; system("x")' }])).toBeUndefined();
    expect(normalQuantities([{ name: 'q', formula: 'a'.repeat(201) }])).toBeUndefined();
    expect(normalQuantities('x')).toBeUndefined();
  });
  it('are typed one to a line as name = formula, and written back the same way', () => {
    expect(parseQuantitiesText('')).toEqual({});
    expect(parseQuantitiesText('Span = top - bottom\n\nRatio = top / bottom ').values).toEqual([{ name: 'Span', formula: 'top - bottom' }, { name: 'Ratio', formula: 'top / bottom' }]);
    expect(parseQuantitiesText('top - bottom').error).toMatch(/Line 1/);
    expect(parseQuantitiesText('= top').error).toMatch(/Line 1/);
    expect(parseQuantitiesText('a = 1\nb = 2\nc = 3\nd = 4\ne = 5\nf = 6').error).toMatch(/At most 5/);
    expect(quantitiesToText(parseQuantitiesText('Span = top - bottom').values)).toBe('Span = top - bottom');
  });
  it('go into the request, for any model', () => {
    const asked = nonlinearRequest({ model: 'dr4', xScale: 'conc', quantities: ASKED_81 }, 0.95, input)!;
    expect(asked.options).toMatchObject({ quantities: ASKED_81 });
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc' }, 0.95, input)!.options).not.toHaveProperty('quantities');
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc', quantities: [{ name: '', formula: 'top' }] }, 0.95, input)!.options).not.toHaveProperty('quantities');
  });
  it('are kept in the project, survive a save, and are read with a note when invalid', () => {
    const xy = addDataTable('xy', 'xy', { sample: true })(createExampleProject());
    const q = [{ name: 'Span', formula: 'top - bottom' }];
    const a = setNonlinearTest('n', { model: 'dr4', xScale: 'conc', quantities: q }, 0.95)(addAnalysis('n', 'xy', 'nonlinear')(xy));
    expect(a.analyses?.find((x) => x.id === 'n')?.nonlinear?.quantities).toEqual(q);
    expect(setNonlinearTest('n', { model: 'dr4', xScale: 'conc', quantities: q }, 0.95)(a)).toBe(a);
    expect(setNonlinearTest('n', { model: 'dr4', xScale: 'conc' }, 0.95)(a).analyses?.find((x) => x.id === 'n')?.nonlinear?.quantities).toBeUndefined();
    expect(parseProject(stringifyProject(a)).analyses?.find((x) => x.id === 'n')?.nonlinear?.quantities).toEqual(q);
    const raw = JSON.parse(stringifyProject(a)) as { project: { analyses: Array<{ id: string; nonlinear: { quantities: unknown } }> } };
    raw.project.analyses.find((x) => x.id === 'n')!.nonlinear.quantities = [{ name: 'x', formula: 'top; 1' }];
    const parsed = parseProjectWithNotes(JSON.stringify(raw));
    expect(parsed.notes.join(' ')).toMatch(/quantities could not be read/);
    expect(parsed.project.analyses?.find((x) => x.id === 'n')?.nonlinear?.quantities).toBeUndefined();
  });
});

describe('the R script', () => {
  it('has each formula and its delta-method interval in base R, with the fixed parameters as constants', () => {
    const script = nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'conc', quantities: ASKED_81 }, 0.95, input)!, labels, 'T', 'X');
    expect(script).toContain('q_of');
    expect(script).toContain('parse(text = "top - bottom")');
    expect(script).toContain('cat("Span", ":"');
    expect(script).not.toMatch(/library\((?!lmtest)/);
    const fixed = nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'conc', constraints: { bottom: { fixed: 0 } }, quantities: ASKED_81 }, 0.95, input)!, labels, 'T', 'X');
    expect(fixed).toContain('qfix <- list(bottom = 0)');
    expect(nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'conc' }, 0.95, input)!, labels, 'T', 'X')).not.toContain('q_of');
  });
});
