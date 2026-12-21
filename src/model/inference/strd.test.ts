import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as nodeUrl from 'node:url';
import { describe, expect, it } from 'vitest';
import { STATS_PROTOCOL } from './rReply';

/**
 * The statistics of OctavaPlot against the certified values of the NIST Statistical Reference Datasets (StRD): univariate summary
 * statistics, one-way ANOVA and linear regression (the line, through the origin, polynomial and multiple), calculated by the R server (scripts/plumber2.R) as the app calls it;
 * and nonlinear regression: the fitting function of the server on every NIST model from both NIST starts (with STRD_RSCRIPT), and Misra1d, which is
 * the hyperbola of the app, through a request of the app.
 *
 * It runs only when STRD_R_URL is given, so CI needs no R:
 *   STRD_R_URL     a running server, for example http://127.0.0.1:51001 (the same call as /api/stats/v1/run behind the proxy)
 *   STRD_XML       optional: another compact StRD file (the default is fixtures/NIST_StRD.xml: for each dataset the data, the
 *                  certified values and the NIST URL and SHA-256 of the original file)
 *   STRD_REPORT    optional: where to write the report (a markdown table with the digits agreed for every value)
 *   STRD_RSCRIPT   optional: Rscript, to fit the 27 nonlinear sets with nl_fit of scripts/plumber2.R (fixtures/strdNonlinear.R sources it)
 *
 * The measure is NIST's: the log relative error, LRE = -log10(|x - c| / |c|) (-log10|x| when c is 0), at most 15 (all digits of
 * the certified value). The easy and average datasets but the nonlinear ones must agree to 9 digits; the hard ones are reported (their values cannot be held to more
 * digits than a double has: near 1e12 the spacing of doubles is 1.2e-4, and the spread of the values there is 0.1). What the app does not do is
 * listed in the report as not covered: MCMC, and the lag-1 autocorrelation of the univariate sets. The nonlinear sets are held to the right minimum
 * (NONLINEAR_DIGITS) when a fit converges; a start that does not converge is reported.
 */

const XML = process.env.STRD_XML ?? nodeUrl.fileURLToPath(new URL('./fixtures/NIST_StRD.xml', import.meta.url));
const SERVER = process.env.STRD_R_URL;
const RSCRIPT = process.env.STRD_RSCRIPT;

