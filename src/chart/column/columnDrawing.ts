import { bracketElements } from '../shared/parts/brackets';
import { type LayerKind, type LayerSpec, legendKeyStyle } from '../../model/graph/layers';
import type { Chart } from '../../model/types';
import { n2 } from '../../model/units';
import { SELECT_COLOR, visibleAnnotations } from '../shared/scene/annotations';
import { barLabelElement, insideBarLabelElement } from '../shared/parts/barLabels';
import { barMarkElement, keyMarkElement } from '../shared/parts/fillElements';
import type { ColumnModel, GroupGeom, PointGeom } from './columnModel';
import { DENSE_CELL_PT, isDense } from '../shared/scene/denseDots';
import { el, type SceneElement } from '../shared/scene/sceneElement';
import { drawLayerPasses, type DrawPass } from '../shared/parts/layerPasses';
import { svgId } from '../shared/scene/svgIds';
import { symbolPath } from '../shared/parts/symbols';
import { cachedFor } from '../shared/parts/stable';
import type { ChromeScene } from '../shared/scene/scene';
import { compileCategoryChrome, lineAndSymbolKeys } from '../shared/scene/categoryChrome';
import { referenceLinesOf } from '../shared/scene/referenceLines';
import { annotationPlacer } from '../shared/scene/annotationPlace';
import type { ChartDrawing } from '../shared/scene/SceneChart';

/**
 * The data marks of a column chart (bars, boxes and violins, connectors, error bars, mean lines, points) as scene elements,
 * in drawing order, clipped to the plotting region: what the drawing of the screen, an export and the editor's hit-testing are
 * made from. The order is that of the chart's layers (model.layers); a layer hidden by its ID draws nothing. Horizontal charts
 * are the vertical drawing under one matrix; the points stay upright at their turned positions.
 */

/**
 * The shapes of a layer are drawn in one of three passes: the body (bars, box, violin), the lines (joins, error bars, mean lines)
 * and the points. Layers that follow each other in the same pass share one matrix group on a horizontal chart; the points are
 * not turned.
 */
/** Two dots drawn alike: what one shape can hold for a run of them. */
const sameLook = (a: PointGeom, b: PointGeom): boolean => a.color === b.color && a.borderColor === b.borderColor && a.borderWidth === b.borderWidth && a.size === b.size && a.shape === b.shape;

const PASS: Partial<Record<LayerKind, DrawPass>> = { bars: 'body', distribution: 'body', pairLines: 'lines', line: 'lines', errorBars: 'lines', meanLine: 'lines', points: 'points' };

/** How many dots the model draws: those of the data sets whose points layer is shown (a hidden layer draws nothing, so nothing is simplified). */
export function drawnDotCount(chart: Chart, model: ColumnModel): number {
  const hidden = new Set(chart.hiddenLayerIds);
  const shown = new Set(model.layers.filter((l) => l.kind === 'points' && l.binding && !hidden.has(l.id)).map((l) => l.binding!.seriesId));
  return model.groups.reduce((n, g) => (shown.has(g.groupId) ? n + g.points.length : n), 0);
}

