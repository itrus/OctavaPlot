import { useState } from 'react';
import { hasPairs, starsForBrackets } from '../../../model/graph/comparisons';
import { DEFAULT_MULTI_GROUP_TEST, multiGroupHeading } from '../../../model/inference/multiGroup';
import { DEFAULT_TWO_GROUP_TEST, twoGroupHeading } from '../../../model/inference/twoGroup';
import { DEFAULT_TWO_WAY_TEST } from '../../../model/inference/twoway/twoway';
import { xySeries } from '../../../model/table/tableLayout';
import { newId } from '../../../model/ids';
import { analysesOf } from '../../../model/project/analysis';
import type { Analysis, AnalysisKind, Chart, ChartComparisons, DataTable, Id, MultiGroupTest, TwoGroupTest } from '../../../model/types';
import { addAnalysis, composeCommands, patchChart, setMultiGroupTest, setTwoGroupTest, setTwoWayTest, type Command } from '../../../state/commands';
import { useCommands, usePreferences, useProject } from '../../../state/AppContext';
import { Modal } from '../../dialogs/DialogShell';
import { ChoiceSelect } from '../AnalysisOptions';

/** A test made for the graph when the table has none to take the P values from. */
interface Fresh {
  key: string;
  label: string;
  kind: AnalysisKind;
  set: (id: Id) => Command;
}

const two = (key: string, label: string, test: TwoGroupTest): Fresh => ({ key, label, kind: 'twogroup', set: (id) => setTwoGroupTest(id, test, 0.95) });
const many = (key: string, label: string, test: MultiGroupTest): Fresh => ({ key, label, kind: 'multigroup', set: (id) => setMultiGroupTest(id, test, 0.95) });

/** The new tests for a table: of `n` columns, or, grouped, of `n` series compared within each category. */
function freshTests(grouped: boolean, n: number): Fresh[] {
  const each = grouped ? ', in each category' : '';
  // Over several categories the t tests are several comparisons: their P values are adjusted.
  const base: TwoGroupTest = grouped ? { ...DEFAULT_TWO_GROUP_TEST, adjust: 'holm' } : DEFAULT_TWO_GROUP_TEST;
  const tests = n === 2
    ? [two('welch', `New: Welch's t test${each}${grouped ? ' (Holm)' : ''}`, base), two('paired', `New: paired t test${each} (rows are pairs)`, { ...base, paired: true }), two('ranks', `New: Mann-Whitney test${each}`, { ...base, procedure: 'two_sample_wilcoxon' })]
    : [many('tukey', `New: one-way ANOVA${each}, Tukey`, DEFAULT_MULTI_GROUP_TEST), many('welchAnova', `New: Welch's ANOVA${each}, Games-Howell`, { ...DEFAULT_MULTI_GROUP_TEST, variances: 'welch', postHoc: 'games_howell' }), many('dunn', `New: Kruskal-Wallis${each}, Dunn's test`, { ...DEFAULT_MULTI_GROUP_TEST, procedure: 'kruskal', postHoc: 'dunn' })];
  if (!grouped) return tests;
  const way: Fresh = { key: 'twoway', label: 'New: two-way ANOVA, series compared in each category (Holm)', kind: 'twoway', set: (id) => setTwoWayTest(id, { ...DEFAULT_TWO_WAY_TEST, postHoc: 'series' }, 0.95) };
  return [way, ...tests];
}

const headingOf = (a: Analysis): string =>
  a.kind === 'twogroup' ? twoGroupHeading({ ...DEFAULT_TWO_GROUP_TEST, ...a.twoGroup }) : a.kind === 'twoway' ? 'Two-way ANOVA' : multiGroupHeading({ ...DEFAULT_MULTI_GROUP_TEST, ...a.multiGroup });

/** The window of the Statistics button of a column graph: where the P values come from, which pairs and what is written. */
export function StatisticsDialog({ chart, onClose }: { chart: Chart; onClose: () => void }) {
  const { project } = useProject();
  // The table itself, not what the graph shows of it: a test takes all of its data sets.
  const table = project.dataTables.find((t) => t.id === chart.dataTableId) as DataTable;
  const { run } = useCommands();
  const { settings } = usePreferences();
  const grouped = table.kind === 'grouped';
  const n = grouped ? xySeries(table).length : table.groups.length;
  // A test of two groups compares the first two only, so it is offered for a table of two.
  const existing = analysesOf(project).filter((a) => a.dataTableId === table.id && hasPairs(a) && (n === 2 || a.kind !== 'twogroup'));
  const fresh = freshTests(grouped, n);
  const current = chart.comparisons;
  const [source, setSource] = useState(existing.find((a) => a.id === current?.analysisId)?.id ?? existing[0]?.id ?? fresh[0].key);
  const [show, setShow] = useState<ChartComparisons['show']>(current?.show ?? 'significant');
  const [label, setLabel] = useState<ChartComparisons['label']>(current?.label ?? 'p');

  const apply = () => {
    const found = existing.find((a) => a.id === source);
    const id = found?.id ?? newId('analysis');
    const stars = starsForBrackets(found, settings);
    const made = fresh.find((t) => t.key === source);
    const make = found || !made ? [] : [addAnalysis(id, table.id, made.kind), made.set(id)];
    run('Statistics on graph', composeCommands(...make, patchChart(chart.id, { comparisons: { analysisId: id, show, label, ...(stars ? { stars } : {}) } })));
    onClose();
  };
  const remove = () => {
    run('Remove statistics', patchChart(chart.id, { comparisons: undefined }));
    onClose();
  };

  return (
    <Modal title="Statistics on the graph" confirmLabel="Apply" onConfirm={apply} onClose={onClose} confirmDisabled={n < 2}>
      {n < 2 ? (
        <p>A comparison needs at least 2 data sets.</p>
      ) : (
        <>
          <ChoiceSelect label="P values from" value={source} onChange={setSource} options={[...existing.map((a): [string, string] => [a.id, `${a.name} (${headingOf(a)})`]), ...fresh.map((t): [string, string] => [t.key, t.label])]} />
          <ChoiceSelect label="Pairs" value={show} onChange={setShow} options={[['significant', 'Significant only (P ≤ 0.05)'], ['all', 'All pairs']]} />
          <ChoiceSelect label="Label" value={label} onChange={setLabel} options={[['p', 'P value (P = 0.003)'], ['asterisks', 'Asterisks (**)'], ['threshold', 'Threshold (P < 0.01)']]} />
          <p className="muted small">The brackets follow the data: R is asked again when the values change. P values are adjusted for multiple comparisons where the test does so.</p>
          {current && <button onClick={remove}>Remove statistics</button>}
        </>
      )}
    </Modal>
  );
}