interface Dataset {
  id: string;
  method: string;
  columns: string[];
  rows: number[][];
  certified: Map<string, number>;
  /** NIST's starting values of a nonlinear set: start 1, start 2. */
  starts: Array<Record<string, number>>;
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
    const starts: Array<Record<string, number>> = [];
    const sv = /<starting_values format="csv">([\s\S]*?)<\/starting_values>/.exec(m[3]);
    for (const line of sv ? sv[1].trim().split(/\r?\n/).slice(1) : []) {
      const [set, parameter, value] = line.split(',');
      (starts[Number(set) - 1] ??= {})[parameter] = num(value);
    }
    out.push({ id: m[1], method: m[2], columns: lines[0].split(','), rows: lines.slice(1).map((l) => l.split(',').map(num)), certified, starts });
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

/**
 * The nonlinear sets: NIST's model of each, written here as the right-hand side of an R formula of y (Nelson: of log y), and NIST's difficulty. The
 * transcription is checked by the residual sum of squares at the certified estimates, which must agree with the certified one.
 */
const NONLINEAR: Record<string, { rhs: string; difficulty: 'lower' | 'average' | 'higher'; logY?: boolean }> = {
  Misra1a: { rhs: 'b1 * (1 - exp(-b2 * x))', difficulty: 'lower' },
  Chwirut2: { rhs: 'exp(-b1 * x) / (b2 + b3 * x)', difficulty: 'lower' },
  Chwirut1: { rhs: 'exp(-b1 * x) / (b2 + b3 * x)', difficulty: 'lower' },
  Lanczos3: { rhs: 'b1 * exp(-b2 * x) + b3 * exp(-b4 * x) + b5 * exp(-b6 * x)', difficulty: 'lower' },
  Gauss1: { rhs: 'b1 * exp(-b2 * x) + b3 * exp(-(x - b4)^2 / b5^2) + b6 * exp(-(x - b7)^2 / b8^2)', difficulty: 'lower' },
  Gauss2: { rhs: 'b1 * exp(-b2 * x) + b3 * exp(-(x - b4)^2 / b5^2) + b6 * exp(-(x - b7)^2 / b8^2)', difficulty: 'lower' },
  DanWood: { rhs: 'b1 * x^b2', difficulty: 'lower' },
  Misra1b: { rhs: 'b1 * (1 - (1 + b2 * x / 2)^(-2))', difficulty: 'lower' },
  Kirby2: { rhs: '(b1 + b2 * x + b3 * x^2) / (1 + b4 * x + b5 * x^2)', difficulty: 'average' },
  Hahn1: { rhs: '(b1 + b2 * x + b3 * x^2 + b4 * x^3) / (1 + b5 * x + b6 * x^2 + b7 * x^3)', difficulty: 'average' },
  Nelson: { rhs: 'b1 - b2 * x1 * exp(-b3 * x2)', difficulty: 'average', logY: true },
  MGH17: { rhs: 'b1 + b2 * exp(-x * b4) + b3 * exp(-x * b5)', difficulty: 'average' },
  Lanczos1: { rhs: 'b1 * exp(-b2 * x) + b3 * exp(-b4 * x) + b5 * exp(-b6 * x)', difficulty: 'average' },
  Lanczos2: { rhs: 'b1 * exp(-b2 * x) + b3 * exp(-b4 * x) + b5 * exp(-b6 * x)', difficulty: 'average' },
  Gauss3: { rhs: 'b1 * exp(-b2 * x) + b3 * exp(-(x - b4)^2 / b5^2) + b6 * exp(-(x - b7)^2 / b8^2)', difficulty: 'average' },
  Misra1c: { rhs: 'b1 * (1 - (1 + 2 * b2 * x)^(-0.5))', difficulty: 'average' },
  Misra1d: { rhs: 'b1 * b2 * x * (1 + b2 * x)^(-1)', difficulty: 'average' },
  Roszman1: { rhs: 'b1 - b2 * x - atan(b3 / (x - b4)) / pi', difficulty: 'average' },
  ENSO: { rhs: 'b1 + b2 * cos(2 * pi * x / 12) + b3 * sin(2 * pi * x / 12) + b5 * cos(2 * pi * x / b4) + b6 * sin(2 * pi * x / b4) + b8 * cos(2 * pi * x / b7) + b9 * sin(2 * pi * x / b7)', difficulty: 'average' },
  MGH09: { rhs: 'b1 * (x^2 + x * b2) / (x^2 + x * b3 + b4)', difficulty: 'higher' },
  Thurber: { rhs: '(b1 + b2 * x + b3 * x^2 + b4 * x^3) / (1 + b5 * x + b6 * x^2 + b7 * x^3)', difficulty: 'higher' },
  BoxBOD: { rhs: 'b1 * (1 - exp(-b2 * x))', difficulty: 'higher' },
  Rat42: { rhs: 'b1 / (1 + exp(b2 - b3 * x))', difficulty: 'higher' },
  MGH10: { rhs: 'b1 * exp(b2 / (x + b3))', difficulty: 'higher' },
  Eckerle4: { rhs: '(b1 / b2) * exp(-0.5 * ((x - b3) / b2)^2)', difficulty: 'higher' },
  Rat43: { rhs: 'b1 / ((1 + exp(b2 - b3 * x))^(1 / b4))', difficulty: 'higher' },
  Bennett5: { rhs: 'b1 * (b2 + x)^(-1 / b3)', difficulty: 'higher' },
};

/**
 * A fit the server reports must be the right minimum: every estimate of a converged fit to at least this many digits. A different minimum agrees to 1 digit
 * or none; the convergence tolerance of nls leaves 4 to 8 on the right one (ENSO b8, poorly determined, about 4), so 3 does not depend on the platform.
 */
const NONLINEAR_DIGITS = 3;

/** The values of the nonlinear sets, by start (they are not held to the 9 digits of the linear ones), and what did not converge. */
const nlRows: Array<Row & { start: string }> = [];
const nlFits: Array<{ dataset: string; start: string; converged: boolean; port: boolean; iterations?: number; error?: string }> = [];

interface NlFit {
  estimate?: Record<string, number>;
  se?: Record<string, number>;
  rss?: number;
  sigma?: number;
  df?: number;
  port?: boolean;
  iterations?: number;
  error?: string;
}

const recordNl = (dataset: string, start: string, quantity: string, certified: number, got: unknown): void => {
  const value = typeof got === 'number' ? got : Number.NaN;
  nlRows.push({ dataset, start, quantity, certified, got: value, lre: Number.isNaN(value) ? 0 : lre(value, certified) });
};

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

