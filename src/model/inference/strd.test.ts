import { readFileSync, writeFileSync } from 'node:fs';
import * as nodeUrl from 'node:url';
import { describe, expect, it } from 'vitest';
import { STATS_PROTOCOL } from './rReply';

/**
 * The statistics of OctavaPlot against the certified values of the NIST Statistical Reference Datasets (StRD): univariate summary
 * statistics, one-way ANOVA and linear regression (the line, through the origin, polynomial and multiple), calculated by the R server (scripts/plumber2.R) as the app calls it.
 *
 * It runs only when STRD_R_URL is given, so CI needs no R:
 *   STRD_R_URL     a running server, for example http://127.0.0.1:51001 (the same call as /api/stats/v1/run behind the proxy)
 *   STRD_XML       optional: another compact StRD file (the default is fixtures/NIST_StRD.xml: for each dataset the data, the
 *                  certified values and the NIST URL and SHA-256 of the original file)
 *   STRD_REPORT    optional: where to write the report (a markdown table with the digits agreed for every value)
 *
 * The measure is NIST's: the log relative error, LRE = -log10(|x - c| / |c|) (-log10|x| when c is 0), at most 15 (all digits of
 * the certified value). Easy and average datasets must agree to 9 digits; the hard ones are reported (their values cannot be held to more
 * digits than a double has: near 1e12 the spacing of doubles is 1.2e-4, and the spread of the values there is 0.1). What the app does not do is
 * listed in the report as not covered: nonlinear regression, MCMC, and the lag-1 autocorrelation of the univariate sets.
 */

const XML = process.env.STRD_XML ?? nodeUrl.fileURLToPath(new URL('./fixtures/NIST_StRD.xml', import.meta.url));
const SERVER = process.env.STRD_R_URL;

interface Dataset {
  id: string;
  method: string;
  columns: string[];
  rows: number[][];
  certified: Map<string, number>;
}

const num = (s: string): number => Number(s.trim());

/**
 * The observations as CSV lines, header first. Three formats: "csv" (one row per line), "values" (one column, the values in row
 * order, several to a line) and "groups" (header "group:y", then one line per group: "1:1.4,1.3,...", groups and values in row order).
 */
function observationLines(format: string, body: string): string[] {
  const lines = body.trim().split(/\r?\n/);
  if (format === 'values') return [lines[0], ...lines.slice(1).flatMap((l) => l.split(','))];
  if (format === 'groups') {
    const rows = lines.slice(1).flatMap((l) => {
      const [group, values] = l.split(':');
      return values.split(',').map((v) => `${group},${v}`);
    });
    return [lines[0].replace(':', ','), ...rows];
  }
  return lines;
}

/** The datasets of the compact file, read with plain patterns (it is a flat file we know; it is not parsed as general XML). */
function readDatasets(text: string): Dataset[] {
  const out: Dataset[] = [];
  for (const m of text.matchAll(/<dataset id="([^"]+)" method="([^"]+)"[^>]*>([\s\S]*?)<\/dataset>/g)) {
    const obs = /<observations[^>]*format="(csv|values|groups)"[^>]*>([\s\S]*?)<\/observations>/.exec(m[3]);
    const res = /<results[^>]*format="csv">([\s\S]*?)<\/results>/.exec(m[3]);
    if (!obs || !res) continue;
    const lines = observationLines(obs[1], obs[2]);
    const certified = new Map<string, number>();
    const resultLines = res[1].trim().split(/\r?\n/);
    // The univariate sets list "statistic,value[,note]"; the others "term,statistic,value".
    const withTerm = resultLines[0].startsWith('term,');
    for (const line of resultLines.slice(1)) {
      const cells = line.split(',');
      if (withTerm) certified.set(`${cells[0]}|${cells[1]}`, num(cells[2]));
      else certified.set(cells[0], num(cells[1]));
    }
    out.push({ id: m[1], method: m[2], columns: lines[0].split(','), rows: lines.slice(1).map((l) => l.split(',').map(num)), certified });
  }
  return out;
}

/** NIST's difficulty classes of the datasets we run (lower, average, higher). */
const DIFFICULTY: Record<string, 'lower' | 'average' | 'higher'> = {
  PiDigits: 'lower', Lottery: 'lower', Lew: 'lower', Mavro: 'lower', Michelso: 'lower', NumAcc1: 'lower', NumAcc2: 'average', NumAcc3: 'average', NumAcc4: 'higher',
  SiRstv: 'lower', SmLs01: 'lower', SmLs02: 'lower', SmLs03: 'lower', SmLs04: 'average', SmLs05: 'average', SmLs06: 'average', AtmWtAg: 'average', SmLs07: 'higher', SmLs08: 'higher', SmLs09: 'higher',
  Norris: 'lower', Pontius: 'lower', NoInt1: 'average', NoInt2: 'average', Filip: 'higher', Longley: 'higher',
  Wampler1: 'higher', Wampler2: 'higher', Wampler3: 'higher', Wampler4: 'higher', Wampler5: 'higher',
};

