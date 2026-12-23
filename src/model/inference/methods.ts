/**
 * The Interpretation of an analysis calculated by R, in two parts: the results (what came out, for each column) and the
 * methods (what was done, with what), whose citations [1], [2] are numbered in order of first appearance and listed in
 * Vancouver style.
 */
/**
 * Text with some words in bold: the names of the columns (as in the table) and the values chosen in Options (the test
 * value, the sides, the confidence level), which are what the reader should be able to find at a glance.
 */
export type Rich = Array<string | { bold: string }>;

/** A bold piece of a Rich text. */
export const b = (text: string | number): { bold: string } => ({ bold: String(text) });

/** A tagged template that makes a Rich text: r`${b(name)} (n = ${n}): …`. Numbers and texts are plain, b() is bold. */
export function r(strings: TemplateStringsArray, ...values: Array<string | number | { bold: string }>): Rich {
  const out: Rich = [];
  strings.forEach((s, i) => {
    if (s) out.push(s);
    const v = values[i];
    if (v === undefined) return;
    out.push(typeof v === 'number' ? String(v) : v);
  });
  return out;
}

/** The sentence of the methods about the adjustment of the p-values of `tested` columns or comparisons; none when only one was tested. */
export function adjustmentMethods(adjust: PAdjust, tested: number, unit: 'column' | 'comparison' | 'series'): Rich[] {
  if (tested < 2) return [];
  return [
    adjust !== 'none'
      ? r`The p-values were adjusted for the ${tested} ${unit === 'series' ? 'series' : `${unit}s`} tested by ${b(ADJUST_INFO[adjust].label.replace(/ \(.*\)$/, ''))}, which controls the ${ADJUST_INFO[adjust].controls}, and the verdicts use the adjusted p-values.`
      : [`The p-values were not adjusted for the ${tested} ${unit === 'series' ? 'series' : `${unit}s`} tested.`],
  ];
}

/** Rich texts one after the other, a space between. */
const joinRich = (parts: ReadonlyArray<Rich>): Rich => parts.flatMap((p, i) => (i === 0 ? p : [' ', ...p]));

/** A Rich text as plain text (for the clipboard and for tests). */
export const plain = (t: Rich): string => t.map((s) => (typeof s === 'string' ? s : s.bold)).join('');

/** A group of results under a bold heading: one item for each column (a list when there are several, a line when there is one). */
interface ResultBlock {
  heading: Rich;
  items: Rich[];
}

import type { NormalityResult } from './rReply';
import type { PAdjust } from '../types';
import { citeMethods } from './references/citations';
import { ADJUST_INFO } from './pvalues/adjust';
import { normalityMethods } from './normality';

/**
 * The Interpretation of an analysis calculated by R, in two parts: the results (what came out, for each column, in blocks)
 * and the methods (what was done, with what), whose citations [1], [2] are numbered in order of first appearance and
 * listed in Vancouver style.
 */
export interface Interpretation {
  results: ResultBlock[];
  methods: Rich;
  references: string[];
}