  it.skipIf(!RSCRIPT)('nonlinear regression: the fitting function of the server (nl_fit) from both of NIST\'s starts; a fit it reports is right', () => {
    const sets27 = sets.filter((d) => d.method === 'nonlinear_regression' && NONLINEAR[d.id]);
    const jobs = sets27.map((d) => {
      const model = NONLINEAR[d.id];
      const data = Object.fromEntries(d.columns.map((c, j) => [c, d.rows.map((r) => (c === 'y' && model.logY ? Math.log(r[j]) : r[j]))]));
      const names = [...d.certified.keys()].filter((k) => /^b\d+\|estimate$/.test(k)).map((k) => k.split('|')[0]);
      return { id: d.id, rhs: model.rhs, data, certified: Object.fromEntries(names.map((b) => [b, d.certified.get(`${b}|estimate`)])), starts: d.starts };
    });
    const dir = mkdtempSync(join(tmpdir(), 'strd-'));
    const jobFile = join(dir, 'jobs.json');
    const outFile = join(dir, 'out.json');
    writeFileSync(jobFile, JSON.stringify(jobs));
    const serverFile = nodeUrl.fileURLToPath(new URL('../../../scripts/plumber2.R', import.meta.url));
    const driver = nodeUrl.fileURLToPath(new URL('./fixtures/strdNonlinear.R', import.meta.url));
    const r = spawnSync(RSCRIPT ?? '', [driver, serverFile, jobFile, outFile], { encoding: 'utf8', timeout: 300000 });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(readFileSync(outFile, 'utf8')) as Array<{ id: string; rssAtCertified: number; fits: NlFit[] }>;
    expect(out.length).toBe(27);
    const wrong: string[] = [];
    for (const res of out) {
      const d = sets27.find((s) => s.id === res.id)!;
      const job = jobs.find((j) => j.id === res.id)!;
      // The model as written here: its residual sum of squares at the certified estimates is the certified one, to 6 digits, or (an exact fit,
      // Lanczos1, where the estimates rounded to 11 digits leave more than the certified 1e-25) within 1e-12 of the sum of squares of y.
      const rss = d.certified.get('|residual_sum_of_squares')!;
      const scale = Math.max(rss, 1e-12 * (job.data.y ?? []).reduce((a, v) => a + v * v, 0));
      expect(Math.abs(res.rssAtCertified - rss) / scale, `${d.id}: the model as written`).toBeLessThan(1e-6);
      // NIST gives Rat43 9 degrees of freedom, but 15 observations less 4 parameters are 11, and its own residual standard deviation is sqrt(RSS / 11).
      const certifiedDf = d.certified.get('|degrees_of_freedom')!;
      const k = Object.keys(job.certified).length;
      const ownDf = d.rows.length - k;
      const dfRight = certifiedDf === ownDf;
      const sdAgrees = lre(Math.sqrt(rss / ownDf), d.certified.get('|residual_standard_deviation')!) > 8;
      if (!dfRight) notes.push(`${d.id}: NIST gives ${certifiedDf} residual degrees of freedom, but ${d.rows.length} observations less ${k} parameters are ${ownDf}${sdAgrees ? `, and its own residual standard deviation is the square root of its residual sum of squares over ${ownDf}` : ''}; the degrees of freedom are not compared`);
      res.fits.forEach((fit, i) => {
        const start = `start ${i + 1}`;
        nlFits.push({ dataset: d.id, start, converged: !fit.error, port: fit.port === true, iterations: fit.iterations, error: fit.error });
        if (fit.error) return;
        for (const b of Object.keys(job.certified)) {
          recordNl(d.id, start, `${b} estimate`, d.certified.get(`${b}|estimate`)!, fit.estimate?.[b]);
          recordNl(d.id, start, `${b} standard error`, d.certified.get(`${b}|standard_error`)!, fit.se?.[b]);
          const got = fit.estimate?.[b];
          if (typeof got !== 'number' || lre(got, d.certified.get(`${b}|estimate`)!) < NONLINEAR_DIGITS) wrong.push(`${d.id} ${start} ${b}: ${String(got)}`);
        }
        recordNl(d.id, start, 'residual sum of squares', d.certified.get('|residual_sum_of_squares')!, fit.rss);
        recordNl(d.id, start, 'residual standard deviation', d.certified.get('|residual_standard_deviation')!, fit.sigma);
        if (dfRight) recordNl(d.id, start, 'residual df', certifiedDf, fit.df);
      });
    }
    expect(wrong).toEqual([]);
    // Lanczos2 and Lanczos3 from start 2 stop at their minimum without meeting the tolerance of nls (data of 5 digits): the server takes the last iterate (contract 44).
    for (const id of ['Lanczos2', 'Lanczos3']) expect(nlFits.find((f) => f.dataset === id && f.start === 'start 2')?.converged, `${id} start 2`).toBe(true);
  }, 300000);

