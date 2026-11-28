/**
 * Replies of scripts/plumber2.R (R 4.6.0 and rstatix 1.1.0 on Windows, protocol 1, contract 3), as R sent them, for the
 * tests. The data are Student's sleep data (Student, 1908; R's dataset sleep): the extra hours of sleep of ten patients
 * with each of two drugs. Captured by curl from POST /v1/run on 28 Nov 2026; do not edit by hand.
 */
export const SLEEP_1 = [0.7, -1.6, -0.2, -1.2, -0.1, 3.4, 3.7, 0.8, 0, 2];
export const SLEEP_2 = [1.9, 0.8, 1.1, 0.1, -0.1, 4.4, 5.5, 1.6, 4.6, 3.4];

/** t test of each drug and of a column of one value against 0, two-sided, 95%, Holm, with the normality tests. */
export const T_REPLY: unknown = {
  "status": "partial",
  "procedure": "one_sample_t",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "holm",
    "normality": true
  },
  "results": [
    {
      "id": "g1",
      "n": 10,
      "describe": {
        "mean": 0.75,
        "sd": 1.78900965775916,
        "median": 0.35
      },
      "method": "One-sample t-test",
      "statistic": {
        "name": "t",
        "value": 1.32571014071382,
        "df": [
          9
        ]
      },
      "p": {
        "raw": 0.217597780068449,
        "calculation": "t distribution",
        "adjusted": 0.217597780068449
      },
      "estimate": {
        "name": "mean",
        "value": 0.75,
        "interval": [
          -0.529780413526232,
          2.02978041352623
        ],
        "level": 0.95,
        "sides": "two",
        "se": 0.565734527455728
      },
      "effect": {
        "name": "Cohen's d",
        "definition": "(mean - mu) / SD",
        "value": 0.4192263561838,
        "magnitude": "small"
      },
      "warnings": [],
      "output": "  estimate   .y. group1     group2  n statistic         p df   conf.low\n1     0.75 value      1 null model 10   1.32571 0.2175978  9 -0.5297804\n  conf.high            method alternative  cohens.d magnitude\n1   2.02978 One-sample t-test   two.sided 0.4192264     small\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.92581, p-value = 0.4079\n",
      "normality": {
        "test": "Shapiro-Wilk",
        "W": 0.925806028936641,
        "p": 0.407928796429989,
        "warnings": []
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs all values above 0"
      }
    },
    {
      "id": "g2",
      "n": 10,
      "describe": {
        "mean": 2.33,
        "sd": 2.00224873579683,
        "median": 1.75
      },
      "method": "One-sample t-test",
      "statistic": {
        "name": "t",
        "value": 3.67991589479519,
        "df": [
          9
        ]
      },
      "p": {
        "raw": 0.0050761326497724,
        "calculation": "t distribution",
        "adjusted": 0.0101522652995448
      },
      "estimate": {
        "name": "mean",
        "value": 2.33,
        "interval": [
          0.897677539376705,
          3.76232246062329
        ],
        "level": 0.95,
        "sides": "two",
        "se": 0.633166644731069
      },
      "effect": {
        "name": "Cohen's d",
        "definition": "(mean - mu) / SD",
        "value": 1.16369158254094,
        "magnitude": "large"
      },
      "warnings": [],
      "output": "  estimate   .y. group1     group2  n statistic           p df  conf.low\n1     2.33 value      1 null model 10  3.679916 0.005076133  9 0.8976775\n  conf.high            method alternative cohens.d magnitude\n1  3.762322 One-sample t-test   two.sided 1.163692     large\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.9193, p-value = 0.3511\n",
      "normality": {
        "test": "Shapiro-Wilk",
        "W": 0.919297701281497,
        "p": 0.35113468540765,
        "warnings": []
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs all values above 0"
      }
    },
    {
      "id": "g3",
      "n": 1,
      "describe": {
        "mean": 7,
        "sd": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "median": 7
      },
      "unavailable": "the t test needs at least 2 values",
      "normality": {
        "test": "Shapiro-Wilk",
        "unavailable": "needs 3 to 5000 values; there are 1"
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs 3 to 5000 values; there are 1"
      },
      "output": ""
    }
  ],
  "adjustment": {
    "method": "holm",
    "controls": "family-wise error rate",
    "family": [
      "g1",
      "g2"
    ],
    "size": 2
  },
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 3,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T16:07:56.185Z",
    "durationMs": 188.8,
    "requestId": "24760-1795882076185969",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Wilcoxon signed-rank test of each drug against 0, one-sided (greater), 95%, no adjustment, with the normality tests. Drug 1 has a value equal to 0, drug 2 a tie. */