/** What R said about itself in a reply: the versions of R and of the packages, and when it answered. */
export interface Software {
  r?: string;
  time?: string;
  packages: Record<string, string>;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The date of an answer as Vancouver writes a date of access: "2026 Nov 28" (empty when there is none). */
function citedDate(time: string | undefined): { year: string; cited: string } {
  const d = time ? new Date(time) : null;
  if (!d || Number.isNaN(d.getTime())) return { year: '', cited: '' };
  return { year: String(d.getUTCFullYear()), cited: `${d.getUTCFullYear()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}` };
}

/**
 * The sentence that says what the analyses were performed with, with its numbered citations, and the references it cites:
 * R first and then, when the analysis used it, the rstatix package.
 */
function softwareMethods(sw: Software, usesRstatix: boolean, usesSurvival = false, usesMixed: boolean | 'lme4' = false, usesLmtest = false, usesNlme = false, offset = 0): { sentence: string; references: string[] } {
  const { year, cited } = citedDate(sw.time);
  const when = year ? `${year}${cited ? ` [cited ${cited}]` : ''}` : '';
  const references: string[] = [];
  const parts: string[] = [];
  const rVersion = sw.r;
  references.push(
    `R Core Team. R: a language and environment for statistical computing [Internet]. ${rVersion ? `Version ${rVersion}. ` : ''}Vienna (Austria): R Foundation for Statistical Computing${when ? `; ${when}` : ''}. doi:10.32614/R.manuals. Available from: https://www.R-project.org/`,
  );
  parts.push(`R${rVersion ? ` version ${rVersion}` : ''} [${offset + 1}]`);
  const rstatix = sw.packages.rstatix;
  if (usesRstatix && rstatix && rstatix !== 'not installed') {
    references.push(
      `Kassambara A. rstatix: pipe-friendly framework for basic statistical tests [Internet]. R package version ${rstatix}.${when ? ` ${when}.` : ''} doi:10.32614/CRAN.package.rstatix. Available from: https://rpkgs.datanovia.com/rstatix/`,
    );
    parts.push(`the rstatix package version ${rstatix} [${offset + references.length}]`);
  }
  const survival = sw.packages.survival;
  if (usesSurvival && survival && survival !== 'not installed') {
    references.push(
      `Therneau TM. survival: survival analysis [Internet]. R package version ${survival}.${when ? ` ${when}.` : ''} doi:10.32614/CRAN.package.survival. Available from: https://CRAN.R-project.org/package=survival`,
    );
    parts.push(`the survival package version ${survival} [${offset + references.length}]`);
  }
  const lme4 = sw.packages.lme4;
  const pbkrtest = sw.packages.pbkrtest;
  if (usesMixed && lme4 && lme4 !== 'not installed' && (usesMixed === 'lme4' || (pbkrtest && pbkrtest !== 'not installed'))) {
    references.push('Bates D, Mächler M, Bolker B, Walker S. Fitting linear mixed-effects models using lme4. J Stat Softw. 2015;67(1):1-48. doi:10.18637/jss.v067.i01');
    parts.push(`the lme4 package version ${lme4} [${offset + references.length}]`);
    if (usesMixed !== 'lme4') {
      references.push('Halekoh U, Højsgaard S. A Kenward-Roger approximation and parametric bootstrap methods for tests in linear mixed models: the R package pbkrtest. J Stat Softw. 2014;59(9):1-32. doi:10.18637/jss.v059.i09');
      parts.push(`the pbkrtest package version ${pbkrtest} [${offset + references.length}]`);
    }
  }
  const lmtest = sw.packages.lmtest;
  if (usesLmtest && lmtest && lmtest !== 'not installed') {
    references.push('Zeileis A, Hothorn T. Diagnostic checking in regression relationships. R News. 2002;2(3):7-10. Available from: https://CRAN.R-project.org/doc/Rnews/');
    parts.push(`the lmtest package version ${lmtest} [${offset + references.length}]`);
  }
  const nlme = sw.packages.nlme;
  if (usesNlme && nlme && nlme !== 'not installed') {
    references.push(
      `Pinheiro J, Bates D, R Core Team. nlme: linear and nonlinear mixed effects models [Internet]. R package version ${nlme}.${when ? ` ${when}.` : ''} doi:10.32614/CRAN.package.nlme. Available from: https://CRAN.R-project.org/package=nlme`,
    );
    parts.push(`the nlme package version ${nlme} [${offset + references.length}]`);
  }
  return { sentence: `Analyses were performed through OctavaPlot using ${parts.join(' and ')}.`, references };
}

/**
 * The Interpretation every test assembles the same way: a heading and a bullet for each column or comparison (the caller adds
 * the Shapiro-Wilk results to a bullet with normalityNote), then the methods (the sentences of the test, the Shapiro-Wilk sentence, the
 * software with its numbered citations) and the references.
 */
export function buildInterpretation(p: {
  heading: string;
  items: Rich[];
  /** More blocks of results before and after the main one (a test of several groups: the groups, the test, the post-test). */
  before?: ReadonlyArray<{ heading: string; items: Rich[] }>;
  after?: ReadonlyArray<{ heading: string; items: Rich[] }>;
  /** Every group that may have Shapiro-Wilk results, for the sentence of the methods about them. */
  tested: ReadonlyArray<{ normality?: NormalityResult; lognormality?: NormalityResult }>;
  methods: Rich[];
  software: Software;
  usesRstatix: boolean;
  /** The analysis used the survival package (the log-rank test). */
  usesSurvival?: boolean;
  /** The analysis used the lme4 and pbkrtest packages (the mixed-effects model); 'lme4' when it used lme4 alone (a generalised mixed model). */
  usesMixed?: boolean | 'lme4';
  /** The analysis used the lmtest package (the Durbin-Watson test of the checks of a linear fit). */
  usesLmtest?: boolean;
  /** The analysis used the nlme package (the mixed model with AR(1) errors, the nonlinear mixed model). */
  usesNlme?: boolean;
}): Interpretation {
  // The methods cite the literature first, in order of first appearance; the software sentence that ends them is numbered after it.
  const cited = citeMethods(joinRich([...p.methods, ...normalityMethods(p.tested).map((s): Rich => [s])]));
  const software = softwareMethods(p.software, p.usesRstatix, p.usesSurvival, p.usesMixed, p.usesLmtest, p.usesNlme, cited.references.length);
  return {
    results: [...(p.before ?? []), { heading: p.heading, items: p.items }, ...(p.after ?? [])].map((block) => ({ heading: [b(block.heading)], items: block.items })),
    methods: [...cited.methods, ' ', software.sentence],
    references: [...cited.references, ...software.references],
  };
}

/** The interpretation as one text: Results, Methods and References under their headings (a list as lines with a dash), the references numbered. */
export function interpretationText(i: Interpretation): string {
  const results = i.results.flatMap((block) => [plain(block.heading), ...(block.items.length === 1 ? block.items.map(plain) : block.items.map((item) => `- ${plain(item)}`)), '']);
  return ['Results', ...results, 'Methods', plain(i.methods), ...(i.references.length > 0 ? ['', 'References', ...i.references.map((ref, n) => `${n + 1}. ${ref}`)] : [])].join('\n');
}