  it('nonlinear regression through the app: Misra1d is the hyperbola of the app (Bmax = b1, Kd = 1 / b2), from the starting values of the app', async () => {
    const d = sets.find((s) => s.id === 'Misra1d')!;
    const reply = await run({
      protocol: STATS_PROTOCOL,
      procedure: 'nonlinear',
      options: { level: 0.95, model: 'hyperbola', xScale: 'conc' },
      input: { design: 'xy', series: [{ id: 's', x: d.rows.map((r) => r[1]), y: d.rows.map((r) => r[0]) }] },
    });
    const g = (reply.results as Array<{ coefficients?: Array<{ estimate: unknown; se: unknown }>; sumSq?: unknown; sigma?: unknown; df?: unknown; unavailable?: string }>)[0];
    if (g.unavailable) notes.push(`Misra1d (the hyperbola of the app): R gave no fit (${g.unavailable})`);
    const b1 = d.certified.get('b1|estimate')!;
    const b2 = d.certified.get('b2|estimate')!;
    const set = 'Misra1d, hyperbola of the app';
    recordNl(set, 'the app', 'Bmax estimate (b1)', b1, g.coefficients?.[0].estimate);
    recordNl(set, 'the app', 'Bmax standard error', d.certified.get('b1|standard_error')!, g.coefficients?.[0].se);
    // Kd = 1 / b2; its asymptotic standard error is that of b2 times |d Kd / d b2| = 1 / b2² (the covariance of a reparametrised fit at the same minimum).
    recordNl(set, 'the app', 'Kd estimate (1 / b2)', 1 / b2, g.coefficients?.[1].estimate);
    recordNl(set, 'the app', 'Kd standard error', d.certified.get('b2|standard_error')! / (b2 * b2), g.coefficients?.[1].se);
    recordNl(set, 'the app', 'residual sum of squares', d.certified.get('|residual_sum_of_squares')!, g.sumSq);
    recordNl(set, 'the app', 'residual standard deviation', d.certified.get('|residual_standard_deviation')!, g.sigma);
    recordNl(set, 'the app', 'residual df', d.certified.get('|degrees_of_freedom')!, g.df);
    expect(nlRows.filter((r) => r.dataset === set && r.lre < NONLINEAR_DIGITS).map((r) => r.quantity)).toEqual([]);
  });

  it('agrees to 9 digits on every easy and average dataset (the hard ones are reported)', async () => {
    const res = await fetch(`${SERVER}/version`);
    server = JSON.stringify(await res.json());
    const failed = rows.filter((r) => DIFFICULTY[r.dataset] !== 'higher' && r.lre < 9);
    notes.push(`Below 9 digits on an easy or average dataset: ${failed.length}`);
    if (process.env.STRD_REPORT) writeFileSync(process.env.STRD_REPORT, report(rows, notes, server, provenance, sets.length, nlRows, nlFits));
    expect(failed.map((r) => `${r.dataset} ${r.quantity}: ${r.lre.toFixed(1)}`)).toEqual([]);
  });
});

const digits = (x: number): string => (Number.isNaN(x) ? 'no value' : x.toFixed(1));

