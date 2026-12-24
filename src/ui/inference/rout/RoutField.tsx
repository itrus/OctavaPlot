import { useState } from 'react';
import { DEFAULT_ROUT_Q, MAX_ROUT_Q, normalRout } from '../../../model/inference/rout/rout';
import { typedNumber } from '../../../util/typedNumber';
import { ChoiceSelect, TypedField } from '../AnalysisOptions';

/** How a regression is fitted (contract 95). */
type FitMethod = 'irls' | 'ols' | 'rout';

/**
 * The state of the Fitting method of a regression. A new analysis (`isNew`) starts with the robust fit; one that was saved keeps what it says, and one that
 * says nothing is least squares. `q` is Q of ROUT when it can be read.
 */
export function useFitMethod(test: { irls?: true; rout?: number }, isNew: boolean) {
  const [method, setMethod] = useState<FitMethod>(test.irls || (isNew && test.rout === undefined) ? 'irls' : test.rout !== undefined ? 'rout' : 'ols');
  const [text, setText] = useState(String(test.rout ?? DEFAULT_ROUT_Q));
  const q = normalRout(typedNumber(text));
  return { method, setMethod, text, setText, q, error: method === 'rout' && q === undefined ? `Q must be a percent above 0 and at most ${MAX_ROUT_Q}.` : null };
}

const ABOUT: Record<FitMethod, string> = {
  irls: 'Iteratively reweighted least squares with Lorentzian weights: points far from the fit count less. It gives the estimates, the curve and the weight of each point, but no standard errors, confidence intervals, P values or checks of the fit.',
  ols: 'Ordinary least squares: every point counts, with standard errors, intervals, tests and checks of the fit.',
  rout: 'Each series is first fitted by the robust method; the points far from that fit are tested with the false discovery rate Q and left out, and the others are fitted by least squares. A Removed outliers tab lists them. The intervals and P values do not allow for the removal.',
};

export function MethodField({ fit, routBlocked }: { fit: ReturnType<typeof useFitMethod>; routBlocked?: string }) {
  return (
    <>
      <ChoiceSelect label="Fitting method" value={fit.method} onChange={fit.setMethod} options={[['irls', 'Robust (IRLS, Lorentzian)'], ['ols', 'Least squares (OLS)'], ['rout', 'Remove outliers (ROUT), then OLS']]} />
      <p className="muted small">{ABOUT[fit.method]}</p>
      {fit.method === 'rout' && (routBlocked ? <p className="field-error">ROUT is {routBlocked}: every point will be fitted.</p> : <TypedField label="Q (false discovery rate, %)" name="ROUT Q (%)" text={fit.text} onChange={fit.setText} error={fit.error} />)}
    </>
  );
}
