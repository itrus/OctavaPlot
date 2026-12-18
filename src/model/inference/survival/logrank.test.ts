import { describe, expect, it } from 'vitest';
import { createColumnTable, createSurvivalTable } from '../../defaults';
import type { DataTable } from '../../types';
import { DEFAULT_LOGRANK_TEST, logRankInput, logRankRequest, logRankTestOf } from './logrank';
import { atRiskSheet, riskStepFor } from './atRisk';
import { readLogRankReply } from './logrankReply';
import { logRankInterpretation, logRankNotes, logRankSheet } from './logrankText';
import { interpretationText } from '../methods';
import { logRankRScript } from '../rScript';

/** A survival table with the time and one column per group; a subject is [time, group index, 1 or 0] (null = leave the cell empty). */
function table(subjects: Array<[number | null, number, number | null]>, groups = 2): DataTable {
  const t = createSurvivalTable('Survival', false);
  const rows = subjects.length + 2;
  const mk = (id: string, name: string, cell: (i: number) => number | null) => ({
    ...t.groups[0],
    id,
    name,
    observations: Array.from({ length: rows }, (_, i) => ({ id: `${id}-${i}`, value: i < subjects.length ? cell(i) : null })),
  });
  return {
    ...t,
    rowCount: rows,
    rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, title: '' })),
    groups: [mk('t', 'Time', (i) => subjects[i][0]), ...Array.from({ length: groups }, (_, g) => mk(`g${g}`, `Arm ${g + 1}`, (i) => (subjects[i][1] === g ? subjects[i][2] : null)))],
  };
}

const SUBJECTS: Array<[number, number, number]> = [[3, 0, 1], [5, 0, 1], [8, 0, 0], [6, 1, 1], [9, 1, 0], [12, 1, 1]];

describe('logRankInput', () => {
  it('refuses a table that is not a survival table, with the reason', () => {
    expect(logRankInput(createColumnTable('C', false)).refusal).toMatch(/needs a survival table/);
  });

  it('reads each row as a subject of the group whose column holds its 1 or 0', () => {
    const input = logRankInput(table(SUBJECTS));
    expect(input.refusal).toBeNull();
    expect(input.groups.map((g) => [g.id, g.label, g.times, g.events])).toEqual([['g0', 'Arm 1', [3, 5, 8], [1, 1, 0]], ['g1', 'Arm 2', [6, 9, 12], [1, 0, 1]]]);
    expect(input.notes).toEqual([]);
  });

  it('refuses a row in two groups, a value other than 0 or 1 and a negative time, naming the place', () => {
    const two = table(SUBJECTS);
    two.groups[2].observations[0].value = 1;
    expect(logRankInput(two).refusal).toMatch(/Row 1 has a value in more than one group column \(Arm 1, Arm 2\)/);
    expect(logRankInput(table([[3, 0, 2], [4, 1, 1]])).refusal).toMatch(/cell of Arm 1 in row 1 holds 2/);
    expect(logRankInput(table([[-1, 0, 1], [4, 1, 1]])).refusal).toMatch(/time in row 1 is -1/);
  });

  it('leaves out a row with a time and no value, or a value and no time, and counts them; an empty group is not used', () => {
    const input = logRankInput(table([[3, 0, 1], [4, 0, null], [null, 1, 1], [5, 1, 0], [7, 1, 1], [2, 2, null]], 3));
    expect(input.groups.map((g) => g.id)).toEqual(['g0', 'g1']);
    expect(input.notes.join(' ')).toMatch(/2 rows have a time and no 1 or 0/);
    expect(input.notes.join(' ')).toMatch(/1 row has a 1 or 0 and no time/);
  });

  it('needs two groups with subjects, and at least one event', () => {
    expect(logRankInput(table([[3, 0, 1], [4, 0, 0]])).refusal).toMatch(/at least 2 groups with subjects/);
    expect(logRankInput(table([[3, 0, 0], [4, 1, 0]])).refusal).toMatch(/every time is censored/);
  });
});

