import type { Sheet } from '../../project/resultSheet';
import type { Id } from '../../types';
import { b, buildInterpretation, r, type Interpretation, type Rich } from '../methods';
import type { RegressionInput } from '../regression';
import { exact, fmt, n, PRECISION_DEFAULT, pct, sheetRows, span, spanExact, type ResultNote } from '../report';
import type { AucReply, AucResult } from './aucReply';

/** The results of the area under the curve as R sent them, as a sheet and as a report to read: the same formatting as the other analyses. */

type Labels = Record<Id, string>;

/** The sheet: a column for each series with its areas, the standard error and interval of the net area, and its highest and lowest points. */
export function aucSheet(reply: AucReply, labels: Labels, precision = PRECISION_DEFAULT): Sheet {
  const items = reply.results;
  const { row, gap } = sheetRows(items);
  const level = pct(reply.options.level);
  const ok = (f: (g: AucResult) => string) => (g: AucResult) => (g.unavailable === undefined ? f(g) : '');
  const hasError = items.some((g) => g.se && Number.isFinite(g.se.value));
  const rows = [
    row('n', 'Number of values', (g) => String(g.n)),
    row('points', 'Points of the curve (distinct X)', (g) => String(g.points)),
    row('range', 'X from', ok((g) => n(g.from, precision)), ok((g) => exact(g.from))),
    row('to', 'X to', ok((g) => n(g.to, precision)), ok((g) => exact(g.to))),
    gap('g-area'),
    row('area', 'Net area (above minus below the baseline)', ok((g) => n(g.area, precision)), ok((g) => exact(g.area))),
    ...(hasError
      ? [
          row('se', 'Std. error', ok((g) => (g.se && Number.isFinite(g.se.value) ? n(g.se, precision) : '')), ok((g) => exact(g.se)), { indent: true }),
          row('ci', `${level} CI`, ok((g) => (g.interval && Number.isFinite(g.interval[0].value) ? span(g.interval, precision) : '')), ok((g) => (g.interval ? spanExact(g.interval) : '')), { indent: true }),
          row('df', 'Degrees of freedom (Satterthwaite)', ok((g) => (g.df && Number.isFinite(g.df.value) ? n(g.df, precision) : '')), ok((g) => exact(g.df)), { indent: true }),
        ]
      : []),
    row('above', 'Area above the baseline', ok((g) => n(g.above, precision)), ok((g) => exact(g.above))),
    row('below', 'Area below the baseline', ok((g) => n(g.below, precision)), ok((g) => exact(g.below))),
    gap('g-points'),
    row('hx', 'Highest point: X', ok((g) => n(g.highest?.x, precision)), ok((g) => exact(g.highest?.x))),
    row('hy', 'Highest point: mean Y', ok((g) => n(g.highest?.y, precision)), ok((g) => exact(g.highest?.y)), { indent: true }),
    row('lx', 'Lowest point: X', ok((g) => n(g.lowest?.x, precision)), ok((g) => exact(g.lowest?.x))),
    row('ly', 'Lowest point: mean Y', ok((g) => n(g.lowest?.y, precision)), ok((g) => exact(g.lowest?.y)), { indent: true }),
  ];
  return { corner: `Area under the curve (baseline Y = ${fmt(reply.options.baseline)})`, columns: items.map((g) => ({ id: g.id, label: labels[g.id] ?? g.id })), rows };
}

/** What R said besides its numbers, and why a series has no standard error, one line each. */
export function aucNotes(g: AucResult, labels: Labels): ResultNote[] {
  const out: ResultNote[] = [];
  const label = labels[g.id] ?? g.id;
  if (g.unavailable) out.push({ id: g.id, label, text: `No area: ${g.unavailable}.` });
  for (const w of g.warnings) out.push({ id: g.id, label, text: `R: ${w.replace(/\s+/g, ' ')}.` });
  if (g.unavailable === undefined && g.n > g.points && g.se && !Number.isFinite(g.se.value) && g.se.reason) out.push({ id: g.id, label, text: `No standard error: ${g.se.reason}.` });
  return out;
}

export const aucFootnote =
  'The area is measured by the trapezoidal rule between the mean Y of neighbouring X values (the points sorted by X; the values at one X, replicates or rows with the same X, averaged), from the baseline Y: area below it counts as negative, and a segment that crosses it is split where it crosses. With two or more values at every X, the standard error of the net area comes from the standard errors of the means (the area is a weighted sum of them), with a t interval on Satterthwaite\'s degrees of freedom.';

/** The Interpretation: a line for each series, then the methods. */
export function aucInterpretation(reply: AucReply, labels: Labels, heading: string, input: Pick<RegressionInput, 'xLabel'>, precision = PRECISION_DEFAULT): Interpretation {
  const F = (v: number) => fmt(v, precision);
  const level = pct(reply.options.level);
  const x = input.xLabel || 'X';
  const baseline = F(reply.options.baseline);
  const items: Rich[] = reply.results.map((g): Rich => {
    const name = b(labels[g.id] ?? g.id);
    if (g.unavailable !== undefined || !g.area || !g.above || !g.below) return r`${name}: no area, because ${g.unavailable ?? 'R gave none'}.`;
    const error = g.se && Number.isFinite(g.se.value) && g.interval ? ` (SE ${F(g.se.value)}, ${level} CI [${F(g.interval[0].value)}, ${F(g.interval[1].value)}])` : '';
    const parts = g.below.value < 0 ? `: ${F(g.above.value)} above and ${F(g.below.value)} below it` : '';
    const peak = g.highest ? ` The highest mean was ${F(g.highest.y.value)} at ${x} = ${F(g.highest.x.value)}.` : '';
    return r`${name}: the area between the curve and Y = ${baseline} from ${x} = ${F(g.from?.value ?? NaN)} to ${F(g.to?.value ?? NaN)} was ${F(g.area.value)}${error}${parts}.${peak}`;
  });
  const methods: Rich[] = [
    r`The ${b('area under the curve')} of each series was calculated by the ${b('trapezoidal rule')} from a baseline of Y = ${baseline}: the points were sorted by ${x}, the values at the same ${x} averaged, and the area of each segment between neighbouring points added; area below the baseline counts as negative, and a segment that crosses the baseline was split where it crosses, to give the areas above and below it.`,
    r`Where every ${x} had two or more values, the ${b('standard error')} of the area was calculated from the standard errors of the means at each ${x}, weighted as the rule weights them (half the distance to the neighbouring points on each side), with a ${level} t interval on ${b("Satterthwaite's")} degrees of freedom. The area does not test anything: compare areas between groups with a test of the areas of each subject.`,
  ];
  return buildInterpretation({ heading, items, tested: [], methods, software: reply.provenance, usesRstatix: false });
}
