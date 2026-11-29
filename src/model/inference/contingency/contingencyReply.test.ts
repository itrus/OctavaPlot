import { describe, expect, it } from 'vitest';
import { readContingencyReply, type ContingencyReply } from './contingencyReply';
import { contingencyInterpretation, contingencyNotes, contingencySheet } from './contingencyText';
import { interpretationText } from '../methods';
import { RR_AGRESTI_COULL_REPLY, RR_CLOPPER_PEARSON_REPLY, RR_WILSON_REPLY } from '../__tests__/rReplies';

const read = (reply: unknown): ContingencyReply => {
  const r = readContingencyReply(reply);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
};
const LABELS = { g1: 'Arm A', g2: 'Arm B', g3: 'Arm C' };

// R's own values (binom.test and prop.test with correct = FALSE, R 4.6.0, for 8/20, 0/10 and 15/15). The Agresti-Coull values
// are the adjusted-proportion formula worked out apart from this code, in JavaScript; they agree with the function the server runs.
const EXPECTED = {
  clopper_pearson: [[0.191190060725307, 0.63945741269251], [0, 0.308497107818761], [0.781980639089466, 1]],
  wilson: [[0.218806532372817, 0.613418499237747], [0, 0.277532799862889], [0.796116698964151, 1]],
  agresti_coull: [[0.2182554106725836, 0.6139696209379802], [0, 0.3208873057505457], [0.7614368850430995, 1]],
} as const;

describe('the reply of R to a response rate request', () => {
  for (const [name, fixture] of [['clopper_pearson', RR_CLOPPER_PEARSON_REPLY], ['wilson', RR_WILSON_REPLY], ['agresti_coull', RR_AGRESTI_COULL_REPLY]] as const) {
    it(`agrees with R for the ${name} interval of 8/20, 0/10 and 15/15`, () => {
      const reply = read(fixture);
      expect(reply.status).toBe('ok');
      expect(reply.options).toEqual({ level: 0.95, interval: name });
      expect(reply.results.map((g) => [g.id, g.events, g.n])).toEqual([['g1', 8, 20], ['g2', 0, 10], ['g3', 15, 15]]);
      reply.results.forEach((g, i) => {
        expect(g.estimate?.value.value).toBe([0.4, 0, 1][i]);
        expect(g.estimate?.interval[0].value).toBeCloseTo(EXPECTED[name][i][0], 12);
        expect(g.estimate?.interval[1].value).toBeCloseTo(EXPECTED[name][i][1], 12);
        expect(g.output).not.toBe('');
      });
    });
  }

  it('has no warning about the test of p = 0.5 that prop.test also makes: only its interval is used', () => {
    expect(read(RR_WILSON_REPLY).results.every((g) => g.warnings.length === 0)).toBe(true);
  });

  it('says what it cannot read, and does not guess', () => {
    expect(readContingencyReply({ status: 'ok', procedure: 'response_rate', options: { level: 0.95, interval: 'exotic' }, results: [] })).toEqual({ ok: false, error: 'This version cannot read options.interval of the reply.' });
    expect(readContingencyReply({ status: 'ok', procedure: 'response_rate', options: { level: 0.95, interval: 'wilson' }, results: [{ id: 'g1', n: 'x', events: 1 }] }).ok).toBe(false);
  });
});

describe('the sheet and the Interpretation of a response rate', () => {
  const reply = read(RR_CLOPPER_PEARSON_REPLY);

  it('has a column for each group with its counts, rate and interval', () => {
    const sheet = contingencySheet(reply, LABELS, 'Response', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Arm A', 'Arm B', 'Arm C']);
    const cells = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(cells('n')).toEqual(['20', '10', '15']);
    expect(cells('events')).toEqual(['8', '0', '15']);
    expect(cells('others')).toEqual(['12', '10', '0']);
    expect(cells('rate')).toEqual(['0.4', '0', '1']);
    expect(cells('ratepct')).toEqual(['40', '0', '100']);
    expect(cells('ci')).toEqual(['0.1912 to 0.6395', '0 to 0.3085', '0.782 to 1']);
    expect(cells('cipct')).toEqual(['19.12 to 63.95', '0 to 30.85', '78.2 to 100']);
    expect(sheet.rows.find((r) => r.key === 'ci')?.label).toBe('95% CI');
    expect(sheet.rows.find((r) => r.key === 'ci')?.exact?.[0]).toBe('0.191190060725307 to 0.63945741269251');
  });

  it('reports each group with its interval in percent, and the methods name the interval, the response and R (not rstatix)', () => {
    const text = interpretationText(contingencyInterpretation(reply, LABELS, 'Response', 'Response rate', 4));
    expect(text).toContain('Arm A (n = 20): 8 of 20 had the outcome, 40% (95% CI [19.12%, 63.95%]).');
    expect(text).toContain('Arm B (n = 10): 0 of 10 had the outcome, 0% (95% CI [0%, 30.85%]).');
    expect(text).toContain('The response was the outcome Response');
    expect(text).toContain('Clopper-Pearson');
    expect(text).toContain('Analyses were performed through OctavaPlot using R version 4.6.0 [1].');
    expect(text).not.toContain('rstatix');
    for (const [fixture, word] of [[RR_WILSON_REPLY, 'Wilson score'], [RR_AGRESTI_COULL_REPLY, 'Agresti-Coull']] as const) {
      expect(interpretationText(contingencyInterpretation(read(fixture), LABELS, 'Response', 'Response rate', 4))).toContain(word);
    }
  });

  it('lists what the browser left out and what R warned about, in the notes', () => {
    const warned = { ...reply, results: [{ ...reply.results[0], warnings: ['something odd'] }, ...reply.results.slice(1)] };
    const notes = contingencyNotes(warned, LABELS, { empty: ['Arm D'], notes: ['1 empty cell was counted as 0.'] });
    expect(notes.map((n) => n.text)).toEqual(['Not analysed: the column Arm D has no subject.', '1 empty cell was counted as 0.', 'R: something odd.']);
  });
});
