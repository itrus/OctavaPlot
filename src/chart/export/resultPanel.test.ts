import { describe, expect, it } from 'vitest';
import { createExampleProject } from '../../model/defaults';
import { readMcNemarReply, type McNemarReply } from '../../model/inference/matchedReply';
import { mcnemarInterpretation, mcnemarSheet } from '../../model/inference/matchedText';
import { MC_CHISQ_REPLY } from '../../model/inference/__tests__/rReplies';
import { RESULT_FIT_MIN_PT, type ResultTexts } from '../../model/project/layoutResults';
import type { LayoutResult } from '../../model/types';
import { addAnalysis, addLayout, setLayoutResult } from '../../state/commands';
import { drawLayout } from './layoutExport';
import { drawResult } from './resultPanel';

const reply = ((): McNemarReply => {
  const r = readMcNemarReply(MC_CHISQ_REPLY);
  if (!r.ok) throw new Error(r.error);
  return r.reply;
})();
const LABELS = { c1: 'Before', c2: 'After' };
/** The four texts of an analysis, as its view shows them (R's own reply for a McNemar test of 40 pairs). */
const TEXTS: ResultTexts = {
  sheet: mcnemarSheet(reply, LABELS, 'three', 4),
  interpretation: mcnemarInterpretation(reply, LABELS, "McNemar's test", 4),
  rInput: 'tab <- matrix(c(20, 12, 4, 4), nrow = 2, byrow = TRUE)\nprint(mcnemar.test(tab))\n',
  rOutput: '\tMcNemar\'s Chi-squared test with continuity correction\n\ndata:  tab\nMcNemar\'s chi-squared = 3.0625, df = 1, p-value = 0.08012\n',
};
const result = (over: Partial<LayoutResult> = {}): LayoutResult => ({ id: 'r1', analysisId: 'an', part: 'interpretation', title: 'Matched outcomes', fontSizePt: 8, ...over });
const BOX = { x: 10, y: 20, w: 300, h: 220 };
const textsOf = (svg: string) => [...svg.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map((m) => m[1].replace(/<[^>]+>/g, ''));

describe('drawResult', () => {
  it('writes the title, then the table, as text inside the panel; the largest size is kept when it fits', () => {
    const d = drawResult(result({ part: 'table' }), TEXTS, 'Analysis', { x: 10, y: 20, w: 600, h: 300 }, 0, 'res');
    const texts = textsOf(d.svg);
    expect(texts[0]).toBe('Matched outcomes');
    expect(texts).toContain('Discordant pairs');
    expect(texts).toContain("McNemar's test");
    expect(texts).toContain('16');
    expect(d.fontPt).toBe(8);
    expect(d.clipped).toBe(false);
    expect(d.svg).toContain('<line ');
    expect(d.svg).toContain('clip-path="url(#res-clip)"');
  });

  it('wraps the Interpretation in the panel, with the headings in bold, and keeps within the width', () => {
    const d = drawResult(result(), TEXTS, 'Analysis', BOX, 0, 'res');
    const texts = textsOf(d.svg);
    expect(texts).toContain('Conditions');
    expect(texts.some((t) => t.includes('Before: 32 of 40 subjects had the outcome, 80%.'))).toBe(true);
    expect(texts).toContain('Methods');
    expect(texts).toContain('References');
    expect(d.svg).toContain('font-weight="700"');
    // Long paragraphs are broken into lines: more text elements than blocks.
    expect(texts.length).toBeGreaterThan(12);
    expect(d.clipped).toBe(false);
  });

  it('shrinks the text to fit a smaller panel, a quarter of a point at a time, and says so by its size', () => {
    const big = drawResult(result({ fontSizePt: 14 }), TEXTS, 'Analysis', { x: 0, y: 0, w: 400, h: 400 }, 0, 'a');
    const small = drawResult(result({ fontSizePt: 14 }), TEXTS, 'Analysis', { x: 0, y: 0, w: 200, h: 150 }, 0, 'b');
    expect(small.fontPt).toBeLessThan(big.fontPt);
    expect(small.fontPt).toBeGreaterThanOrEqual(RESULT_FIT_MIN_PT);
    expect((small.fontPt * 4) % 1).toBeCloseTo(0, 6);
    expect(small.clipped).toBe(false);
  });

  it('cuts the text off at the smallest size when it still does not fit', () => {
    const d = drawResult(result(), TEXTS, 'Analysis', { x: 0, y: 0, w: 60, h: 30 }, 0, 'tiny');
    expect(d.fontPt).toBe(RESULT_FIT_MIN_PT);
    expect(d.clipped).toBe(true);
  });

  it('writes R input and R output line by line in a fixed-width font, keeping the spaces', () => {
    const input = drawResult(result({ part: 'rinput', title: '' }), TEXTS, 'Analysis', BOX, 0, 'in');
    expect(input.svg).toContain("font-family=\"'Courier New', Courier, monospace\"");
    expect(input.svg).toContain('xml:space="preserve"');
    expect(textsOf(input.svg)).toEqual(['tab &lt;- matrix(c(20, 12, 4, 4), nrow = 2, byrow = TRUE)', 'print(mcnemar.test(tab))']);
    const output = drawResult(result({ part: 'routput', title: '' }), TEXTS, 'Analysis', BOX, 0, 'out');
    expect(textsOf(output.svg).some((t) => t.includes('p-value = 0.08012'))).toBe(true);
  });

  it('leaves out the title when it is empty, and leaves room at the top for the letter of the panel', () => {
    const withTitle = drawResult(result({ part: 'rinput' }), TEXTS, 'Analysis', BOX, 0, 'a');
    const without = drawResult(result({ part: 'rinput', title: '' }), TEXTS, 'Analysis', BOX, 0, 'b');
    expect(textsOf(withTitle.svg)).toHaveLength(textsOf(without.svg).length + 1);
    const firstY = (svg: string) => Number(/<text x="[\d.]+" y="([\d.]+)"/.exec(svg)?.[1]);
    expect(firstY(drawResult(result({ part: 'rinput', title: '' }), TEXTS, 'Analysis', BOX, 20, 'c').svg)).toBeCloseTo(firstY(without.svg) + 20, 1);
  });

  it('says in the panel why there is no text: no result yet, or the analysis is gone', () => {
    expect(textsOf(drawResult(result(), null, 'Matched of Data 1', BOX, 0, 'n').svg)[0]).toMatch(/^Matched of Data 1: no result yet/);
    expect(textsOf(drawResult(result(), undefined, undefined, BOX, 0, 'g').svg)[0]).toBe('The analysis is no longer in the project.');
  });
});

describe('a page with a result in a panel', () => {
  const page = () => {
    let p = createExampleProject();
    p = addAnalysis('an', p.dataTables[0].id, 'descriptive')(p);
    p = addLayout('lay', { arrangement: { kind: 'grid', cols: 2, rows: 1 } })(p);
    return setLayoutResult('lay', 1, 'r1', 'an', 'table', 'Descriptives')(p);
  };

  it('draws the title and the table into the panel with the texts it is given, and the letter stays', () => {
    const p = page();
    const d = drawLayout((p.layouts ?? [])[0], p, { results: { an: TEXTS } });
    const texts = textsOf(d.svg);
    expect(texts).toContain('Descriptives');
    expect(texts).toContain('Discordant pairs');
    expect(texts).toContain('B');
    expect(d.svg).toContain('id="layout-result-1"');
  });

  it('says that there is no result yet while the texts are not there, and draws nothing of the analysis', () => {
    const p = page();
    const d = drawLayout((p.layouts ?? [])[0], p);
    expect(textsOf(d.svg).some((t) => t.includes('no result yet'))).toBe(true);
    expect(textsOf(d.svg)).not.toContain('Discordant pairs');
  });

  it('notices a text that was shrunk to fit, and one that is cut off', () => {
    const p = page();
    const layout = (p.layouts ?? [])[0];
    const shrunk = drawLayout({ ...layout, results: [{ ...layout.results![0], part: 'interpretation', fontSizePt: 14 }] }, p, { results: { an: TEXTS } });
    expect(shrunk.notices.join(' ')).toMatch(/Panel B: the text is shown at [\d.]+ pt \(the largest chosen is 14 pt\) to fit the panel\./);
    const long = { ...TEXTS, rOutput: Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n') };
    const cut = drawLayout({ ...layout, results: [{ ...layout.results![0], part: 'routput' }] }, p, { results: { an: long } });
    expect(cut.notices.join(' ')).toMatch(/Panel B: the text does not fit the panel even at 3 pt and is cut off/);
  });
});

describe('wrapping of R input and output', () => {
  const long = 'result <- t.test(extra ~ group, data = sleep, paired = FALSE, var.equal = FALSE, conf.level = 0.95, alternative = "two.sided")';
  const withText = (rInput: string): ResultTexts => ({ ...TEXTS, rInput });
  const narrow = { x: 0, y: 0, w: 220, h: 300 };

  it('breaks a line that is wider than the panel at a space, the rest under it moved right by two characters, at the size chosen', () => {
    const d = drawResult(result({ part: 'rinput', title: '', fontSizePt: 8 }), withText(long), 'A', narrow, 0, 'w');
    const lines = textsOf(d.svg).map((t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"'));
    expect(lines.length).toBeGreaterThan(1);
    expect(d.fontPt).toBe(8);
    expect(d.clipped).toBe(false);
    // Nothing is lost: the lines joined are the line again, and every line fits the columns of the panel.
    expect(lines.map((l) => l.trim()).join(' ')).toBe(long);
    for (const l of lines) expect(l.length).toBeLessThanOrEqual(Math.floor(220 / (8 * 0.6)));
    // The continuation lines are moved right.
    expect(lines[0].startsWith(' ')).toBe(false);
    expect(lines.slice(1).every((l) => l.startsWith('  '))).toBe(true);
  });

  it('keeps an indent of the line and breaks a word that is longer than a line in the middle', () => {
    const word = 'x'.repeat(100);
    const d = drawResult(result({ part: 'rinput', title: '', fontSizePt: 8 }), withText(`    ${word}`), 'A', narrow, 0, 'x');
    const lines = textsOf(d.svg);
    expect(lines.length).toBeGreaterThan(2);
    expect(lines.join('').replace(/\s/g, '')).toBe(word);
  });

  it('does not change a line that fits, and keeps blank lines', () => {
    const d = drawResult(result({ part: 'rinput', title: '' }), withText('a <- 1\n\nb <- 2\n'), 'A', BOX, 0, 'k');
    expect(textsOf(d.svg)).toEqual(['a &lt;- 1', 'b &lt;- 2']);
  });

  it('shrinks the text, as before, when the wrapped lines are too many for the height', () => {
    const many = Array.from({ length: 40 }, () => long).join('\n');
    const d = drawResult(result({ part: 'rinput', title: '', fontSizePt: 8 }), withText(many), 'A', narrow, 0, 's');
    expect(d.fontPt).toBeLessThan(8);
  });
});

describe('where the graphs stand on a page with results', () => {
  const build = (withResult: boolean) => {
    let p = createExampleProject();
    p = addAnalysis('an', p.dataTables[0].id, 'descriptive')(p);
    p = addLayout('lay', { arrangement: { kind: 'grid', cols: 2, rows: 1 } }, p.charts[0].id)(p);
    return withResult ? setLayoutResult('lay', 1, 'r1', 'an', 'table', 'T')(p) : p;
  };
  const graphTop = (p: ReturnType<typeof build>) => {
    const d = drawLayout((p.layouts ?? [])[0], p, { results: { an: TEXTS } });
    const pl = d.arranged.placements[0];
    return { graphY: pl.graph!.y, rectY: pl.rect.y, rectH: pl.rect.h, graphH: pl.graph!.h };
  };

  it('are at the top of their panels, level with the text in the next panel, so that the letters are on one line', () => {
    const a = graphTop(build(true));
    expect(a.graphY).toBeCloseTo(a.rectY, 6);
    const d = drawLayout((build(true).layouts ?? [])[0], build(true), { results: { an: TEXTS } });
    const letters = [...d.svg.matchAll(/<text x="([\d.]+)" y="([\d.]+)" font-size="16" font-weight="700"[^>]*>([AB])<\/text>/g)].map((m) => [m[3], Number(m[2])] as const);
    expect(letters).toHaveLength(2);
    expect(letters[0][1]).toBeCloseTo(letters[1][1], 6);
  });

  it('stay in the middle of their panels on a page without results, as before', () => {
    const a = graphTop(build(false));
    expect(a.graphY).toBeCloseTo(a.rectY + (a.rectH - a.graphH) / 2, 6);
    expect(a.graphY).toBeGreaterThan(a.rectY + 1);
  });
});

describe('drawResult: the estimation plot', () => {
  const entry = {
    id: 'a~b',
    control: { id: 'a', n: 4, mean: { value: 2.5 }, sd: { value: 1.29 } },
    group: { id: 'b', n: 4, mean: { value: 6.5 }, sd: { value: 1.29 } },
    difference: { value: { value: 4 }, interval: [{ value: 1.5 }, { value: 6.5 }] as [{ value: number }, { value: number }], level: 0.95, method: 'BCa' },
    bootstrap: { resamples: 5000, seed: 2012, bias: { value: 0 }, acceleration: { value: 0 }, mean: { value: 4 }, sd: { value: 1 }, density: { x: [0, 2, 4, 6, 8], y: [0.1, 0.3, 0.8, 0.3, 0.1] } },
    warnings: [],
    output: '',
  };
  const withPlot: ResultTexts = { ...TEXTS, estimation: { groups: [{ id: 'a', label: 'Control', values: [1, 2, 3, 4] }, { id: 'b', label: 'Drug', values: [5, 6, 7, 8] }], results: [entry] } };

  it('draws the picture scaled into the panel, under the title, clipped to it', () => {
    const d = drawResult(result({ part: 'plot', title: 'Plot' }), withPlot, 'Analysis', BOX, 0, 'p');
    expect(d.svg).toContain('<polygon');
    expect(d.svg).toMatch(/transform="translate\([\d.]+ [\d.]+\) scale\(0\.\d+\)"/);
    expect(d.svg).toContain('clip-path="url(#p-clip)"');
    expect(textsOf(d.svg)[0]).toBe('Plot');
    expect(d.clipped).toBe(false);
  });

  it('says so when the analysis has no plot', () => {
    expect(textsOf(drawResult(result({ part: 'plot' }), TEXTS, 'Analysis', BOX, 0, 'p').svg).join(' ')).toMatch(/no estimation plot/);
  });
});

describe('drawResult: the ROC curve and the Bland-Altman plot', () => {
  const roc: ResultTexts = { ...TEXTS, rocPlots: [{ label: 'Marker', fpr: [0, 0, 0.5, 1], tpr: [0, 0.5, 1, 1], threshold: [Infinity, 3, 2, 1], auc: 0.875 }] };
  const interval: [number, number] = [0.5, 1.5];
  const bland: ResultTexts = { ...TEXTS, blandPlots: [{ label: 'B', mean: [1, 2, 3], difference: [0.8, 1, 1.3], bias: 1, biasInterval: interval, lower: -0.5, lowerInterval: [-1, 0], upper: 2.5, upperInterval: [2, 3], ratio: false }] };

  it('draws each scaled into the panel, under the title, clipped to it', () => {
    const r = drawResult(result({ part: 'rocPlots', title: 'ROC' }), roc, 'Analysis', BOX, 0, 'r');
    expect(textsOf(r.svg)[0]).toBe('ROC');
    expect(r.svg).toContain('AUC 0.875');
    expect(r.svg).toContain('clip-path="url(#r-clip)"');
    const b = drawResult(result({ part: 'blandPlots', title: 'Agreement' }), bland, 'Analysis', BOX, 0, 'r');
    expect(textsOf(b.svg)[0]).toBe('Agreement');
    expect(b.svg).toContain('Difference B');
  });

  it('says so when the analysis has none', () => {
    expect(textsOf(drawResult(result({ part: 'rocPlots' }), TEXTS, 'Analysis', BOX, 0, 'r').svg).join(' ')).toMatch(/no ROC curve/);
    expect(textsOf(drawResult(result({ part: 'blandPlots' }), { ...TEXTS, blandPlots: [] }, 'Analysis', BOX, 0, 'r').svg).join(' ')).toMatch(/no Bland-Altman plot/);
  });
});

describe('drawResult: the plots of the residuals', () => {
  const points = [-1.2, 0.4, 1.1, -0.3, 2.6].map((residual, i) => ({ along: i + 1, residual, quantile: [-1.18, 0, 0.5, -0.5, 1.18][i], influential: i === 4, name: `point ${i + 1}` }));
  const withPlots: ResultTexts = { ...TEXTS, residualPlots: [{ label: 'Signal', along: 'x', flag: 'influential', points }] };

  it('draws the plots scaled into the panel, under the title, clipped to it', () => {
    const d = drawResult(result({ part: 'residualPlots', title: 'Residuals' }), withPlots, 'Analysis', BOX, 0, 'r');
    expect(textsOf(d.svg)[0]).toBe('Residuals');
    expect(d.svg).toContain('Standardised residual');
    expect(d.svg).toContain('Normal quantile');
    expect(d.svg).toMatch(/transform="translate\([\d.]+ [\d.]+\) scale\(0\.\d+\)"/);
    expect(d.svg).toContain('clip-path="url(#r-clip)"');
  });

  it('says so when the analysis has none', () => {
    expect(textsOf(drawResult(result({ part: 'residualPlots' }), TEXTS, 'Analysis', BOX, 0, 'r').svg).join(' ')).toMatch(/no plots of the residuals/);
    expect(textsOf(drawResult(result({ part: 'residualPlots' }), { ...TEXTS, residualPlots: [] }, 'Analysis', BOX, 0, 'r').svg).join(' ')).toMatch(/no plots of the residuals/);
  });
});
