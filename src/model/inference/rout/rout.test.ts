import { describe, expect, it } from 'vitest';
import { addDataTable } from '../../../state/commands';
import { createEmptyProject } from '../../defaults';
import { xySeries } from '../../table/tableLayout';
import { scanColumn } from '../columns';
import { NEW_NONLINEAR_TEST, nonlinearRequest } from '../nonlinear/nonlinear';
import { NEW_REGRESSION_TEST, normalRegressionTest, regressionRequest } from '../regression';
import { nonlinearRScript, regressionRScript } from '../rScript';
import { normalRout } from './rout';
import { readIrls, readRout } from './routReply';
import { irlsContent, routMethods, routNotes, routRows, routTables } from './routText';

/** The XY table with sample data that a new project can be given. */
const sampleTable = () => addDataTable('xy', 'xy', { sample: true })(createEmptyProject()).dataTables.at(-1)!;

/** A series of six points, as the two regressions take it. */
const sixPoints = () => {
  const input = { xLabel: 'X', series: [{ id: 'a', label: 'A', x: [1, 2, 3, 4, 5, 6], y: [2, 4, 6, 20, 10, 12], incomplete: 0 }], empty: [], pooled: false, refusal: null };
  return { linear: input, nonlinear: input };
};
const FOUND = { q: 1, rsdr: 0.238, converged: true, removed: [{ position: 3, x: 4, y: 29.5 }] };

describe('ROUT before a fit (contract 95)', () => {
  it('keeps a Q above 0 and at most 10, and not with weights or a power of Y', () => {
    expect([normalRout(1), normalRout(10), normalRout(0), normalRout(11), normalRout('1')]).toEqual([1, 10, undefined, undefined, undefined]);
    expect(normalRegressionTest({ origin: false, rout: 1 }).rout).toBe(1);
    expect(normalRegressionTest({ origin: false, rout: 1, degree: 2 }).rout).toBe(1);
    expect(normalRegressionTest({ origin: false, rout: 1, power: 0 }).rout).toBeUndefined();
    expect(normalRegressionTest({ origin: false, rout: 1, weighting: '1/y' }).rout).toBeUndefined();
  });

  it('is sent with the request only when asked for', () => {
    const { linear, nonlinear } = sixPoints();
    expect(regressionRequest(0.95, linear, { origin: false, rout: 2 })?.options).toEqual({ level: 0.95, rout: 2 });
    expect(regressionRequest(0.95, linear, { origin: false })?.options).toEqual({ level: 0.95 });
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc', rout: 1 }, 0.95, nonlinear)?.options).toMatchObject({ rout: 1 });
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc', rout: 1, weighting: '1/y' }, 0.95, nonlinear)?.options).not.toHaveProperty('rout');
  });

  it('reads what was removed and says it', () => {
    const results = [{ id: 'a', rout: readRout(FOUND, 'r') }, { id: 'b', rout: readRout({ q: 1, unavailable: 'too few points' }, 'r') }];
    expect(routNotes(results, { a: 'A', b: 'B' }, true).map((n) => n.text)).toEqual(['ROUT was not done: too few points. Every point is fitted.']);
    expect(routNotes([{ id: 'a' }], {}, true)[0].text).toContain('older than this option');
    expect(routNotes(results, {}, false)).toEqual([]);
    expect(routMethods(results)).toBeDefined();
    const rows = routRows(results.map((g) => g.rout));
    expect(rows.map((row) => [row.label, row.cells])).toEqual([['Outliers removed (ROUT, Q = 1%)', ['1', '0']]]);
    // The tabs are laid out as the table of data: the outlier alone in one, the rest in the other.
    const table = sampleTable();
    const [removed, cleaned] = routTables([{ id: xySeries(table)[0].id, rout: readRout(FOUND, 'r') }], table);
    expect([removed.label, cleaned.label]).toEqual(['Removed outliers', 'Cleaned data']);
    expect(removed.sheet.columns).toEqual(cleaned.sheet.columns);
    expect(removed.sheet.columns).toHaveLength(table.groups.length);
    const values = (sheet: typeof removed.sheet, column: number) => sheet.rows.map((row) => row.cells[column]);
    const y = scanColumn(table.groups[1]).cells;
    expect(values(removed.sheet, 0)).toEqual(values(cleaned.sheet, 0));
    expect(values(removed.sheet, 1).filter((v) => v !== '')).toEqual([String(y.filter((v) => v !== null)[3])]);
    expect(values(cleaned.sheet, 1).filter((v) => v !== '')).toHaveLength(y.filter((v) => v !== null).length - 1);
    expect(routRows([undefined])).toEqual([]);
    expect(routMethods([{ id: 'a' }])).toBeUndefined();
    expect(routTables([{ id: 'a' }], table)).toEqual([]);
  });
});

describe('the robust fit alone (IRLS, contract 95)', () => {
  const num = (value: number) => ({ value });
  const FIT = { rsdr: 0.2, converged: true, points: [{ position: 0, x: 1, y: 2, fitted: 2.1, residual: -0.1, weight: 0.8 }] };

  it('is the method of a new analysis; one that says nothing stays least squares', () => {
    expect([NEW_REGRESSION_TEST.irls, NEW_NONLINEAR_TEST.irls]).toEqual([true, true]);
    expect(normalRegressionTest({ origin: false }).irls).toBeUndefined();
    const { linear, nonlinear } = sixPoints();
    expect(regressionRequest(0.95, linear, { origin: false, irls: true })?.options).toEqual({ level: 0.95, irls: true });
    expect(nonlinearRequest({ model: 'dr4', xScale: 'conc', irls: true, profile: true, weighting: '1/y' }, 0.95, nonlinear)?.options).toEqual({ level: 0.95, model: 'dr4', xScale: 'conc', irls: true });
  });

  it('shows the estimates and the weights, and nothing from a server that does not know the method', () => {
    const software = { r: '4.6.0', packages: {} } as never;
    const result = { id: 'a', n: 1, coefficients: [{ name: 'Slope', estimate: num(2) }], irls: readIrls(FIT, 'i'), warnings: [], output: 'x' };
    const content = irlsContent([result], { a: 'A' }, 'Linear regression', 'script', software);
    expect(content.sheet.rows.map((row) => row.label)).toEqual(['Number of points', 'Slope', 'Robust SD of the residuals (RSDR)']);
    expect(content.tables[0].sheet.rows).toHaveLength(1);
    expect(content.banner).toBeUndefined();
    const old = irlsContent([{ ...result, irls: undefined }], { a: 'A' }, 'Linear regression', 'script', software);
    expect(old.banner).toContain('older than');
    expect(old.tables).toEqual([]);
    expect(old.sheet.rows.map((row) => row.label)).not.toContain('Slope');
  });

  it('gives an R script of the robust fit, without standard errors', () => {
    const { linear, nonlinear } = sixPoints();
    const line = regressionRScript(regressionRequest(0.95, linear, { origin: false, irls: true })!, { a: 'A' }, 'T', 'X');
    const curve = nonlinearRScript(nonlinearRequest({ model: 'dr4', xScale: 'conc', irls: true }, 0.95, nonlinear)!, { a: 'A' }, 'T', 'X');
    for (const script of [line, curve]) {
      expect(script).toContain('irls <- function(y, K, fitter)');
      expect(script).not.toContain('confint');
    }
  });
});
