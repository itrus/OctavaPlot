import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CheckChoice, ChoiceSelect, labelsOf, TypedField } from './AnalysisOptions';

describe('the fields of the Options windows', () => {
  it('takes the text of each choice from a table of texts or of objects with a label, in its order', () => {
    expect(labelsOf({ two: 'Two-sided', less: 'Less' })).toEqual([['two', 'Two-sided'], ['less', 'Less']]);
    const centres = { median: { label: 'median', about: 'x' }, mean: { label: 'mean', about: 'y' } };
    expect(labelsOf(centres)).toEqual([['median', 'median'], ['mean', 'mean']]);
  });

  it('names a drop-down by its label unless given a shorter name, and selects the value', () => {
    const named = renderToStaticMarkup(<ChoiceSelect label="Sides" value="b" onChange={() => undefined} options={[['a', 'A'], ['b', 'B']]} />);
    expect(named).toContain('aria-label="Sides"');
    expect(named).toMatch(/<option value="b" selected="">B<\/option>/);
    const short = renderToStaticMarkup(<ChoiceSelect label="Reference group (the hazard ratios are against it)" name="Reference group" value="a" onChange={() => undefined} options={[['a', 'A']]} />);
    expect(short).toContain('aria-label="Reference group"');
    expect(renderToStaticMarkup(<ChoiceSelect label="SS" value="a" disabled onChange={() => undefined} options={[['a', 'A']]} />)).toContain('disabled=""');
  });

  it('shows the message of a typed field only when it is not valid, and marks the box', () => {
    const ok = renderToStaticMarkup(<TypedField label="Test value" name="Test value" text="2" onChange={() => undefined} error={null} />);
    expect(ok).toContain('aria-invalid="false"');
    expect(ok).not.toContain('field-error');
    const bad = renderToStaticMarkup(<TypedField label="Test value" name="Test value" text="x" onChange={() => undefined} error="The test value must be a number." />);
    expect(bad).toContain('aria-invalid="true"');
    expect(bad).toContain('<div class="field-error">The test value must be a number.</div>');
    expect(renderToStaticMarkup(<TypedField label="Seed" name="Seed" inputMode="numeric" text="1" onChange={() => undefined} error={null} />)).toContain('inputMode="numeric"');
  });

  it('puts the text of a checkbox after it, in its label', () => {
    expect(renderToStaticMarkup(<CheckChoice checked onChange={() => undefined}>Paired groups</CheckChoice>)).toBe('<label class="choice-label"><input type="checkbox" checked=""/> Paired groups</label>');
  });
});