export function compileColumnMarks(chart: Chart, model: ColumnModel, preview = false): SceneElement[] {
  const { groups, orient } = model;
  const hidden = new Set(chart.hiddenLayerIds);
  const groupOf = new Map(groups.map((g) => [g.groupId, g]));
  // The preview of a graph of very many dots draws the dots of one look as one shape (see denseDots.ts); an export never does.
  const dense = preview && isDense(drawnDotCount(chart, model));
  /** Shapes of the vertical drawing: under the matrix of a horizontal chart, as they are otherwise. */

  const distOf = (g: GroupGeom): SceneElement[] => {
    if (!g.dist) return [];
    const hit = { kind: 'bar' as const, groupId: g.groupId, objectId: `${g.groupId}:bar` };
    return [
      el('g', [['fill', 'none']], {
        children: [
          ...(g.dist.outline && g.style.showBars
            ? [el('path', [['d', g.dist.outline], ['fill', g.style.barFill], ['fill-opacity', g.style.barOpacity], ['stroke', g.style.barBorderColor], ['stroke-width', g.style.barBorderWidthPt], ['stroke-opacity', g.style.barBorderOpacity < 1 ? g.style.barBorderOpacity : undefined], ['stroke-linejoin', 'round']], { hit })]
            : []),
          ...g.dist.lines.map((l) => el('path', [['d', l.d], ['stroke', l.color], ['stroke-width', l.strokeWidth], ['stroke-opacity', l.opacity < 1 ? l.opacity : undefined], ['stroke-dasharray', l.dash], ['stroke-linecap', 'butt']], { hit })),
        ],
      }),
    ];
  };

  /** The shapes of one layer; each has an id made from its layer (and the observation it draws), the same whatever the style. */
  const elementsOf = (layer: LayerSpec): SceneElement[] => {
    const g = layer.binding ? groupOf.get(layer.binding.seriesId) : undefined;
    const named = (e: SceneElement, ...part: Array<string | number>): SceneElement => ({ ...e, id: svgId(layer.id, ...part) });
    switch (layer.kind) {
      case 'bars':
        return g?.bar ? [named(barMarkElement(g.bar, chart.id))] : [];
      case 'distribution':
        return g ? distOf(g).map((e) => named(e)) : [];
      case 'pairLines':
        return model.pairLines.map((l) => named(el('path', [['d', l.d], ['fill', 'none'], ['stroke', l.color], ['stroke-width', l.strokeWidth], ['stroke-opacity', l.opacity < 1 ? l.opacity : undefined], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']]), 'pair', l.obsId ?? l.id));
      case 'line':
        return g?.connector ? [named(el('path', [['d', g.connector.d], ['fill', 'none'], ['stroke', g.connector.color], ['stroke-width', g.connector.strokeWidth], ['stroke-opacity', g.connector.opacity < 1 ? g.connector.opacity : undefined], ['stroke-linecap', 'round']], { hit: { kind: 'line', groupId: g.groupId, objectId: g.connector.id } }))] : [];
      case 'errorBars':
        return g?.errorBar
          ? [
              named(el('g', [], {
                hit: { kind: 'error', groupId: g.groupId, objectId: g.errorBar.id },
                children: [
                  el('path', [['d', g.errorBar.d], ['fill', 'none'], ['stroke', g.errorBar.color], ['stroke-width', g.errorBar.strokeWidth], ['stroke-opacity', g.errorBar.opacity < 1 ? g.errorBar.opacity : undefined], ['stroke-linecap', 'butt']]),
                  // In the editor a thin error bar also has a transparent twin to be hit by.
                  el('path', [['d', g.errorBar.d], ['fill', 'none'], ['stroke', 'transparent'], ['stroke-width', 16]], { editorOnly: true }),
                ],
              })),
            ]
          : [];
      case 'meanLine':
        return g?.meanLine ? [named(el('path', [['d', g.meanLine.d], ['fill', 'none'], ['stroke', g.meanLine.color], ['stroke-width', g.meanLine.strokeWidth], ['stroke-opacity', g.meanLine.opacity < 1 ? g.meanLine.opacity : undefined], ['stroke-linecap', 'butt']], { hit: { kind: 'meanLine', groupId: g.groupId, objectId: g.meanLine.id } }))] : [];
      case 'points': {
        if (!g) return [];
        // The shapes of one list of dots are made once: while the dots are the same (see stableList) they are the same objects, which React skips.
        const key = `${layer.id}|${orient.horizontal}|${JSON.stringify(orient.real)}|${JSON.stringify(orient.virtual)}|${dense}`;
        const dot = (p: PointGeom, d: string) => el('path', [['d', d], ['fill', p.color], ['fill-opacity', p.fillOpacity < 1 ? p.fillOpacity : undefined], ['stroke', p.borderColor], ['stroke-width', p.borderWidth], ['stroke-opacity', p.borderOpacity < 1 ? p.borderOpacity : undefined]], { hit: { kind: 'point', groupId: g.groupId, objectId: p.id } });
        const shapeOf = (p: PointGeom): string => {
          const at = orient.toScreen(p.cx, p.cy);
          return symbolPath(p.shape, at.x, at.y, p.size, p.borderWidth);
        };
        return cachedFor(g.points, key, () => {
          if (!dense) return g.points.map((p) => named(dot(p, shapeOf(p)), p.id));
          // Dots that follow each other with the same opaque look are shapes of a few, one for each square of the page (a shape
          // as large as the plot would be painted again whole whenever any part of it is, which takes seconds); the order of drawing
          // between looks stays. A dot with transparency stays a shape of its own, because transparent dots add up where they overlap
          // and one shape would not. Picking a dot is by position (nearestDot): a shape has the data set but no observation.
          const out: SceneElement[] = [];
          let run: { first: PointGeom; cells: Map<number, string> } | null = null;
          const flush = () => {
            if (run) {
              let n = 0;
              for (const d of run.cells.values()) out.push(named({ ...dot(run.first, d), hit: { kind: 'point', groupId: g.groupId } }, 'run', run.first.id, n++));
            }
            run = null;
          };
          const cellOf = (p: PointGeom): number => {
            const at = orient.toScreen(p.cx, p.cy);
            return Math.floor(at.x / DENSE_CELL_PT) * 100_003 + Math.floor(at.y / DENSE_CELL_PT);
          };
          const add = (r: NonNullable<typeof run>, p: PointGeom) => {
            const c = cellOf(p);
            r.cells.set(c, (r.cells.get(c) ?? '') + shapeOf(p));
          };
          for (const p of g.points) {
            if (p.fillOpacity < 1 || p.borderOpacity < 1) {
              flush();
              out.push(named(dot(p, shapeOf(p)), p.id));
            } else if (run && sameLook(run.first, p)) {
              add(run, p);
            } else {
              flush();
              run = { first: p, cells: new Map() };
              add(run, p);
            }
          }
          flush();
          return out;
        });
      }
      default:
        return [];
    }
  };

  // The layers in drawing order; the ones that follow each other in the same pass are one run.
  const out = drawLayerPasses(model.layers, PASS, hidden, orient, elementsOf);
  return [el('g', [['clip-path', 'url(#plot-clip)']], { children: out })];
}

/**
 * The labels of the bars of a column chart as scene elements: for every data set whose labels layer is not hidden, the label
 * beyond the end of its bar, then (after all of those) the one inside it. They are drawn above the clipped marks, outside the plot clip.
 */
function compileColumnLabels(chart: Chart, model: ColumnModel): SceneElement[] {
  const hidden = new Set(chart.hiddenLayerIds);
  const groupOf = new Map(model.groups.map((g) => [g.groupId, g]));
  const shown = model.layers.flatMap((l) => {
    const g = l.kind === 'labels' && l.binding && !hidden.has(l.id) ? groupOf.get(l.binding.seriesId) : undefined;
    return g ? [{ layer: l, g }] : [];
  });
  return [
    ...(chart.barLabels.show === 'none' ? [] : shown.flatMap(({ layer, g }) => (g.barLabel ? [barLabelElement(g.barLabel, chart.barLabels, chart.textColor, model.orient, svgId(layer.id, 'out'))] : []))),
    ...shown.flatMap(({ layer, g }) => (g.insideLabel ? [insideBarLabelElement(g.insideLabel, chart.barLabels.sizePt, model.orient, svgId(layer.id, 'in'))] : [])),
  ];
}

/**
 * The labels of single points of a column chart (text, leader line and the hit target of the editor) as scene elements, outside
 * the plot clip: the leaders first, then the labels. Colour, weight and slant are those the model worked out for each label.
 */
export function compileColumnPointLabels(chart: Chart, model: ColumnModel): SceneElement[] {
  const items = model.labels.items;
  if (items.length === 0) return [];
  // The data set that owns each labelled point.
  const owner = new Map<string, GroupGeom>();
  for (const g of model.groups) for (const p of g.points) owner.set(p.id, g);
  return [
    el('g', [], {
      children: [
        ...items.flatMap((it) => (it.leader ? [el('path', [['d', `M${n2(it.leader.x1)},${n2(it.leader.y1)}L${n2(it.leader.x2)},${n2(it.leader.y2)}`], ['fill', 'none'], ['stroke', it.color ?? chart.textColor], ['stroke-width', 1]], { id: svgId('leader', it.id) })] : [])),
        ...items.map((it) =>
          el('g', [], {
            hit: { kind: 'label', groupId: owner.get(it.id)?.groupId, objectId: it.id },
            id: svgId('point-label', it.id),
            children: [
              el('rect', [['x', n2(it.box.x0)], ['y', n2(it.box.y0)], ['width', n2(it.box.x1 - it.box.x0)], ['height', n2(it.box.y1 - it.box.y0)], ['fill', 'transparent']], { editorOnly: true }),
              el('text', [['x', n2(it.x)], ['y', n2(it.y)], ['font-size', it.fontSizePt], ['fill', it.color ?? chart.textColor], ['font-weight', it.bold ? 'bold' : undefined], ['font-style', it.italic ? 'italic' : undefined]], { text: it.shown }),
            ],
          }),
        ),
      ],
    }),
  ];
}

/** The editor's own marks of a column chart: the ring round the selected point, the frame of its label and the band of the selected data set. Never in an export. */
export function compileColumnSelection(model: ColumnModel, selectedGroups: readonly string[], selectedPoints: readonly string[]): SceneElement[] {
  // The points and the slots are in the vertical (virtual) drawing: a horizontal chart turns them as compileColumnMarks does.
  const { orient } = model;
  const plot = orient.virtual;
  const dashed = [['fill', 'none'], ['stroke', SELECT_COLOR], ['stroke-width', 2], ['stroke-dasharray', '6 4'], ['pointer-events', 'none']] as const;
  const bands = model.groups.filter((g) => selectedGroups.includes(g.groupId)).map((g) => el('rect', [['data-editor-only', 'true'], ['x', n2(g.slotX)], ['y', n2(plot.y)], ['width', n2(g.slotWidth)], ['height', n2(plot.height)], ['fill', SELECT_COLOR], ['fill-opacity', 0.07], ['stroke', SELECT_COLOR], ['stroke-width', 2], ['stroke-dasharray', '8 6'], ['pointer-events', 'none']], { editorOnly: true }));
  return [
    ...(selectedPoints.length === 0
      ? []
      : [
          ...model.groups
            .flatMap((g) => g.points.filter((p) => selectedPoints.includes(p.id)))
            .map((p) => ({ p, at: orient.toScreen(p.cx, p.cy) }))
            .map(({ p, at }) => el('circle', [['data-editor-only', 'true'], ['cx', n2(at.x)], ['cy', n2(at.y)], ['r', n2(p.size / 2 + 6)], ['fill', 'none'], ['stroke', SELECT_COLOR], ['stroke-width', 2.4], ['pointer-events', 'none']], { editorOnly: true })),
          ...model.labels.items.filter((it) => selectedPoints.includes(it.id)).map((it) => el('rect', [['data-editor-only', 'true'], ['x', n2(it.box.x0 - 4)], ['y', n2(it.box.y0 - 4)], ['width', n2(it.box.x1 - it.box.x0 + 8)], ['height', n2(it.box.y1 - it.box.y0 + 8)], ...dashed], { editorOnly: true })),
        ]),
    ...(bands.length > 0 && orient.matrix ? [el('g', [['data-editor-only', 'true'], ['transform', orient.matrix]], { children: bands, editorOnly: true })] : bands),
  ];
}

/** The chrome of a chart of columns (bar, scatter, mean, box, violin, floating, paired). */
export function compileColumnScene(chart: Chart, model: ColumnModel): ChromeScene {
  const y2a = chart.y2Axis;
  // model.y2 is null while no data set is bound to the right axis; a hidden right axis draws nothing.
  const y2 = model.y2 && model.y2Scale && y2a.visible ? { scale: model.y2, map: model.y2Scale } : null;
  return compileCategoryChrome(chart, {
    widthPt: model.widthPt,
    heightPt: model.heightPt,
    layout: model.layout,
    orient: model.orient,
    y: model.y,
    yScale: model.yScale,
    y2,
    categories: model.groups.map((g) => ({ key: g.groupId, centerX: g.centerX, label: g.label })),
    // A reference line that is hidden by its layer is not drawn.
    references: referenceLinesOf(chart, { family: 'column', model }).placed.filter((l) => !chart.hiddenLayerIds.includes(`${l.line.id}:referenceLine`)),
    keysOf: (it, w) => {
      const g = model.groups[model.legendGroups[it.index]];
      // A bar is a filled key; the others are the line and the symbol, together in a group.
      return { groupId: g.groupId, keys: g.style.showBars ? [keyMarkElement(g.style, it.x, it.y, chart.id, g.groupId, w)] : [el('g', [], { children: lineAndSymbolKeys(legendKeyStyle(chart, g.groupId, g.style), it.x, it.y, w) })] };
    },
  });
}

/**
 * What a chart over columns is drawn from, in order: the chrome behind the data, the marks (clipped to the plotting region),
 * the labels of the bars, the chrome in front, the labels of single points (outside the clip), then the annotations. The
 * editor adds the selection marks. A `preview` (the screen, never an export) may simplify the dots of a graph of very many (see denseDots.ts).
 */
export function columnDrawing(chart: Chart, model: ColumnModel, preview = false): ChartDrawing {
  const scene = model.scene ?? compileColumnScene(chart, model);
  return {
    widthPt: model.widthPt,
    heightPt: model.heightPt,
    sections: [
      { nodes: scene.defs },
      { nodes: scene.back },
      { nodes: preview ? compileColumnMarks(chart, model, true) : scene.marks ?? compileColumnMarks(chart, model) },
      { nodes: compileColumnLabels(chart, model) },
      { nodes: scene.front },
      { nodes: model.brackets ? bracketElements(chart, model.brackets, new Map(model.groups.map((g) => [g.groupId, g.centerX])), model.orient) : [] },
      { nodes: compileColumnPointLabels(chart, model) },
      { annotations: visibleAnnotations(chart.annotations, chart.hiddenLayerIds), drawings: chart.drawings, place: annotationPlacer({ family: 'column', model }, model.widthPt, model.heightPt).place },
    ],
    selection: (s) => compileColumnSelection(model, s.groupIds, s.pointIds),
  };
}