/** The coefficients a linear set certifies, B0 (when it has an intercept), B1, ... */
const terms = (d: Dataset): string[] => [...d.certified.keys()].filter((k) => /^B\d+\|estimate$/.test(k)).map((k) => k.split('|')[0]);

/**
 * How the app fits a linear set: with procedure lm, y = B0 + B1 x, y = B1 x (through the origin) or a polynomial in x (Pontius, Filip,
 * Wampler1-5: options.degree); with procedure multiple_lm, several predictors (Longley).
 */
function linearForm(d: Dataset): 'lm' | 'origin' | 'multiple' {
  if (!terms(d).includes('B0')) return 'origin';
  return d.columns.length === 2 ? 'lm' : 'multiple';
}

interface Row {
  dataset: string;
  quantity: string;
  certified: number;
  got: number;
  lre: number;
}

const rows: Row[] = [];
const notes: string[] = [];

/** The log relative error, 15 at most (all the digits the certified value has). */
export function lre(got: number, certified: number): number {
  if (!Number.isFinite(got) || !Number.isFinite(certified)) return got === certified ? 15 : 0;
  const err = certified === 0 ? Math.abs(got) : Math.abs(got - certified) / Math.abs(certified);
  return err === 0 ? 15 : Math.min(15, -Math.log10(err));
}

const record = (dataset: string, quantity: string, certified: number, got: unknown): void => {
  const value = typeof got === 'number' ? got : Number.NaN;
  rows.push({ dataset, quantity, certified, got: value, lre: Number.isNaN(value) ? 0 : lre(value, certified) });
};

/** F of a regression. An exact fit (Wampler1, Wampler2) has an infinite certified F, which no finite F approaches in digits: it is left out, with a note. */
const recordF = (d: Dataset, got: unknown): void => {
  const f = d.certified.get('regression|f_statistic')!;
  if (Number.isFinite(f)) record(d.id, 'F', f, got);
  else notes.push(`${d.id}: the certified F is infinite (an exact fit); R gave ${String(got)}, not compared`);
};