function report(all: Row[], extra: string[], server: string, prov: Record<string, unknown>, total: number, nl: typeof nlRows, fits: typeof nlFits): string {
  const s = JSON.parse(server) as { r?: { version?: string; date?: string; platform?: string; lapack?: string }; machine?: { os?: string; cpu?: string } };
  const pk = (prov.packages ?? {}) as Record<string, string>;
  const datasets = [...new Set(all.map((r) => r.dataset))];
  const nonlinearSets = new Set(fits.map((f) => f.dataset)).size;
  const lines = [
    '# OctavaPlot against the NIST Statistical Reference Datasets',
    '',
    `Run on ${new Date().toISOString().slice(0, 10)} by \`src/model/inference/strd.test.ts\` against the R server of the app (\`scripts/plumber2.R\`).`,
    '',
    `- R ${s.r?.version} (${s.r?.date}), ${s.r?.platform}, LAPACK ${s.r?.lapack}; packages: stats ${pk.stats}, rstatix ${pk.rstatix}, plumber2 ${pk.plumber2}, jsonlite ${pk.jsonlite}.`,
    `- ${s.machine?.os}; ${s.machine?.cpu}.`,
    `- Data and certified values: the compact StRD file (${total} datasets in all), NIST Statistical Reference Datasets, https://www.itl.nist.gov/div898/strd/ . ${datasets.length + nonlinearSets} datasets were run${nonlinearSets > 0 ? ` (${nonlinearSets} of them nonlinear)` : ''}.`,
    '- Measure: log relative error, LRE = -log10(|x - c| / |c|), at most 15 (all the digits of the certified value). Required: 9 for the easy and average datasets (but the nonlinear ones: see their section); the hard ones are reported.',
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
    ...nonlinearReport(nl, fits),
    '## Not covered',
    '',
    '- The lag-1 autocorrelation of the univariate sets: the app does not calculate it.',
    '- One-way ANOVA: the sums of squares, the mean squares and the residual standard deviation are not in the reply of the app (F, the degrees of freedom and eta squared, which equals R squared, are compared).',
    '- Multiple regression (Longley): the analysis of variance (sums of squares and mean squares) is not in the reply of the multiple regression (F, its degrees of freedom, R squared and sigma are compared).',
    ...(fits.length > 0
      ? ['- Nonlinear regression: the app fits models of its own (dose-response curves, the hyperbola, exponential decay and growth). Of the NIST models only Misra1d is one of them (the hyperbola); the others are fitted with the fitting function of the server, not through a request of the app.']
      : ['- Nonlinear regression: not run (STRD_RSCRIPT was not given).']),
    '- MCMC: the app has none.',
    '',
  ];
  return lines.join('\n');
}

/** The nonlinear sets in the report: each start with whether it converged and its fewest digits, then every value. */
function nonlinearReport(nl: typeof nlRows, fits: typeof nlFits): string[] {
  if (nl.length === 0 && fits.length === 0) return [];
  const fewest = (dataset: string, start: string) => {
    const own = nl.filter((r) => r.dataset === dataset && r.start === start);
    return own.length === 0 ? undefined : own.reduce((a, b) => (b.lre < a.lre ? b : a));
  };
  const app = [...new Set(nl.filter((r) => r.start === 'the app').map((r) => r.dataset))];
  return [
    '## Nonlinear regression',
    '',
    `Each NIST nonlinear set fitted by the fitting function of the server (\`nl_fit\`: stats::nls, Gauss-Newton, at most 500 iterations, then the port algorithm if that fails), from NIST's start 1 (far from the solution) and start 2 (near it), as \`src/model/inference/fixtures/strdNonlinear.R\` calls it. A fit the server reports must have every estimate right to ${NONLINEAR_DIGITS} digits; a start from which it does not converge is reported, not counted as wrong (the app then says that the fit did not converge). Misra1d is also fitted through a request of the app, as its hyperbola, from the starting values of the app.`,
    '',
    '| Dataset | NIST difficulty | Start | Converged | Fewest digits | Where |',
    '|---|---|---|---|---|---|',
    ...fits.map((f) => {
      const w = fewest(f.dataset, f.start);
      const how = f.converged ? `yes${f.port ? ' (port)' : ''}${f.iterations !== undefined ? `, ${f.iterations} iterations` : ''}` : `no: ${(f.error ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ')}`;
      return `| ${f.dataset} | ${NONLINEAR[f.dataset]?.difficulty ?? ''} | ${f.start} | ${how} | ${w ? digits(w.lre) : ''} | ${w?.quantity ?? ''} |`;
    }),
    ...app.map((d) => {
      const w = fewest(d, 'the app');
      return `| ${d} | average | the app | ${w && w.lre > 0 ? 'yes' : 'no'} | ${w ? digits(w.lre) : ''} | ${w?.quantity ?? ''} |`;
    }),
    '',
    '### Every nonlinear value',
    '',
    '| Dataset | Start | Quantity | Certified | OctavaPlot (R) | Digits |',
    '|---|---|---|---|---|---|',
    ...nl.map((r) => `| ${r.dataset} | ${r.start} | ${r.quantity} | ${r.certified} | ${r.got} | ${digits(r.lre)} |`),
    '',
  ];
}