export const W_REPLY: unknown = {
  "status": "ok",
  "procedure": "wilcoxon_signed_rank",
  "options": {
    "mu": 0,
    "sides": "greater",
    "level": 0.95,
    "adjust": "none",
    "normality": true
  },
  "results": [
    {
      "id": "g1",
      "n": 10,
      "describe": {
        "mean": 0.75,
        "sd": 1.78900965775916,
        "median": 0.35
      },
      "zeros": 1,
      "zerosHandling": "ranked with the others, adding nothing to V (Pratt)",
      "method": "Wilcoxon signed rank test",
      "statistic": {
        "name": "V",
        "value": 36,
        "df": []
      },
      "p": {
        "raw": 0.201171875,
        "calculation": "exact, conditional on the ranks"
      },
      "estimate": {
        "name": "pseudo-median",
        "value": 0.7,
        "interval": [
          -0.25,
          {
            "special": "Inf",
            "reason": "one-sided interval: no upper limit"
          }
        ],
        "level": 0.95,
        "sides": "greater"
      },
      "effect": {
        "name": "rank-biserial r",
        "definition": "(R+ - R-) / (R+ + R-)",
        "value": 0.333333333333333
      },
      "warnings": [],
      "output": "  estimate   .y. group1     group2  n statistic         p conf.low conf.high\n1      0.7 value      1 null model 10        36 0.2011719    -0.25       Inf\n                     method alternative\n1 Wilcoxon signed rank test     greater\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.92581, p-value = 0.4079\n",
      "normality": {
        "test": "Shapiro-Wilk",
        "W": 0.925806028936641,
        "p": 0.407928796429989,
        "warnings": []
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs all values above 0"
      }
    },
    {
      "id": "g2",
      "n": 10,
      "describe": {
        "mean": 2.33,
        "sd": 2.00224873579683,
        "median": 1.75
      },
      "zeros": 0,
      "method": "Wilcoxon signed rank test",
      "statistic": {
        "name": "V",
        "value": 53.5,
        "df": []
      },
      "p": {
        "raw": 0.0029296875,
        "calculation": "exact, conditional on the ranks"
      },
      "estimate": {
        "name": "pseudo-median",
        "value": 2.25,
        "interval": [
          0.95,
          {
            "special": "Inf",
            "reason": "one-sided interval: no upper limit"
          }
        ],
        "level": 0.95,
        "sides": "greater"
      },
      "effect": {
        "name": "rank-biserial r",
        "definition": "(R+ - R-) / (R+ + R-)",
        "value": 0.945454545454545
      },
      "warnings": [],
      "output": "  estimate   .y. group1     group2  n statistic           p conf.low conf.high\n1     2.25 value      1 null model 10      53.5 0.002929688     0.95       Inf\n                     method alternative\n1 Wilcoxon signed rank test     greater\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.9193, p-value = 0.3511\n",
      "normality": {
        "test": "Shapiro-Wilk",
        "W": 0.919297701281497,
        "p": 0.35113468540765,
        "warnings": []
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs all values above 0"
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 3,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T16:07:56.432Z",
    "durationMs": 20.5,
    "requestId": "24760-1795882076432744",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** t test of drug 1 against 1, one-sided (less), 90%, without the normality tests. */
export const T_LESS_REPLY: unknown = {
  "status": "ok",
  "procedure": "one_sample_t",
  "options": {
    "mu": 1,
    "sides": "less",
    "level": 0.9,
    "adjust": "none",
    "normality": false
  },
  "results": [
    {
      "id": "g1",
      "n": 10,
      "describe": {
        "mean": 0.75,
        "sd": 1.78900965775916,
        "median": 0.35
      },
      "method": "One-sample t-test",
      "statistic": {
        "name": "t",
        "value": -0.44190338023794,
        "df": [
          9
        ]
      },
      "p": {
        "raw": 0.334493311807337,
        "calculation": "t distribution"
      },
      "estimate": {
        "name": "mean",
        "value": 0.75,
        "interval": [
          {
            "special": "-Inf",
            "reason": "one-sided interval: no lower limit"
          },
          1.53242710977451
        ],
        "level": 0.9,
        "sides": "less",
        "se": 0.565734527455728
      },
      "effect": {
        "name": "Cohen's d",
        "definition": "(mean - mu) / SD",
        "value": -0.139742118727933,
        "magnitude": "negligible"
      },
      "warnings": [],
      "output": "  estimate   .y. group1     group2  n  statistic         p df conf.low\n1     0.75 value      1 null model 10 -0.4419034 0.3344933  9     -Inf\n  conf.high            method alternative   cohens.d  magnitude\n1  1.532427 One-sample t-test        less -0.1397421 negligible"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 3,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T16:07:56.505Z",
    "durationMs": 29.4,
    "requestId": "24760-1795882076505991",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Descriptive statistics (base R, 95%, with the normality tests) of five columns: Group A of the example, one with a negative value, one value, none, and drug 1 of the sleep data. */
export const D_REPLY: unknown = {
  "status": "ok",
  "procedure": "descriptive",
  "options": {
    "level": 0.95,
    "normality": true
  },
  "results": [
    {
      "id": "a",
      "stats": {
        "n": 5,
        "min": 1.1,
        "q1": 1.15,
        "median": 1.2,
        "q3": 1.35,
        "max": 1.4,
        "range": 0.3,
        "mean": 1.24,
        "sd": 0.114017542509914,
        "sem": 0.0509901951359278,
        "ciLow": 1.09842852230177,
        "ciHigh": 1.38157147769823,
        "cv": 9.19496310563821,
        "geoMean": 1.23584872268618,
        "geoSdFactor": 1.09569505897107,
        "geoCiLow": 1.10327566105263,
        "geoCiHigh": 1.38435217895395,
        "skewness": 0.404796008910937,
        "kurtosis": -0.177514792899411,
        "sum": 6.2
      },
      "normality": {
        "test": "Shapiro-Wilk",
        "W": 0.960858999148515,
        "p": 0.813952127357029,
        "warnings": []
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "W": 0.965582068805716,
        "p": 0.846212990616993,
        "warnings": []
      }
    },
    {
      "id": "b",
      "stats": {
        "n": 3,
        "min": -1,
        "q1": -1,
        "median": 2,
        "q3": 5,
        "max": 5,
        "range": 6,
        "mean": 2,
        "sd": 3,
        "sem": 1.73205080756888,
        "ciLow": -5.45241313525099,
        "ciHigh": 9.45241313525099,
        "cv": 150,
        "geoMean": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "geoSdFactor": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "geoCiLow": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "geoCiHigh": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "skewness": 0,
        "kurtosis": {
          "special": "NA",
          "reason": "needs 4 values"
        },
        "sum": 6
      },
      "normality": {
        "test": "Shapiro-Wilk",
        "W": 1,
        "p": 0.999999999999993,
        "warnings": []
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs all values above 0"
      }
    },
    {
      "id": "c",
      "stats": {
        "n": 1,
        "min": 7,
        "q1": 7,
        "median": 7,
        "q3": 7,
        "max": 7,
        "range": 0,
        "mean": 7,
        "sd": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "sem": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "ciLow": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "ciHigh": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "cv": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "geoMean": 7,
        "geoSdFactor": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "geoCiLow": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "geoCiHigh": {
          "special": "NA",
          "reason": "needs 2 values"
        },
        "skewness": {
          "special": "NA",
          "reason": "needs 3 values"
        },
        "kurtosis": {
          "special": "NA",
          "reason": "needs 4 values"
        },
        "sum": 7
      },
      "normality": {
        "test": "Shapiro-Wilk",
        "unavailable": "needs 3 to 5000 values; there are 1"
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs 3 to 5000 values; there are 1"
      }
    },
    {
      "id": "d",
      "stats": {
        "n": 0
      },
      "normality": {
        "test": "Shapiro-Wilk",
        "unavailable": "needs 3 to 5000 values; there are 0"
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs 3 to 5000 values; there are 0"
      }
    },
    {
      "id": "e",
      "stats": {
        "n": 10,
        "min": -1.6,
        "q1": -0.45,
        "median": 0.35,
        "q3": 2.35,
        "max": 3.7,
        "range": 5.3,
        "mean": 0.75,
        "sd": 1.78900965775916,
        "sem": 0.565734527455728,
        "ciLow": -0.529780413526232,
        "ciHigh": 2.02978041352623,
        "cv": 238.534621034555,
        "geoMean": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "geoSdFactor": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "geoCiLow": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "geoCiHigh": {
          "special": "NA",
          "reason": "needs all values above 0"
        },
        "skewness": 0.580920673739849,
        "kurtosis": -0.629822370322578,
        "sum": 7.5
      },
      "normality": {
        "test": "Shapiro-Wilk",
        "W": 0.925806028936641,
        "p": 0.407928796429989,
        "warnings": []
      },
      "lognormality": {
        "test": "Shapiro-Wilk (logarithms)",
        "unavailable": "needs all values above 0"
      }
    }
  ],
  "output": "                         a           b          c         d         e          \nNumber of values                 5           3          1         0        10  \nMinimum                        1.1          -1          7        NA      -1.6  \n25% Percentile                1.15          -1          7        NA     -0.45  \nMedian                         1.2           2          7        NA      0.35  \n75% Percentile                1.35           5          7        NA      2.35  \nMaximum                        1.4           5          7        NA       3.7  \nRange                          0.3           6          0        NA       5.3  \nMean                          1.24           2          7        NA      0.75  \nStd. Deviation           0.11401754          3         NA        NA 1.7890097  \nStd. Error of Mean       0.050990195 1.7320508         NA        NA 0.56573453 \nLower CI of mean         1.0984285   -5.4524131        NA        NA -0.52978041\nUpper CI of mean         1.3815715   9.4524131         NA        NA 2.0297804  \nCoefficient of variation 9.1949631         150         NA        NA 238.53462  \nGeometric mean           1.2358487          NA          7        NA        NA  \nGeometric SD factor      1.0956951          NA         NA        NA        NA  \nLower CI of geo. mean    1.1032757          NA         NA        NA        NA  \nUpper CI of geo. mean    1.3843522          NA         NA        NA        NA  \nSkewness                 0.40479601          0         NA        NA 0.58092067 \nKurtosis                 -0.17751479        NA         NA        NA -0.62982237\nSum                            6.2           6          7        NA       7.5  \n\n# a\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.96086, p-value = 0.814\n\n# a, logarithms of the values\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.96558, p-value = 0.8462\n\n# b\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 1, p-value = 1\n\n# e\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.92581, p-value = 0.4079\n",
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 3,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T16:07:56.586Z",
    "durationMs": 27.6,
    "requestId": "24760-1795882076586465",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/**
 * Replies of scripts/plumber2.R to two-group requests (contract 5): Student's sleep data as drug 1 (a) against drug 2 (b),
 * and small made-up columns c, d (unequal sizes; in TG_T_LEVENE_REPLY d is far more spread out than c) and e, f (too few
 * values). Captured by curl from POST /v1/run on 28 Nov 2026; do not edit by hand.
 */
export const TG_T_REPLY: unknown = {
  "status": "partial",
  "procedure": "two_sample_t",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "holm",
    "normality": true,
    "paired": false,
    "variances": "welch",
    "hedges": false
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 10,
        "describe": {
          "mean": 0.75,
          "sd": 1.78900965775916,
          "median": 0.35
        },
        "normality": {
          "test": "Shapiro-Wilk",
          "W": 0.925806028936641,
          "p": 0.407928796429989,
          "warnings": []
        },
        "lognormality": {
          "test": "Shapiro-Wilk (logarithms)",
          "unavailable": "needs all values above 0"
        }
      },
      "b": {
        "id": "b",
        "n": 10,
        "describe": {
          "mean": 2.33,
          "sd": 2.00224873579683,
          "median": 1.75
        },
        "normality": {
          "test": "Shapiro-Wilk",
          "W": 0.919297701281497,
          "p": 0.35113468540765,
          "warnings": []
        },
        "lognormality": {
          "test": "Shapiro-Wilk (logarithms)",
          "unavailable": "needs all values above 0"
        }
      },
      "method": "Welch t-test",
      "statistic": {
        "name": "t",
        "value": -1.86081346748685,
        "df": [
          17.7764735161785
        ]
      },
      "p": {
        "raw": 0.0793941401873582,
        "calculation": "t distribution",
        "adjusted": 0.158788280374716
      },
      "estimate": {
        "name": "mean difference",
        "value": -1.58,
        "interval": [
          -3.36548323071171,
          0.20548323071171
        ],
        "level": 0.95,
        "sides": "two",
        "se": 0.849091017238762
      },
      "variances": "welch",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 0.248204960835509,
        "df": [
          1,
          18
        ],
        "p": 0.624374285414887,
        "center": "median"
      },
      "effect": {
        "name": "Cohen's d",
        "definition": "(mean A - mean B) / root mean square of the two SDs",
        "value": -0.83218108134954,
        "magnitude": "large",
        "interval": [
          -1.74585468538092,
          0.0814925226818357
        ],
        "intervalMethod": "normal approximation (Hedges and Olkin)",
        "intervalLevel": 0.95
      },
      "warnings": [],
      "output": "  estimate estimate1 estimate2   .y. group1 group2 n1 n2 statistic          p\n1    -1.58      0.75      2.33 value      a      b 10 10 -1.860813 0.07939414\n        df  conf.low conf.high       method alternative\n1 17.77647 -3.365483 0.2054832 Welch t-test   two.sided\nGroup A:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.92581, p-value = 0.4079\n\nGroup B:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.9193, p-value = 0.3511\n"
    },
    {
      "id": "c:d",
      "a": {
        "id": "c",
        "n": 4,
        "describe": {
          "mean": 2.5,
          "sd": 1.29099444873581,
          "median": 2.5
        },
        "normality": {
          "test": "Shapiro-Wilk",
          "W": 0.992912006800619,
          "p": 0.971877057620897,
          "warnings": []
        },
        "lognormality": {
          "test": "Shapiro-Wilk (logarithms)",
          "W": 0.959960378496671,
          "p": 0.77865977663967,
          "warnings": []
        }
      },
      "b": {
        "id": "d",
        "n": 5,
        "describe": {
          "mean": 6,
          "sd": 4.30116263352131,
          "median": 4
        },
        "normality": {
          "test": "Shapiro-Wilk",
          "W": 0.885429495275289,
          "p": 0.334642723483787,
          "warnings": []
        },
        "lognormality": {
          "test": "Shapiro-Wilk (logarithms)",
          "W": 0.940037362515017,
          "p": 0.666202392021531,
          "warnings": []
        }
      },
      "method": "Welch t-test",
      "statistic": {
        "name": "t",
        "value": -1.7250242033155,
        "df": [
          4.86929339150793
        ]
      },
      "p": {
        "raw": 0.146690678532249,
        "calculation": "t distribution",
        "adjusted": 0.158788280374716
      },
      "estimate": {
        "name": "mean difference",
        "value": -3.5,
        "interval": [
          -8.75799232373667,
          1.75799232373667
        ],
        "level": 0.95,
        "sides": "two",
        "se": 2.02895703913776
      },
      "variances": "welch",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 1.71892440385591,
        "df": [
          1,
          7
        ],
        "p": 0.231200382998757,
        "center": "median"
      },
      "effect": {
        "name": "Cohen's d",
        "definition": "(mean A - mean B) / root mean square of the two SDs",
        "value": -1.1022141502711,
        "magnitude": "large",
        "interval": [
          -2.51215332746324,
          0.307725026921034
        ],
        "intervalMethod": "normal approximation (Hedges and Olkin)",
        "intervalLevel": 0.95
      },
      "warnings": [],
      "output": "  estimate estimate1 estimate2   .y. group1 group2 n1 n2 statistic         p\n1     -3.5       2.5         6 value      a      b  4  5 -1.725024 0.1466907\n        df  conf.low conf.high       method alternative\n1 4.869293 -8.757992  1.757992 Welch t-test   two.sided\nGroup A:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.99291, p-value = 0.9719\n\nLogarithms of group A:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95996, p-value = 0.7787\n\nGroup B:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.88543, p-value = 0.3346\n\nLogarithms of group B:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.94004, p-value = 0.6662\n"
    },
    {
      "id": "e:f",
      "a": {
        "id": "e",
        "n": 1,
        "describe": {
          "mean": 1,
          "sd": {
            "special": "NA",
            "reason": "needs 2 values"
          },
          "median": 1
        },
        "normality": {
          "test": "Shapiro-Wilk",
          "unavailable": "needs 3 to 5000 values; there are 1"
        },
        "lognormality": {
          "test": "Shapiro-Wilk (logarithms)",
          "unavailable": "needs 3 to 5000 values; there are 1"
        }
      },
      "b": {
        "id": "f",
        "n": 2,
        "describe": {
          "mean": 2.5,
          "sd": 0.707106781186548,
          "median": 2.5
        },
        "normality": {
          "test": "Shapiro-Wilk",
          "unavailable": "needs 3 to 5000 values; there are 2"
        },
        "lognormality": {
          "test": "Shapiro-Wilk (logarithms)",
          "unavailable": "needs 3 to 5000 values; there are 2"
        }
      },
      "unavailable": "the t test needs at least 2 values in each group",
      "output": ""
    }
  ],
  "adjustment": {
    "method": "holm",
    "controls": "family-wise error rate",
    "family": [
      "a:b",
      "c:d"
    ],
    "size": 2
  },
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 5,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T20:09:57.038Z",
    "durationMs": 123,
    "requestId": "23120-1795896597038718",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

export const TG_T_PAIRED_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_sample_t",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "none",
    "normality": true,
    "paired": true,
    "variances": "welch",
    "hedges": false
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 10,
        "describe": {
          "mean": 0.75,
          "sd": 1.78900965775916,
          "median": 0.35
        }
      },
      "b": {
        "id": "b",
        "n": 10,
        "describe": {
          "mean": 2.33,
          "sd": 2.00224873579683,
          "median": 1.75
        }
      },
      "method": "Paired t-test",
      "statistic": {
        "name": "t",
        "value": -4.06212768338204,
        "df": [
          9
        ]
      },
      "p": {
        "raw": 0.00283289019738427,
        "calculation": "t distribution"
      },
      "estimate": {
        "name": "mean difference",
        "value": -1.58,
        "interval": [
          -2.45988576327698,
          -0.700114236723018
        ],
        "level": 0.95,
        "sides": "two",
        "se": 0.388958723888395
      },
      "variances": null,
      "levene": null,
      "effect": {
        "name": "Cohen's d",
        "definition": "mean of the differences / SD of the differences",
        "value": -1.28455756259105,
        "magnitude": "large",
        "interval": [
          -2.11801651397707,
          -0.414627756374279
        ],
        "intervalMethod": "noncentral t distribution",
        "intervalLevel": 0.95
      },
      "warnings": [],
      "output": "  estimate   .y. group1 group2 n1 n2 statistic          p df  conf.low\n1    -1.58 value      a      b 10 10 -4.062128 0.00283289  9 -2.459886\n   conf.high        method alternative\n1 -0.7001142 Paired t-test   two.sided\nDifferences (A - B):\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.82987, p-value = 0.03334\n",
      "differences": {
        "normality": {
          "test": "Shapiro-Wilk",
          "W": 0.829871331928795,
          "p": 0.0333416086303081,
          "warnings": []
        }
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 5,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T20:09:57.226Z",
    "durationMs": 37.9,
    "requestId": "23120-1795896597226987",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

export const TG_T_STUDENT_LESS_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_sample_t",
  "options": {
    "mu": 0,
    "sides": "less",
    "level": 0.9,
    "adjust": "none",
    "normality": false,
    "paired": false,
    "variances": "student",
    "hedges": false
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 10,
        "describe": {
          "mean": 0.75,
          "sd": 1.78900965775916,
          "median": 0.35
        }
      },
      "b": {
        "id": "b",
        "n": 10,
        "describe": {
          "mean": 2.33,
          "sd": 2.00224873579683,
          "median": 1.75
        }
      },
      "method": "T-test",
      "statistic": {
        "name": "t",
        "value": -1.86081346748685,
        "df": [
          18
        ]
      },
      "p": {
        "raw": 0.0395933571079691,
        "calculation": "t distribution"
      },
      "estimate": {
        "name": "mean difference",
        "value": -1.58,
        "interval": [
          {
            "special": "-Inf",
            "reason": "one-sided interval: no lower limit"
          },
          -0.450377000398989
        ],
        "level": 0.9,
        "sides": "less",
        "se": 0.849091017238762
      },
      "variances": "student",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 0.248204960835509,
        "df": [
          1,
          18
        ],
        "p": 0.624374285414887,
        "center": "median"
      },
      "effect": {
        "name": "Cohen's d",
        "definition": "(mean A - mean B) / pooled SD",
        "value": -0.83218108134954,
        "magnitude": "large",
        "interval": [
          -1.5909771049277,
          -0.051610955134428
        ],
        "intervalMethod": "noncentral t distribution",
        "intervalLevel": 0.9
      },
      "warnings": [],
      "output": "  estimate estimate1 estimate2   .y. group1 group2 n1 n2 statistic          p\n1    -1.58      0.75      2.33 value      a      b 10 10 -1.860813 0.03959336\n  df conf.low conf.high method alternative\n1 18     -Inf -0.450377 T-test        less"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 5,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T20:09:57.322Z",
    "durationMs": 43.2,
    "requestId": "23120-1795896597322582",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

export const TG_T_LEVENE_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_sample_t",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "paired": false,
    "variances": "levene",
    "hedges": true
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 10,
        "describe": {
          "mean": 0.75,
          "sd": 1.78900965775916,
          "median": 0.35
        }
      },
      "b": {
        "id": "b",
        "n": 10,
        "describe": {
          "mean": 2.33,
          "sd": 2.00224873579683,
          "median": 1.75
        }
      },
      "method": "T-test",
      "statistic": {
        "name": "t",
        "value": -1.86081346748685,
        "df": [
          18
        ]
      },
      "p": {
        "raw": 0.0791867142159382,
        "calculation": "t distribution"
      },
      "estimate": {
        "name": "mean difference",
        "value": -1.58,
        "interval": [
          -3.3638740322876,
          0.203874032287599
        ],
        "level": 0.95,
        "sides": "two",
        "se": 0.849091017238762
      },
      "variances": "student",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 0.248204960835509,
        "df": [
          1,
          18
        ],
        "p": 0.624374285414887,
        "center": "median"
      },
      "effect": {
        "name": "Hedges' g",
        "definition": "(mean A - mean B) / pooled SD, times the small-sample correction J = 0.957746",
        "value": -0.797018500447446,
        "magnitude": "moderate",
        "interval": [
          -1.66534576252155,
          0.0914172827940293
        ],
        "intervalMethod": "noncentral t distribution",
        "intervalLevel": 0.95
      },
      "warnings": [],
      "output": "  estimate estimate1 estimate2   .y. group1 group2 n1 n2 statistic          p\n1    -1.58      0.75      2.33 value      a      b 10 10 -1.860813 0.07918671\n  df  conf.low conf.high method alternative\n1 18 -3.363874  0.203874 T-test   two.sided"
    },
    {
      "id": "c:d",
      "a": {
        "id": "c",
        "n": 6,
        "describe": {
          "mean": 10.0083333333333,
          "sd": 0.142886901662352,
          "median": 10.025
        }
      },
      "b": {
        "id": "d",
        "n": 6,
        "describe": {
          "mean": 12.6666666666667,
          "sd": 10.6895587685679,
          "median": 10
        }
      },
      "method": "Welch t-test",
      "statistic": {
        "name": "t",
        "value": -0.609097037894673,
        "df": [
          5.00178675606898
        ]
      },
      "p": {
        "raw": 0.569062019574664,
        "calculation": "t distribution"
      },
      "estimate": {
        "name": "mean difference",
        "value": -2.65833333333333,
        "interval": [
          -13.8761341111094,
          8.55946744444272
        ],
        "level": 0.95,
        "sides": "two",
        "se": 4.36438394532633
      },
      "variances": "welch",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 8.12209281263585,
        "df": [
          1,
          10
        ],
        "p": 0.0172522025163383,
        "center": "median"
      },
      "effect": {
        "name": "Hedges' g",
        "definition": "(mean A - mean B) / root mean square of the two SDs, times the small-sample correction J = 0.923077",
        "value": -0.324611389653317,
        "magnitude": "small",
        "interval": [
          -1.37719451741671,
          0.727971738110078
        ],
        "intervalMethod": "normal approximation (Hedges and Olkin)",
        "intervalLevel": 0.95
      },
      "warnings": [],
      "output": "   estimate estimate1 estimate2   .y. group1 group2 n1 n2 statistic        p\n1 -2.658333  10.00833  12.66667 value      a      b  6  6 -0.609097 0.569062\n        df  conf.low conf.high       method alternative\n1 5.001787 -13.87613  8.559467 Welch t-test   two.sided"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 5,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T20:09:57.430Z",
    "durationMs": 85.3,
    "requestId": "23120-1795896597430970",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

