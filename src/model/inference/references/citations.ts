import type { Rich } from '../methods';

/**
 * The literature behind the methods of an Interpretation. A method named in the methods text (by the words of its pattern) is cited at its first mention with a number,
 * [1], [2], ..., in order of first appearance, and listed in Vancouver style under References; the software sentence that ends the methods is numbered after them.
 * Only methods with a reference here are cited; the references were entered from the published articles' details (journal, year, volume, pages, DOI where one is in use).
 */
interface Citation {
  key: string;
  /** The words that name the method (first match only). */
  pattern: RegExp;
  reference: string;
}

const S = "['’]";

const CITATIONS: readonly Citation[] = [
  { key: 'student', pattern: new RegExp(`Student${S}s (?:t )?tests?`), reference: 'Student. The probable error of a mean. Biometrika. 1908;6(1):1-25. doi:10.1093/biomet/6.1.1' },
  { key: 'cohen', pattern: new RegExp(`Cohen${S}s d`), reference: 'Cohen J. Statistical power analysis for the behavioral sciences. 2nd ed. Hillsdale (NJ): Lawrence Erlbaum Associates; 1988.' },
  { key: 'hedgesG', pattern: new RegExp(`Hedges${S} g`), reference: 'Hedges LV. Distribution theory for Glass\'s estimator of effect size and related estimators. J Educ Stat. 1981;6(2):107-28. doi:10.3102/10769986006002107' },
  { key: 'hedgesOlkin', pattern: /Hedges and Olkin/, reference: 'Hedges LV, Olkin I. Statistical methods for meta-analysis. Orlando (FL): Academic Press; 1985.' },
  { key: 'shapiro', pattern: /Shapiro-Wilk/, reference: 'Shapiro SS, Wilk MB. An analysis of variance test for normality (complete samples). Biometrika. 1965;52(3-4):591-611. doi:10.1093/biomet/52.3-4.591' },
  { key: 'welchF', pattern: new RegExp(`Welch${S}s (?:one-way )?(?:ANOVA|F\\b|analysis of variance)`), reference: 'Welch BL. On the comparison of several mean values: an alternative approach. Biometrika. 1951;38(3-4):330-6. doi:10.1093/biomet/38.3-4.330' },
  { key: 'welch', pattern: new RegExp(`Welch(?:${S}s)?\\s+(?:t\\s+)?tests?`), reference: 'Welch BL. The generalization of "Student\'s" problem when several different population variances are involved. Biometrika. 1947;34(1-2):28-35. doi:10.1093/biomet/34.1-2.28' },
  { key: 'satterthwaite', pattern: /Satterthwaite/, reference: 'Satterthwaite FE. An approximate distribution of estimates of variance components. Biometrics Bulletin. 1946;2(6):110-4. doi:10.2307/3002019' },
  { key: 'levene', pattern: /Levene/, reference: 'Levene H. Robust tests for equality of variances. In: Olkin I, editor. Contributions to probability and statistics: essays in honor of Harold Hotelling. Stanford (CA): Stanford University Press; 1960. p. 278-92.' },
  { key: 'brownForsythe', pattern: /Brown-Forsythe/, reference: 'Brown MB, Forsythe AB. Robust tests for the equality of variances. J Am Stat Assoc. 1974;69(346):364-7. doi:10.1080/01621459.1974.10482955' },
  { key: 'fligner', pattern: /Fligner/, reference: 'Fligner MA, Killeen TJ. Distribution-free two-sample tests for scale. J Am Stat Assoc. 1976;71(353):210-3. doi:10.1080/01621459.1976.10481517' },
  { key: 'tukey', pattern: /Tukey/, reference: 'Tukey JW. Comparing individual means in the analysis of variance. Biometrics. 1949;5(2):99-114. doi:10.2307/3001913' },
  { key: 'dunnett', pattern: /Dunnett/, reference: 'Dunnett CW. A multiple comparison procedure for comparing several treatments with a control. J Am Stat Assoc. 1955;50(272):1096-121. doi:10.1080/01621459.1955.10501294' },
  { key: 'gamesHowell', pattern: /Games-Howell/, reference: 'Games PA, Howell JF. Pairwise multiple comparison procedures with unequal n\'s and/or variances: a Monte Carlo study. J Educ Stat. 1976;1(2):113-25. doi:10.3102/10769986001002113' },
  { key: 'dunn', pattern: new RegExp(`Dunn${S}s test|Dunn test`), reference: 'Dunn OJ. Multiple comparisons using rank sums. Technometrics. 1964;6(3):241-52. doi:10.1080/00401706.1964.10490181' },
  { key: 'holm', pattern: /Holm/, reference: 'Holm S. A simple sequentially rejective multiple test procedure. Scand J Stat. 1979;6(2):65-70.' },
  { key: 'benjamini', pattern: /Benjamini/, reference: 'Benjamini Y, Hochberg Y. Controlling the false discovery rate: a practical and powerful approach to multiple testing. J R Stat Soc Series B Stat Methodol. 1995;57(1):289-300. doi:10.1111/j.2517-6161.1995.tb02031.x' },
  { key: 'kruskal', pattern: /Kruskal-Wallis/, reference: 'Kruskal WH, Wallis WA. Use of ranks in one-criterion variance analysis. J Am Stat Assoc. 1952;47(260):583-621. doi:10.1080/01621459.1952.10483441' },
  { key: 'mannWhitney', pattern: /Mann-Whitney/, reference: 'Mann HB, Whitney DR. On a test of whether one of two random variables is stochastically larger than the other. Ann Math Stat. 1947;18(1):50-60. doi:10.1214/aoms/1177730491' },
  { key: 'wilcoxon', pattern: /(?<!Breslow-)Wilcoxon/, reference: 'Wilcoxon F. Individual comparisons by ranking methods. Biometrics Bulletin. 1945;1(6):80-3. doi:10.2307/3001968' },
  { key: 'friedman', pattern: /Friedman/, reference: 'Friedman M. The use of ranks to avoid the assumption of normality implicit in the analysis of variance. J Am Stat Assoc. 1937;32(200):675-701. doi:10.1080/01621459.1937.10503522' },
  { key: 'mauchly', pattern: /[Mm]auchly/, reference: 'Mauchly JW. Significance test for sphericity of a normal n-variate distribution. Ann Math Stat. 1940;11(2):204-9. doi:10.1214/aoms/1177731915' },
  { key: 'greenhouse', pattern: /Greenhouse-Geisser/, reference: 'Greenhouse SW, Geisser S. On methods in the analysis of profile data. Psychometrika. 1959;24(2):95-112. doi:10.1007/BF02289823' },
  { key: 'huynh', pattern: /Huynh-Feldt/, reference: 'Huynh H, Feldt LS. Estimation of the Box correction for degrees of freedom from sample data in randomized block and split-plot designs. J Educ Stat. 1976;1(1):69-82. doi:10.3102/10769986001001069' },
  { key: 'kenward', pattern: /Kenward-Roger/, reference: 'Kenward MG, Roger JH. Small sample inference for fixed effects from restricted maximum likelihood. Biometrics. 1997;53(3):983-97. doi:10.2307/2533558' },
  { key: 'spearman', pattern: new RegExp(`Spearman${S}s`), reference: 'Spearman C. The proof and measurement of association between two things. Am J Psychol. 1904;15(1):72-101. doi:10.2307/1412159' },
  { key: 'kendall', pattern: new RegExp(`Kendall${S}s (?:rank correlation|tau)`), reference: 'Kendall MG. A new measure of rank correlation. Biometrika. 1938;30(1-2):81-93. doi:10.1093/biomet/30.1-2.81' },
  { key: 'fisherZ', pattern: new RegExp(`Fisher${S}?s? z`), reference: 'Fisher RA. On the "probable error" of a coefficient of correlation deduced from a small sample. Metron. 1921;1:3-32.' },
  { key: 'blandAltman', pattern: /Bland-Altman/, reference: 'Bland JM, Altman DG. Statistical methods for assessing agreement between two methods of clinical measurement. Lancet. 1986;1(8476):307-10. doi:10.1016/S0140-6736(86)90837-8' },
  { key: 'blandAltman99', pattern: /Bland and Altman/, reference: 'Bland JM, Altman DG. Measuring agreement in method comparison studies. Stat Methods Med Res. 1999;8(2):135-60. doi:10.1177/096228029900800204' },
  { key: 'deming', pattern: /Deming regression/, reference: 'Deming WE. Statistical adjustment of data. New York: Wiley; 1943.' },
  { key: 'passingBablok', pattern: /Passing-Bablok/, reference: 'Passing H, Bablok W. A new biometrical procedure for testing the equality of measurements from two different analytical methods. Application of linear regression procedures for method comparison studies in clinical chemistry, Part I. J Clin Chem Clin Biochem. 1983;21(11):709-20. doi:10.1515/cclm.1983.21.11.709' },
  { key: 'delong', pattern: new RegExp(`DeLong${S}s`), reference: 'DeLong ER, DeLong DM, Clarke-Pearson DL. Comparing the areas under two or more correlated receiver operating characteristic curves: a nonparametric approach. Biometrics. 1988;44(3):837-45. doi:10.2307/2531595' },
  { key: 'youden', pattern: new RegExp(`Youden${S}s`), reference: 'Youden WJ. Index for rating diagnostic tests. Cancer. 1950;3(1):32-5. doi:10.1002/1097-0142(1950)3:1<32::AID-CNCR2820030106>2.0.CO;2' },
  { key: 'clopper', pattern: /Clopper-Pearson/, reference: 'Clopper CJ, Pearson ES. The use of confidence or fiducial limits illustrated in the case of the binomial. Biometrika. 1934;26(4):404-13. doi:10.1093/biomet/26.4.404' },
  { key: 'wilson', pattern: /Wilson score/, reference: 'Wilson EB. Probable inference, the law of succession, and statistical inference. J Am Stat Assoc. 1927;22(158):209-12. doi:10.1080/01621459.1927.10502953' },
  { key: 'agresti', pattern: /Agresti-Coull/, reference: 'Agresti A, Coull BA. Approximate is better than "exact" for interval estimation of binomial proportions. Am Stat. 1998;52(2):119-26. doi:10.1080/00031305.1998.10480550' },
  { key: 'mcnemar', pattern: /[Mm]c[Nn]emar/, reference: 'McNemar Q. Note on the sampling error of the difference between correlated proportions or percentages. Psychometrika. 1947;12(2):153-7. doi:10.1007/BF02295996' },
  { key: 'kaplan', pattern: /Kaplan-Meier/, reference: 'Kaplan EL, Meier P. Nonparametric estimation from incomplete observations. J Am Stat Assoc. 1958;53(282):457-81. doi:10.1080/01621459.1958.10501452' },
  { key: 'logrank', pattern: /Mantel-Cox|log-rank test/, reference: 'Mantel N. Evaluation of survival data and two new rank order statistics arising in its consideration. Cancer Chemother Rep. 1966;50(3):163-70.' },
  { key: 'gehan', pattern: /Gehan-Breslow/, reference: 'Gehan EA. A generalized Wilcoxon test for comparing arbitrarily singly-censored samples. Biometrika. 1965;52(1-2):203-23. doi:10.1093/biomet/52.1-2.203' },
  { key: 'cox', pattern: /Cox model|coxph|Cox proportional/, reference: 'Cox DR. Regression models and life-tables. J R Stat Soc Series B Stat Methodol. 1972;34(2):187-220. doi:10.1111/j.2517-6161.1972.tb00899.x' },
  { key: 'cook', pattern: new RegExp(`Cook${S}s distance`), reference: 'Cook RD. Detection of influential observation in linear regression. Technometrics. 1977;19(1):15-8. doi:10.1080/00401706.1977.10489493' },
  { key: 'belsley', pattern: /DFFITS|DFBETAS|covariance ratio|COVRATIO/, reference: 'Belsley DA, Kuh E, Welsch RE. Regression diagnostics: identifying influential data and sources of collinearity. New York: Wiley; 1980. doi:10.1002/0471725153' },
  { key: 'durbin', pattern: /Durbin-Watson/, reference: 'Durbin J, Watson GS. Testing for serial correlation in least squares regression. I. Biometrika. 1950;37(3-4):409-28. doi:10.1093/biomet/37.3-4.409' },
  { key: 'breusch', pattern: /Breusch-Pagan/, reference: 'Breusch TS, Pagan AR. A simple test for heteroscedasticity and random coefficient variation. Econometrica. 1979;47(5):1287-94. doi:10.2307/1911963' },
  { key: 'boxcox', pattern: /Box-Cox/, reference: 'Box GEP, Cox DR. An analysis of transformations. J R Stat Soc Series B Stat Methodol. 1964;26(2):211-52. doi:10.1111/j.2517-6161.1964.tb00553.x' },
  { key: 'batesWatts', pattern: /tangent plane|profile-likelihood|profile\.nls/, reference: 'Bates DM, Watts DG. Nonlinear regression analysis and its applications. New York: Wiley; 1988. doi:10.1002/9780470316757' },
  { key: 'burnham', pattern: /Akaike/, reference: 'Burnham KP, Anderson DR. Model selection and multimodel inference: a practical information-theoretic approach. 2nd ed. New York: Springer; 2002. doi:10.1007/b97636' },
  { key: 'hurvich', pattern: /AICc/, reference: 'Hurvich CM, Tsai CL. Regression and time series model selection in small samples. Biometrika. 1989;76(2):297-307. doi:10.1093/biomet/76.2.297' },
  { key: 'grubbs', pattern: /Grubbs/, reference: 'Grubbs FE. Procedures for detecting outlying observations in samples. Technometrics. 1969;11(1):1-21. doi:10.1080/00401706.1969.10490657' },
  { key: 'rout', pattern: /ROUT/, reference: 'Motulsky HJ, Brown RE. Detecting outliers when fitting data with nonlinear regression - a new method based on robust nonlinear regression and the false discovery rate. BMC Bioinformatics. 2006;7:123. doi:10.1186/1471-2105-7-123' },
];