describe('logRankRequest', () => {
  it('sends the times and events of each group, and nothing when the table is refused', () => {
    const req = logRankRequest(DEFAULT_LOGRANK_TEST, 0.9, logRankInput(table(SUBJECTS)));
    expect(req).toEqual({ protocol: 1, procedure: 'logrank', options: { level: 0.9, weights: 'logrank' }, input: { design: 'survival', groups: [{ id: 'g0', times: [3, 5, 8], events: [1, 1, 0] }, { id: 'g1', times: [6, 9, 12], events: [1, 0, 1] }] } });
    expect(logRankRequest(DEFAULT_LOGRANK_TEST, 0.95, logRankInput(createColumnTable('C', false)))).toBeNull();
    expect(logRankTestOf({ logRank: { weights: 'peto' } })).toEqual({ weights: 'peto' });
    expect(logRankTestOf({})).toEqual(DEFAULT_LOGRANK_TEST);
  });
});

const NUM = (value: number) => value;
const NA = { special: 'NA', reason: 'not reached' };
const REPLY = (extra: object = {}, groups = 2) => ({
  status: 'ok',
  procedure: 'logrank',
  options: { level: 0.95, weights: 'logrank' },
  results: [{
    id: 'logrank', n: 20, events: 14,
    groups: [
      { id: 'g0', n: 10, events: 8, censored: 2, expected: NUM(4.3), median: { value: NUM(11), interval: [NUM(3), NA] } },
      { id: 'g1', n: 10, events: 6, censored: 4, expected: NUM(9.7), median: { value: { special: 'NA', reason: 'the curve does not fall to 0.5' }, interval: [NUM(6), NA] } },
      ...(groups === 3 ? [{ id: 'g2', n: 10, events: 8, censored: 2, expected: NUM(6), median: { value: NUM(17), interval: [NUM(2), NA] } }] : []),
    ],
    test: { name: 'Log-rank test (Mantel-Cox)', method: 'survival::survdiff', statistic: { name: 'chi-squared', value: 5.26, df: [groups - 1] }, p: 0.0218, calculation: 'chi-squared distribution' },
    warnings: [], output: 'survdiff output',
    ...extra,
  }],
  adjustment: null,
  errors: [],
  provenance: { protocol: 1, contract: 21, r: '4.6.0', packages: { stats: '4.6.0', survival: '3.8.6' } },
});
const HR = { name: 'hazard ratio', definition: 'd', value: 0.26, interval: [0.0758, 0.892], level: 0.95, method: 'Cox' };
const PAIRS = [
  { a: 'g0', b: 'g1', statistic: 4.59, p: { raw: 0.032, adjusted: 0.097 } },
  { a: 'g0', b: 'g2', statistic: 0.28, p: { raw: 0.6, adjusted: 0.6 } },
  { a: 'g1', b: 'g2', unavailable: 'no subject of the two groups had the event' },
];

describe('the reply, its sheet and its words', () => {
  const labels = { g0: 'Arm 1', g1: 'Arm 2', g2: 'Arm 3' };

  it('reads two groups with the hazard ratio, and the median that is not reached', () => {
    const read = readLogRankReply(REPLY({ hazardRatio: HR }));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const g = read.reply.results[0];
    expect(g.groups[1].median.value.value).toBeNaN();
    expect(g.hazardRatio).toMatchObject({ value: { value: 0.26 } });
    const sheet = logRankSheet(read.reply, labels, 'three', 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['Arm 1', 'Arm 2', 'Comparison']);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect(cell('events', 0)).toBe('8');
    expect(cell('median', 0)).toBe('11');
    expect(cell('median', 1)).toBe('not reached');
    expect(cell('p', 2)).toBe('0.0218');
    expect(cell('hr', 2)).toBe('0.26');
    const words = interpretationText(logRankInterpretation(read.reply, labels, 'Log-rank test', 4));
    expect(words).toMatch(/differed statistically significantly among the 2 groups/);
    expect(words).toMatch(/Hazard ratio \(Cox model\), Arm 2 over Arm 1: 0\.26/);
    expect(words).toMatch(/survival package version 3\.8\.6/);
  });

  it('reads three groups with every pair, adjusted by Holm, and says the pair that has no test', () => {
    const read = readLogRankReply(REPLY({ pairwise: PAIRS }, 3));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = logRankSheet(read.reply, labels, 'three', 4);
    expect(sheet.rows.find((r) => r.key === 'pair0')?.cells[3]).toBe('0.0970');
    expect(sheet.rows.find((r) => r.key === 'pair2')?.cells[3]).toBe('NA');
    expect(sheet.rows.some((r) => r.key === 'hr')).toBe(false);
    const words = interpretationText(logRankInterpretation(read.reply, labels, 'Log-rank test', 4));
    expect(words).toMatch(/Arm 1 against Arm 2: p = \.097 \(Holm-adjusted\)/);
    expect(words).toMatch(/Arm 2 against Arm 3: no test/);
    expect(logRankNotes(read.reply.results[0], { notes: ['a note'] }).map((n) => n.text)).toEqual(['a note', 'No test: no subject of the two groups had the event.']);
  });

  it('reports a reply it cannot read, and an unavailable test', () => {
    expect(readLogRankReply({ ...REPLY(), options: { level: 0.95, weights: 'other' } }).ok).toBe(false);
    const read = readLogRankReply(REPLY({ test: { unavailable: 'no subject had the event' } }));
    expect(read.ok && logRankNotes(read.reply.results[0], { notes: [] }).map((n) => n.text)).toEqual(['No test: no subject had the event.']);
  });
});

