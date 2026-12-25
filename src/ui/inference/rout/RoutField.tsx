import { useState } from 'react';
import { DEFAULT_IRLS_MAX, DEFAULT_ROUT_Q, MAX_IRLS_MAX, MAX_ROUT_Q, normalIrlsMax, normalRout } from '../../../model/inference/rout/rout';
import { typedNumber } from '../../../util/typedNumber';
import { TypedField } from '../AnalysisOptions';
import { ProcedurePicker } from '../ProcedurePicker';

/** How a regression is fitted (contract 95). */
type FitMethod = 'irls' | 'ols' | 'rout';

/**
 * The state of the Fitting method of a regression. A new analysis (`isNew`) starts with the robust fit; one that was saved keeps what it says, and one that
 * says nothing is least squares. `q` is Q of ROUT when it can be read.
 */
export function useFitMethod(test: { irls?: true; irlsMax?: number; rout?: number }, isNew: boolean) {
  const [method, setMethod] = useState<FitMethod>(test.irls || (isNew && test.rout === undefined) ? 'irls' : test.rout !== undefined ? 'rout' : 'ols');
  const [text, setText] = useState(String(test.rout ?? DEFAULT_ROUT_Q));
  const q = normalRout(typedNumber(text));
  const [maxText, setMaxText] = useState(String(test.irlsMax ?? DEFAULT_IRLS_MAX));
  const max = typedNumber(maxText);
  const maxError = method === 'irls' && !(max !== null && Number.isInteger(max) && max >= 1 && max <= MAX_IRLS_MAX) ? `The most iterations must be a whole number from 1 to ${MAX_IRLS_MAX}.` : null;
  return { method, setMethod, text, setText, q, maxText, setMaxText, maxError, irlsMax: normalIrlsMax(max), error: method === 'rout' && q === undefined ? `Q must be a percent above 0 and at most ${MAX_ROUT_Q}.` : null };
}

const METHODS: Record<FitMethod, { label: string; about: string }> = {
  irls: { label: 'Robust (IRLS)', about: 'Iteratively reweighted least squares with Lorentzian weights: points far from the fit count less. It gives the estimates, the curve and the weight of each point, but no standard errors, confidence intervals, P values or checks of the fit' },
  ols: { label: 'Least squares (OLS)', about: 'Ordinary least squares: every point counts, with standard errors, intervals, tests and checks of the fit' },
  rout: { label: 'Remove outliers (ROUT), then OLS', about: 'Each series is first fitted by the robust method; the points far from that fit are tested with the false discovery rate Q and left out, and the others are fitted by least squares. A Removed outliers tab lists them. The intervals and P values do not allow for the removal' },
};

export function MethodField({ fit, routBlocked }: { fit: ReturnType<typeof useFitMethod>; routBlocked?: string }) {
  return (
    <>
      <div className="fit-methods">
        <span>Fitting method</span>
        <ProcedurePicker label="Fitting method" info={METHODS} value={fit.method} onChange={fit.setMethod} />
      </div>
      {fit.method === 'irls' && <TypedField label={`Most iterations (1 to ${MAX_IRLS_MAX}; it stops sooner when the fit settles)`} name="IRLS most iterations" text={fit.maxText} onChange={fit.setMaxText} error={fit.maxError} inputMode="numeric" />}
      {fit.method === 'rout' && (routBlocked ? <p className="field-error">ROUT is {routBlocked}: every point will be fitted.</p> : <TypedField label="Q (false discovery rate, %)" name="ROUT Q (%)" text={fit.text} onChange={fit.setText} error={fit.error} />)}
    </>
  );
}
