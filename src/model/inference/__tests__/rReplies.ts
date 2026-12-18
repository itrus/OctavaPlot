/**
 * Replies of scripts/plumber2.R (R 4.6.0 and rstatix 1.1.0 on Windows, protocol 1; the contract of each reply is in its own `contract` field, 3 to 8, as the server was when it was captured), as R sent them, for the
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


// ---- Tests of three or more groups (contract 6; 29 Nov 2026; R 4.6.0, rstatix 1.1.0). The data are R's PlantGrowth: the dry weight of
// ten plants in each of three conditions (Dobson, 1983).
export const PLANT_CTRL = [4.17,5.58,5.18,6.11,4.5,4.61,5.17,4.53,5.33,5.14];
export const PLANT_TRT1 = [4.81,4.17,4.41,3.59,5.87,3.83,6.03,4.89,4.32,4.69];
export const PLANT_TRT2 = [6.31,5.12,5.54,5.5,5.37,5.29,4.92,6.15,5.8,5.26];

/** PlantGrowth, classic one-way ANOVA with Tukey HSD, 95%, with the normality tests. */
export const MG_ANOVA_TUKEY_REPLY: unknown = {
  "status": "ok",
  "procedure": "anova",
  "options": {
    "level": 0.95,
    "normality": true,
    "postHoc": "tukey",
    "variances": "classic"
  },
  "results": [
    {
      "id": "groups",
      "groups": [
        {
          "id": "ctrl",
          "n": 10,
          "describe": {
            "mean": 5.032,
            "sd": 0.583091378392406,
            "median": 5.155
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.956681490411735,
            "p": 0.747473443829621,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.9608106008245,
            "p": 0.795075162016738,
            "warnings": []
          }
        },
        {
          "id": "trt1",
          "n": 10,
          "describe": {
            "mean": 4.661,
            "sd": 0.793675696434703,
            "median": 4.55
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.930410693515037,
            "p": 0.45194396031826,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.954886129078366,
            "p": 0.726361401357015,
            "warnings": []
          }
        },
        {
          "id": "trt2",
          "n": 10,
          "describe": {
            "mean": 5.526,
            "sd": 0.442573283322786,
            "median": 5.435
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.94100519724202,
            "p": 0.564251894771995,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.953018842873201,
            "p": 0.70427235248384,
            "warnings": []
          }
        }
      ],
      "method": "One-way ANOVA",
      "statistic": {
        "name": "F",
        "value": 4.84608786238014,
        "df": [
          2,
          27
        ]
      },
      "p": {
        "raw": 0.0159099583256229,
        "calculation": "F distribution"
      },
      "effect": {
        "name": "eta squared",
        "definition": "SS(between) / SS(total)",
        "value": 0.26414829683212
      },
      "warnings": [],
      "output": "  Effect DFn DFd     F     p p<.05   ges\n1  group   2  27 4.846 0.016     * 0.264\n\nPost-test (Tukey HSD):\n   term group1 group2 null.value estimate   conf.low conf.high      p.adj\n1 group   ctrl   trt1          0   -0.371 -1.0622161 0.3202161 0.39087114\n2 group   ctrl   trt2          0    0.494 -0.1972161 1.1852161 0.19799599\n3 group   trt1   trt2          0    0.865  0.1737839 1.5562161 0.01200642\n  p.adj.signif\n1           ns\n2           ns\n3            *\n\nGroup ctrl:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95668, p-value = 0.7475\n\n\nLogarithms of group ctrl:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.96081, p-value = 0.7951\n\n\nGroup trt1:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.93041, p-value = 0.4519\n\n\nLogarithms of group trt1:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95489, p-value = 0.7264\n\n\nGroup trt2:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.94101, p-value = 0.5643\n\n\nLogarithms of group trt2:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95302, p-value = 0.7043\n",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 1.11918569487039,
        "df": [
          2,
          27
        ],
        "p": 0.341226624125474,
        "center": "median"
      },
      "postHoc": {
        "method": "tukey",
        "label": "Tukey HSD",
        "adjustment": "Tukey's studentized range distribution (family-wise)",
        "estimateName": "difference of the means (second - first)",
        "level": 0.95,
        "comparisons": [
          {
            "a": "ctrl",
            "b": "trt1",
            "n1": 10,
            "n2": 10,
            "estimate": -0.371,
            "interval": [
              -1.06221605141046,
              0.320216051410458
            ],
            "p": {
              "adjusted": 0.390871144202125
            }
          },
          {
            "a": "ctrl",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 0.494,
            "interval": [
              -0.197216051410459,
              1.18521605141046
            ],
            "p": {
              "adjusted": 0.197995991299708
            }
          },
          {
            "a": "trt1",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 0.865,
            "interval": [
              0.173783948589542,
              1.55621605141046
            ],
            "p": {
              "adjusted": 0.0120064239794527
            }
          }
        ],
        "warnings": [],
        "output": "   term group1 group2 null.value estimate   conf.low conf.high      p.adj\n1 group   ctrl   trt1          0   -0.371 -1.0622161 0.3202161 0.39087114\n2 group   ctrl   trt2          0    0.494 -0.1972161 1.1852161 0.19799599\n3 group   trt1   trt2          0    0.865  0.1737839 1.5562161 0.01200642\n  p.adj.signif\n1           ns\n2           ns\n3            *"
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 6,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T10:05:01.844Z",
    "durationMs": 211.3,
    "requestId": "22460-1795946701844201",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** PlantGrowth, Welch's ANOVA with Games-Howell, 95%. */
export const MG_WELCH_GAMES_HOWELL_REPLY: unknown = {
  "status": "ok",
  "procedure": "anova",
  "options": {
    "level": 0.95,
    "normality": false,
    "postHoc": "games_howell",
    "variances": "welch"
  },
  "results": [
    {
      "id": "groups",
      "groups": [
        {
          "id": "ctrl",
          "n": 10,
          "describe": {
            "mean": 5.032,
            "sd": 0.583091378392406,
            "median": 5.155
          }
        },
        {
          "id": "trt1",
          "n": 10,
          "describe": {
            "mean": 4.661,
            "sd": 0.793675696434703,
            "median": 4.55
          }
        },
        {
          "id": "trt2",
          "n": 10,
          "describe": {
            "mean": 5.526,
            "sd": 0.442573283322786,
            "median": 5.435
          }
        }
      ],
      "method": "Welch's one-way ANOVA",
      "statistic": {
        "name": "F",
        "value": 5.18097240811319,
        "df": [
          2,
          17.1284186166441
        ]
      },
      "p": {
        "raw": 0.01739282149017,
        "calculation": "F distribution"
      },
      "effect": {
        "name": "eta squared",
        "definition": "SS(between) / SS(total) of the classic one-way ANOVA",
        "value": 0.26414829683212
      },
      "warnings": [],
      "output": "    .y.  n statistic DFn      DFd     p      method\n1 value 30      5.18   2 17.12842 0.017 Welch ANOVA\n\nPost-test (Games-Howell):\n    .y. group1 group2 estimate   conf.low conf.high      p.adj p.adj.signif\n1 value   ctrl   trt1   -0.371 -1.1720875 0.4300875 0.47455492           ns\n2 value   ctrl   trt2    0.494 -0.1005544 1.0885544 0.11288918           ns\n3 value   trt1   trt2    0.865  0.1135130 1.6164870 0.02370345            *",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 1.11918569487039,
        "df": [
          2,
          27
        ],
        "p": 0.341226624125474,
        "center": "median"
      },
      "postHoc": {
        "method": "games_howell",
        "label": "Games-Howell",
        "adjustment": "Games-Howell (studentized range with Welch's degrees of freedom; family-wise)",
        "estimateName": "difference of the means (second - first)",
        "level": 0.95,
        "comparisons": [
          {
            "a": "ctrl",
            "b": "trt1",
            "n1": 10,
            "n2": 10,
            "estimate": -0.371,
            "interval": [
              -1.17208750150176,
              0.430087501501755
            ],
            "p": {
              "adjusted": 0.47455492219398
            }
          },
          {
            "a": "ctrl",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 0.494,
            "interval": [
              -0.100554433333155,
              1.08855443333315
            ],
            "p": {
              "adjusted": 0.112889176854217
            }
          },
          {
            "a": "trt1",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 0.865,
            "interval": [
              0.113512993317195,
              1.61648700668281
            ],
            "p": {
              "adjusted": 0.0237034547392031
            }
          }
        ],
        "warnings": [],
        "output": "    .y. group1 group2 estimate   conf.low conf.high      p.adj p.adj.signif\n1 value   ctrl   trt1   -0.371 -1.1720875 0.4300875 0.47455492           ns\n2 value   ctrl   trt2    0.494 -0.1005544 1.0885544 0.11288918           ns\n3 value   trt1   trt2    0.865  0.1135130 1.6164870 0.02370345            *"
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 6,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T10:05:02.281Z",
    "durationMs": 164,
    "requestId": "22460-1795946702281120",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** PlantGrowth, classic ANOVA with pairwise t tests (pooled SD, Holm). */
export const MG_ANOVA_PAIRWISE_REPLY: unknown = {
  "status": "ok",
  "procedure": "anova",
  "options": {
    "level": 0.95,
    "normality": false,
    "postHoc": "pairwise_t",
    "variances": "classic"
  },
  "results": [
    {
      "id": "groups",
      "groups": [
        {
          "id": "ctrl",
          "n": 10,
          "describe": {
            "mean": 5.032,
            "sd": 0.583091378392406,
            "median": 5.155
          }
        },
        {
          "id": "trt1",
          "n": 10,
          "describe": {
            "mean": 4.661,
            "sd": 0.793675696434703,
            "median": 4.55
          }
        },
        {
          "id": "trt2",
          "n": 10,
          "describe": {
            "mean": 5.526,
            "sd": 0.442573283322786,
            "median": 5.435
          }
        }
      ],
      "method": "One-way ANOVA",
      "statistic": {
        "name": "F",
        "value": 4.84608786238014,
        "df": [
          2,
          27
        ]
      },
      "p": {
        "raw": 0.0159099583256229,
        "calculation": "F distribution"
      },
      "effect": {
        "name": "eta squared",
        "definition": "SS(between) / SS(total)",
        "value": 0.26414829683212
      },
      "warnings": [],
      "output": "  Effect DFn DFd     F     p p<.05   ges\n1  group   2  27 4.846 0.016     * 0.264\n\nPost-test (Pairwise t tests (pooled SD)):\n    .y. group1 group2 n1 n2           p p.signif      p.adj p.adj.signif\n1 value   ctrl   trt1 10 10 0.194387880       ns 0.19438788           ns\n2 value   ctrl   trt2 10 10 0.087681675       ns 0.17536335           ns\n3 value   trt1   trt2 10 10 0.004459236       ** 0.01337771            *",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 1.11918569487039,
        "df": [
          2,
          27
        ],
        "p": 0.341226624125474,
        "center": "median"
      },
      "postHoc": {
        "method": "pairwise_t",
        "label": "Pairwise t tests (pooled SD)",
        "adjustment": "Holm's method (family-wise)",
        "estimateName": "difference of the means (second - first)",
        "comparisons": [
          {
            "a": "ctrl",
            "b": "trt1",
            "n1": 10,
            "n2": 10,
            "estimate": -0.371,
            "p": {
              "raw": 0.194387880054301,
              "adjusted": 0.194387880054301
            }
          },
          {
            "a": "ctrl",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 0.494,
            "p": {
              "raw": 0.0876816750626833,
              "adjusted": 0.175363350125367
            }
          },
          {
            "a": "trt1",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 0.865,
            "p": {
              "raw": 0.00445923593820546,
              "adjusted": 0.0133777078146164
            }
          }
        ],
        "warnings": [],
        "output": "    .y. group1 group2 n1 n2           p p.signif      p.adj p.adj.signif\n1 value   ctrl   trt1 10 10 0.194387880       ns 0.19438788           ns\n2 value   ctrl   trt2 10 10 0.087681675       ns 0.17536335           ns\n3 value   trt1   trt2 10 10 0.004459236       ** 0.01337771            *"
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 6,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T10:05:02.483Z",
    "durationMs": 74.9,
    "requestId": "22460-1795946702483082",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** PlantGrowth, classic ANOVA without a post-test, with the normality tests. */
export const MG_ANOVA_NONE_REPLY: unknown = {
  "status": "ok",
  "procedure": "anova",
  "options": {
    "level": 0.95,
    "normality": true,
    "postHoc": "none",
    "variances": "classic"
  },
  "results": [
    {
      "id": "groups",
      "groups": [
        {
          "id": "ctrl",
          "n": 10,
          "describe": {
            "mean": 5.032,
            "sd": 0.583091378392406,
            "median": 5.155
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.956681490411735,
            "p": 0.747473443829621,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.9608106008245,
            "p": 0.795075162016738,
            "warnings": []
          }
        },
        {
          "id": "trt1",
          "n": 10,
          "describe": {
            "mean": 4.661,
            "sd": 0.793675696434703,
            "median": 4.55
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.930410693515037,
            "p": 0.45194396031826,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.954886129078366,
            "p": 0.726361401357015,
            "warnings": []
          }
        },
        {
          "id": "trt2",
          "n": 10,
          "describe": {
            "mean": 5.526,
            "sd": 0.442573283322786,
            "median": 5.435
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.94100519724202,
            "p": 0.564251894771995,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.953018842873201,
            "p": 0.70427235248384,
            "warnings": []
          }
        }
      ],
      "method": "One-way ANOVA",
      "statistic": {
        "name": "F",
        "value": 4.84608786238014,
        "df": [
          2,
          27
        ]
      },
      "p": {
        "raw": 0.0159099583256229,
        "calculation": "F distribution"
      },
      "effect": {
        "name": "eta squared",
        "definition": "SS(between) / SS(total)",
        "value": 0.26414829683212
      },
      "warnings": [],
      "output": "  Effect DFn DFd     F     p p<.05   ges\n1  group   2  27 4.846 0.016     * 0.264\n\nGroup ctrl:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95668, p-value = 0.7475\n\n\nLogarithms of group ctrl:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.96081, p-value = 0.7951\n\n\nGroup trt1:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.93041, p-value = 0.4519\n\n\nLogarithms of group trt1:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95489, p-value = 0.7264\n\n\nGroup trt2:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.94101, p-value = 0.5643\n\n\nLogarithms of group trt2:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95302, p-value = 0.7043\n",
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 1.11918569487039,
        "df": [
          2,
          27
        ],
        "p": 0.341226624125474,
        "center": "median"
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 6,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T10:05:02.581Z",
    "durationMs": 28.7,
    "requestId": "22460-1795946702581943",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** PlantGrowth, Kruskal-Wallis test with Dunn's test (Holm), with the normality tests. */
export const MG_KRUSKAL_DUNN_REPLY: unknown = {
  "status": "ok",
  "procedure": "kruskal",
  "options": {
    "level": 0.95,
    "normality": true,
    "postHoc": "dunn"
  },
  "results": [
    {
      "id": "groups",
      "groups": [
        {
          "id": "ctrl",
          "n": 10,
          "describe": {
            "mean": 5.032,
            "sd": 0.583091378392406,
            "median": 5.155
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.956681490411735,
            "p": 0.747473443829621,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.9608106008245,
            "p": 0.795075162016738,
            "warnings": []
          }
        },
        {
          "id": "trt1",
          "n": 10,
          "describe": {
            "mean": 4.661,
            "sd": 0.793675696434703,
            "median": 4.55
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.930410693515037,
            "p": 0.45194396031826,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.954886129078366,
            "p": 0.726361401357015,
            "warnings": []
          }
        },
        {
          "id": "trt2",
          "n": 10,
          "describe": {
            "mean": 5.526,
            "sd": 0.442573283322786,
            "median": 5.435
          },
          "normality": {
            "test": "Shapiro-Wilk",
            "W": 0.94100519724202,
            "p": 0.564251894771995,
            "warnings": []
          },
          "lognormality": {
            "test": "Shapiro-Wilk (logarithms)",
            "W": 0.953018842873201,
            "p": 0.70427235248384,
            "warnings": []
          }
        }
      ],
      "method": "Kruskal-Wallis rank sum test",
      "statistic": {
        "name": "H",
        "value": 7.98822874944372,
        "df": [
          2
        ]
      },
      "p": {
        "raw": 0.018423755731472,
        "calculation": "chi-squared distribution"
      },
      "effect": {
        "name": "eta squared (H)",
        "definition": "(H - k + 1) / (n - k)",
        "value": 0.221786249979397,
        "magnitude": "large"
      },
      "warnings": [],
      "output": "    .y.  n statistic df          p         method\n1 value 30  7.988229  2 0.01842376 Kruskal-Wallis\n\nPost-test (Dunn's test):\n    .y. group1 group2 n1 n2 estimate estimate1 estimate2 statistic          p\n1 value   ctrl   trt1 10 10    -4.40     14.75     10.35 -1.117725 0.26368427\n2 value   ctrl   trt2 10 10     6.65     14.75     21.40  1.689290 0.09116394\n3 value   trt1   trt2 10 10    11.05     10.35     21.40  2.807015 0.00500029\n     method      p.adj p.adj.signif\n1 Dunn Test 0.26368427           ns\n2 Dunn Test 0.18232789           ns\n3 Dunn Test 0.01500087            *\n\nGroup ctrl:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95668, p-value = 0.7475\n\n\nLogarithms of group ctrl:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.96081, p-value = 0.7951\n\n\nGroup trt1:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.93041, p-value = 0.4519\n\n\nLogarithms of group trt1:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95489, p-value = 0.7264\n\n\nGroup trt2:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.94101, p-value = 0.5643\n\n\nLogarithms of group trt2:\n\n\tShapiro-Wilk normality test\n\ndata:  x\nW = 0.95302, p-value = 0.7043\n",
      "postHoc": {
        "method": "dunn",
        "label": "Dunn's test",
        "adjustment": "Holm's method (family-wise)",
        "estimateName": "difference of the mean ranks (second - first)",
        "comparisons": [
          {
            "a": "ctrl",
            "b": "trt1",
            "n1": 10,
            "n2": 10,
            "estimate": -4.4,
            "statistic": {
              "name": "z",
              "value": -1.11772545437879
            },
            "p": {
              "raw": 0.263684267891386,
              "adjusted": 0.263684267891386
            }
          },
          {
            "a": "ctrl",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 6.65,
            "statistic": {
              "name": "z",
              "value": 1.68928960718612
            },
            "p": {
              "raw": 0.0911639440484998,
              "adjusted": 0.182327888097
            }
          },
          {
            "a": "trt1",
            "b": "trt2",
            "n1": 10,
            "n2": 10,
            "estimate": 11.05,
            "statistic": {
              "name": "z",
              "value": 2.80701506156491
            },
            "p": {
              "raw": 0.0050002903702577,
              "adjusted": 0.0150008711107731
            }
          }
        ],
        "warnings": [],
        "output": "    .y. group1 group2 n1 n2 estimate estimate1 estimate2 statistic          p\n1 value   ctrl   trt1 10 10    -4.40     14.75     10.35 -1.117725 0.26368427\n2 value   ctrl   trt2 10 10     6.65     14.75     21.40  1.689290 0.09116394\n3 value   trt1   trt2 10 10    11.05     10.35     21.40  2.807015 0.00500029\n     method      p.adj p.adj.signif\n1 Dunn Test 0.26368427           ns\n2 Dunn Test 0.18232789           ns\n3 Dunn Test 0.01500087            *"
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 6,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T10:05:02.631Z",
    "durationMs": 57.4,
    "requestId": "22460-1795946702631319",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Two groups, one of a single value: the ANOVA and the Games-Howell comparison cannot be calculated. */
export const MG_FEW_REPLY: unknown = {
  "status": "partial",
  "procedure": "anova",
  "options": {
    "level": 0.95,
    "normality": false,
    "postHoc": "games_howell",
    "variances": "classic"
  },
  "results": [
    {
      "id": "groups",
      "groups": [
        {
          "id": "a",
          "n": 3,
          "describe": {
            "mean": 2,
            "sd": 1,
            "median": 2
          }
        },
        {
          "id": "b",
          "n": 1,
          "describe": {
            "mean": 4,
            "sd": {
              "special": "NA",
              "reason": "needs 2 values"
            },
            "median": 4
          }
        }
      ],
      "unavailable": "not enough observations",
      "warnings": [],
      "levene": {
        "test": "Levene (centred on the medians)",
        "statistic": 1,
        "df": [
          1,
          2
        ],
        "p": 0.422649730810374,
        "center": "median"
      },
      "postHoc": {
        "method": "games_howell",
        "label": "Games-Howell",
        "adjustment": "Games-Howell (studentized range with Welch's degrees of freedom; family-wise)",
        "estimateName": "difference of the means (second - first)",
        "level": 0.95,
        "comparisons": [
          {
            "a": "a",
            "b": "b",
            "n1": 3,
            "n2": 1,
            "estimate": 2,
            "interval": [
              {
                "special": "NA",
                "reason": "not calculated"
              },
              {
                "special": "NA",
                "reason": "not calculated"
              }
            ],
            "p": {
              "adjusted": {
                "special": "NA",
                "reason": "not calculated"
              }
            }
          }
        ],
        "warnings": "There was 1 warning in `mutate()`.\nℹ In argument: `data = map(.data$data, .f, ...)`.\nCaused by warning:\n! Some groups have zero or undefined variance (constant values or a single observation). The affected Games-Howell comparisons are undefined and are returned as NA.",
        "output": "    .y. group1 group2 estimate conf.low conf.high p.adj p.adj.signif\n1 value      a      b        2       NA        NA    NA             "
      },
      "output": "Post-test (Games-Howell):\n    .y. group1 group2 estimate conf.low conf.high p.adj p.adj.signif\n1 value      a      b        2       NA        NA    NA             "
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 6,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T10:05:02.716Z",
    "durationMs": 94.2,
    "requestId": "22460-1795946702716793",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

// ---- Correlation (contract 8; 29 Nov 2026; R 4.6.0, rstatix 1.1.0): x = 1 to 10 against two series of ten values each.
export const COR_X = [1,2,3,4,5,6,7,8,9,10];
export const COR_Y1 = [2.1,2.9,4.2,3.8,6.1,7,6.5,8.8,9.1,9.9];
export const COR_Y2 = [5,3,6,2,4,1,3,2,1,0];

/** Pearson's r of x with two series and one of two pairs, two-sided, 95%, Holm. */
export const COR_PEARSON_REPLY: unknown = {
  "status": "partial",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "holm",
    "normality": false,
    "lognormality": false,
    "method": "pearson"
  },
  "results": [
    {
      "id": "a",
      "n": 10,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df            p  conf.low conf.high  method\n1    x    y 0.98  14.15896  8 6.022394e-07 0.9174712 0.9955634 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = 14.159, df = 8, p-value = 6.022e-07\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n 0.9174712 0.9955634\nsample estimates:\n      cor \n0.9806255 \n",
      "statistic": {
        "name": "t",
        "value": 14.1589632392823,
        "df": [
          8
        ]
      },
      "p": {
        "raw": 6.02239428648338e-7,
        "calculation": "t distribution",
        "adjusted": 0.00000120447885729668
      },
      "estimate": {
        "name": "r",
        "value": 0.980625475144775,
        "interval": [
          0.917471217383104,
          0.99556344006168
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.961626322502916
      }
    },
    {
      "id": "b",
      "n": 10,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2   cor statistic df           p   conf.low  conf.high  method\n1    x    y -0.77 -3.387097  8 0.009540865 -0.9419623 -0.2669599 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = -3.3871, df = 8, p-value = 0.009541\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n -0.9419623 -0.2669599\nsample estimates:\n       cor \n-0.7675693 \n",
      "statistic": {
        "name": "t",
        "value": -3.38709705656455,
        "df": [
          8
        ]
      },
      "p": {
        "raw": 0.0095408651886845,
        "calculation": "t distribution",
        "adjusted": 0.0095408651886845
      },
      "estimate": {
        "name": "r",
        "value": -0.767569315816634,
        "interval": [
          -0.941962335987772,
          -0.26695986916238
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.589162654583215
      }
    },
    {
      "id": "c",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs"
    }
  ],
  "adjustment": {
    "method": "holm",
    "controls": "family-wise error rate",
    "family": [
      "a",
      "b"
    ],
    "size": 2
  },
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 8,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T11:50:09.384Z",
    "durationMs": 45.9,
    "requestId": "18972-1795953009384142",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Spearman's rho of the same, two-sided, 95%, Holm (the second series has ties). */
export const COR_SPEARMAN_REPLY: unknown = {
  "status": "partial",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "holm",
    "normality": false,
    "lognormality": false,
    "method": "spearman"
  },
  "results": [
    {
      "id": "a",
      "n": 10,
      "method": "Spearman's rank correlation rho",
      "warnings": [],
      "output": "  var1 var2  cor statistic p   method\n1    x    y 0.98         4 0 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 4, p-value < 2.2e-16\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\n      rho \n0.9757576 \n",
      "statistic": {
        "name": "S",
        "value": 4.00000000000003,
        "df": []
      },
      "p": {
        "raw": 0,
        "calculation": "Edgeworth series approximation",
        "adjusted": 0
      },
      "estimate": {
        "name": "rho",
        "value": 0.975757575757576,
        "interval": [
          0.86179686241573,
          0.995951918487371
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "b",
      "n": 10,
      "method": "Spearman's rank correlation rho",
      "warnings": "cannot compute exact p-value with ties",
      "output": "  var1 var2   cor statistic           p   method\n1    x    y -0.78  293.1705 0.008212941 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 293.17, p-value = 0.008213\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\n       rho \n-0.7767911 \n",
      "statistic": {
        "name": "S",
        "value": 293.170531656794,
        "df": []
      },
      "p": {
        "raw": 0.00821294103753817,
        "calculation": "t approximation (ties or 1290 pairs or more)",
        "adjusted": 0.00821294103753817
      },
      "estimate": {
        "name": "rho",
        "value": -0.776791100950265,
        "interval": [
          -0.954706786563449,
          -0.189710677296813
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "c",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs"
    }
  ],
  "adjustment": {
    "method": "holm",
    "controls": "family-wise error rate",
    "family": [
      "a",
      "b"
    ],
    "size": 2
  },
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 8,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T11:50:09.462Z",
    "durationMs": 31.3,
    "requestId": "18972-1795953009462055",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Kendall's tau of the same, two-sided, 95%, Holm. */
export const COR_KENDALL_REPLY: unknown = {
  "status": "partial",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "holm",
    "normality": false,
    "lognormality": false,
    "method": "kendall"
  },
  "results": [
    {
      "id": "a",
      "n": 10,
      "method": "Kendall's rank correlation tau",
      "warnings": [],
      "output": "  var1 var2  cor statistic           p  method\n1    x    y 0.91        43 2.97619e-05 Kendall\n\n\n\tKendall's rank correlation tau\n\ndata:  x and y\nT = 43, p-value = 2.976e-05\nalternative hypothesis: true tau is not equal to 0\nsample estimates:\n      tau \n0.9111111 \n",
      "statistic": {
        "name": "T",
        "value": 43,
        "df": []
      },
      "p": {
        "raw": 0.0000297619047620046,
        "calculation": "exact",
        "adjusted": 0.0000595238095240092
      },
      "estimate": {
        "name": "tau",
        "value": 0.911111111111111,
        "interval": [
          {
            "special": "NA",
            "reason": "Kendall's tau has no confidence interval here"
          },
          {
            "special": "NA",
            "reason": "Kendall's tau has no confidence interval here"
          }
        ],
        "level": 0.95,
        "sides": "two"
      }
    },
    {
      "id": "b",
      "n": 10,
      "method": "Kendall's rank correlation tau",
      "warnings": "cannot compute exact p-value with ties",
      "output": "  var1 var2   cor statistic         p  method\n1    x    y -0.64 -2.535001 0.0112447 Kendall\n\n\n\tKendall's rank correlation tau\n\ndata:  x and y\nz = -2.535, p-value = 0.01124\nalternative hypothesis: true tau is not equal to 0\nsample estimates:\n       tau \n-0.6440612 \n",
      "statistic": {
        "name": "z",
        "value": -2.53500088919052,
        "df": []
      },
      "p": {
        "raw": 0.0112447040618536,
        "calculation": "normal approximation",
        "adjusted": 0.0112447040618536
      },
      "estimate": {
        "name": "tau",
        "value": -0.644061188719531,
        "interval": [
          {
            "special": "NA",
            "reason": "Kendall's tau has no confidence interval here"
          },
          {
            "special": "NA",
            "reason": "Kendall's tau has no confidence interval here"
          }
        ],
        "level": 0.95,
        "sides": "two"
      }
    },
    {
      "id": "c",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs"
    }
  ],
  "adjustment": {
    "method": "holm",
    "controls": "family-wise error rate",
    "family": [
      "a",
      "b"
    ],
    "size": 2
  },
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 8,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T11:50:09.516Z",
    "durationMs": 40,
    "requestId": "18972-1795953009516064",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Pearson's r of x with the first series, one-sided (greater), 95%, no adjustment. */
export const COR_PEARSON_GREATER_REPLY: unknown = {
  "status": "ok",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "greater",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "lognormality": false,
    "method": "pearson"
  },
  "results": [
    {
      "id": "a",
      "n": 10,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df            p  conf.low conf.high  method\n1    x    y 0.98  14.15896  8 3.011197e-07 0.9343898         1 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = 14.159, df = 8, p-value = 3.011e-07\nalternative hypothesis: true correlation is greater than 0\n95 percent confidence interval:\n 0.9343898 1.0000000\nsample estimates:\n      cor \n0.9806255 \n",
      "statistic": {
        "name": "t",
        "value": 14.1589632392823,
        "df": [
          8
        ]
      },
      "p": {
        "raw": 3.01119714324169e-7,
        "calculation": "t distribution"
      },
      "estimate": {
        "name": "r",
        "value": 0.980625475144775,
        "interval": [
          0.934389826347838,
          1
        ],
        "level": 0.95,
        "sides": "greater"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.961626322502916
      }
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 8,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T11:50:09.575Z",
    "durationMs": 14.8,
    "requestId": "18972-1795953009575546",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

// ---- Correlation of every variable with every other (contract 9; 29 Nov 2026; R 4.6.0, rstatix 1.1.0).
export const COR_MATRIX = {"v1":[1,2,3,4,5,6,7,8],"v2":[2.1,2.9,4.2,3.8,6.1,7,6.5,8.8],"v3":[5,null,6,2,4,1,3,2],"v4":[1,null,2,null,3,null,4,null],"v5":[1,2,null,null,null,null,null,null]};

/** Pearson's r of every variable against every other: five variables of eight rows with empty cells (the fifth has two values), two-sided, 95%, Holm. */
export const COR_MATRIX_PEARSON_REPLY: unknown = {
  "status": "partial",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "holm",
    "normality": false,
    "lognormality": false,
    "method": "pearson",
    "design": "matrix"
  },
  "results": [
    {
      "id": "v1~v2",
      "a": "v1",
      "b": "v2",
      "n": 8,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df            p  conf.low conf.high  method\n1    x    y 0.96  8.973333  6 0.0001070469 0.8120881 0.9937945 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = 8.9733, df = 6, p-value = 0.000107\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n 0.8120881 0.9937945\nsample estimates:\n      cor \n0.9647033 \n",
      "statistic": {
        "name": "t",
        "value": 8.97333327471858,
        "df": [
          6
        ]
      },
      "p": {
        "raw": 0.000107046922393665,
        "calculation": "t distribution",
        "adjusted": 0.000535234611968325
      },
      "estimate": {
        "name": "r",
        "value": 0.96470329196415,
        "interval": [
          0.812088076627318,
          0.993794456722963
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.930652441526467
      }
    },
    {
      "id": "v1~v3",
      "a": "v1",
      "b": "v3",
      "n": 7,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2   cor statistic df          p   conf.low conf.high  method\n1    x    y -0.68 -2.077778  5 0.09232227 -0.9478729 0.1484549 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = -2.0778, df = 5, p-value = 0.09232\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n -0.9478729  0.1484549\nsample estimates:\n       cor \n-0.6807025 \n",
      "statistic": {
        "name": "t",
        "value": -2.07777785785555,
        "df": [
          5
        ]
      },
      "p": {
        "raw": 0.092322265553021,
        "calculation": "t distribution",
        "adjusted": 0.276966796659063
      },
      "estimate": {
        "name": "r",
        "value": -0.680702456391141,
        "interval": [
          -0.947872870712659,
          0.148454894464134
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.463355834136933
      }
    },
    {
      "id": "v1~v4",
      "a": "v1",
      "b": "v4",
      "n": 4,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2 cor statistic df p conf.low conf.high  method\n1    x    y   1       Inf  2 0        1         1 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = Inf, df = 2, p-value < 2.2e-16\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n 1 1\nsample estimates:\ncor \n  1 \n",
      "statistic": {
        "name": "t",
        "value": {
          "special": "Inf",
          "reason": "not calculated"
        },
        "df": [
          2
        ]
      },
      "p": {
        "raw": 0,
        "calculation": "t distribution",
        "adjusted": 0
      },
      "estimate": {
        "name": "r",
        "value": 1,
        "interval": [
          1,
          1
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 1
      }
    },
    {
      "id": "v1~v5",
      "a": "v1",
      "b": "v5",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs"
    },
    {
      "id": "v2~v3",
      "a": "v2",
      "b": "v3",
      "n": 7,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df         p   conf.low conf.high  method\n1    x    y -0.6  -1.68798  5 0.1522173 -0.9324757  0.275614 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = -1.688, df = 5, p-value = 0.1522\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n -0.9324757  0.2756140\nsample estimates:\n       cor \n-0.6024937 \n",
      "statistic": {
        "name": "t",
        "value": -1.68798022515571,
        "df": [
          5
        ]
      },
      "p": {
        "raw": 0.152217324493137,
        "calculation": "t distribution",
        "adjusted": 0.304434648986273
      },
      "estimate": {
        "name": "r",
        "value": -0.602493713924628,
        "interval": [
          -0.932475688892824,
          0.275613979484876
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.362998675318692
      }
    },
    {
      "id": "v2~v4",
      "a": "v2",
      "b": "v4",
      "n": 4,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df          p   conf.low conf.high  method\n1    x    y 0.97  5.315452  2 0.03361855 0.07433473 0.9993217 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = 5.3155, df = 2, p-value = 0.03362\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n 0.07433473 0.99932175\nsample estimates:\n      cor \n0.9663814 \n",
      "statistic": {
        "name": "t",
        "value": 5.31545174575615,
        "df": [
          2
        ]
      },
      "p": {
        "raw": 0.0336185543456367,
        "calculation": "t distribution",
        "adjusted": 0.134474217382547
      },
      "estimate": {
        "name": "r",
        "value": 0.966381445654363,
        "interval": [
          0.0743347316949118,
          0.999321748332382
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.933893098505017
      }
    },
    {
      "id": "v2~v5",
      "a": "v2",
      "b": "v5",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs"
    },
    {
      "id": "v3~v4",
      "a": "v3",
      "b": "v4",
      "n": 4,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df   p   conf.low conf.high  method\n1    x    y -0.8 -1.885618  2 0.2 -0.9956003 0.6969534 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = -1.8856, df = 2, p-value = 0.2\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n -0.9956003  0.6969534\nsample estimates:\n cor \n-0.8 \n",
      "statistic": {
        "name": "t",
        "value": -1.88561808316413,
        "df": [
          2
        ]
      },
      "p": {
        "raw": 0.2,
        "calculation": "t distribution",
        "adjusted": 0.304434648986273
      },
      "estimate": {
        "name": "r",
        "value": -0.8,
        "interval": [
          -0.995600250466586,
          0.696953445299322
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.64
      }
    },
    {
      "id": "v3~v5",
      "a": "v3",
      "b": "v5",
      "n": 1,
      "unavailable": "the correlation needs at least 3 pairs"
    },
    {
      "id": "v4~v5",
      "a": "v4",
      "b": "v5",
      "n": 1,
      "unavailable": "the correlation needs at least 3 pairs"
    }
  ],
  "adjustment": {
    "method": "holm",
    "controls": "family-wise error rate",
    "family": [
      "v1~v2",
      "v1~v3",
      "v1~v4",
      "v2~v3",
      "v2~v4",
      "v3~v4"
    ],
    "size": 6
  },
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 9,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T12:09:57.193Z",
    "durationMs": 201.6,
    "requestId": "19756-1795954197193445",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Spearman's rho of the same, two-sided, 95%, no adjustment. */
export const COR_MATRIX_SPEARMAN_REPLY: unknown = {
  "status": "partial",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "lognormality": false,
    "method": "spearman",
    "design": "matrix"
  },
  "results": [
    {
      "id": "v1~v2",
      "a": "v1",
      "b": "v2",
      "n": 8,
      "method": "Spearman's rank correlation rho",
      "warnings": [],
      "output": "  var1 var2  cor statistic           p   method\n1    x    y 0.95         4 0.001140873 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 4, p-value = 0.001141\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\n     rho \n0.952381 \n",
      "statistic": {
        "name": "S",
        "value": 3.99999999999999,
        "df": []
      },
      "p": {
        "raw": 0.00114087301587302,
        "calculation": "exact"
      },
      "estimate": {
        "name": "rho",
        "value": 0.952380952380953,
        "interval": [
          0.664056163040859,
          0.994123946556469
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "v1~v3",
      "a": "v1",
      "b": "v3",
      "n": 7,
      "method": "Spearman's rank correlation rho",
      "warnings": "cannot compute exact p-value with ties",
      "output": "  var1 var2   cor statistic        p   method\n1    x    y -0.65   92.3258 0.114996 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 92.326, p-value = 0.115\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\n      rho \n-0.648675 \n",
      "statistic": {
        "name": "S",
        "value": 92.3257984958849,
        "df": []
      },
      "p": {
        "raw": 0.114995981356126,
        "calculation": "t approximation (ties or 1290 pairs or more)"
      },
      "estimate": {
        "name": "rho",
        "value": -0.648674973140802,
        "interval": [
          -0.95185521921957,
          0.296014842182036
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "v1~v4",
      "a": "v1",
      "b": "v4",
      "n": 4,
      "method": "Spearman's rank correlation rho",
      "warnings": [],
      "output": "  var1 var2 cor statistic          p   method\n1    x    y   1         0 0.08333333 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 0, p-value = 0.08333\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\nrho \n  1 \n",
      "statistic": {
        "name": "S",
        "value": 0,
        "df": []
      },
      "p": {
        "raw": 0.0833333333333333,
        "calculation": "exact"
      },
      "estimate": {
        "name": "rho",
        "value": 1,
        "interval": [
          1,
          1
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "v1~v5",
      "a": "v1",
      "b": "v5",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs"
    },
    {
      "id": "v2~v3",
      "a": "v2",
      "b": "v3",
      "n": 7,
      "method": "Spearman's rank correlation rho",
      "warnings": "cannot compute exact p-value with ties",
      "output": "  var1 var2   cor statistic       p   method\n1    x    y -0.59  89.29865 0.15909 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 89.299, p-value = 0.1591\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\n       rho \n-0.5946187 \n",
      "statistic": {
        "name": "S",
        "value": 89.2986486212279,
        "df": []
      },
      "p": {
        "raw": 0.159089993701185,
        "calculation": "t approximation (ties or 1290 pairs or more)"
      },
      "estimate": {
        "name": "rho",
        "value": -0.594618725379069,
        "interval": [
          -0.941131833250027,
          0.361231169405968
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "v2~v4",
      "a": "v2",
      "b": "v4",
      "n": 4,
      "method": "Spearman's rank correlation rho",
      "warnings": [],
      "output": "  var1 var2 cor statistic          p   method\n1    x    y   1         0 0.08333333 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 0, p-value = 0.08333\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\nrho \n  1 \n",
      "statistic": {
        "name": "S",
        "value": 0,
        "df": []
      },
      "p": {
        "raw": 0.0833333333333333,
        "calculation": "exact"
      },
      "estimate": {
        "name": "rho",
        "value": 1,
        "interval": [
          1,
          1
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "v2~v5",
      "a": "v2",
      "b": "v5",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs"
    },
    {
      "id": "v3~v4",
      "a": "v3",
      "b": "v4",
      "n": 4,
      "method": "Spearman's rank correlation rho",
      "warnings": [],
      "output": "  var1 var2  cor statistic         p   method\n1    x    y -0.8        18 0.3333333 Spearman\n\n\n\tSpearman's rank correlation rho\n\ndata:  x and y\nS = 18, p-value = 0.3333\nalternative hypothesis: true rho is not equal to 0\nsample estimates:\n rho \n-0.8 \n",
      "statistic": {
        "name": "S",
        "value": 18,
        "df": []
      },
      "p": {
        "raw": 0.333333333333333,
        "calculation": "exact"
      },
      "estimate": {
        "name": "rho",
        "value": -0.8,
        "interval": [
          -0.99754336027754,
          0.818816304971491
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "approximation: Fisher z with the Bonett-Wright standard error"
    },
    {
      "id": "v3~v5",
      "a": "v3",
      "b": "v5",
      "n": 1,
      "unavailable": "the correlation needs at least 3 pairs"
    },
    {
      "id": "v4~v5",
      "a": "v4",
      "b": "v5",
      "n": 1,
      "unavailable": "the correlation needs at least 3 pairs"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 9,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T12:09:57.464Z",
    "durationMs": 204.2,
    "requestId": "19756-1795954197464104",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

// ---- A matrix with a constant variable of 100 rows (v3) and a variable with two values (v4) (contract 10; 29 Nov 2026).
export const COR_MATRIX_CONSTANT_ROWS = 100;

/** Pearson's r of every variable against every other, two-sided, 95%, Holm: v3 is 5 in every row, v4 has two values. */
export const COR_MATRIX_CONSTANT_REPLY: unknown = {
  "status": "partial",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "holm",
    "normality": false,
    "lognormality": false,
    "method": "pearson",
    "design": "matrix"
  },
  "results": [
    {
      "id": "v1~v2",
      "a": "v1",
      "b": "v2",
      "n": 100,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df            p  conf.low conf.high  method\n1    x    y 0.99  63.38916 98 2.345154e-81 0.9822216 0.9919404 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = 63.389, df = 98, p-value < 2.2e-16\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n 0.9822216 0.9919404\nsample estimates:\n      cor \n0.9880241 \n",
      "statistic": {
        "name": "t",
        "value": 63.3891592801455,
        "df": [
          98
        ]
      },
      "p": {
        "raw": 2.34515429084255e-81,
        "calculation": "t distribution",
        "adjusted": 7.03546287252764e-81
      },
      "estimate": {
        "name": "r",
        "value": 0.988024063104119,
        "interval": [
          0.982221590356727,
          0.99194043938104
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.976191549272772
      }
    },
    {
      "id": "v1~v3",
      "a": "v1",
      "b": "v3",
      "n": 100,
      "unavailable": "every y value is the same",
      "unavailableCode": "constant_y"
    },
    {
      "id": "v1~v4",
      "a": "v1",
      "b": "v4",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs",
      "unavailableCode": "too_few_pairs"
    },
    {
      "id": "v1~v5",
      "a": "v1",
      "b": "v5",
      "n": 100,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2    cor  statistic df         p   conf.low conf.high  method\n1    x    y -0.018 -0.1826503 98 0.8554498 -0.2140897  0.178618 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = -0.18265, df = 98, p-value = 0.8554\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n -0.2140897  0.1786180\nsample estimates:\n        cor \n-0.01844732 \n",
      "statistic": {
        "name": "t",
        "value": -0.182650264854974,
        "df": [
          98
        ]
      },
      "p": {
        "raw": 0.855449760163694,
        "calculation": "t distribution",
        "adjusted": 1
      },
      "estimate": {
        "name": "r",
        "value": -0.0184473233327462,
        "interval": [
          -0.214089710813262,
          0.178617996749144
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.000340303738142881
      }
    },
    {
      "id": "v2~v3",
      "a": "v2",
      "b": "v3",
      "n": 100,
      "unavailable": "every y value is the same",
      "unavailableCode": "constant_y"
    },
    {
      "id": "v2~v4",
      "a": "v2",
      "b": "v4",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs",
      "unavailableCode": "too_few_pairs"
    },
    {
      "id": "v2~v5",
      "a": "v2",
      "b": "v5",
      "n": 100,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2    cor  statistic df         p   conf.low conf.high  method\n1    x    y -0.017 -0.1674163 98 0.8673875 -0.2126211 0.1801071 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = -0.16742, df = 98, p-value = 0.8674\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n -0.2126211  0.1801071\nsample estimates:\n        cor \n-0.01690918 \n",
      "statistic": {
        "name": "t",
        "value": -0.167416311197787,
        "df": [
          98
        ]
      },
      "p": {
        "raw": 0.867387475293026,
        "calculation": "t distribution",
        "adjusted": 1
      },
      "estimate": {
        "name": "r",
        "value": -0.0169091834161484,
        "interval": [
          -0.212621128925988,
          0.180107118631872
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.000285920483800948
      }
    },
    {
      "id": "v3~v4",
      "a": "v3",
      "b": "v4",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs",
      "unavailableCode": "too_few_pairs"
    },
    {
      "id": "v3~v5",
      "a": "v3",
      "b": "v5",
      "n": 100,
      "unavailable": "every x value is the same",
      "unavailableCode": "constant_x"
    },
    {
      "id": "v4~v5",
      "a": "v4",
      "b": "v5",
      "n": 2,
      "unavailable": "the correlation needs at least 3 pairs",
      "unavailableCode": "too_few_pairs"
    }
  ],
  "adjustment": {
    "method": "holm",
    "controls": "family-wise error rate",
    "family": [
      "v1~v2",
      "v1~v5",
      "v2~v5"
    ],
    "size": 3
  },
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 10,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T12:41:00.558Z",
    "durationMs": 224.9,
    "requestId": "16032-1795956060558818",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

// ---- Values of extreme magnitude and a Wilcoxon test with ties (contract 11; 29 Nov 2026; R 4.6.0).

/** Two-sample Wilcoxon of 1, 1, 2 against 2, 3, 4: ties, under 50 values in each group: R 4.6 gives the exact test conditional on the ranks (p = 0.2). */
export const TG_W_TIES_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_sample_wilcoxon",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "lognormality": false,
    "paired": false,
    "variances": "welch",
    "hedges": false
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 3,
        "describe": {
          "mean": 1.33333333333333,
          "sd": 0.577350269189626,
          "median": 1
        }
      },
      "b": {
        "id": "b",
        "n": 3,
        "describe": {
          "mean": 3,
          "sd": 1,
          "median": 3
        }
      },
      "method": "Wilcoxon rank sum test",
      "statistic": {
        "name": "W",
        "value": 0.5,
        "df": []
      },
      "p": {
        "raw": 0.2,
        "calculation": "exact, conditional on the ranks"
      },
      "estimate": {
        "name": "location shift (Hodges-Lehmann)",
        "value": -2,
        "interval": [
          {
            "special": "-Inf",
            "reason": "one-sided interval: no lower limit"
          },
          {
            "special": "Inf",
            "reason": "one-sided interval: no upper limit"
          }
        ],
        "level": 0.95,
        "sides": "two"
      },
      "effect": {
        "name": "rank-biserial r",
        "definition": "2 U / (n A * n B) - 1, U = W: the pairs where A is above B, ties half",
        "value": -0.888888888888889
      },
      "warnings": [],
      "output": "  estimate   .y. group1 group2 n1 n2 statistic   p conf.low conf.high\n1       -2 value      a      b  3  3       0.5 0.2     -Inf       Inf\n                  method alternative\n1 Wilcoxon rank sum test   two.sided"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 11,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T12:51:30.474Z",
    "durationMs": 36.1,
    "requestId": "19624-1795956690474295",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Two-sample Wilcoxon of 60 values with ties against 60 others: from 50 values the normal approximation with a continuity correction. */
export const TG_W_MANY_TIES_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_sample_wilcoxon",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "lognormality": false,
    "paired": false,
    "variances": "welch",
    "hedges": false
  },
  "results": [
    {
      "id": "a:b",
      "a": {
        "id": "a",
        "n": 60,
        "describe": {
          "mean": 10.5,
          "sd": 5.81494276171605,
          "median": 10.5
        }
      },
      "b": {
        "id": "b",
        "n": 60,
        "describe": {
          "mean": 13.75,
          "sd": 7.30828413166542,
          "median": 12.5
        }
      },
      "method": "Wilcoxon rank sum test",
      "statistic": {
        "name": "W",
        "value": 1362,
        "df": []
      },
      "p": {
        "raw": 0.0215404292936552,
        "calculation": "normal approximation with continuity correction"
      },
      "estimate": {
        "name": "location shift (Hodges-Lehmann)",
        "value": -3.00003552653311,
        "interval": [
          -5.99997656594107,
          -0.0000411498344376662
        ],
        "level": 0.95,
        "sides": "two"
      },
      "effect": {
        "name": "rank-biserial r",
        "definition": "2 U / (n A * n B) - 1, U = W: the pairs where A is above B, ties half",
        "value": -0.243333333333333
      },
      "warnings": [],
      "output": "   estimate   .y. group1 group2 n1 n2 statistic          p  conf.low\n1 -3.000036 value      a      b 60 60      1362 0.02154043 -5.999977\n      conf.high                 method alternative\n1 -4.114983e-05 Wilcoxon rank sum test   two.sided"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 11,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T12:51:30.651Z",
    "durationMs": 99.1,
    "requestId": "19624-1795956690651487",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Descriptive statistics of five distinct values scaled by 1e-200 and by 1e200, of -1e308 and 1e308, of four equal values, and of the plain values 1, 2, 3, 4, 9. */
export const D_EXTREME_REPLY: unknown = {
  "status": "ok",
  "procedure": "descriptive",
  "options": {
    "level": 0.95,
    "normality": false,
    "lognormality": false
  },
  "results": [
    {
      "id": "tiny",
      "stats": {
        "n": 5,
        "min": 1e-200,
        "q1": 1.5e-200,
        "median": 3e-200,
        "q3": 6.5e-200,
        "max": 9e-200,
        "range": 8e-200,
        "mean": 3.8e-200,
        "sd": 3.11448230047949e-200,
        "sem": 1.39283882771841e-200,
        "ciLow": -6.71405455482175e-202,
        "ciHigh": 7.66714054554822e-200,
        "cv": 81.9600605389339,
        "geoMean": 2.93015605158339e-200,
        "geoSdFactor": 2.25965600642971,
        "geoCiLow": 1.06485171526655e-200,
        "geoCiHigh": 8.06292027663359e-200,
        "skewness": 1.54913138125667,
        "kurtosis": 2.6750983101286,
        "sum": 1.9e-199
      }
    },
    {
      "id": "big",
      "stats": {
        "n": 5,
        "min": 1e+200,
        "q1": 1.5e+200,
        "median": 3e+200,
        "q3": 6.5e+200,
        "max": 9e+200,
        "range": 8e+200,
        "mean": 3.8e+200,
        "sd": 3.11448230047949e+200,
        "sem": 1.39283882771841e+200,
        "ciLow": -6.71405455482166e+198,
        "ciHigh": 7.66714054554822e+200,
        "cv": 81.9600605389339,
        "geoMean": 2.93015605158352e+200,
        "geoSdFactor": 2.25965600642971,
        "geoCiLow": 1.0648517152666e+200,
        "geoCiHigh": 8.06292027663394e+200,
        "skewness": 1.54913138125667,
        "kurtosis": 2.6750983101286,
        "sum": 1.9e+201
      }
    },
    {
      "id": "opposite",
      "stats": {
        "n": 2,
        "min": -1e+308,
        "q1": -1e+308,
        "median": 0,
        "q3": 1e+308,
        "max": 1e+308,
        "range": {
          "special": "Inf",
          "reason": "not calculated"
        },
        "mean": 0,
        "sd": 1.4142135623731e+308,
        "sem": 1e+308,
        "ciLow": {
          "special": "-Inf",
          "reason": "not calculated"
        },
        "ciHigh": {
          "special": "Inf",
          "reason": "not calculated"
        },
        "cv": {
          "special": "NA",
          "reason": "the mean is 0"
        },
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
        "skewness": {
          "special": "NA",
          "reason": "needs 3 values"
        },
        "kurtosis": {
          "special": "NA",
          "reason": "needs 4 values"
        },
        "sum": 0
      }
    },
    {
      "id": "equal",
      "stats": {
        "n": 4,
        "min": 0.1,
        "q1": 0.1,
        "median": 0.1,
        "q3": 0.1,
        "max": 0.1,
        "range": 0,
        "mean": 0.1,
        "sd": 0,
        "sem": 0,
        "ciLow": 0.1,
        "ciHigh": 0.1,
        "cv": 0,
        "geoMean": 0.1,
        "geoSdFactor": 1,
        "geoCiLow": 0.1,
        "geoCiHigh": 0.1,
        "skewness": {
          "special": "NA",
          "reason": "all values are equal"
        },
        "kurtosis": {
          "special": "NA",
          "reason": "all values are equal"
        },
        "sum": 0.4
      }
    },
    {
      "id": "plain",
      "stats": {
        "n": 5,
        "min": 1,
        "q1": 1.5,
        "median": 3,
        "q3": 6.5,
        "max": 9,
        "range": 8,
        "mean": 3.8,
        "sd": 3.11448230047949,
        "sem": 1.39283882771841,
        "ciLow": -0.0671405455482175,
        "ciHigh": 7.66714054554822,
        "cv": 81.9600605389339,
        "geoMean": 2.93015605158352,
        "geoSdFactor": 2.25965600642971,
        "geoCiLow": 1.06485171526657,
        "geoCiHigh": 8.06292027663417,
        "skewness": 1.54913138125667,
        "kurtosis": 2.6750983101286,
        "sum": 19
      }
    }
  ],
  "output": "                         tiny            big             opposite      \nNumber of values                 5               5               2     \nMinimum                     1e-200          1e+200         -1e+308     \n25% Percentile            1.5e-200        1.5e+200         -1e+308     \nMedian                      3e-200          3e+200               0     \n75% Percentile            6.5e-200        6.5e+200          1e+308     \nMaximum                     9e-200          9e+200          1e+308     \nRange                       8e-200          8e+200              NA     \nMean                      3.8e-200        3.8e+200               0     \nStd. Deviation           3.1144823e-200  3.1144823e+200  1.4142136e+308\nStd. Error of Mean       1.3928388e-200  1.3928388e+200     1e+308     \nLower CI of mean         -6.7140546e-202 -6.7140546e+198        NA     \nUpper CI of mean         7.6671405e-200  7.6671405e+200         NA     \nCoefficient of variation 81.960061       81.960061              NA     \nGeometric mean           2.9301561e-200  2.9301561e+200         NA     \nGeometric SD factor       2.259656        2.259656              NA     \nLower CI of geo. mean    1.0648517e-200  1.0648517e+200         NA     \nUpper CI of geo. mean    8.0629203e-200  8.0629203e+200         NA     \nSkewness                 1.5491314       1.5491314              NA     \nKurtosis                 2.6750983       2.6750983              NA     \nSum                       1.9e-199        1.9e+201               0     \n                         equal     plain       \nNumber of values                 4         5   \nMinimum                        0.1         1   \n25% Percentile                 0.1       1.5   \nMedian                         0.1         3   \n75% Percentile                 0.1       6.5   \nMaximum                        0.1         9   \nRange                            0         8   \nMean                           0.1       3.8   \nStd. Deviation                   0 3.1144823   \nStd. Error of Mean               0 1.3928388   \nLower CI of mean               0.1 -0.067140546\nUpper CI of mean               0.1 7.6671405   \nCoefficient of variation         0 81.960061   \nGeometric mean                 0.1 2.9301561   \nGeometric SD factor              1  2.259656   \nLower CI of geo. mean          0.1 1.0648517   \nUpper CI of geo. mean          0.1 8.0629203   \nSkewness                        NA 1.5491314   \nKurtosis                        NA 2.6750983   \nSum                            0.4        19   ",
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 11,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T12:51:30.074Z",
    "durationMs": 57,
    "requestId": "19624-1795956690074001",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Pearson's r of x = 1, 2, 3, 4, 9 times 1e-200 with 2, 4, 3, 6, 9 (series a), and of a series whose y is 5 in every row (series b). */
export const COR_TINY_REPLY: unknown = {
  "status": "partial",
  "procedure": "correlation",
  "options": {
    "mu": 0,
    "sides": "two",
    "level": 0.95,
    "adjust": "none",
    "normality": false,
    "lognormality": false,
    "method": "pearson",
    "design": "xy"
  },
  "results": [
    {
      "id": "a",
      "n": 5,
      "method": "Pearson's product-moment correlation",
      "warnings": [],
      "output": "  var1 var2  cor statistic df          p  conf.low conf.high  method\n1    x    y 0.95  5.203509  3 0.01379289 0.4085629 0.9967199 Pearson\n\n\n\tPearson's product-moment correlation\n\ndata:  x and y\nt = 5.2035, df = 3, p-value = 0.01379\nalternative hypothesis: true correlation is not equal to 0\n95 percent confidence interval:\n 0.4085629 0.9967199\nsample estimates:\n      cor \n0.9488174 \n",
      "statistic": {
        "name": "t",
        "value": 5.2035093991569,
        "df": [
          3
        ]
      },
      "p": {
        "raw": 0.0137928890156106,
        "calculation": "t distribution"
      },
      "estimate": {
        "name": "r",
        "value": 0.948817361134622,
        "interval": [
          0.408562917376176,
          0.996719893750089
        ],
        "level": 0.95,
        "sides": "two"
      },
      "intervalMethod": "Fisher z transformation",
      "effect": {
        "name": "r squared",
        "definition": "r squared",
        "value": 0.900254384790467
      }
    },
    {
      "id": "b",
      "n": 4,
      "unavailable": "every y value is the same",
      "unavailableCode": "constant_y"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 11,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T12:53:08.121Z",
    "durationMs": 192.6,
    "requestId": "17500-1795956788121966",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Response rate (contract 12): 8 of 20, 0 of 10 and 15 of 15 subjects with the outcome, 95%, Clopper-Pearson interval. Captured by curl from POST /v1/run on 29 Nov 2026. */
export const RR_CLOPPER_PEARSON_REPLY: unknown = {
  "status": "ok",
  "procedure": "response_rate",
  "options": {
    "level": 0.95,
    "interval": "clopper_pearson"
  },
  "results": [
    {
      "id": "g1",
      "n": 20,
      "events": 8,
      "method": "Clopper-Pearson (exact)",
      "estimate": {
        "name": "proportion",
        "value": 0.4,
        "interval": [
          0.191190060725307,
          0.63945741269251
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "\n\tExact binomial test\n\ndata:  x and n\nnumber of successes = 8, number of trials = 20, p-value = 0.5034\nalternative hypothesis: true probability of success is not equal to 0.5\n95 percent confidence interval:\n 0.1911901 0.6394574\nsample estimates:\nprobability of success \n                   0.4 \n"
    },
    {
      "id": "g2",
      "n": 10,
      "events": 0,
      "method": "Clopper-Pearson (exact)",
      "estimate": {
        "name": "proportion",
        "value": 0,
        "interval": [
          0,
          0.308497107818761
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "\n\tExact binomial test\n\ndata:  x and n\nnumber of successes = 0, number of trials = 10, p-value = 0.001953\nalternative hypothesis: true probability of success is not equal to 0.5\n95 percent confidence interval:\n 0.0000000 0.3084971\nsample estimates:\nprobability of success \n                     0 \n"
    },
    {
      "id": "g3",
      "n": 15,
      "events": 15,
      "method": "Clopper-Pearson (exact)",
      "estimate": {
        "name": "proportion",
        "value": 1,
        "interval": [
          0.781980639089466,
          1
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "\n\tExact binomial test\n\ndata:  x and n\nnumber of successes = 15, number of trials = 15, p-value = 6.104e-05\nalternative hypothesis: true probability of success is not equal to 0.5\n95 percent confidence interval:\n 0.7819806 1.0000000\nsample estimates:\nprobability of success \n                     1 \n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 12,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:34:53.568Z",
    "durationMs": 32.1,
    "requestId": "3372-1795962893568636",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** The same counts, Wilson score interval. */
export const RR_WILSON_REPLY: unknown = {
  "status": "ok",
  "procedure": "response_rate",
  "options": {
    "level": 0.95,
    "interval": "wilson"
  },
  "results": [
    {
      "id": "g1",
      "n": 20,
      "events": 8,
      "method": "Wilson score",
      "estimate": {
        "name": "proportion",
        "value": 0.4,
        "interval": [
          0.218806532372817,
          0.613418499237747
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "\n\t1-sample proportions test without continuity correction\n\ndata:  x out of n, null probability 0.5\nX-squared = 0.8, df = 1, p-value = 0.3711\nalternative hypothesis: true p is not equal to 0.5\n95 percent confidence interval:\n 0.2188065 0.6134185\nsample estimates:\n  p \n0.4 \n"
    },
    {
      "id": "g2",
      "n": 10,
      "events": 0,
      "method": "Wilson score",
      "estimate": {
        "name": "proportion",
        "value": 0,
        "interval": [
          0,
          0.277532799862889
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "\n\t1-sample proportions test without continuity correction\n\ndata:  x out of n, null probability 0.5\nX-squared = 10, df = 1, p-value = 0.001565\nalternative hypothesis: true p is not equal to 0.5\n95 percent confidence interval:\n 0.0000000 0.2775328\nsample estimates:\np \n0 \n"
    },
    {
      "id": "g3",
      "n": 15,
      "events": 15,
      "method": "Wilson score",
      "estimate": {
        "name": "proportion",
        "value": 1,
        "interval": [
          0.796116698964151,
          1
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "\n\t1-sample proportions test without continuity correction\n\ndata:  x out of n, null probability 0.5\nX-squared = 15, df = 1, p-value = 0.0001075\nalternative hypothesis: true p is not equal to 0.5\n95 percent confidence interval:\n 0.7961167 1.0000000\nsample estimates:\np \n1 \n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 12,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:34:54.005Z",
    "durationMs": 18,
    "requestId": "3372-1795962894005650",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** The same counts, Agresti-Coull interval. */
export const RR_AGRESTI_COULL_REPLY: unknown = {
  "status": "ok",
  "procedure": "response_rate",
  "options": {
    "level": 0.95,
    "interval": "agresti_coull"
  },
  "results": [
    {
      "id": "g1",
      "n": 20,
      "events": 8,
      "method": "Agresti-Coull",
      "estimate": {
        "name": "proportion",
        "value": 0.4,
        "interval": [
          0.218255410672584,
          0.61396962093798
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "Agresti-Coull 95% interval, 8 of 20\n  estimate  conf.low conf.high\n1      0.4 0.2182554 0.6139696"
    },
    {
      "id": "g2",
      "n": 10,
      "events": 0,
      "method": "Agresti-Coull",
      "estimate": {
        "name": "proportion",
        "value": 0,
        "interval": [
          0,
          0.320887305750546
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "Agresti-Coull 95% interval, 0 of 10\n  estimate conf.low conf.high\n1        0        0 0.3208873"
    },
    {
      "id": "g3",
      "n": 15,
      "events": 15,
      "method": "Agresti-Coull",
      "estimate": {
        "name": "proportion",
        "value": 1,
        "interval": [
          0.761436885043099,
          1
        ],
        "level": 0.95
      },
      "warnings": [],
      "output": "Agresti-Coull 95% interval, 15 of 15\n  estimate  conf.low conf.high\n1        1 0.7614369         1"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 12,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:34:54.088Z",
    "durationMs": 9.5,
    "requestId": "3372-1795962894088852",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Two groups as a 2 x 2 table (contract 13): 12 of 20 against 5 of 20, 95%, Fisher exact test. Captured by curl from POST /v1/run on 29 Nov 2026. */
export const TT_FISHER_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_by_two",
  "options": {
    "level": 0.95,
    "test": "fisher"
  },
  "results": [
    {
      "id": "comparison",
      "a": {
        "id": "g1",
        "n": 20,
        "events": 12,
        "proportion": 0.6
      },
      "b": {
        "id": "g2",
        "n": 20,
        "events": 5,
        "proportion": 0.25
      },
      "riskDifference": {
        "name": "risk difference",
        "definition": "proportion of group A minus proportion of group B",
        "value": 0.35,
        "interval": [
          0.0634495117918364,
          0.636550488208164
        ],
        "level": 0.95,
        "method": "prop.test, no continuity correction"
      },
      "oddsRatio": {
        "name": "odds ratio",
        "definition": "odds of the outcome in group A over the odds in group B",
        "value": 4.31906351485885,
        "interval": [
          0.981708038156307,
          21.9468199905136
        ],
        "level": 0.95,
        "method": "conditional maximum-likelihood estimate and exact interval (fisher.test)"
      },
      "test": {
        "name": "Fisher's exact test",
        "method": "Fisher's Exact Test for Count Data",
        "p": 0.0535509925943741,
        "calculation": "exact, two-sided"
      },
      "warnings": [],
      "output": "Risk difference (prop.test):\n\n\t2-sample test for equality of proportions without continuity correction\n\ndata:  c(a$events, b$events) out of c(a$n, b$n)\nX-squared = 5.0128, df = 1, p-value = 0.02516\nalternative hypothesis: two.sided\n95 percent confidence interval:\n 0.06344951 0.63655049\nsample estimates:\nprop 1 prop 2 \n  0.60   0.25 \n\n\nOdds ratio (fisher.test):\n\n\tFisher's Exact Test for Count Data\n\ndata:  tab\np-value = 0.05355\nalternative hypothesis: true odds ratio is not equal to 1\n95 percent confidence interval:\n  0.981708 21.946820\nsample estimates:\nodds ratio \n  4.319064 \n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 13,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:46:35.849Z",
    "durationMs": 8,
    "requestId": "22880-1795963595849087",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** The same counts, the chi-squared test (Yates correction). */
export const TT_CHISQ_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_by_two",
  "options": {
    "level": 0.95,
    "test": "chisq"
  },
  "results": [
    {
      "id": "comparison",
      "a": {
        "id": "g1",
        "n": 20,
        "events": 12,
        "proportion": 0.6
      },
      "b": {
        "id": "g2",
        "n": 20,
        "events": 5,
        "proportion": 0.25
      },
      "riskDifference": {
        "name": "risk difference",
        "definition": "proportion of group A minus proportion of group B",
        "value": 0.35,
        "interval": [
          0.0634495117918364,
          0.636550488208164
        ],
        "level": 0.95,
        "method": "prop.test, no continuity correction"
      },
      "oddsRatio": {
        "name": "odds ratio",
        "definition": "odds of the outcome in group A over the odds in group B",
        "value": 4.31906351485885,
        "interval": [
          0.981708038156307,
          21.9468199905136
        ],
        "level": 0.95,
        "method": "conditional maximum-likelihood estimate and exact interval (fisher.test)"
      },
      "test": {
        "name": "Chi-squared test",
        "method": "Pearson's Chi-squared test with Yates' continuity correction",
        "statistic": {
          "name": "chi-squared",
          "value": 3.68286445012788,
          "df": [
            1
          ]
        },
        "p": 0.0549743287216943,
        "calculation": "chi-squared distribution"
      },
      "warnings": [],
      "output": "Risk difference (prop.test):\n\n\t2-sample test for equality of proportions without continuity correction\n\ndata:  c(a$events, b$events) out of c(a$n, b$n)\nX-squared = 5.0128, df = 1, p-value = 0.02516\nalternative hypothesis: two.sided\n95 percent confidence interval:\n 0.06344951 0.63655049\nsample estimates:\nprop 1 prop 2 \n  0.60   0.25 \n\n\nOdds ratio (fisher.test):\n\n\tFisher's Exact Test for Count Data\n\ndata:  tab\np-value = 0.05355\nalternative hypothesis: true odds ratio is not equal to 1\n95 percent confidence interval:\n  0.981708 21.946820\nsample estimates:\nodds ratio \n  4.319064 \n\n\nChi-squared test:\n\n\tPearson's Chi-squared test with Yates' continuity correction\n\ndata:  tab\nX-squared = 3.6829, df = 1, p-value = 0.05497\n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 13,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:46:36.428Z",
    "durationMs": 93.4,
    "requestId": "22880-1795963596428905",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** 10 of 10 against 0 of 10 (a zero cell: the odds ratio is infinite), Fisher. */
export const TT_ZERO_REPLY: unknown = {
  "status": "ok",
  "procedure": "two_by_two",
  "options": {
    "level": 0.95,
    "test": "fisher"
  },
  "results": [
    {
      "id": "comparison",
      "a": {
        "id": "g1",
        "n": 10,
        "events": 10,
        "proportion": 1
      },
      "b": {
        "id": "g2",
        "n": 10,
        "events": 0,
        "proportion": 0
      },
      "riskDifference": {
        "name": "risk difference",
        "definition": "proportion of group A minus proportion of group B",
        "value": 1,
        "interval": [
          1,
          1
        ],
        "level": 0.95,
        "method": "prop.test, no continuity correction"
      },
      "oddsRatio": {
        "name": "odds ratio",
        "definition": "odds of the outcome in group A over the odds in group B",
        "value": {
          "special": "Inf",
          "reason": "not calculated"
        },
        "interval": [
          11.1359131400244,
          {
            "special": "Inf",
            "reason": "one-sided interval: no upper limit"
          }
        ],
        "level": 0.95,
        "method": "conditional maximum-likelihood estimate and exact interval (fisher.test)"
      },
      "test": {
        "name": "Fisher's exact test",
        "method": "Fisher's Exact Test for Count Data",
        "p": 0.000010825088224469,
        "calculation": "exact, two-sided"
      },
      "warnings": [],
      "output": "Risk difference (prop.test):\n\n\t2-sample test for equality of proportions without continuity correction\n\ndata:  c(a$events, b$events) out of c(a$n, b$n)\nX-squared = 20, df = 1, p-value = 7.744e-06\nalternative hypothesis: two.sided\n95 percent confidence interval:\n 1 1\nsample estimates:\nprop 1 prop 2 \n     1      0 \n\n\nOdds ratio (fisher.test):\n\n\tFisher's Exact Test for Count Data\n\ndata:  tab\np-value = 1.083e-05\nalternative hypothesis: true odds ratio is not equal to 1\n95 percent confidence interval:\n 11.13591      Inf\nsample estimates:\nodds ratio \n       Inf \n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 13,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:46:36.690Z",
    "durationMs": 2,
    "requestId": "22880-1795963596690135",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** 0 of 10 against 0 of 10 (nobody has the outcome: no odds ratio, no test), chi-squared. */
export const TT_NONE_REPLY: unknown = {
  "status": "partial",
  "procedure": "two_by_two",
  "options": {
    "level": 0.95,
    "test": "chisq"
  },
  "results": [
    {
      "id": "comparison",
      "a": {
        "id": "g1",
        "n": 10,
        "events": 0,
        "proportion": 0
      },
      "b": {
        "id": "g2",
        "n": 10,
        "events": 0,
        "proportion": 0
      },
      "riskDifference": {
        "name": "risk difference",
        "definition": "proportion of group A minus proportion of group B",
        "value": 0,
        "interval": [
          0,
          0
        ],
        "level": 0.95,
        "method": "prop.test, no continuity correction"
      },
      "oddsRatio": {
        "unavailable": "needs subjects with the outcome and subjects without it (one of the two is empty in both groups)",
        "warnings": []
      },
      "test": {
        "unavailable": "needs subjects with the outcome and subjects without it (one of the two is empty in both groups)",
        "warnings": []
      },
      "warnings": [],
      "output": "Risk difference (prop.test):\n\n\t2-sample test for equality of proportions without continuity correction\n\ndata:  c(a$events, b$events) out of c(a$n, b$n)\nX-squared = NaN, df = 1, p-value = NA\nalternative hypothesis: two.sided\n95 percent confidence interval:\n 0 0\nsample estimates:\nprop 1 prop 2 \n     0      0 \n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 13,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:46:36.743Z",
    "durationMs": 1.8,
    "requestId": "22880-1795963596743301",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Whole table (contract 14): outcomes in rows, three groups in columns, 3 x 3 counts (20, 10, 5 / 12, 15, 8 / 6, 14, 15 by group), chi-squared test. Captured by curl from POST /v1/run on 29 Nov 2026. */
export const RC_CHISQ_REPLY: unknown = {
  "status": "ok",
  "procedure": "table_test",
  "options": {
    "level": 0.95,
    "test": "chisq"
  },
  "results": [
    {
      "id": "table",
      "n": 105,
      "rows": [
        "r1",
        "r2",
        "r3"
      ],
      "groups": [
        {
          "id": "g1",
          "n": 35
        },
        {
          "id": "g2",
          "n": 35
        },
        {
          "id": "g3",
          "n": 35
        }
      ],
      "test": {
        "name": "Chi-squared test",
        "method": "Pearson's Chi-squared test",
        "statistic": {
          "name": "chi-squared",
          "value": 14.5092539039907,
          "df": [
            4
          ]
        },
        "p": 0.00583516307330069,
        "calculation": "chi-squared distribution"
      },
      "effect": {
        "name": "Cramer's V",
        "definition": "sqrt(chi-squared / (n * (min(rows, columns) - 1))), chi-squared without continuity correction",
        "value": 0.262852972699756
      },
      "expected": {
        "min": 9.33333333333333,
        "below5": 0,
        "cells": 9
      },
      "warnings": [],
      "output": "\n\tPearson's Chi-squared test\n\ndata:  tab\nX-squared = 14.509, df = 4, p-value = 0.005835\n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 14,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:58:11.177Z",
    "durationMs": 5.1,
    "requestId": "5592-1795964291177948",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** The same table, Fisher-Freeman-Halton exact test. */
export const RC_FISHER_REPLY: unknown = {
  "status": "ok",
  "procedure": "table_test",
  "options": {
    "level": 0.95,
    "test": "fisher"
  },
  "results": [
    {
      "id": "table",
      "n": 105,
      "rows": [
        "r1",
        "r2",
        "r3"
      ],
      "groups": [
        {
          "id": "g1",
          "n": 35
        },
        {
          "id": "g2",
          "n": 35
        },
        {
          "id": "g3",
          "n": 35
        }
      ],
      "test": {
        "name": "Fisher's exact test",
        "method": "Fisher's Exact Test for Count Data",
        "p": 0.00650274659347986,
        "calculation": "exact (Freeman-Halton), r x c table"
      },
      "effect": {
        "name": "Cramer's V",
        "definition": "sqrt(chi-squared / (n * (min(rows, columns) - 1))), chi-squared without continuity correction",
        "value": 0.262852972699756
      },
      "expected": {
        "min": 9.33333333333333,
        "below5": 0,
        "cells": 9
      },
      "warnings": [],
      "output": "\n\tFisher's Exact Test for Count Data\n\ndata:  tab\np-value = 0.006503\nalternative hypothesis: two.sided\n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 14,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:58:11.688Z",
    "durationMs": 111.8,
    "requestId": "5592-1795964291688397",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** A small table (3, 1, 0 / 1, 2, 1 / 0, 2, 3 by group): every expected count under 5, chi-squared. */
export const RC_SMALL_REPLY: unknown = {
  "status": "ok",
  "procedure": "table_test",
  "options": {
    "level": 0.95,
    "test": "chisq"
  },
  "results": [
    {
      "id": "table",
      "n": 13,
      "rows": [
        "r1",
        "r2",
        "r3"
      ],
      "groups": [
        {
          "id": "g1",
          "n": 4
        },
        {
          "id": "g2",
          "n": 4
        },
        {
          "id": "g3",
          "n": 5
        }
      ],
      "test": {
        "name": "Chi-squared test",
        "method": "Pearson's Chi-squared test",
        "statistic": {
          "name": "chi-squared",
          "value": 7.1175,
          "df": [
            4
          ]
        },
        "p": 0.129807650358752,
        "calculation": "chi-squared distribution"
      },
      "effect": {
        "name": "Cramer's V",
        "definition": "sqrt(chi-squared / (n * (min(rows, columns) - 1))), chi-squared without continuity correction",
        "value": 0.523211238411409
      },
      "expected": {
        "min": 1.23076923076923,
        "below5": 9,
        "cells": 9
      },
      "warnings": "Chi-squared approximation may be incorrect",
      "output": "\n\tPearson's Chi-squared test\n\ndata:  tab\nX-squared = 7.1175, df = 4, p-value = 0.1298\n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 14,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:58:11.852Z",
    "durationMs": 1.4,
    "requestId": "5592-1795964291852580",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Trend of the response over four groups of 30 with 4, 9, 14 and 19 responses (prop.trend.test, scores 1 to 4). */
export const TR_REPLY: unknown = {
  "status": "ok",
  "procedure": "proportion_trend",
  "options": {
    "level": 0.95
  },
  "results": [
    {
      "id": "trend",
      "groups": [
        {
          "id": "g1",
          "n": 30,
          "events": 4,
          "proportion": 0.133333333333333,
          "score": 1
        },
        {
          "id": "g2",
          "n": 30,
          "events": 9,
          "proportion": 0.3,
          "score": 2
        },
        {
          "id": "g3",
          "n": 30,
          "events": 14,
          "proportion": 0.466666666666667,
          "score": 3
        },
        {
          "id": "g4",
          "n": 30,
          "events": 19,
          "proportion": 0.633333333333333,
          "score": 4
        }
      ],
      "test": {
        "name": "Chi-squared test for trend in proportions",
        "method": "Chi-squared Test for Trend in Proportions",
        "statistic": {
          "name": "chi-squared",
          "value": 17.6263219741481,
          "df": [
            1
          ]
        },
        "p": 0.0000268841516157941,
        "calculation": "chi-squared distribution"
      },
      "slope": {
        "value": 0.166666666666667,
        "definition": "change of the proportion per step, weighted least squares"
      },
      "warnings": "ANOVA F-tests on an essentially perfect fit are unreliable",
      "output": "\n\tChi-squared Test for Trend in Proportions\n\ndata:  x out of n ,\n using scores: 1 2 3 4\nX-squared = 17.626, df = 1, p-value = 2.688e-05\n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 14,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T14:58:11.908Z",
    "durationMs": 8.9,
    "requestId": "5592-1795964291908209",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** McNemar (contract 15): 40 subjects, 20 with the outcome under both conditions, 12 under the first only, 4 under the second only, 4 under neither; chi-squared with continuity correction, 95%. Captured by curl from POST /v1/run on 29 Nov 2026. */
export const MC_CHISQ_REPLY: unknown = {
  "status": "ok",
  "procedure": "mcnemar",
  "options": {
    "level": 0.95,
    "test": "chisq"
  },
  "results": [
    {
      "id": "mcnemar",
      "n": 40,
      "a": {
        "id": "c1",
        "n": 40,
        "events": 32,
        "proportion": 0.8
      },
      "b": {
        "id": "c2",
        "n": 40,
        "events": 24,
        "proportion": 0.6
      },
      "table": {
        "both": 20,
        "firstOnly": 12,
        "secondOnly": 4,
        "neither": 4
      },
      "test": {
        "name": "McNemar's test",
        "method": "McNemar's Chi-squared test with continuity correction",
        "statistic": {
          "name": "chi-squared",
          "value": 3.0625,
          "df": [
            1
          ]
        },
        "p": 0.0801183137276343,
        "calculation": "chi-squared distribution, with continuity correction"
      },
      "oddsRatio": {
        "name": "odds ratio of the discordant pairs",
        "definition": "pairs with the outcome under the first condition only over pairs with it under the second only",
        "value": 3,
        "interval": [
          0.909231980884916,
          12.7623444654793
        ],
        "level": 0.95,
        "method": "exact interval (Clopper-Pearson for the share of the first among the discordant pairs)"
      },
      "warnings": [],
      "output": "     second\nfirst  1  0\n    1 20 12\n    0  4  4\n\n\tMcNemar's Chi-squared test with continuity correction\n\ndata:  tab\nMcNemar's chi-squared = 3.0625, df = 1, p-value = 0.08012\n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 15,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T15:10:02.240Z",
    "durationMs": 4.1,
    "requestId": "19240-1795965002240949",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** The same pairs, the exact binomial test. */
export const MC_EXACT_REPLY: unknown = {
  "status": "ok",
  "procedure": "mcnemar",
  "options": {
    "level": 0.95,
    "test": "exact"
  },
  "results": [
    {
      "id": "mcnemar",
      "n": 40,
      "a": {
        "id": "c1",
        "n": 40,
        "events": 32,
        "proportion": 0.8
      },
      "b": {
        "id": "c2",
        "n": 40,
        "events": 24,
        "proportion": 0.6
      },
      "table": {
        "both": 20,
        "firstOnly": 12,
        "secondOnly": 4,
        "neither": 4
      },
      "test": {
        "name": "McNemar's exact test",
        "method": "Exact binomial test",
        "p": 0.076812744140625,
        "calculation": "exact binomial test of the discordant pairs against 0.5, two-sided"
      },
      "oddsRatio": {
        "name": "odds ratio of the discordant pairs",
        "definition": "pairs with the outcome under the first condition only over pairs with it under the second only",
        "value": 3,
        "interval": [
          0.909231980884916,
          12.7623444654793
        ],
        "level": 0.95,
        "method": "exact interval (Clopper-Pearson for the share of the first among the discordant pairs)"
      },
      "warnings": [],
      "output": "     second\nfirst  1  0\n    1 20 12\n    0  4  4\n\n\tExact binomial test\n\ndata:  only_a and discordant\nnumber of successes = 12, number of trials = 16, p-value = 0.07681\nalternative hypothesis: true probability of success is not equal to 0.5\n95 percent confidence interval:\n 0.4762292 0.9273380\nsample estimates:\nprobability of success \n                  0.75 \n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 15,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T15:10:02.706Z",
    "durationMs": 102.3,
    "requestId": "19240-1795965002706704",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Ten subjects with the outcome under both conditions: no discordant pairs. */
export const MC_SAME_REPLY: unknown = {
  "status": "failed",
  "procedure": "mcnemar",
  "options": {
    "level": 0.95,
    "test": "chisq"
  },
  "results": [
    {
      "id": "mcnemar",
      "n": 10,
      "a": {
        "id": "c1",
        "n": 10,
        "events": 10,
        "proportion": 1
      },
      "b": {
        "id": "c2",
        "n": 10,
        "events": 10,
        "proportion": 1
      },
      "table": {
        "both": 10,
        "firstOnly": 0,
        "secondOnly": 0,
        "neither": 0
      },
      "test": {
        "unavailable": "no discordant pairs: the two conditions agree for every subject"
      },
      "oddsRatio": {
        "unavailable": "no discordant pairs: the two conditions agree for every subject"
      },
      "warnings": null,
      "output": "     second\nfirst  1 0\n    1 10 0\n    0  0 0"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 15,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T15:10:02.868Z",
    "durationMs": 0.5,
    "requestId": "19240-1795965002868604",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** Cochran Q: 12 subjects under three conditions (8, 4 and 2 with the outcome). */
export const CQ_REPLY: unknown = {
  "status": "ok",
  "procedure": "cochran_q",
  "options": {
    "level": 0.95
  },
  "results": [
    {
      "id": "cochran_q",
      "n": 12,
      "groups": [
        {
          "id": "c1",
          "n": 12,
          "events": 8,
          "proportion": 0.666666666666667
        },
        {
          "id": "c2",
          "n": 12,
          "events": 4,
          "proportion": 0.333333333333333
        },
        {
          "id": "c3",
          "n": 12,
          "events": 2,
          "proportion": 0.166666666666667
        }
      ],
      "test": {
        "name": "Cochran's Q test",
        "method": "Cochran's Q test",
        "statistic": {
          "name": "Q",
          "value": 9.33333333333333,
          "df": [
            2
          ]
        },
        "p": 0.00940356255149521,
        "calculation": "chi-squared distribution"
      },
      "warnings": [],
      "output": "    .y.  n statistic df           p           method\n1 value 12  9.333333  2 0.009403563 Cochran's Q test"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 15,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T15:10:02.934Z",
    "durationMs": 27.7,
    "requestId": "19240-1795965002934543",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** McNemar from counts of pairs (contract 16): both 20, first only 12, second only 4, neither 4, chi-squared; the same numbers as MC_CHISQ_REPLY (subject by subject), with the conditions named first and second. Captured by curl from POST /v1/run on 29 Nov 2026. */
export const PC_CHISQ_REPLY: unknown = {
  "status": "ok",
  "procedure": "mcnemar",
  "options": {
    "level": 0.95,
    "test": "chisq"
  },
  "results": [
    {
      "id": "mcnemar",
      "n": 40,
      "a": {
        "id": "first",
        "n": 40,
        "events": 32,
        "proportion": 0.8
      },
      "b": {
        "id": "second",
        "n": 40,
        "events": 24,
        "proportion": 0.6
      },
      "table": {
        "both": 20,
        "firstOnly": 12,
        "secondOnly": 4,
        "neither": 4
      },
      "test": {
        "name": "McNemar's test",
        "method": "McNemar's Chi-squared test with continuity correction",
        "statistic": {
          "name": "chi-squared",
          "value": 3.0625,
          "df": [
            1
          ]
        },
        "p": 0.0801183137276343,
        "calculation": "chi-squared distribution, with continuity correction"
      },
      "oddsRatio": {
        "name": "odds ratio of the discordant pairs",
        "definition": "pairs with the outcome under the first condition only over pairs with it under the second only",
        "value": 3,
        "interval": [
          0.909231980884916,
          12.7623444654793
        ],
        "level": 0.95,
        "method": "exact interval (Clopper-Pearson for the share of the first among the discordant pairs)"
      },
      "warnings": [],
      "output": "     second\nfirst  1  0\n    1 20 12\n    0  4  4\n\n\tMcNemar's Chi-squared test with continuity correction\n\ndata:  tab\nMcNemar's chi-squared = 3.0625, df = 1, p-value = 0.08012\n"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "protocol": 1,
    "contract": 16,
    "r": "4.6.0",
    "platform": "x86_64-w64-mingw32",
    "lapack": "3.12.1",
    "blas": "R's own",
    "time": "2026-11-29T15:42:24.534Z",
    "durationMs": 3.3,
    "requestId": "24460-1795966944534162",
    "packages": {
      "stats": "4.6.0",
      "rstatix": "1.1.0",
      "plumber2": "0.2.0",
      "jsonlite": "2.0.0"
    }
  }
};

/** R's reply to a line forced through the origin (lm(y ~ 0 + x), contract 34) for x = 1 to 5 and y = 2.1, 3.9, 6.2, 7.8, 10.1; its curve is cut to five of its 201 points. */
export const LM_ORIGIN_REPLY: unknown = {
  "status": "ok",
  "procedure": "lm",
  "options": {
    "level": 0.95,
    "origin": true
  },
  "results": [
    {
      "id": "s",
      "n": 5,
      "df": 4,
      "coefficients": [
        {
          "name": "Slope",
          "estimate": 2.00363636363636,
          "se": 0.0222866375856933,
          "statistic": 89.9030352125698,
          "p": 9.1768937423445e-8,
          "interval": [
            1.94175873780025,
            2.06551398947248
          ]
        }
      ],
      "anova": [
        {
          "source": "x",
          "df": 1,
          "sumSq": 220.800727272727,
          "meanSq": 220.800727272727,
          "statistic": 8082.55574043258,
          "p": 9.1768937423445e-8
        },
        {
          "source": "Residuals",
          "df": 4,
          "sumSq": 0.109272727272728,
          "meanSq": 0.0273181818181819,
          "statistic": {
            "special": "NA",
            "reason": "not calculated"
          },
          "p": {
            "special": "NA",
            "reason": "not calculated"
          }
        }
      ],
      "rSquared": 0.999505351829828,
      "adjustedRSquared": 0.999381689787285,
      "sigma": 0.165282127945468,
      "curve": {
        "x": [
          -2,
          0.25,
          2.5,
          4.75,
          7
        ],
        "fit": [
          -4.00727272727273,
          0.500909090909091,
          5.00909090909091,
          9.51727272727273,
          14.0254545454545
        ],
        "confLower": [
          -4.13102797894496,
          0.485439684450062,
          4.85439684450062,
          9.22335400455118,
          13.5923111646017
        ],
        "confUpper": [
          -3.8835174756005,
          0.51637849736812,
          5.1637849736812,
          9.81119144999427,
          14.4585979263074
        ],
        "predLower": [
          -4.48256378985201,
          0.0417516730364406,
          4.52482188729543,
          8.97231910776227,
          13.3944241022683
        ],
        "predUpper": [
          -3.53198166469345,
          0.960066508781741,
          5.49335993088639,
          10.0622263467832,
          14.6564849886408
        ],
        "from": 0,
        "to": 5
      },
      "warnings": [],
      "output": "\nCall:\nlm(formula = y ~ 0 + x, data = data)\n\nResiduals:\n       1        2        3        4        5 \n 0.09636 -0.10727  0.18909 -0.21455  0.08182 \n\nCoefficients:\n  Estimate Std. Error t value Pr(>|t|)    \nx  2.00364    0.02229    89.9 9.18e-08 ***\n---\nSignif. codes:  0 '***' 0.001 '**' 0.01 '*' 0.05 '.' 0.1 ' ' 1\n\nResidual standard error: 0.1653 on 4 degrees of freedom\nMultiple R-squared:  0.9995,\tAdjusted R-squared:  0.9994 \nF-statistic:  8083 on 1 and 4 DF,  p-value: 9.177e-08\n\n\nAnalysis of Variance Table\n\nResponse: y\n          Df  Sum Sq Mean Sq F value    Pr(>F)    \nx          1 220.801 220.801  8082.6 9.177e-08 ***\nResiduals  4   0.109   0.027                      \n---\nSignif. codes:  0 '***' 0.001 '**' 0.01 '*' 0.05 '.' 0.1 ' ' 1"
    }
  ],
  "adjustment": null,
  "errors": [],
  "provenance": {
    "r": "4.6.0",
    "protocol": 1,
    "contract": 34,
    "packages": {
      "stats": "4.6.0"
    }
  }
};