export const TG_W_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_sample_wilcoxon",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "paired": false,
    "variances": "welch",
    "hedges": false
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 10,
        "describe": {
          "mean": 0.75,
          "sd": 1.78900965775916,
          "median": 0.35
        }
      },
      "b": {
        "id": "b",
        "n": 10,
        "describe": {
          "mean": 2.33,
          "sd": 2.00224873579683,
          "median": 1.75
        }
      },
      "method": "Wilcoxon rank sum test",
      "statistic": {
        "name": "W",
        "value": 25.5,
        "df": []
      },
      "p": {
        "raw": 0.0658165364047717,
        "calculation": "normal approximation with continuity correction"
      },
      "estimate": {
        "name": "location shift (Hodges-Lehmann)",
        "value": -1.35,
        "interval": [
          -3.6,
          0.1
        ],
        "level": 0.95,
        "sides": "two"
      },
      "effect": {
        "name": "rank-biserial r",
        "definition": "2 U / (n A * n B) - 1, U = W: the pairs where A is above B, ties half",
        "value": -0.49
      },
      "warnings": [],
      "output": "  estimate   .y. group1 group2 n1 n2 statistic          p conf.low conf.high\n1    -1.35 value      a      b 10 10      25.5 0.06581654     -3.6       0.1\n                  method alternative\n1 Wilcoxon rank sum test   two.sided"
    },
    {
      "id": "c:d",
      "a": {
        "id": "c",
        "n": 4,
        "describe": {
          "mean": 2.5,
          "sd": 1.29099444873581,
          "median": 2.5
        }
      },
      "b": {
        "id": "d",
        "n": 5,
        "describe": {
          "mean": 6,
          "sd": 4.30116263352131,
          "median": 4
        }
      },
      "method": "Wilcoxon rank sum test",
      "statistic": {
        "name": "W",
        "value": 4.5,
        "df": []
      },
      "p": {
        "raw": 0.253968253968254,
        "calculation": "normal approximation with continuity correction"
      },
      "estimate": {
        "name": "location shift (Hodges-Lehmann)",
        "value": -2,
        "interval": [
          -10,
          1
        ],
        "level": 0.95,
        "sides": "two"
      },
      "effect": {
        "name": "rank-biserial r",
        "definition": "2 U / (n A * n B) - 1, U = W: the pairs where A is above B, ties half",
        "value": -0.55
      },
      "warnings": [],
      "output": "  estimate   .y. group1 group2 n1 n2 statistic         p conf.low conf.high\n1       -2 value      a      b  4  5       4.5 0.2539683      -10         1\n                  method alternative\n1 Wilcoxon rank sum test   two.sided"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 5,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T20:09:57.586Z",
    "durationMs": 37,
    "requestId": "23120-1795896597586694",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

export const TG_W_PAIRED_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_sample_wilcoxon",
  "options": {
    "mu": 0,
    "sides": "greater",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "paired": true,
    "variances": "welch",
    "hedges": false
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 10,
        "describe": {
          "mean": 0.75,
          "sd": 1.78900965775916,
          "median": 0.35
        }
      },
      "b": {
        "id": "b",
        "n": 10,
        "describe": {
          "mean": 2.33,
          "sd": 2.00224873579683,
          "median": 1.75
        }
      },
      "zeros": 1,
      "zerosHandling": "ranked with the others, adding nothing to V (Pratt)",
      "method": "Wilcoxon signed rank test",
      "statistic": {
        "name": "V",
        "value": 0,
        "df": []
      },
      "p": {
        "raw": 1,
        "calculation": "exact, conditional on the ranks"
      },
      "estimate": {
        "name": "pseudo-median of the differences",
        "value": -1.3,
        "interval": [
          -2.1,
          {
            "special": "Inf",
            "reason": "one-sided interval: no upper limit"
          }
        ],
        "level": 0.95,
        "sides": "greater"
      },
      "effect": {
        "name": "rank-biserial r",
        "definition": "(R+ - R-) / (R+ + R-) of the differences",
        "value": -1
      },
      "warnings": [],
      "output": "  estimate   .y. group1 group2 n1 n2 statistic p conf.low conf.high\n1     -1.3 value      a      b 10 10         0 1     -2.1       Inf\n                     method alternative\n1 Wilcoxon signed rank test     greater"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 5,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-28T20:09:57.682Z",
    "durationMs": 16.8,
    "requestId": "23120-1795896597682383",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

