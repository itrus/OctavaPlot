import { createEmptyProject, createXyTable } from '../src/model/defaults';
import type { DataTable, NonlinearTest, Project, RegressionTest, RocTest, BlandTest } from '../src/model/types';
import { addAnalysis, addDataTable, addLayout, setLayoutResult, setNonlinearTest, setRegressionTest, setRocTest, setBlandTest } from '../src/state/commands';
import { stringifyProject } from '../src/state/serialize';

/** A project with one XY table of the columns given. */
function xyProject(columns: number[][]): Project {
  let p: Project = createEmptyProject();
  p = addDataTable('xy', 'xy', { sample: false })(p);
  const base = p.dataTables.find((t) => t.id === 'xy') as DataTable;
  const rowCount = columns[0].length;
  const table: DataTable = {
    ...createXyTable('T', false, { kind: 'single' }),
    ...base,
    rowCount,
    rows: Array.from({ length: rowCount }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: columns.map((cells, gi) => ({ ...base.groups[Math.min(gi, base.groups.length - 1)], id: `xy-g${gi}`, name: ['X', 'Y'][gi] ?? `Y${gi}`, observations: cells.map((value, ri) => ({ id: `o${gi}-${ri}`, value })) })),
  };
  return { ...p, dataTables: p.dataTables.map((t) => (t.id === 'xy' ? table : t)) };
}

/** A project with one XY table of the columns given and a nonlinear regression with its settings. */
export function projectJson(columns: number[][], setting: NonlinearTest): string {
  let p = xyProject(columns);
  p = addAnalysis('an', 'xy', 'nonlinear')(p);
  p = setNonlinearTest('an', setting, 0.95)(p);
  return stringifyProject({ ...p, name: 'constraints' });
}

/** The same with a linear regression. */
export function regressionProjectJson(columns: number[][], setting: RegressionTest): string {
  let p = xyProject(columns);
  p = addAnalysis('an', 'xy', 'regression')(p);
  p = setRegressionTest('an', setting, 0.95)(p);
  return stringifyProject({ ...p, name: 'weights' });
}

/** The same with a ROC curve: X is the score, the next column the outcome (1 = event). */
export function rocProjectJson(columns: number[][], setting: RocTest): string {
  let p = xyProject(columns);
  p = addAnalysis('an', 'xy', 'roc')(p);
  p = setRocTest('an', setting, 0.95)(p);
  return stringifyProject({ ...p, name: 'roc' });
}

/** The same with a Bland-Altman analysis: X the first method, the next column the second. */
export function blandProjectJson(columns: number[][], setting: BlandTest): string {
  let p = xyProject(columns);
  p = addAnalysis('an', 'xy', 'bland')(p);
  p = setBlandTest('an', setting, 0.95)(p);
  return stringifyProject({ ...p, name: 'bland' });
}

/** A ROC curve or an agreement analysis of the columns, with a page of a layout that holds its plot in the only panel. */
export function pagedPlotJson(columns: number[][], kind: 'roc' | 'bland'): string {
  let p = xyProject(columns);
  p = addAnalysis('an', 'xy', kind)(p);
  p = kind === 'roc' ? setRocTest('an', { direction: 'higher' }, 0.95)(p) : setBlandTest('an', { scale: 'difference' }, 0.95)(p);
  p = addLayout('pg', { arrangement: { kind: 'grid', cols: 1, rows: 1 } })(p);
  p = setLayoutResult('pg', 0, 'res', 'an', kind === 'roc' ? 'rocPlots' : 'blandPlots', kind === 'roc' ? 'ROC curve' : 'Bland-Altman plot')(p);
  return stringifyProject({ ...p, name: 'paged' });
}

/** The same with a multiple regression: the first Y series is explained by X and the other series (the first settings of the table). */
export function multipleProjectJson(columns: number[][]): string {
  let p = xyProject(columns);
  p = addAnalysis('an', 'xy', 'multiple')(p);
  return stringifyProject({ ...p, name: 'multiple' });
}

/** The same with a simple logistic regression (default settings: its window opens by itself on the first visit). */
export function logisticProjectJson(columns: number[][]): string {
  let p = xyProject(columns);
  p = addAnalysis('an', 'xy', 'logistic')(p);
  return stringifyProject({ ...p, name: 'dose' });
}