describe('logRankRScript', () => {
  const req = logRankRequest({ weights: 'logrank' }, 0.95, logRankInput(table(SUBJECTS)));
  it('uses survdiff, survfit and, for two groups, coxph', () => {
    const script = logRankRScript(req as NonNullable<typeof req>, { g0: 'Arm 1', g1: 'Arm 2' }, 'Survival');
    expect(script).toContain('library(survival)');
    expect(script).toContain('print(survdiff(Surv(time, event) ~ group, data = d, rho = 0))');
    expect(script).toContain('"Arm 1" = data.frame(time = c(3, 5, 8), event = c(1, 1, 0))');
    expect(script).toContain('coxph(');
    expect(script).not.toContain('combn');
  });

  it('has the Peto-Peto weights, and every pair with a Holm adjustment for three groups', () => {
    const three = logRankRequest({ weights: 'peto' }, 0.9, logRankInput(table([...SUBJECTS, [4, 2, 1], [7, 2, 0]], 3)));
    const script = logRankRScript(three as NonNullable<typeof three>, { g0: 'A', g1: 'B', g2: 'C' }, 'S');
    expect(script).toContain('rho = 1');
    expect(script).toContain('combn(names(groups), 2)');
    expect(script).not.toContain('hazard ratio of the second group');
    expect(script).toContain('cox.zph(cox)');
    expect(script).toContain('rmean = tau');
    expect(script).toContain('cox <- coxph(Surv(time, event) ~ group, data = d2)');
    expect(script).toContain('cox.zph(cox)');
    expect(script).toContain('tau <- min(tapply(d$time, d$group, max))');
  });

  it('has the Gehan-Breslow-Wilcoxon weights and its pairs, the trend test, the Mantel-Haenszel ratio and the reference group', () => {
    const labels = { g0: 'A', g1: 'B', g2: 'C' };
    const gehan = logRankRequest({ weights: 'gehan' }, 0.95, logRankInput(table([...SUBJECTS, [4, 2, 1], [7, 2, 0]], 3)));
    const g = logRankRScript(gehan as NonNullable<typeof gehan>, labels, 'S');
    expect(g).toContain('weighted_chisq <- function');
    expect(g).toContain('function(N) N');
    expect(g).toContain('weighted_chisq(sub$time');
    expect(g).not.toContain('rho = 1');
    const trend = logRankRequest({ weights: 'trend' }, 0.95, logRankInput(table([...SUBJECTS, [4, 2, 1], [7, 2, 0]], 3)));
    const t = logRankRScript(trend as NonNullable<typeof trend>, labels, 'S');
    expect(t).toContain('chisq <- sum(x * (sd$obs - sd$exp))^2');
    expect(t).toContain('rho = 0');
    const two = logRankRequest({ weights: 'logrank', reference: 'g1' }, 0.95, logRankInput(table(SUBJECTS)));
    expect(two?.options).toEqual({ level: 0.95, weights: 'logrank', reference: 'g1' });
    const script = logRankRScript(two as NonNullable<typeof two>, labels, 'S');
    expect(script).toContain('d2 <- d; d2$group <- relevel(d$group, ref = "B")');
    expect(script).toContain('exp(-L)');
    expect(logRankRequest({ weights: 'logrank', reference: 'gone' }, 0.95, logRankInput(table(SUBJECTS)))?.options).toEqual({ level: 0.95, weights: 'logrank' });
  });

  it('has the chosen tau', () => {
    const chosen = logRankRequest({ weights: 'logrank', rmstTau: 7.5 }, 0.95, logRankInput(table(SUBJECTS)));
    expect(chosen?.options).toEqual({ level: 0.95, weights: 'logrank', tau: 7.5 });
    expect(logRankRScript(chosen as NonNullable<typeof chosen>, { g0: 'A', g1: 'B' }, 'S')).toContain('tau <- 7.5');
  });
});

