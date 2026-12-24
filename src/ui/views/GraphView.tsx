import { draggedPoints, type ShapeDrag, drawingPatchForPoints, drawnPoints, nudgeDrawings, type DrawingDrag } from '../../chart/shared/scene/drawings';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { buildAnyModelCached, ChartCanvas, fitsPendingOf, previewDotCount } from '../../chart/anyModel';
import { fitScale, useAvailableSize } from '../components/hooks';
import { useFitRun } from '../inference/useFitRun';
import { StatisticsDialog } from '../inference/compare/StatisticsDialog';
import { useComparisonsRun } from '../inference/compare/useComparisonsRun';
import { CHROME_STOPS, type ChromeStop, describeFocus, extendAnnotations, extendGroups, extendPoints, nextFocus, selectableMarks } from '../../chart/selectionOrder';
import { toggleGroupSelection, selectedAnnotationIds, selectedPoints, selectionOfAnnotations, toggleAnnotationSelection, togglePointSelection } from '../../model/selection';
import { copyObjects as copyToClipboard, objectsCount, objectsFromText, pasteStep } from '../components/objectClipboard';
import { usePasteCatcher } from '../components/pasteCatcher';
import { dragLabelPatch } from '../inspector/common/pointOverrideUi';
import { densePreviewNote, isDense, nearestDot } from '../../chart/shared/scene/denseDots';
import { hitFromTarget, type HitTarget, pointerToChartPt } from '../../chart/shared/scene/hitTest';
import { groupedTooltipLines, heatTooltipLines, histTooltipLines, pieTooltipLines, tooltipLines, xyTooltipLines } from '../../chart/tooltip';
import type { PreparedChart } from '../../model/table/preparedChart';
import { useCommands, useGraphViewport, useNavigation, useSelection } from '../../state/AppContext';
import { addAnnotation, addDrawing, composeCommands, patchAnnotation, patchDrawings, patchPointStyle, removeAnnotation, removeDrawings, resetAllDataSets } from '../../state/commands';
import { createDrawing, DRAWING_WIDTH, pointsOfDrag, presetById } from '../../model/graph/drawingPresets';
import { GraphicsMenu } from '../components/GraphicsMenu';
import { UndoRedo } from '../components/UndoRedo';
import type { Drawing } from '../../model/types';
import { chartTextLook, createAnnotation } from '../../model/defaults';
import { focusWhenShown, inspectorTargetFor } from '../inspector/common/nav';
import { annotationPlacer, drawnFractions, nudgePatches, patchForMove } from '../../chart/shared/scene/annotationPlace';
import { PointerIcon, ResetIcon, TextToolIcon } from '../components/icons';
import type { Box } from '../../chart/shared/parts/labels';

/** Space kept around the chart inside the canvas, in px. */

