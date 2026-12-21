import { useState, type ReactNode } from 'react';
import { analysesOf } from '../../model/project/analysis';
import { lognormalityOf, normalityOf, precisionOf, starsOf } from '../../model/inference/display';
import { useCommands, useHistory, useNavigation, usePreferences, useProject } from '../../state/AppContext';

/**
 * What the views of the tests calculated by R have in common: the analysis and its table, the Options… window (open before the
 * first run), and the display options (the normality and lognormality tests, the asterisks and the precision of the analysis or of the Settings).
 */
export function useAnalysisBase(analysisId: string) {
  const { project } = useProject();
  const { run } = useCommands();
  const { cancelNewAnalysis } = useHistory();
  const { setView } = useNavigation();
  const { settings } = usePreferences();
  const analysis = analysesOf(project).find((a) => a.id === analysisId);
  const table = analysis ? project.dataTables.find((t) => t.id === analysis.dataTableId) : undefined;
  const configured = (analysis?.test ?? analysis?.twoGroup ?? analysis?.multiGroup ?? analysis?.correlation ?? analysis?.contingency ?? analysis?.matched ?? analysis?.logRank ?? analysis?.nonlinear ?? analysis?.logistic ?? analysis?.multiple ?? analysis?.auc ?? analysis?.roc ?? analysis?.bland ?? analysis?.outliers ?? analysis?.repeated ?? analysis?.assumptions ?? analysis?.twoWay) !== undefined;
  const [optionsOpen, setOptionsOpen] = useState(!configured);
  const normality = analysis ? normalityOf(analysis) : false;
  const lognormality = analysis ? lognormalityOf(analysis) : false;
  const convention = analysis ? starsOf(analysis, settings) : 'three';
  const precision = analysis ? precisionOf(analysis, settings) : settings.statsPrecision;
  /** Closing the window of the options. Cancelled before the options were ever chosen: the analysis was just made and has nothing in it, so it is taken back (no empty page is left) and the table is shown again. */
  const closeOptions = () => {
    setOptionsOpen(false);
    if (!configured && table && analysis) {
      cancelNewAnalysis(analysis.id);
      setView({ kind: 'table', id: table.id });
    }
  };
  return { project, run, settings, analysis, table, configured, optionsOpen, setOptionsOpen, closeOptions, normality, lognormality, convention, precision };
}

/** Shown instead of the results when there is nothing to run: why the table cannot be tested, or a button to choose the options first. */
export function blockedMessage(refusal: string | null | undefined, configured: boolean, onOptions: () => void): ReactNode {
  if (refusal) return <div className="field-error test-message">{refusal}</div>;
  if (configured) return undefined;
  return (
    <div className="test-message">
      <p>Choose the options, and the test runs in R.</p>
      <button onClick={onOptions}>Options…</button>
    </div>
  );
}