const COX = {
  level: 0.95, ties: 'efron',
  groups: [{ id: 'g1', coefficient: -1, se: 0.7, hazardRatio: 0.38, interval: [0.09, 1.6], z: -1.3, p: 0.19 }, { id: 'g2', coefficient: -0.06, se: 0.6, hazardRatio: 0.94, interval: [0.27, 3.25], z: -0.1, p: 0.92 }],
  tests: [{ name: 'Likelihood ratio test', statistic: 2.27, df: 2, p: 0.32 }, { name: 'Wald test', statistic: 1.98, df: 2, p: 0.37 }, { name: 'Score (log-rank) test', statistic: 2.12, df: 2, p: 0.35 }],
  concordance: 0.61, proportionalHazards: { statistic: 0.3, df: 2, p: 0.86 },
};
const RMST = {
  tau: 20, automatic: true, level: 0.95,
  groups: [0, 1, 2].map((i) => ({ id: 'g' + i, value: 12 + i, se: 2.5, interval: [7, 17], longest: i === 1 ? 15 : 25, beyond: i === 1 })),
  differences: [{ id: 'g1', value: 3.9, se: 3.2, interval: [-2.4, 10.3], z: 1.2, p: 0.22 }, { id: 'g2', value: -1, se: 3.6, interval: [-8, 6], z: -0.3, p: 0.77 }],
};

const MH = { name: 'hazard ratio (Mantel-Haenszel)', definition: 'd', value: 0.36, interval: [0.08, 1.55], level: 0.95, method: 'log-rank' };