export function GraphView({ prepared }: { prepared: PreparedChart }) {
  const { chart, table, fit: curve } = prepared;
  const { selection, setSelection } = useSelection();
  const { run, setStatus } = useCommands();
  const { zoom, setZoom, fitRequest } = useGraphViewport();
  const { navigateInspector } = useNavigation();
  // The line of a regression chosen for this graph is asked of R (and kept with the analysis) when its result is missing or out of date: the graph is drawn without it, and says so, until R answers.
  useFitRun(chart.fit.analysisId, chart.dataTableId);
  const statistics = useComparisonsRun(chart);
  const [statsOpen, setStatsOpen] = useState(false);
  const any = useMemo(() => buildAnyModelCached(chart, table, curve), [chart, table, curve]);
  const fitsPending = fitsPendingOf(any);
  const model = any.model;
  const svgRef = useRef<SVGSVGElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; lines: string[] } | null>(null);
  const [drag, setDrag] = useState<{ id: string; xFrac: number; yFrac: number; dx: number; dy: number; moved: boolean } | null>(null);
  // A point label being dragged: where the pointer started and the labels it moves, each with its point and its box when the drag began.
  const labelDrag = useRef<{ start: { x: number; y: number }; items: Array<{ id: string; cx: number; cy: number; box: Box }>; moved: boolean } | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  // The part of the chart besides its data sets that the keyboard is on (title, legend, an axis), and its outline in the surface.
  const [stop, setStop] = useState<ChromeStop | null>(null);
  const [stopBox, setStopBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  // The tool of the pointer: Select picks what is clicked (and drags what can be dragged); Text places a new text where the chart is clicked.
  // Text places a new text where the chart is clicked; `draw:<preset>` draws a shape or line where the chart is dragged.
  const [tool, setTool] = useState<string>('select');
  const drawPreset = tool.startsWith('draw:') ? presetById(tool.slice(5)) : undefined;
  // A drawing object being drawn (where the drag began and where it is now, pt), or objects being moved or resized by a handle.
  const [draft, setDraft] = useState<{ a: { x: number; y: number }; b: { x: number; y: number } } | null>(null);
  const [shapeDrag, setShapeDrag] = useState<ShapeDrag | null>(null);
  const drawings = chart.drawings ?? [];
  const owner = { chartId: chart.id };

  // Zoom 100% means the whole chart fits the window; the slider zooms relative to that.
  const { ref: scrollerRef, avail } = useAvailableSize();
  // A chart opens at "fit", and goes back to it when its dimensions change (a typed size, a preset, an aspect lock, undo).
  useEffect(() => setZoom(1), [chart.id, chart.widthPx, chart.heightPx, setZoom]);
  // The fit scale (screen px per chart px) is taken when a chart opens, when its dimensions change, when the window is
  // resized and when Fit is pressed, so the page always fills the window. Only the screen scale changes: the elements keep
  // their sizes in pt on the page.
  const sizeRef = useRef({ w: chart.widthPx, h: chart.heightPx });
  sizeRef.current = { w: chart.widthPx, h: chart.heightPx };
  const [fit, setFit] = useState(1);
  useEffect(() => {
    if (avail.w <= 0 || avail.h <= 0) return;
    const { w, h } = sizeRef.current;
    setFit(fitScale(avail, w, h));
  }, [chart.id, chart.widthPx, chart.heightPx, avail.w, avail.h, fitRequest]);
  const cssW = chart.widthPx * fit * zoom;
  const cssH = chart.heightPx * fit * zoom;

  // In a simplified preview (a graph of very many dots) the dots of one look are one shape: it names the data set, and the dot is the one under the pointer.
  const hitAt = (e: PointerEvent): HitTarget => {
    const hit = hitFromTarget(e.target, svgRef.current);
    if (hit.kind !== 'point' || !hit.groupId || hit.objectId || any.family !== 'column' || !svgRef.current) return hit;
    const pt = pointerToChartPt(svgRef.current, e.clientX, e.clientY, model.widthPt, model.heightPt);
    const dot = nearestDot(any.model.groups.find((g) => g.groupId === hit.groupId)?.points ?? [], (p) => any.model.orient.toScreen(p.cx, p.cy), pt.x, pt.y);
    return dot ? { ...hit, objectId: dot.id } : hit;
  };
  const dots = previewDotCount(any, chart);

  /** The Text tool: a new text whose top-left corner is where the chart was clicked, selected, with its settings open and its text box ready to type in. */
  const placeText = (e: PointerEvent) => {
    if (!svgRef.current) return;
    const pt = pointerToChartPt(svgRef.current, e.clientX, e.clientY, model.widthPt, model.heightPt);
    const a = createAnnotation(chartTextLook(chart), pt.x / model.widthPt, pt.y / model.heightPt);
    run('Add text', addAnnotation(chart.id, a));
    setSelection({ kind: 'annotation', annotationId: a.id });
    focusWhenShown(`annotation-text:${a.id}`);
    navigateInspector({ page: 'notes' });
    setTool('select');
    setTip(null);
  };

  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0) return;
    if (tool === 'text') {
      e.preventDefault();
      placeText(e);
      return;
    }
    if (drawPreset && svgRef.current) {
      // Drawing a new object: from where the pointer is pressed to where it is let go.
      e.preventDefault();
      const pt = pointerToChartPt(svgRef.current, e.clientX, e.clientY, model.widthPt, model.heightPt);
      setDraft({ a: pt, b: pt });
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setTip(null);
      return;
    }
    const hit = hitAt(e);
    setStop(null);
    // The inspector goes to the settings of whatever was clicked.
    const target = inspectorTargetFor(hit);
    if (target) navigateInspector(target);
    const modified = e.ctrlKey || e.metaKey || e.shiftKey;
    const pickable = hit.groupId && hit.objectId && (hit.kind === 'point' || hit.kind === 'label') && !hit.objectId.endsWith(':mean');
    if ((hit.kind === 'drawing' || hit.kind === 'handle') && hit.objectId && svgRef.current) {
      const d = drawings.find((x) => x.id === hit.objectId);
      if (!d) return;
      const picked = selection.kind === 'drawings' ? selection.drawingIds : [];
      // Ctrl, Cmd or Shift on an object adds it to the selection, or takes it out: they are then edited and moved together.
      if (modified && hit.kind === 'drawing') {
        const next = picked.includes(d.id) ? picked.filter((id) => id !== d.id) : [...picked, d.id];
        setSelection(next.length > 0 ? { kind: 'drawings', drawingIds: next } : { kind: 'chart' });
        return;
      }
      // A handle moves one point of its object; pressing on one of several selected objects keeps them all and moves them together.
      const ids = hit.kind === 'handle' || !picked.includes(d.id) ? [d.id] : picked;
      if (!picked.includes(d.id)) setSelection({ kind: 'drawings', drawingIds: [d.id] });
      const placer = annotationPlacer(any, model.widthPt, model.heightPt);
      const items = drawings.filter((x) => ids.includes(x.id)).map((x) => {
        const [from, to] = drawnPoints(x, model.widthPt, model.heightPt, placer);
        return { drawing: x, from, to };
      });
      setShapeDrag({ mode: hit.kind === 'handle' ? (hit.handle ?? 'to') : 'move', start: pointerToChartPt(svgRef.current, e.clientX, e.clientY, model.widthPt, model.heightPt), delta: { x: 0, y: 0 }, items });
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setTip(null);
    } else if (hit.kind === 'annotation' && hit.annotationId && svgRef.current) {
      const a = chart.annotations.find((x) => x.id === hit.annotationId);
      if (!a) return;
      // Ctrl, Cmd or Shift on an annotation adds it to the selection, or takes it out: they are then edited together.
      if (modified) {
        setSelection(toggleAnnotationSelection(selection, a.id, chart.annotations.map((x) => x.id)));
        return;
      }
      // Pressing on one of several selected annotations keeps them selected (the arrow keys move them together).
      if (selection.kind === 'annotations' && selection.annotationIds.includes(a.id)) return;
      const pt = pointerToChartPt(svgRef.current, e.clientX, e.clientY, model.widthPt, model.heightPt);
      setSelection({ kind: 'annotation', annotationId: a.id });
      // A text anchored to data starts from where it is drawn, which the axes decide; the others from their fractions.
      const from = drawnFractions(a, annotationPlacer(any, model.widthPt, model.heightPt)) ?? { xFrac: a.xFrac, yFrac: a.yFrac };
      setDrag({ id: a.id, xFrac: from.xFrac, yFrac: from.yFrac, dx: pt.x - from.xFrac * model.widthPt, dy: pt.y - from.yFrac * model.heightPt, moved: false });
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      setTip(null);
    } else if (modified && pickable && (selection.kind === 'point' || selection.kind === 'points')) {
      // With points selected, Ctrl, Cmd or Shift on a point adds it to them, or takes it out.
      setSelection(togglePointSelection(selection, { groupId: hit.groupId as string, pointId: hit.objectId as string }));
    } else if (modified && hit.groupId && hit.kind !== 'background') {
      // Ctrl, Cmd or Shift on a data set adds it to the selection, or takes it out: the data sets are then edited together.
      setSelection(toggleGroupSelection(selection, hit.groupId, marks.map((m) => m.groupId)));
    } else if (pickable) {
      // Mean markers have no row of their own; they select the data set. Pressing on a label of several selected points keeps them.
      const pointId = hit.objectId as string;
      const several = selection.kind === 'points' && selection.points.some((p) => p.pointId === pointId);
      if (!several) setSelection({ kind: 'point', groupId: hit.groupId as string, pointId });
      // A label can be dragged: it is stored with its offset from the point (the labels of all selected points move together).
      if (hit.kind === 'label' && any.family === 'column' && svgRef.current) {
        const ids = several ? selectedPoints(selection).map((p) => p.pointId) : [pointId];
        const points = any.model.groups.flatMap((g) => g.points);
        const items = ids.flatMap((id) => {
          const item = any.model.labels.items.find((it) => it.id === id);
          const at = points.find((p) => p.id === id);
          return item && at ? [{ id, cx: at.cx, cy: at.cy, box: item.box }] : [];
        });
        if (items.length > 0) {
          labelDrag.current = { start: pointerToChartPt(svgRef.current, e.clientX, e.clientY, model.widthPt, model.heightPt), items, moved: false };
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          setTip(null);
        }
      }
    } else if (hit.kind === 'referenceLine' && hit.objectId) {
      // The settings of the line open on the Axes page (navigateInspector above), with the line picked there.
      setSelection({ kind: 'referenceLine', lineId: hit.objectId });
    } else if (hit.groupId && hit.kind !== 'background') {
      setSelection({ kind: 'group', groupId: hit.groupId });
    } else {
      setSelection({ kind: 'chart' });
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    const svg = svgRef.current;
    if (!svg) return;
    if (draft) {
      setDraft({ ...draft, b: pointerToChartPt(svg, e.clientX, e.clientY, model.widthPt, model.heightPt) });
      return;
    }
    if (shapeDrag) {
      const pt = pointerToChartPt(svg, e.clientX, e.clientY, model.widthPt, model.heightPt);
      setShapeDrag({ ...shapeDrag, delta: { x: pt.x - shapeDrag.start.x, y: pt.y - shapeDrag.start.y } });
      return;
    }
    const labels = labelDrag.current;
    if (labels) {
      const pt = pointerToChartPt(svg, e.clientX, e.clientY, model.widthPt, model.heightPt);
      const [dx, dy] = [pt.x - labels.start.x, pt.y - labels.start.y];
      // A click that moves a little is still a click.
      if (!labels.moved && Math.hypot(dx, dy) < 3) return;
      labels.moved = true;
      run('Move label', composeCommands(...labels.items.map((it) => patchPointStyle(chart.id, it.id, dragLabelPatch(it, it.box, dx, dy)))), `label-drag:${labels.items.map((it) => it.id).join()}`);
      return;
    }
    if (drag) {
      const pt = pointerToChartPt(svg, e.clientX, e.clientY, model.widthPt, model.heightPt);
      const clamp = (v: number) => Math.min(0.98, Math.max(0, v));
      setDrag({ ...drag, xFrac: clamp((pt.x - drag.dx) / model.widthPt), yFrac: clamp((pt.y - drag.dy) / model.heightPt), moved: true });
      return;
    }
    const hit = hitAt(e);
    const lines = any.family === 'column' ? tooltipLines(any.model, table, hit) : any.family === 'grouped' ? groupedTooltipLines(any.model, hit) : any.family === 'pie' ? pieTooltipLines(any.model, hit) : any.family === 'histogram' ? histTooltipLines(any.model, hit) : any.family === 'heatmap' ? heatTooltipLines(any.model, hit) : xyTooltipLines(any.model, table, hit);
    const box = wrapRef.current?.getBoundingClientRect();
    if (lines && box) {
      // The tooltip is kept inside the chart area: it flips to the other side of the pointer near the right or bottom edge.
      const [tw, th] = [Math.max(...lines.map((l) => l.length)) * 7 + 20, lines.length * 18 + 12];
      const x = e.clientX - box.left;
      const y = e.clientY - box.top;
      setTip({ x: x + 14 + tw > box.width ? Math.max(0, x - 14 - tw) : x + 14, y: y + 14 + th > box.height ? Math.max(0, y - 14 - th) : y + 14, lines });
    }
    else setTip(null);
  };

  // The keyboard selects what a click does: Left and Right between the data sets, Down and Up into and along the points, Escape back
  // to the whole chart, Enter to its settings. After the title, legend and axes come the annotations; on a selected annotation the arrows
  // move it (1% of the chart, Shift 5%, Alt 0.1%), Page Down and Page Up go to the next and previous one, and Shift with them adds it.
  // Shift with Down or Up adds the next point, as Shift with Left or Right adds the next data set.
  const marks = useMemo(() => selectableMarks(any), [any]);
  const noteIds = chart.annotations.map((a) => a.id);
  const pickedNotes = selectedAnnotationIds(selection);
  const selectedNotes = chart.annotations.filter((a) => pickedNotes.includes(a.id));
  const selectedShapes = selection.kind === 'drawings' ? drawings.filter((d) => selection.drawingIds.includes(d.id)) : [];
  const announcement = describeFocus(marks, { selection, stop }, undefined, chart.annotations);
  // Ctrl+C and Ctrl+X put the selected texts or shapes on the clipboard (Ctrl+X then removes them); Ctrl+V pastes texts and shapes
  // copied from a graph or a page, moved a little so that they do not hide the originals, or a plain text as a new text.
  const copyObjects = (cut: boolean): boolean => {
    if (selectedShapes.length === 0 && selectedNotes.length === 0) return false;
    // A text or shape anchored to data is copied with the place it is drawn at now, which a page (no axes) uses.
    const place = annotationPlacer(any, model.widthPt, model.heightPt);
    const annotations = selectedNotes.map((a) => ({ ...a, ...(drawnFractions(a, place) ?? {}) }));
    const shapes = selectedShapes.map((d) => {
      const [a, b] = drawnPoints(d, model.widthPt, model.heightPt, place);
      return { ...d, from: { ...d.from, xFrac: a.x / model.widthPt, yFrac: a.y / model.heightPt }, to: { ...d.to, xFrac: b.x / model.widthPt, yFrac: b.y / model.heightPt } };
    });
    const copied = { annotations, drawings: shapes };
    copyToClipboard(copied, cut, setStatus, () => {
      if (selectedShapes.length > 0) run(selectedShapes.length === 1 ? 'Cut shape' : 'Cut shapes', removeDrawings(owner, selectedShapes.map((d) => d.id)));
      else run(selectedNotes.length === 1 ? 'Cut annotation' : 'Cut annotations', composeCommands(...selectedNotes.map((a) => removeAnnotation(chart.id, a.id))));
      setSelection({ kind: 'chart' });
    });
    return true;
  };
  const pasteObjects = (text: string) => {
    const got = objectsFromText(text, false);
    if (!got) {
      if (text.trim() === '') return setStatus('The clipboard holds nothing to paste here.');
      const added = { ...createAnnotation(chartTextLook(chart), 0.4, 0.4), text: text.trim() };
      run('Paste text', addAnnotation(chart.id, added));
      setSelection({ kind: 'annotation', annotationId: added.id });
      return setStatus('Pasted the text as a new text.');
    }
    const step = pasteStep(text);
    const place = annotationPlacer(any, model.widthPt, model.heightPt);
    const annotations = got.annotations.map((a) => ({ ...a, ...nudgePatches([a], place, step, step)[0].patch }));
    const shapes = got.drawings.map((d) => ({ ...d, ...nudgeDrawings([d], step, step, model.widthPt, model.heightPt, place)[0].patch }));
    const pasted = { annotations, drawings: shapes };
    run(`Paste ${objectsCount(pasted)}`, composeCommands(...annotations.map((a) => addAnnotation(chart.id, a)), ...shapes.map((d) => addDrawing(owner, d))));
    // A selection holds texts or shapes, not both: the shapes are selected when there are any.
    setSelection(shapes.length > 0 ? { kind: 'drawings', drawingIds: shapes.map((d) => d.id) } : selectionOfAnnotations(annotations.map((a) => a.id)));
    setStatus(`Pasted ${objectsCount(pasted)}.`);
  };
  const paste = usePasteCatcher(pasteObjects);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.target === e.currentTarget) {
      if ((e.code === 'KeyC' || e.code === 'KeyX') && copyObjects(e.code === 'KeyX')) {
        e.preventDefault();
        return;
      }
      // No preventDefault: the browser's paste goes to the hidden textarea.
      if (e.code === 'KeyV') return paste.arm();
    }
    // Shortcuts (Ctrl+Z, Ctrl+S ...) belong to the app; so does everything while a dialog or another field has the keys.
    if (e.ctrlKey || e.metaKey || e.target !== e.currentTarget) return;
    // The arrow keys move the selected shapes or texts (Shift 5%, Alt 0.1%); other Alt keys belong to the browser.
    const nudging = e.key.startsWith('Arrow') && (selectedShapes.length > 0 || selectedNotes.length > 0);
    if (e.altKey && !nudging) return;
    // V and T choose the tool, as in drawing programs; Escape leaves the Text tool.
    if (e.key === 'Escape' && tool !== 'select') {
      e.preventDefault();
      setTool('select');
      setDraft(null);
      return;
    }
    // Delete takes the selected drawing objects or texts off the chart (undo brings them back).
    if ((e.key === 'Delete' || e.key === 'Backspace') && (selectedShapes.length > 0 || selectedNotes.length > 0)) {
      e.preventDefault();
      if (selectedShapes.length > 0) run(selectedShapes.length === 1 ? 'Delete shape' : 'Delete shapes', removeDrawings(owner, selectedShapes.map((d) => d.id)));
      else run(selectedNotes.length === 1 ? 'Delete annotation' : 'Delete annotations', composeCommands(...selectedNotes.map((a) => removeAnnotation(chart.id, a.id))));
      setSelection({ kind: 'chart' });
      return;
    }
    if (nudging) {
      e.preventDefault();
      const step = e.shiftKey ? 0.05 : e.altKey ? 0.001 : 0.01;
      const dx = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0;
      const dy = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0;
      const place = annotationPlacer(any, model.widthPt, model.heightPt);
      if (selectedShapes.length > 0) {
        const moves = nudgeDrawings(selectedShapes, dx, dy, model.widthPt, model.heightPt, place);
        run('Move shape', composeCommands(...moves.map((m) => patchDrawings(owner, [m.id], m.patch))), `drw:${moves.map((m) => m.id).join()}:nudge`);
      } else {
        const moves = nudgePatches(selectedNotes, place, dx, dy);
        run('Move annotation', composeCommands(...moves.map((m) => patchAnnotation(chart.id, m.id, m.patch))), `ann:${moves.map((m) => m.id).join()}:nudge`);
      }
      return;
    }
    if ((e.key === 'v' || e.key === 'V' || e.key === 't' || e.key === 'T') && !e.shiftKey) {
      e.preventDefault();
      setTool(e.key.toLowerCase() === 't' ? 'text' : 'select');
      return;
    }
    if (e.key === 'Enter') {
      const target = inspectorTargetFor({ kind: stop === 'legend' ? 'legend' : stop === 'chart-title' ? 'title' : stop ? 'axis' : selection.kind === 'annotation' || selection.kind === 'annotations' ? 'annotation' : selection.kind === 'chart' ? 'background' : 'bar' });
      if (target) {
        e.preventDefault();
        navigateInspector(target);
      }
      return;
    }
    // Shift with Left or Right grows the selection by the data set next to it; with Down or Up by the point next to the selected ones;
    // with Page Down or Page Up by the annotation next to the selected ones.
    if (e.shiftKey && !stop) {
      const paging = (e.key === 'PageDown' || e.key === 'PageUp') && selectedNotes.length > 0;
      const along = (selection.kind === 'point' || selection.kind === 'points') && (e.key === 'ArrowDown' || e.key === 'ArrowUp');
      const grown = paging ? extendAnnotations(noteIds, selection, e.key) : along ? extendPoints(marks, selection, e.key) : extendGroups(marks, selection, e.key);
      const taken = e.key === 'ArrowLeft' || e.key === 'ArrowRight' || paging || along;
      if (taken) e.preventDefault();
      if (grown) setSelection(grown);
      if (taken) return;
    }
    // The title, legend and axes are stops after the last data set; only those the chart draws are visited.
    const stops = CHROME_STOPS.filter((id) => svgRef.current?.querySelector(`[id="${id}"]`));
    const next = nextFocus(marks, stops, { selection, stop }, e.key, noteIds);
    if (next) {
      e.preventDefault();
      setStop(next.stop);
      setSelection(next.selection);
    }
  };

  // A click, or any other new selection, ends a stop; a stop is outlined on the chart so that it can be seen.
  useEffect(() => {
    if (selection.kind !== 'chart') setStop(null);
  }, [selection]);
  useLayoutEffect(() => {
    const el = stop && svgRef.current?.querySelector(`[id="${stop}"]`);
    const box = surfaceRef.current?.getBoundingClientRect();
    if (!el || !box) {
      setStopBox(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setStopBox({ left: r.left - box.left - 4, top: r.top - box.top - 4, width: r.width + 8, height: r.height + 8 });
  }, [stop, any, chart, cssW, cssH]);

  const endDrag = (e?: PointerEvent) => {
    // Where the pointer is let go is the end of a drag, whether or not a move was reported there.
    const last = e && e.type === 'pointerup' && svgRef.current ? pointerToChartPt(svgRef.current, e.clientX, e.clientY, model.widthPt, model.heightPt) : null;
    if (draft && drawPreset) {
      const [a, b] = pointsOfDrag(drawPreset, draft.a, last ?? draft.b);
      const made = createDrawing(drawPreset, { xFrac: a.x / model.widthPt, yFrac: a.y / model.heightPt }, { xFrac: b.x / model.widthPt, yFrac: b.y / model.heightPt }, { ...chartTextLook(chart), widthPt: DRAWING_WIDTH.chart });
      run(`Add ${drawPreset.label.toLowerCase()}`, addDrawing(owner, made));
      setSelection({ kind: 'drawings', drawingIds: [made.id] });
      if (made.text !== undefined) focusWhenShown(`drawing-text:${made.id}`);
      navigateInspector({ page: 'notes' });
      setTool('select');
    }
    setDraft(null);
    const shapesMoved = shapeDrag && last ? { ...shapeDrag, delta: { x: last.x - shapeDrag.start.x, y: last.y - shapeDrag.start.y } } : shapeDrag;
    if (shapesMoved && Math.hypot(shapesMoved.delta.x, shapesMoved.delta.y) >= 1) {
      const placer = annotationPlacer(any, model.widthPt, model.heightPt);
      const moves = shapesMoved.items.map((it) => {
        const p = draggedPoints(it, shapesMoved);
        return patchDrawings(owner, [it.drawing.id], drawingPatchForPoints(it.drawing, p.from, p.to, model.widthPt, model.heightPt, placer));
      });
      run(shapesMoved.mode === 'move' ? 'Move shape' : 'Resize shape', composeCommands(...moves));
    }
    setShapeDrag(null);
    labelDrag.current = null;
    if (drag?.moved) {
      const moved = chart.annotations.find((x) => x.id === drag.id);
      // A text anchored to data keeps the values at its new place, so it stays there when the axes change.
      if (moved) run('Move annotation', patchAnnotation(chart.id, drag.id, patchForMove(moved, annotationPlacer(any, model.widthPt, model.heightPt), drag.xFrac, drag.yFrac)));
    }
    setDrag(null);
  };

  // What the chart draws live: the object being drawn, and the objects being moved or resized at their new points.
  const drawingDrafts: Array<{ drawing: Drawing; drag: DrawingDrag }> = [];
  if (draft && drawPreset) {
    const [a, b] = pointsOfDrag(drawPreset, draft.a, draft.b);
    const d = createDrawing(drawPreset, { xFrac: 0, yFrac: 0 }, { xFrac: 0, yFrac: 0 }, { ...chartTextLook(chart), widthPt: DRAWING_WIDTH.chart }, 'draft');
    drawingDrafts.push({ drawing: d, drag: { id: d.id, from: a, to: b } });
  }
  if (shapeDrag) for (const it of shapeDrag.items) drawingDrafts.push({ drawing: it.drawing, drag: { id: it.drawing.id, ...draggedPoints(it, shapeDrag) } });

  return (
    <div className="graph-view">
      <div className="toolbar">
        <UndoRedo />
        <span className="sep" aria-hidden="true" />
        <span className="switch-group tool-group" role="group" aria-label="Pointer tool">
          <button className={`switch icon-text${tool === 'select' ? ' on' : ''}`} aria-pressed={tool === 'select'} aria-label="Select" title="Select: click a part of the graph to select it and open its settings; drag a text, label or shape to move it (V)" onClick={() => setTool('select')}>
            <PointerIcon />
          </button>
          <button className={`switch icon-text${tool === 'text' ? ' on' : ''}`} aria-pressed={tool === 'text'} title="Text: click the graph where the text should go (T; Escape cancels)" onClick={() => setTool(tool === 'text' ? 'select' : 'text')}>
            <TextToolIcon />
            Text
          </button>
          <GraphicsMenu active={drawPreset?.id ?? null} onPick={(id) => setTool(`draw:${id}`)} />
        </span>
        {((any.family === 'column' && table.kind === 'column') || (any.family === 'grouped' && table.kind === 'grouped' && any.model.arrangement === 'side' && !any.model.asLines)) && (
          <button className="icon-text" onClick={() => setStatsOpen(true)} title="Statistics: brackets with P values between the data sets">
            Add statistics
          </button>
        )}
        <span className="sep" aria-hidden="true" />
        <button
          className="icon-text"
          onClick={() => {
            run('Reset settings', resetAllDataSets(chart.id));
            setStatus('Settings reset to defaults.');
          }}
          title="Reset the whole graph to a new graph's settings: data set styles, axes, grid, legend, fonts, colours, size. Kept: the title and axis titles, which data sets are shown and their order, annotations and the fitted line with its band. Reference lines are removed. Undo restores everything."
        >
          <ResetIcon />
          Reset
        </button>
        {(fitsPending > 0 || statistics.waiting) && <span className="toolbar-info export-status" role="status">Waiting for R…</span>}
        {statistics.failed && <span className="toolbar-info field-error" role="status">No statistics: {statistics.failed}</span>}
      </div>
      {statsOpen && <StatisticsDialog chart={chart} onClose={() => setStatsOpen(false)} />}
      <div className="chart-scroller" ref={scrollerRef}>
        <div className="chart-wrap" ref={wrapRef} style={{ width: cssW }}>
          <div
            className={`chart-surface${tool === 'text' ? ' placing-text' : drawPreset ? ' placing-drawing' : ''}`}
            ref={surfaceRef}
            tabIndex={0}
            role="group"
            aria-label="Chart. Arrow keys select data sets and points, Escape selects the whole chart, Enter opens its settings. After the axes, the right arrow reaches the annotations; Page Down and Page Up step along them. Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste the selected texts and shapes."
            onKeyDown={onKeyDown}
            onPointerDown={onPointerDown}
            onPaste={(e) => {
              // A paste that reaches the chart itself (some browsers send it there) is taken as the hidden textarea takes it.
              if (e.target !== e.currentTarget) return;
              e.preventDefault();
              pasteObjects(e.clipboardData.getData('text/plain'));
            }}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onPointerLeave={() => setTip(null)}
          >
            {stopBox && <div className="key-stop" style={stopBox} aria-hidden="true" />}
            <ChartCanvas ref={svgRef} chart={chart} any={any} editor={{ selection, dragging: drag, drawingDrafts }} preview cssWidth={`${cssW}px`} cssHeight={`${cssH}px`} />
          </div>
          <div className="visually-hidden" role="status" aria-live="polite">{announcement}</div>
          {paste.catcher}
          {tip && (
            <div className="tooltip" style={{ left: tip.x, top: tip.y }}>
              {tip.lines.map((l, i) => (
                <div key={i} className={i === 0 ? 'tip-title' : ''}>{l}</div>
              ))}
            </div>
          )}
          {(model.warnings.length > 0 || isDense(dots)) && (
            <ul className="warnings" aria-label="Chart warnings">
              {[...model.warnings, ...(isDense(dots) ? [densePreviewNote(dots)] : [])].map((w) => (
                <li key={w}>⚠ {w}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
