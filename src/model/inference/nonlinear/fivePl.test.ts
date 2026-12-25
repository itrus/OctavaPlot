import { describe, expect, it } from 'vitest';
import { addAnalysis, addDataTable, setNonlinearTest } from '../../../state/commands';
import { parseProject, stringifyProject } from '../../../state/serialize';
import { createEmptyProject } from '../../defaults';
import { nlsParts } from '../rScript';
import { nonlinearParameters, nonlinearRequest, NONLINEAR_INFO, type NonlinearInput } from './nonlinear';

const input = { refusal: null, series: [{ id: 'a', label: 'A', x: [1, 10, 100], y: [1, 2, 3], incomplete: 0 }, { id: 'b', label: 'B', x: [1, 10, 100], y: [1, 2, 3], incomplete: 0 }] } as unknown as NonlinearInput;

describe('the five-parameter dose-response curve', () => {
  it('has the parameters of the four-parameter curve and the asymmetry', () => {
    expect(nonlinearParameters('dr5', 'log10').map((p) => p.key)).toEqual(['bottom', 'top', 'logec50', 'hill', 'sym']);
    expect(NONLINEAR_INFO.dr5.doseResponse).toBe(true);
  });

  it('is sent without the relative potency, which is for the 4PL and 3PL curves', () => {
    const test = { xScale: 'conc' as const, potency: { reference: 'a' } };
    expect(nonlinearRequest({ ...test, model: 'dr5' }, 0.95, input)?.options).not.toHaveProperty('potency');
    expect(nonlinearRequest({ ...test, model: 'dr4' }, 0.95, input)?.options).toHaveProperty('potency');
  });

  it('keeps EC50 halfway between Bottom and Top in the formula of the R script, whatever the asymmetry', () => {
    const { rhs } = nlsParts('dr5', false);
    const value = new Function('bottom', 'top', 'ec50', 'hill', 'sym', 'x', `return ${rhs.replace(/\^/g, '**')};`) as (...v: number[]) => number;
    for (const s of [0.3, 1, 4]) expect(value(10, 90, 2, 1.5, s, 2)).toBeCloseTo(50, 10);
  });
});

describe('the comparison of the series', () => {
  it('is kept in a saved file only when asked for', () => {
    const start = addAnalysis('n', 'xy', 'nonlinear')(addDataTable('xy', 'xy', { sample: true })(createEmptyProject()));
    const saved = (compareSeries?: true) => parseProject(stringifyProject(setNonlinearTest('n', { model: 'dr4', xScale: 'conc', ...(compareSeries ? { compareSeries } : {}) }, 0.95)(start)));
    const read = (r: ReturnType<typeof saved>) => r.analyses?.[0].nonlinear?.compareSeries;
    expect(read(saved(true))).toBe(true);
    expect(read(saved())).toBeUndefined();
  });
});