describe('the Gehan-Breslow-Wilcoxon test, the trend test, the Mantel-Haenszel ratio and the reference group', () => {
  const labels = { g0: 'Arm 1', g1: 'Arm 2', g2: 'Arm 3' };
  const withTest = (name: string, weights: string, groups = 3, extra: object = {}) => ({ ...REPLY({ test: { name, method: 'm', statistic: { name: 'chi-squared', value: 2.02, df: [groups === 3 && weights === 'trend' ? 1 : groups - 1] }, p: 0.36, calculation: 'chi-squared distribution' }, ...extra }, groups), options: { level: 0.95, weights, reference: 'g1' } });

  it('reads the weights, names the test in the words and the methods', () => {
    const read = readLogRankReply(withTest('Gehan-Breslow-Wilcoxon test', 'gehan'));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const words = interpretationText(logRankInterpretation(read.reply, labels, 'Gehan-Breslow-Wilcoxon test', 4));
    expect(words).toMatch(/did not differ statistically significantly among the 3 groups \(Gehan-Breslow-Wilcoxon test/);
    expect(words).toMatch(/weighted by the number of subjects still at risk/);
    const trend = readLogRankReply(withTest('Log-rank test for trend', 'trend'));
    const text = trend.ok ? interpretationText(logRankInterpretation(trend.reply, labels, 'Log-rank test for trend', 4)) : '';
    expect(text).toMatch(/no statistically significant trend in survival over the 3 groups/);
    expect(text).toMatch(/weights them by the place of the group/);
    expect(readLogRankReply({ ...withTest('x', 'other') }).ok).toBe(false);
  });

  it('shows the Mantel-Haenszel ratio and puts the reference group in the labels', () => {
    const read = readLogRankReply(withTest('Log-rank test (Mantel-Cox)', 'logrank', 2, { hazardRatio: HR, mantelHaenszel: MH }));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = logRankSheet(read.reply, labels, 'three', 4);
    expect(sheet.rows.find((r) => r.key === 'hr')?.label).toBe('Hazard ratio, Cox (Arm 1 over Arm 2)');
    expect(sheet.rows.find((r) => r.key === 'mh')?.cells[2]).toBe('0.36');
    expect(sheet.rows.find((r) => r.key === 'mhci')?.cells[2]).toBe('0.08 to 1.55');
    const words = interpretationText(logRankInterpretation(read.reply, labels, 'Log-rank test', 4));
    expect(words).toMatch(/Hazard ratio \(Mantel-Haenszel, from the log-rank statistics\), Arm 1 over Arm 2: 0\.36/);
  });

  it('says when the Cox model did not converge', () => {
    const read = readLogRankReply(REPLY({ warnings: ['Loglik converged before variable 1; coefficient may be infinite.'] }));
    expect(read.ok && logRankNotes(read.reply.results[0], { notes: [] }).map((n) => n.label)).toContain('Cox model');
  });
});

describe('the Cox model and the restricted mean survival time', () => {
  const labels = { g0: 'Arm 1', g1: 'Arm 2', g2: 'Arm 3' };
  it('reads them, shows them in the sheet and says them in words', () => {
    const read = readLogRankReply(REPLY({ cox: COX, rmst: RMST }, 3));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    const sheet = logRankSheet(read.reply, labels, 'three', 4);
    const cell = (key: string, col: number) => sheet.rows.find((r) => r.key === key)?.cells[col];
    expect(cell('coxhr', 0)).toBe('1 (reference)');
    expect(cell('coxhr', 1)).toBe('0.38');
    expect(cell('coxlrp', 3)).toBe('0.3200');
    expect(cell('coxphp', 3)).toBe('0.8600');
    expect(cell('tau', 3)).toBe('20');
    expect(cell('rmst', 2)).toBe('14');
    expect(cell('rmstd', 0)).toBe('reference');
    expect(cell('rmstd', 1)).toBe('3.9');
    expect(cell('rmstdp', 2)).toBe('0.7700');
    const words = interpretationText(logRankInterpretation(read.reply, labels, 'Log-rank test', 4));
    expect(words).toMatch(/Cox model, hazard ratio of Arm 2 over Arm 1: 0\.38/);
    expect(words).toMatch(/did not reject proportional hazards/);
    expect(words).toMatch(/Restricted mean survival time up to 20: Arm 1 12/);
    expect(words).toMatch(/RMST difference, Arm 2 minus Arm 1: 3\.9/);
    expect(logRankNotes(read.reply.results[0], { notes: [] }).map((n) => n.text)).toEqual([expect.stringMatching(/tau is beyond the longest time of a group/)]);
  });

  it('says what is unavailable, and an older stored reply has neither', () => {
    const read = readLogRankReply(REPLY({ cox: { unavailable: 'no event' }, rmst: { unavailable: 'tau is 0' } }));
    expect(read.ok && logRankNotes(read.reply.results[0], { notes: [] }).map((n) => n.text)).toEqual(['No Cox model: no event.', 'No restricted mean survival time: tau is 0.']);
    const old = readLogRankReply(REPLY());
    expect(old.ok && old.reply.results[0].cox).toBeUndefined();
    expect(old.ok && logRankSheet(old.reply, labels, 'three', 4).rows.some((r) => r.key === 'rmst')).toBe(false);
  });
});

describe('the number-at-risk table', () => {
  it('counts the subjects still followed, the events and the censorings before each time', () => {
    const sheet = atRiskSheet(logRankInput(table(SUBJECTS)), 5, 4);
    expect(sheet.columns.map((c) => c.label)).toEqual(['0', '5', '10']);
    const row = (key: string) => sheet.rows.find((r) => r.key === key)?.cells;
    expect(row('risk0')).toEqual(['3', '2', '0']);
    expect(row('ev0')).toEqual(['0', '1', '2']);
    expect(row('ce0')).toEqual(['0', '0', '1']);
    expect(row('risk1')).toEqual(['3', '3', '1']);
    expect(row('ce1')).toEqual(['0', '0', '1']);
  });

  it('chooses a round step, and is empty when the table is refused', () => {
    expect(riskStepFor(100)).toBe(20);
    expect(riskStepFor(24)).toBe(5);
    expect(atRiskSheet(logRankInput(createColumnTable('C', false))).columns).toEqual([]);
  });
});
