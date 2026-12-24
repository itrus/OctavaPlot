import { measureText } from './text';
import { comparisonLabel, isShown } from '../../../model/graph/comparisons';
import type { Chart, Id, ResolvedComparisons } from '../../../model/types';
import { n2 } from '../../../model/units';
import type { Orientation } from './orientation';
import { el, type SceneElement } from '../scene/sceneElement';

/** The comparison brackets of a column or grouped graph: which are drawn, how they are stacked, and their lines and texts. */

export interface Bracket {
  id: string;
  /** The two data sets, the one nearer the start of the category axis first. */
  from: Id;
  to: Id;
  /** 0 is nearest the plot. */
  level: number;
  label: string;
}

const TICK = 4;
const bracketFontPt = (chart: Chart): number => chart.yAxis.tickFontSizePt * 0.8;
const levelHeight = (chart: Chart): number => bracketFontPt(chart) * 1.3 + TICK + 3;
/** The room the brackets take beyond the plot, pt. */
export const bracketRoom = (chart: Chart, brackets: readonly Bracket[]): number => (brackets.length === 0 ? 0 : (Math.max(...brackets.map((b) => b.level)) + 1) * levelHeight(chart) + 4);

/** Where each data set of `order` stands along the category axis, about, and the chart: what tells whether two labels would collide. */
export interface BracketSpace {
  chart: Chart;
  at: readonly number[];
}

/**
 * The brackets of the pairs shown among the data sets on the graph (`order`): short ones nearest the plot, none over another on
 * its level, nor, when `space` is given, with a text that runs into another's.
 */
export function placeBrackets(found: ResolvedComparisons | undefined, order: readonly Id[], space?: BracketSpace): Bracket[] {
  if (!found || found.state !== 'ready') return [];
  const spans = found.pairs.flatMap((p) => {
    const i = order.indexOf(p.a);
    const j = order.indexOf(p.b);
    return i < 0 || j < 0 || i === j || !isShown(p.p, found.show) ? [] : [{ lo: Math.min(i, j), hi: Math.max(i, j), p: p.p }];
  });
  spans.sort((x, y) => x.hi - x.lo - (y.hi - y.lo) || x.lo - y.lo);
  const levels: Array<Array<{ left: number; right: number }>> = [];
  return spans.map(({ lo, hi, p }) => {
    const label = comparisonLabel(p, found);
    let left = space ? space.at[lo] : lo;
    let right = space ? space.at[hi] : hi;
    if (space) {
      const middle = (left + right) / 2;
      const half = measureText(label, bracketFontPt(space.chart), false, false, space.chart.fontFamily) / 2 + 2;
      left = Math.min(left, middle - half);
      right = Math.max(right, middle + half);
    }
    let level = levels.findIndex((l) => l.every((o) => right <= o.left || left >= o.right));
    if (level < 0) level = levels.push([]) - 1;
    levels[level].push({ left, right });
    return { id: `${order[lo]}~${order[hi]}`, from: order[lo], to: order[hi], level, label };
  });
}

/** The length of the category axis before the layout is made, about: what is left of the graph beside its other axis, titles and legend. */
export const axisLengthAbout = (widthPt: number, heightPt: number, horizontal: boolean): number => (horizontal ? heightPt * 0.7 : widthPt * 0.65);

/** Above the plot of upright columns, to the right of the plot of horizontal ones (the text then reads upwards). */
export function bracketElements(chart: Chart, brackets: readonly Bracket[], centres: ReadonlyMap<Id, number>, orient: Orientation): SceneElement[] {
  const h = levelHeight(chart);
  const size = bracketFontPt(chart);
  // A data set whose mark is not drawn (off the axis) has no place for a bracket.
  return brackets.filter((b) => centres.has(b.from) && centres.has(b.to)).flatMap((b) => {
    // A gap at each end, so that two brackets that share a data set on one level stay apart.
    const a = (centres.get(b.from) as number) + 2;
    const z = (centres.get(b.to) as number) - 2;
    const { real, virtual } = orient;
    let d: string;
    let tx: number;
    let ty: number;
    if (orient.horizontal) {
      const x = real.x + real.width + 4 + b.level * h + TICK;
      const ya = orient.toScreen(a, virtual.y).y;
      const yz = orient.toScreen(z, virtual.y).y;
      d = `M${n2(x - TICK)},${n2(ya)}H${n2(x)}V${n2(yz)}H${n2(x - TICK)}`;
      tx = x + size;
      ty = (ya + yz) / 2;
    } else {
      const y = real.y - 4 - b.level * h - TICK;
      d = `M${n2(a)},${n2(y + TICK)}V${n2(y)}H${n2(z)}V${n2(y + TICK)}`;
      tx = (a + z) / 2;
      ty = y - 3;
    }
    return [
      el('path', [['d', d], ['fill', 'none'], ['stroke', chart.axisColor], ['stroke-width', 1]], { id: `bracket-${b.id}` }),
      el('text', [['x', n2(tx)], ['y', n2(ty)], ['font-size', size], ['fill', chart.textColor], ['text-anchor', 'middle'], ...(orient.horizontal ? [['transform', `rotate(-90 ${n2(tx)} ${n2(ty)})`] as [string, string]] : [])], { text: b.label }),
    ];
  });
}