async function run(request: unknown): Promise<Record<string, unknown>> {
  const res = await fetch(`${SERVER}/v1/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(request) });
  expect(res.ok).toBe(true);
  return (await res.json()) as Record<string, unknown>;
}

const levelOptions = { level: 0.95, normality: false, lognormality: false };

describe.skipIf(!SERVER)('NIST StRD', () => {
  const sets = SERVER ? readDatasets(readFileSync(XML, 'utf8')) : [];
  const byMethod = (method: string) => sets.filter((d) => d.method === method && DIFFICULTY[d.id] !== undefined);
  let server = '';
  let provenance: Record<string, unknown> = {};

  it('reads the file', () => {
    expect(sets.length).toBeGreaterThan(50);
  });

  it('summary statistics: mean, SD and the number of values of the univariate sets', async () => {
    for (const d of byMethod('univariate')) {
      const reply = await run({ protocol: STATS_PROTOCOL, procedure: 'descriptive', options: levelOptions, input: { design: 'columns', groups: [{ id: 'y', values: d.rows.map((r) => r[0]) }] } });
      provenance = (reply.provenance as Record<string, unknown>) ?? provenance;
      const stats = ((reply.results as Array<{ stats: Record<string, unknown> }>)[0]).stats;
      record(d.id, 'mean', d.certified.get('mean')!, stats.mean);
      record(d.id, 'standard deviation', d.certified.get('sample_standard_deviation')!, stats.sd);
      record(d.id, 'number of values', d.certified.get('number_of_observations')!, stats.n);
    }
  }, 60000);

  it('one-way ANOVA: F, both degrees of freedom and eta squared (= R squared)', async () => {
    for (const d of byMethod('one_way_anova')) {
      const groups = new Map<number, number[]>();
      for (const [g, y] of d.rows) groups.set(g, [...(groups.get(g) ?? []), y]);
      const reply = await run({
        protocol: STATS_PROTOCOL,
        procedure: 'anova',
        options: { ...levelOptions, postHoc: 'none', variances: 'classic' },
        input: { design: 'multi-group', groups: [...groups].map(([g, values]) => ({ id: `g${g}`, values })) },
      });
      const r = (reply.results as Array<{ statistic?: { value: unknown; df: unknown[] }; effect?: { value: unknown }; unavailable?: string }>)[0];
      // A dataset R gives no test for is counted as no value (0 digits), with the reason of R in the notes.
      if (!r.statistic) notes.push(`${d.id}: R gave no test (${r.unavailable ?? JSON.stringify(reply.errors)})`);
      record(d.id, 'F', d.certified.get('between|f_statistic')!, r.statistic?.value);
      record(d.id, 'df between', d.certified.get('between|degrees_of_freedom')!, r.statistic?.df[0]);
      record(d.id, 'df within', d.certified.get('within|degrees_of_freedom')!, r.statistic?.df[1]);
      record(d.id, 'R squared', d.certified.get('|r_squared')!, r.effect?.value);
    }
  }, 120000);

  it('linear regression (procedure lm): the line, the line through the origin and the polynomials; estimates, standard errors, sigma, R squared and the analysis of variance', async () => {
    for (const d of byMethod('linear_regression').filter((s) => linearForm(s) !== 'multiple')) {
      const origin = linearForm(d) === 'origin';
      const degree = terms(d).length - 1;
      const reply = await run({
        protocol: STATS_PROTOCOL,
        procedure: 'lm',
        options: { level: 0.95, ...(origin ? { origin: true } : {}), ...(degree > 1 ? { degree } : {}) },
        input: { design: 'xy', series: [{ id: 's', x: d.rows.map((r) => r[1]), y: d.rows.map((r) => r[0]) }] },
      });
      const r = (reply.results as Array<{ coefficients?: Array<{ estimate: unknown; se: unknown }>; anova?: Array<{ df: unknown; sumSq: unknown; meanSq: unknown; statistic: unknown }>; rSquared?: unknown; sigma?: unknown; unavailable?: string }>)[0];
      if (r.unavailable) notes.push(`${d.id}: R gave no fit (${r.unavailable})`);
      // Through the origin R, like NIST, gives R squared and the regression sum of squares about 0, not about the mean.
      terms(d).forEach((t, i) => {
        record(d.id, `${t} estimate`, d.certified.get(`${t}|estimate`)!, r.coefficients?.[i].estimate);
        record(d.id, `${t} standard error`, d.certified.get(`${t}|standard_error`)!, r.coefficients?.[i].se);
      });
      record(d.id, 'residual standard deviation', d.certified.get('|residual_standard_deviation')!, r.sigma);
      record(d.id, 'R squared', d.certified.get('|r_squared')!, r.rSquared);
      record(d.id, 'regression df', d.certified.get('regression|degrees_of_freedom')!, r.anova?.[0].df);
      record(d.id, 'regression sum of squares', d.certified.get('regression|sum_of_squares')!, r.anova?.[0].sumSq);
      record(d.id, 'regression mean square', d.certified.get('regression|mean_square')!, r.anova?.[0].meanSq);
      recordF(d, r.anova?.[0].statistic);
      record(d.id, 'residual df', d.certified.get('residual|degrees_of_freedom')!, r.anova?.[1].df);
      record(d.id, 'residual sum of squares', d.certified.get('residual|sum_of_squares')!, r.anova?.[1].sumSq);
      record(d.id, 'residual mean square', d.certified.get('residual|mean_square')!, r.anova?.[1].meanSq);
    }
  }, 60000);

  it('multiple regression (procedure multiple_lm): estimates, standard errors, sigma, R squared, F and its degrees of freedom', async () => {
    for (const d of byMethod('linear_regression').filter((s) => linearForm(s) === 'multiple')) {
      const y = d.rows.map((r) => r[0]);
      const predictors = d.columns.slice(1).map((name, j) => ({ id: name, values: d.rows.map((r) => r[j + 1]) }));
      const reply = await run({
        protocol: STATS_PROTOCOL,
        procedure: 'multiple_lm',
        options: { level: 0.95, dependent: 'y', predictors: predictors.map((p) => p.id) },
        input: { design: 'variables', variables: [{ id: 'y', values: y }, ...predictors] },
      });
      const r = (reply.results as Array<{
        coefficients?: Array<{ estimate: unknown; se: unknown }>;
        rSquared?: unknown;
        sigma?: unknown;
        fTest?: { statistic: unknown; df1: unknown; df2: unknown };
        unavailable?: string;
        aliased?: string[];
      }>)[0];
      if (r.unavailable) notes.push(`${d.id}: R gave no fit (${r.unavailable}${r.aliased ? `: ${r.aliased.join(', ')}` : ''})`);
      terms(d).forEach((t, i) => {
        record(d.id, `${t} estimate`, d.certified.get(`${t}|estimate`)!, r.coefficients?.[i].estimate);
        record(d.id, `${t} standard error`, d.certified.get(`${t}|standard_error`)!, r.coefficients?.[i].se);
      });
      record(d.id, 'residual standard deviation', d.certified.get('|residual_standard_deviation')!, r.sigma);
      record(d.id, 'R squared', d.certified.get('|r_squared')!, r.rSquared);
      recordF(d, r.fTest?.statistic);
      record(d.id, 'regression df', d.certified.get('regression|degrees_of_freedom')!, r.fTest?.df1);
      record(d.id, 'residual df', d.certified.get('residual|degrees_of_freedom')!, r.fTest?.df2);
    }
  }, 60000);

  it('agrees to 9 digits on every easy and average dataset (the hard ones are reported)', async () => {
    const res = await fetch(`${SERVER}/version`);
    server = JSON.stringify(await res.json());
    const failed = rows.filter((r) => DIFFICULTY[r.dataset] !== 'higher' && r.lre < 9);
    notes.push(`Below 9 digits on an easy or average dataset: ${failed.length}`);
    if (process.env.STRD_REPORT) writeFileSync(process.env.STRD_REPORT, report(rows, notes, server, provenance, sets.length));
    expect(failed.map((r) => `${r.dataset} ${r.quantity}: ${r.lre.toFixed(1)}`)).toEqual([]);
  });
});

const digits = (x: number): string => (Number.isNaN(x) ? 'no value' : x.toFixed(1));

function report(all: Row[], extra: string[], server: string, prov: Record<string, unknown>, total: number): string {
  const s = JSON.parse(server) as { r?: { version?: string; date?: string; platform?: string; lapack?: string }; machine?: { os?: string; cpu?: string } };
  const pk = (prov.packages ?? {}) as Record<string, string>;
  const datasets = [...new Set(all.map((r) => r.dataset))];
  const lines = [
    '# OctavaPlot against the NIST Statistical Reference Datasets',
    '',
    `Run on ${new Date().toISOString().slice(0, 10)} by \`src/model/inference/strd.test.ts\` against the R server of the app (\`scripts/plumber2.R\`).`,
    '',
    `- R ${s.r?.version} (${s.r?.date}), ${s.r?.platform}, LAPACK ${s.r?.lapack}; packages: stats ${pk.stats}, rstatix ${pk.rstatix}, plumber2 ${pk.plumber2}, jsonlite ${pk.jsonlite}.`,
    `- ${s.machine?.os}; ${s.machine?.cpu}.`,
    `- Data and certified values: the compact StRD file (${total} datasets in all), NIST Statistical Reference Datasets, https://www.itl.nist.gov/div898/strd/ . ${datasets.length} datasets were run.`,
    '- Measure: log relative error, LRE = -log10(|x - c| / |c|), at most 15 (all the digits of the certified value). Required: 9 for the easy and average datasets; the hard ones are reported.',
    ...extra.map((e) => `- ${e}.`),
    '',
    '## Smallest agreement per dataset',
    '',
    '| Dataset | NIST difficulty | Values compared | Fewest digits | Where |',
    '|---|---|---|---|---|',
    ...datasets.map((d) => {
      const own = all.filter((r) => r.dataset === d);
      const worst = own.reduce((a, b) => (b.lre < a.lre ? b : a));
      return `| ${d} | ${DIFFICULTY[d]} | ${own.length} | ${digits(worst.lre)} | ${worst.quantity} |`;
    }),
    '',
    '## Every value',
    '',
    '| Dataset | Quantity | Certified | OctavaPlot (R) | Digits |',
    '|---|---|---|---|---|',
    ...all.map((r) => `| ${r.dataset} | ${r.quantity} | ${r.certified} | ${r.got} | ${digits(r.lre)} |`),
    '',
    '## Not covered',
    '',
    '- The lag-1 autocorrelation of the univariate sets: the app does not calculate it.',
    '- One-way ANOVA: the sums of squares, the mean squares and the residual standard deviation are not in the reply of the app (F, the degrees of freedom and eta squared, which equals R squared, are compared).',
    '- Multiple regression (Longley): the analysis of variance (sums of squares and mean squares) is not in the reply of the multiple regression (F, its degrees of freedom, R squared and sigma are compared).',
    '- Nonlinear regression: the app fits models of its own (dose-response curves, the hyperbola, exponential decay and growth), not the models of the NIST sets. MCMC: the app has none.',
    '',
  ];
  return lines.join('\n');
}
