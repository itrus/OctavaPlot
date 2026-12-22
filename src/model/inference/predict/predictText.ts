import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { exact, n, pct, PRECISION_DEFAULT, span, spanExact } from '../report';
import type { PredictedResult } from './predictReply';

/** The fitted Y at chosen X as a table (a tab of the results): for each X the Y, its confidence interval and the prediction interval of a new measurement; one tab for each series. */
type Labels = Record<Id, string>;
type Item = { id: Id; predicted?: PredictedResult };

function sheetOf(p: PredictedResult, level: number, precision: number): Sheet {
  const cl = pct(level);
  const log = p.xScale === 'log10';
  return {
    corner: 'Fitted Y at the chosen X',
    columns: [{ id: 'x', label: log ? 'X (log10)' : 'X' }, { id: 'y', label: 'Fitted Y' }, { id: 'se', label: 'SE' }, { id: 'lo', label: `${cl} CI` }, { id: 'plo', label: `${cl} prediction` }, { id: 'where', label: 'Position' }],
    rows: p.values.map((v, i) => ({
      key: `p${i}`,
      label: `X ${i + 1}`,
      cells: v.unavailable !== undefined ? [n(v.x, precision), '', '', '', '', v.unavailable] : [n(v.x, precision), n(v.y, precision), n(v.se, precision), span(v.interval, precision), span(v.predictionInterval, precision), v.outside ? 'Beyond the X of the data' : 'Within the X of the data'],
      exact: v.unavailable !== undefined ? [exact(v.x), '', '', '', '', v.unavailable] : [exact(v.x), exact(v.y), exact(v.se), spanExact(v.interval), spanExact(v.predictionInterval), v.outside ? 'Beyond the X of the data' : 'Within the X of the data'],
    })),
  };
}

export function predictTables(results: readonly Item[], labels: Labels, level: number, weighted: boolean, precision = PRECISION_DEFAULT): Array<{ label: string; sheet: Sheet; note: string }> {
  const have = results.flatMap((g) => (g.predicted && g.predicted.values.length > 0 ? [{ id: g.id, p: g.predicted }] : []));
  return have.map((h) => {
    const beyond = h.p.values.filter((v) => v.outside).length;
    const note = [
      'Fitted Y is the curve at the X you typed (the X of the fit: the log10 of the concentration on a log scale). The confidence interval is that of the mean curve, by the delta method from the covariance of the parameters, with the t distribution on the residual degrees of freedom; the prediction interval adds the scatter of a new measurement' + (weighted ? ' (the residual variance divided by the weight at that Y)' : '') + '.',
      beyond > 0 ? `${beyond === 1 ? 'One X lies' : `${beyond} X lie`} beyond the X of the data: the curve there is an extrapolation.` : '',
    ].filter((t) => t !== '').join(' ');
    return { label: have.length > 1 ? `Fitted Y: ${labels[h.id] ?? h.id}` : 'Fitted Y', sheet: sheetOf(h.p, level, precision), note };
  });
}