/** The rest of a method's name after the words that matched: its possessive and the noun that completes it ("Welch's t test", "Fisher's z transformation"). */
const NAME_END = new RegExp(`^\\|?(?:${S}s)?(?:\\s+(?:(?:one-way|honest|significant|difference|t|F|rank-sum|signed-rank|rank|score)\\s+){0,4}(?:tests?|ANOVA|method|adjustment|transformation|distance|intervals?|correlation|procedure|model))?`);

/**
 * The methods text with a number after the first mention of each method that has a reference, in order of first appearance from `first`, and those references in that order.
 * A mention in bold is cited after the bold words.
 */
export function citeMethods(methods: Rich, first = 1): { methods: Rich; references: string[] } {
  const cited = new Set<string>();
  const references: string[] = [];
  const out: Rich = [];
  const mark = (c: Citation): string => {
    cited.add(c.key);
    references.push(c.reference);
    return ` [${first + references.length - 1}]`;
  };
  for (const piece of methods) {
    const text = typeof piece === 'string' ? piece : piece.bold;
    const hits = CITATIONS.filter((c) => !cited.has(c.key))
      .map((c) => ({ c, m: c.pattern.exec(text) }))
      .filter((h): h is { c: Citation; m: RegExpExecArray } => h.m !== null)
      .sort((a, b) => a.m.index - b.m.index);
    if (hits.length === 0) { out.push(piece); continue; }
    if (typeof piece !== 'string') {
      out.push(piece, hits.map((h) => mark(h.c)).join(''));
      continue;
    }
    let at = 0;
    for (const h of hits) {
      const matched = h.m.index + h.m[0].length;
      const end = matched + (NAME_END.exec(piece.slice(matched))?.[0].length ?? 0);
      out.push(piece.slice(at, end) + mark(h.c));
      at = end;
    }
    out.push(piece.slice(at));
  }
  return { methods: out.filter((p) => p !== ''), references };
}
