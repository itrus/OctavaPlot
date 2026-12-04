import { majorStepOf, validateAxisInterval, validateAxisMax, validateAxisMin, type AxisEditContext, type YAxisScale } from '../../../chart/shared/axes/scales';
import { capabilitiesOf } from '../../../model/graph/capabilities';
import { ExtraTicksControls } from './ExtraTicksControls';
import { AXIS_LIMITS, AXIS_SCALES, BREAK_MARKS, MAX_BREAKS, NUMBER_FORMATS, TICK_DIRECTIONS } from '../../../model/graph/axis';
import type { AxisBreak, AxisConfig, AxisScaleKind, BreakMark, Chart, NumberFormatKind, TickDirection } from '../../../model/types';
import { useCommands } from '../../../state/AppContext';
import { patchAxis, patchChart, type AxisKey } from '../../../state/commands';
import { Check, Field, NumField, OptionalNumField, Section, SelectInput, TextInput } from '../common/controls';
import { TimeField, timeLimitChecks } from '../common/TimeField';
import type { TimeColumn } from '../../../util/timeColumn';
import { SLIDERS } from '../common/sliderRanges';

/** Auto and 0 to 10: the whole range that the setting accepts (a value above the menu would show as Auto). */
const DECIMALS = ['auto', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'] as const;

/** A change to one axis of the chart, as one undo step named after the axis ("X axis tick length"). */
function useAxisEdit(chart: Chart, which: AxisKey, name: string): (label: string, patch: Parameters<typeof patchAxis>[2], key?: string) => void {
  const { run } = useCommands();
  return (label, patch, key) => run(`${name} ${label}`, patchAxis(chart.id, which, patch), key);
}

/**
 * Scale, direction, ticks and number format of one numeric axis (spec 6.1, 6.3, 6.4). `canScale` is false for charts
 * where a log scale makes no sense (stacked parts, percentages, survival curves); `canReverse` for those where the
 * drawing depends on the direction (the survival at-risk table).
 */
function AxisStyleControls({
  chart,
  which,
  scale,
  name,
  canScale,
  canReverse,
  time,
}: {
  chart: Chart;
  which: AxisKey;
  scale: YAxisScale;
  name: string;
  canScale: boolean;
  canReverse: boolean;
  /** The axis shows dates, times or durations (the X column of an XY table has this type): it is linear, and its values are typed as dates. */
  time?: TimeColumn;
}) {
  const axis = chart[which];
  const set = useAxisEdit(chart, which, name);
  const isLog = axis.scale !== 'linear';
  const minorLogOk = axis.scale === 'log10';
  return (
    <>
      {time && canScale && <div className="muted small">A date, time or duration axis is linear. Its ticks fall on calendar boundaries (on round multiples for a duration); the tick interval and minor ticks of a calendar axis are not used.</div>}
      {canScale && !time && (
        <Field label="Scale" hint="A log scale shows values by their powers; it needs values above 0">
          <SelectInput<AxisScaleKind> value={axis.scale} options={AXIS_SCALES.map((s) => ({ value: s.value, label: s.label }))} onChange={(v) => set('scale', { scale: v, majorInterval: null, min: null, max: null })} />
        </Field>
      )}
      <Field label="Scale bar" hint="Hide the axis, and a bar the length of one major interval stands in its place" note={axis.visible ? 'Hide this axis to use a scale bar.' : null}>
        <Check checked={axis.scaleBar} disabled={axis.visible || isLog} onChange={(v) => set('scale bar', { scaleBar: v })} />
      </Field>
      {/* The right axis cannot be broken: its series share the clip of the left one. */}
      {canScale && which !== 'y2Axis' && <BreakFields chart={chart} which={which} name={name} scale={scale} time={time} blocked={isLog ? 'A log axis cannot be broken.' : axis.reverse ? 'A reversed axis cannot be broken.' : null} />}
      {canReverse && (
        <Field label="Reverse" hint="Draw the axis the other way round: the largest value where the smallest was">
          <Check checked={axis.reverse} onChange={(v) => set('direction', { reverse: v })} />
        </Field>
      )}
      <Section title="Ticks" defaultOpen={false}>
      <TickFields chart={chart} which={which} name={name} />
      <Field
        label="Minor ticks"
        hint={isLog ? 'On a base 10 log axis: 2 to 9 times each power' : 'Ticks between two major ticks'}
        note={isLog && !minorLogOk ? 'Minor ticks on a log axis are available for base 10.' : null}
      >
        <SelectInput<string>
          value={String(axis.minorTicks)}
          disabled={isLog && !minorLogOk}
          options={
            isLog
              ? [
                  { value: '0', label: 'None' },
                  { value: '1', label: '2 to 9 × power' },
                ]
              : [
                  { value: '0', label: 'None' },
                  { value: '1', label: '1 between' },
                  { value: '2', label: '2 between' },
                  { value: '3', label: '3 between' },
                  { value: '4', label: '4 between' },
                ]
          }
          onChange={(v) => set('minor ticks', { minorTicks: Number(v) })}
        />
      </Field>
      <Field label="Minor gridlines" hint="Lines at the minor ticks; switch minor ticks on first">
        <Check checked={axis.showMinorGrid} disabled={axis.minorTicks === 0} onChange={(v) => set('minor gridlines', { showMinorGrid: v })} />
      </Field>
      </Section>
      <Section title="Numbers" defaultOpen={false}>
      <Field label="Number format">
        <SelectInput<NumberFormatKind> value={axis.numberFormat} options={NUMBER_FORMATS.map((f) => ({ value: f.value, label: f.label }))} onChange={(v) => set('number format', { numberFormat: v })} />
      </Field>
      <Field label="Decimals" hint="Digits after the decimal point; Auto picks them from the tick step">
        <SelectInput<(typeof DECIMALS)[number]>
          value={axis.decimals === null ? 'auto' : (String(axis.decimals) as (typeof DECIMALS)[number])}
          disabled={axis.numberFormat === 'auto'}
          options={DECIMALS.map((d) => ({ value: d, label: d === 'auto' ? 'Auto' : d }))}
          onChange={(v) => set('decimals', { decimals: v === 'auto' ? null : Number(v) })}
        />
      </Field>
      <Field label="Thousands separator">
        <Check checked={axis.thousands} onChange={(v) => set('thousands separator', { thousands: v })} />
      </Field>
      <Field label="Prefix">
        <TextInput value={axis.prefix} onChange={(v) => set('prefix', { prefix: v }, `axis:${which}:pre`)} />
      </Field>
      <Field label="Suffix">
        <TextInput value={axis.suffix} onChange={(v) => set('suffix', { suffix: v }, `axis:${which}:suf`)} />
      </Field>
      </Section>
      {scale.warnings.length > 0 && isLog && <div className="muted small">{scale.warnings[0]}</div>}
    </>
  );
}

/** The angles the labels of an axis can be turned to by hand (degrees; negative turns the text up to the right). */
const ANGLES: ReadonlyArray<{ value: string; label: string }> = [
  { value: 'auto', label: 'Automatic' },
  { value: '0', label: 'Horizontal' },
  { value: '-30', label: 'Up 30°' },
  { value: '-45', label: 'Up 45°' },
  { value: '-60', label: 'Up 60°' },
  { value: '-90', label: 'Vertical, read upward' },
  { value: '30', label: 'Down 30°' },
  { value: '45', label: 'Down 45°' },
  { value: '60', label: 'Down 60°' },
  { value: '90', label: 'Vertical, read downward' },
];

/** Direction and length of the tick marks: the part of the axis style every axis has, the category axis too. */
export function TickFields({ chart, which, name }: { chart: Chart; which: AxisKey; name: string }) {
  const axis = chart[which];
  const set = useAxisEdit(chart, which, name);
  const current = axis.tickAngle === undefined ? 'auto' : String(axis.tickAngle);
  const options = ANGLES.some((a) => a.value === current) ? ANGLES : [...ANGLES, { value: current, label: `${current}°` }];
  return (
    <>
      <Field label="Label angle" hint="Turn the names or numbers of this axis yourself. Automatic keeps them horizontal, and turns names 45 degrees up when they would overlap.">
        <SelectInput<string> value={current} options={options.map((a) => ({ value: a.value, label: a.label }))} onChange={(v) => set('label angle', { tickAngle: v === 'auto' ? undefined : Number(v) })} />
      </Field>
      <Field label="Tick direction">
        <SelectInput<TickDirection> value={axis.tickDirection} options={TICK_DIRECTIONS.map((d) => ({ value: d.value, label: d.label }))} onChange={(v) => set('tick direction', { tickDirection: v })} />
      </Field>
      <NumField {...SLIDERS.tick}
        label="Tick length"
        unit="pt"
        value={axis.tickLengthPt}
        min={AXIS_LIMITS.tickLengthPt.min}
        max={AXIS_LIMITS.tickLengthPt.max}
        disabled={axis.tickDirection === 'none'}
        onCommit={(v) => set('tick length', { tickLengthPt: v }, `axis:${which}:tl`)}
      />
    </>
  );
}

/**
 * The breaks of a numeric axis (spec 6.6): up to two ranges of values left out, with a gap between what is above and
 * below. A new break starts in the middle of the axis, a third of its range wide.
 */
function BreakFields({ chart, which, name, scale, blocked, time }: { chart: Chart; which: AxisKey; name: string; scale: YAxisScale; blocked: string | null; time?: TimeColumn }) {
  const { run } = useCommands();
  const axis = chart[which];
  const set = (breaks: AxisBreak[], label: string, key?: string) => run(`${name} ${label}`, patchAxis(chart.id, which, { breaks }), key);
  const [lo, hi] = [Math.min(...scale.domain), Math.max(...scale.domain)];
  const add = () => {
    const third = (hi - lo) / 3;
    // The first break is in the middle of the axis; the second goes in the middle of what is left above the first, so that it never touches it.
    const lastTo = axis.breaks.length === 0 ? null : axis.breaks[axis.breaks.length - 1].to;
    if (lastTo !== null && !(hi - lastTo > 0)) return;
    const free = lastTo === null ? lo + third : lastTo + (hi - lastTo) / 4;
    const width = lastTo === null ? third / 2 : (hi - lastTo) / 2;
    // A date or a time is a whole day or second; the six digits that suit a plain number would cut a time of 1.7 billion seconds.
    const snap = (v: number) => (time ? (time.kind === 'duration' || time.kind === 'time' ? v : Math.round(v)) : Number(v.toPrecision(6)));
    const [from, to] = [snap(free), snap(free + width)];
    if (!(from < to) || (lastTo !== null && !(from > lastTo))) return;
    set([...axis.breaks, { from, to }], 'break added');
  };
  return (
    <Section title="Breaks" defaultOpen={false}>
      {blocked && <div className="muted small">{blocked}</div>}
      {axis.breaks.map((b, i) => (
        <div key={i}>
          {time ? (
            <>
              <TimeField label={`Break ${i + 1} from`} time={time} value={b.from} validate={(v) => (v < b.to ? null : 'Must be before the end of the break.')} onCommit={(v) => v !== null && set(axis.breaks.map((x, k) => (k === i ? { ...x, from: v } : x)), 'break start', `axis:${which}:bf${i}`)} />
              <TimeField label={`Break ${i + 1} to`} time={time} value={b.to} validate={(v) => (v > b.from ? null : 'Must be after the start of the break.')} onCommit={(v) => v !== null && set(axis.breaks.map((x, k) => (k === i ? { ...x, to: v } : x)), 'break end', `axis:${which}:bt${i}`)} />
            </>
          ) : (
            <>
              <NumField label={`Break ${i + 1} from`} value={b.from} slider={false} disabled={!!blocked} validate={(v) => (v < b.to ? null : 'Must be below the end of the break.')} onCommit={(v) => set(axis.breaks.map((x, k) => (k === i ? { ...x, from: v } : x)), 'break start', `axis:${which}:bf${i}`)} />
              <NumField label={`Break ${i + 1} to`} value={b.to} slider={false} disabled={!!blocked} validate={(v) => (v > b.from ? null : 'Must be above the start of the break.')} onCommit={(v) => set(axis.breaks.map((x, k) => (k === i ? { ...x, to: v } : x)), 'break end', `axis:${which}:bt${i}`)} />
            </>
          )}
          <button className="small-btn" onClick={() => set(axis.breaks.filter((_, k) => k !== i), 'break removed')}>
            Remove break {i + 1}
          </button>
        </div>
      ))}
      <div className="button-row">
        <button className="small-btn" disabled={!!blocked || axis.breaks.length >= MAX_BREAKS} onClick={add}>
          + Add a break
        </button>
      </div>
      <Field label="Mark at the break">
        <SelectInput<BreakMark> value={axis.breakMark} disabled={axis.breaks.length === 0} options={BREAK_MARKS.map((m) => ({ value: m.value, label: m.label }))} onChange={(v) => run(`${name} break mark`, patchAxis(chart.id, which, { breakMark: v }))} />
      </Field>
      <div className="muted small">The values inside a break are left out of the axis, and what is drawn across it is cut off.</div>
    </Section>
  );
}

const axisCtx = (axis: AxisConfig, scale: YAxisScale): AxisEditContext => ({ min: axis.min, max: axis.max, majorInterval: axis.majorInterval, domain: scale.domain, log: scale.log });

/** Range, limits and ticks of one numeric axis: Auto fits the data, Manual uses the limits. */
export function AxisLimits({ chart, which, scale, name, canScale = true, canReverse = true, time }: { chart: Chart; which: 'xAxis' | 'yAxis' | 'y2Axis'; scale: YAxisScale; name: string; canScale?: boolean; canReverse?: boolean; time?: TimeColumn }) {
  const { run } = useCommands();
  const axis = chart[which];
  const ctx = axisCtx(axis, scale);
  const tag = which === 'xAxis' ? 'x' : 'y';
  return (
    <>
      <Field label="Range" hint="Auto fits the axis to the data; Manual uses the limits below">
        <SelectInput<'auto' | 'manual'>
          value={axis.min === null && axis.max === null ? 'auto' : 'manual'}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'manual', label: 'Manual' },
          ]}
          onChange={(v) => run(`${name} range`, patchAxis(chart.id, which, v === 'auto' ? { min: null, max: null } : { min: axis.min ?? scale.domain[0], max: axis.max ?? scale.domain[1] }))}
        />
      </Field>
      {time ? (
        <>
          <TimeField optional label={`${name} minimum`} time={time} value={axis.min} autoValue={scale.domain[0]} validate={timeLimitChecks(time, axis.min, axis.max, scale.domain).min} onCommit={(v) => run(`${name} minimum`, patchAxis(chart.id, which, { min: v }), `axis:${tag}min`)} />
          <TimeField optional label={`${name} maximum`} time={time} value={axis.max} autoValue={scale.domain[1]} validate={timeLimitChecks(time, axis.min, axis.max, scale.domain).max} onCommit={(v) => run(`${name} maximum`, patchAxis(chart.id, which, { max: v }), `axis:${tag}max`)} />
        </>
      ) : (
        <>
          <OptionalNumField label={`${name} minimum`} value={axis.min} autoValue={scale.domain[0]} validate={(v) => validateAxisMin(v, ctx)} onCommit={(v) => run(`${name} minimum`, patchAxis(chart.id, which, { min: v }), `axis:${tag}min`)} />
          <OptionalNumField label={`${name} maximum`} value={axis.max} autoValue={scale.domain[1]} validate={(v) => validateAxisMax(v, ctx)} onCommit={(v) => run(`${name} maximum`, patchAxis(chart.id, which, { max: v }), `axis:${tag}max`)} />
          <OptionalNumField label="Major tick interval" value={axis.majorInterval} autoValue={majorStepOf(scale)} validate={(v) => validateAxisInterval(v, ctx)} onCommit={(v) => run(`${name} tick interval`, patchAxis(chart.id, which, { majorInterval: v }), `axis:${tag}int`)} />
        </>
      )}
      <Field label="Major gridlines" note={which === 'y2Axis' && axis.showGrid && chart.yAxis.showGrid ? 'Drawn dashed to tell them apart from the left gridlines.' : null}>
        <Check checked={axis.showGrid} onChange={(v) => run(`${name} gridlines`, patchAxis(chart.id, which, { showGrid: v }))} />
      </Field>
      {which !== 'y2Axis' && <ExtraTicksControls chart={chart} which={which} scale={scale} name={name} time={time} />}
      {capabilitiesOf(chart.type).guides && which === 'xAxis' && (
        <Field label="Equal units" hint="One unit of X is as long as one unit of Y, so that the identity line runs at 45 degrees. The axis with more room is widened; it needs linear axes with no omitted range">
          <Check checked={chart.equalUnits === true} onChange={(v) => run('Equal units', patchChart(chart.id, { equalUnits: v ? true : undefined }))} />
        </Field>
      )}
      <AxisStyleControls chart={chart} which={which} scale={scale} name={name} canScale={canScale} canReverse={canReverse} time={time} />
    </>
  );
}
