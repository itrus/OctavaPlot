import { afterEach, describe, expect, it, vi } from 'vitest';
import { chartToSvgString } from '../chart/export/export';
import { formatLabelValue } from '../chart/shared/parts/labels';
import { createExampleProject, DEFAULT_STYLE, DEFAULT_SUMMARY } from '../model/defaults';
import type { Project } from '../model/types';
import { AUTOSAVE_KEY, loadAutosave, parseProject, parseProjectWithNotes, stringifyProject } from './serialize';
import { addDataTable } from './commands';

type Any = Record<string, any>;

const layer0 = (p: Project) => p.charts[0].layers[0];

describe('version', () => {
  it('writes format octavaplot-project, version 1', () => {
    const env = JSON.parse(stringifyProject(createExampleProject()));
    expect(env.format).toBe('octavaplot-project');
    expect(env.version).toBe(1);
  });
  it('reads version 1 only', () => {
    const env = JSON.parse(stringifyProject(createExampleProject()));
    for (const version of [0, 2, 3, '1', null]) expect(() => parseProject(JSON.stringify({ ...env, version }))).toThrow(/version/);
    expect(() => parseProject(JSON.stringify({ ...env, format: 'other-project' }))).toThrow(/format/);
  });
  it('preserves a graph with manually assigned colours and no palette', () => {
    const p = createExampleProject();
    p.charts[0].paletteId = null;
    const r = parseProjectWithNotes(stringifyProject(p));
    expect(r.project.charts[0].paletteId).toBeNull();
    expect(r.notes).toEqual([]);
  });
  it('round trips and a valid project has no notes', () => {
    const p = createExampleProject();
    const r = parseProjectWithNotes(stringifyProject(p));
    expect(r.notes).toEqual([]);
    expect(r.project).toEqual(p);
  });
});

describe('subjects of older files', () => {
  it('drops the subject of a cell, dots grouped by subject and subject lines, and joins one line for each subject in ascending X', () => {
    const env = JSON.parse(stringifyProject(createExampleProject()));
    const obs = env.project.dataTables[0].groups[0].observations;
    obs[0] = [...obs[0].slice(0, 2), { subject: 'Mouse 1' }];
    const c = env.project.charts[0];
    c.lineConnect = 'subject';
    c.jitter = { ...c.jitter, bySubject: true };
    c.pairs = { ...c.pairs, bySubject: true };
    const p = parseProject(JSON.stringify(env));
    expect('subject' in p.dataTables[0].groups[0].observations[0]).toBe(false);
    expect(p.charts[0].lineConnect).toBe('x');
    expect('bySubject' in p.charts[0].jitter).toBe(false);
    expect('bySubject' in p.charts[0].pairs).toBe(false);
  });
});

describe('stored values', () => {
  const stored = (mutate: (l: Any) => void) => {
    const j = JSON.parse(stringifyProject(createExampleProject())) as Any;
    mutate(j.project.charts[0].layers[0]);
    return JSON.stringify(j);
  };
  it('drops invalid summary values with a note', () => {
    const r = parseProjectWithNotes(
      stored((l) => {
        l.summary = { centre: 'median', spread: 'bogus', confidenceLevel: 5 };
        l.groupSummary = JSON.parse('{"a":{"spread":"sd","centre":"x"},"b":"nope","__proto__":{"spread":"sd"}}');
      }),
    );
    expect(layer0(r.project).summary).toEqual({ ...DEFAULT_SUMMARY, centre: 'median' });
    expect(layer0(r.project).groupSummary).toEqual({ a: { spread: 'sd' } });
    expect(r.notes.length).toBeGreaterThan(0);
  });
  it('a stored spread is kept', () => {
    const p = parseProject(stored((l) => (l.summary = { ...DEFAULT_SUMMARY, spread: 'iqr' })));
    expect(layer0(p).summary.spread).toBe('iqr');
  });
  it('invalid style enums are dropped with notes', () => {
    const r = parseProjectWithNotes(
      stored((l) => {
        l.style.symbolShape = 'blob';
        l.groupOverrides = { a: { errorCap: 'x', barFill: '#111111' } };
      }),
    );
    expect(layer0(r.project).style.symbolShape).toBeUndefined();
    expect(layer0(r.project).groupOverrides.a).toEqual({ barFill: '#111111' });
    expect(r.notes).toHaveLength(2);
  });
  it('sanitises malformed label keys so the project loads and renders', () => {
    const j = JSON.parse(stringifyProject(createExampleProject())) as Any;
    for (const c of j.project.charts) {
      Object.assign(c.defaults, {
        showPointLabels: true,
        pointLabelSource: 'value',
        pointLabelDecimals: 1e9,
        pointLabelOffsetXPt: 'a',
        pointLabelPlacement: 'zzz',
        pointLabelCollision: 'zzz',
        pointLabelFontSizePt: null,
        pointLabelColor: 5,
        axisBinding: 'weird',
      });
      c.layers[0].style.pointLabelDecimals = -3;
      c.layers[0].style.pointLabelBold = 'yes';
    }
    const r = parseProjectWithNotes(JSON.stringify(j));
    expect(r.notes.length).toBeGreaterThanOrEqual(7);
    const d = r.project.charts[0].defaults;
    expect(d.pointLabelDecimals).toBe(10);
    expect(d.pointLabelOffsetXPt).toBe(DEFAULT_STYLE.pointLabelOffsetXPt);
    expect(d.pointLabelPlacement).not.toBe('zzz');
    expect(layer0(r.project).style.pointLabelDecimals).toBe(0);
    expect(layer0(r.project).style.pointLabelBold).toBeUndefined();
    for (const c of r.project.charts) {
      const table = r.project.dataTables.find((t) => t.id === c.dataTableId)!;
      expect(() => chartToSvgString(c, table)).not.toThrow();
      expect(chartToSvgString(c, table)).not.toContain('NaN');
    }
  });
  it('formatLabelValue never throws on out-of-range decimals', () => {
    expect(() => formatLabelValue(1.5, 200)).not.toThrow();
    expect(formatLabelValue(1.5, -3)).toBe('1.5');
  });
  it('keeps override entries that become empty and skips __proto__', () => {
    const r = parseProject(
      stored((l) => {
        l.groupOverrides = JSON.parse('{"a":{"errorCap":"x"},"__proto__":{"barFill":"#000000"},"b":5}');
      }),
    );
    expect(layer0(r).groupOverrides).toEqual({ a: {} });
    expect(Object.getPrototypeOf(layer0(r).groupOverrides)).toBe(Object.prototype);
  });
});

describe('rows', () => {
  const rowsOf = (p: Project) => p.dataTables[0].rows;
  const titled = () => {
    const p = createExampleProject();
    p.dataTables[0].rows[2] = { ...p.dataTables[0].rows[2], title: 'Sample 3' };
    return p;
  };
  const fileJson = (p: Project = titled()) => JSON.parse(stringifyProject(p)) as Any;
  it('a file without a rows list has one empty row for each value', () => {
    const env = fileJson(createExampleProject());
    expect(env.project.dataTables[0].rows).toBeUndefined();
    const p = parseProject(JSON.stringify(env));
    expect(rowsOf(p)).toHaveLength(p.dataTables[0].rowCount);
    expect(new Set(rowsOf(p).map((r) => r.id)).size).toBe(rowsOf(p).length);
    expect(rowsOf(p).every((r) => r.title === '')).toBe(true);
  });
  it('writes the rows that have a title and no others', () => {
    expect(fileJson().project.dataTables[0].rows).toEqual([[2, 'Sample 3']]);
  });
  it('round trips titles and ids', () => {
    const p = titled();
    const q = parseProject(stringifyProject(p));
    expect(q).toEqual(p);
    expect(rowsOf(q)[2].title).toBe('Sample 3');
  });
  it('writes the ID of a row that is not at its place, and reads it back', () => {
    const p = titled();
    p.dataTables[0].rows[1] = { ...p.dataTables[0].rows[1], id: 'row_moved' };
    expect(fileJson(p).project.dataTables[0].rows).toEqual([[1, '', 'row_moved'], [2, 'Sample 3']]);
    expect(parseProject(stringifyProject(p))).toEqual(p);
  });
  it('sanitises titles on load', () => {
    const j = fileJson();
    j.project.dataTables[0].rows = [[0, ' a\r\n b\u0000 '], [1, '   ']];
    const p = parseProject(JSON.stringify(j));
    expect(rowsOf(p)[0].title).toBe('a b');
    expect(rowsOf(p)[1].title).toBe('');
  });
  it('rejects malformed rows', () => {
    const bad = (rows: unknown) => {
      const j = fileJson();
      j.project.dataTables[0].rows = rows;
      return () => parseProject(JSON.stringify(j));
    };
    expect(bad([[99999, 'x']])).toThrow(/row index/);
    expect(bad([[-1, 'x']])).toThrow(/row index/);
    expect(bad([[1.5, 'x']])).toThrow(/row index/);
    expect(bad([[3, 'x'], [2, 'y']])).toThrow(/larger than/);
    expect(bad([[2, 'x'], [2, 'y']])).toThrow(/larger than/);
    expect(bad([[1, 'x', '']])).toThrow(/empty/);
    expect(bad([[1, 'x', 'same'], [2, 'y', 'same']])).toThrow(/another one/);
    expect(bad([[1, 5]])).toThrow(/string/);
    expect(bad([[1]])).toThrow(/entries/);
    expect(bad([{ id: 'r', title: 'x' }])).toThrow(/array/);
    expect(bad('nope')).toThrow(/rows/);
  });
});

describe('autosave', () => {
  const fakeStorage = (initial: Record<string, string> = {}) => {
    const data = new Map(Object.entries(initial));
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    });
    return data;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('loads the project back from its one key', () => {
    const p = createExampleProject();
    const data = fakeStorage({ [AUTOSAVE_KEY]: stringifyProject(p) });
    expect([...data.keys()]).toEqual([AUTOSAVE_KEY]);
    expect(loadAutosave()).toEqual(p);
  });
  it('loads nothing from an empty or damaged store', () => {
    fakeStorage();
    expect(loadAutosave()).toBeNull();
    fakeStorage({ [AUTOSAVE_KEY]: '{not json' });
    expect(loadAutosave()).toBeNull();
  });
});

describe('malformed persisted fields', () => {
  const build = (mutate: (p: Any) => void) => {
    const p = JSON.parse(JSON.stringify(createExampleProject())) as Any;
    mutate(p);
    return stringifyProject(p as unknown as Project);
  };
  it('drops null annotations, coerces numeric text and notes both', () => {
    const r = parseProjectWithNotes(build((p) => (p.charts[0].annotations = [null, { id: 'a1', text: 42, xFrac: 2, yFrac: 'x', fontSizePt: -1, color: 'red' }])));
    const a = r.project.charts[0].annotations;
    expect(a).toHaveLength(1);
    expect(a[0]).toEqual({ id: 'a1', text: '42', xFrac: 1, yFrac: 0.5, fontSizePt: 24, color: '#000000', opacity: 1 });
    expect(r.notes.some((n) => n.includes('annotations[0]'))).toBe(true);
    expect(() => chartToSvgString(r.project.charts[0], r.project.dataTables[0])).not.toThrow();
  });
  it('keeps the texts of a page layout, placed on the page (a data anchor is dropped), and checks them as a graph does', () => {
    const text = { id: 'n1', text: 'Fig. 1', xFrac: 0.1, yFrac: 0.05, fontSizePt: 12, color: '#000000', opacity: 1, italic: true, anchor: 'data', x: 3, y: 4 };
    const r = parseProjectWithNotes(build((p) => (p.layouts = [{ id: 'l1', name: 'Page', panels: [p.charts[0].id, null], annotations: [text, { id: '' }] }])));
    const notes = r.project.layouts![0].annotations!;
    expect(notes).toEqual([{ id: 'n1', text: 'Fig. 1', xFrac: 0.1, yFrac: 0.05, fontSizePt: 12, color: '#000000', opacity: 1, italic: true }]);
    expect(r.notes.some((n) => n.includes('layouts[0].annotations[1]'))).toBe(true);
    const again = parseProject(stringifyProject(r.project));
    expect(again.layouts![0].annotations).toEqual(notes);
    expect('annotations' in parseProject(build((p) => (p.layouts = [{ id: 'l1', name: 'Page', panels: [null, null] }]))).layouts![0]).toBe(false);
  });
  it('keeps the look of a text annotation, and leaves out what cannot be read', () => {
    const look = { bold: true, italic: true, underline: true, fontFamily: "'Times New Roman', Times, serif", align: 'center', lineSpacing: 1.5 };
    const ok = parseProject(build((p) => (p.charts[0].annotations = [{ id: 'a1', text: 'ns', xFrac: 0.2, yFrac: 0.3, fontSizePt: 12, color: '#000000', opacity: 1, ...look }])));
    expect(ok.charts[0].annotations[0]).toMatchObject(look);
    const bad = parseProject(build((p) => (p.charts[0].annotations = [{ id: 'a1', text: 'ns', xFrac: 0.2, yFrac: 0.3, fontSizePt: 12, color: '#000000', opacity: 1, bold: 'yes', fontFamily: 'Comic Sans', align: 'justify', lineSpacing: 9 }])));
    const a = bad.charts[0].annotations[0];
    expect(a.bold).toBeUndefined();
    expect(a.fontFamily).toBeUndefined();
    expect(a.align).toBeUndefined();
    expect(a.lineSpacing).toBe(3);
  });
  it('keeps a reference line bound to a result, and drops the binding (with a note) when it cannot be read', () => {
    const line = { id: 'r1', axis: 'y', value: 3, color: '#000000', widthPt: 2, style: 'dashed', opacity: 1, label: 'mean {{mean Control}}', showLabel: true };
    const ok = parseProjectWithNotes(build((p) => (p.charts[0].referenceLines = [{ ...line, valueFrom: { stat: 'sem', groupId: 'g1' } }])));
    expect(ok.project.charts[0].referenceLines[0].valueFrom).toEqual({ stat: 'sem', groupId: 'g1' });
    expect(ok.notes).toEqual([]);
    for (const bad of [{ stat: 'mode', groupId: 'g1' }, { stat: 'mean' }, 'mean']) {
      const r = parseProjectWithNotes(build((p) => (p.charts[0].referenceLines = [{ ...line, valueFrom: bad }])));
      expect(r.project.charts[0].referenceLines[0]).not.toHaveProperty('valueFrom');
      expect(r.project.charts[0].referenceLines[0].value).toBe(3);
      expect(r.notes.some((n) => n.includes('referenceLines[0].valueFrom'))).toBe(true);
    }
    expect(parseProjectWithNotes(build((p) => (p.charts[0].referenceLines = [line]))).notes).toEqual([]);
  });
  it('drops display names that are not text', () => {
    const r = parseProjectWithNotes(build((p) => (p.charts[0].displayNames = { a: { x: 1 }, b: 'ok' })));
    expect(r.project.charts[0].displayNames).toEqual({ b: 'ok' });
    expect(r.notes.length).toBeGreaterThan(0);
  });
  it('rejects repeated table, graph and observation IDs', () => {
    expect(() => parseProject(build((p) => p.dataTables.push(JSON.parse(JSON.stringify(p.dataTables[0])))))).toThrow(/same ID/);
    expect(() => parseProject(build((p) => p.charts.push(JSON.parse(JSON.stringify(p.charts[0])))))).toThrow(/same ID/);
    expect(() => parseProject(build((p) => p.dataTables[0].groups[0].observations.slice(0, 2).forEach((o: Any) => (o.id = 'twice'))))).toThrow(/ID twice/);
  });
});

describe('table size limits in a file', () => {
  const withTable = (patch: Any) => {
    const raw = JSON.parse(stringifyProject(createExampleProject())) as Any;
    Object.assign(raw.project.dataTables[0], patch);
    return JSON.stringify(raw);
  };
  it('refuses a huge declared rowCount quickly, naming the path and the limit', () => {
    const t0 = performance.now();
    expect(() => parseProject(withTable({ rowCount: 1e9, rows: undefined }))).toThrow(/dataTables\[0\]\.rowCount.*100,000/);
    expect(performance.now() - t0).toBeLessThan(1000);
  });
  it('refuses a rowCount times columns past the cell limit', () => {
    const raw = JSON.parse(stringifyProject(createExampleProject())) as Any;
    const t = raw.project.dataTables[0];
    t.rowCount = 100000;
    t.groups = Array.from({ length: 300 }, (_, i) => ({ id: `g${i}`, name: `G${i}`, observations: [] }));
    expect(() => parseProject(JSON.stringify(raw))).toThrow(/dataTables\[0\].*20,000,000 cells/);
  });
});

describe('the print width of earlier builds', () => {
  it('is not read and not written back: the file opens, and its next save has no printWidthMm', () => {
    const raw = JSON.parse(stringifyProject(createExampleProject())) as Any;
    raw.project.charts[0].printWidthMm = 90;
    const { project, notes } = parseProjectWithNotes(JSON.stringify(raw));
    expect(notes).toEqual([]);
    expect('printWidthMm' in project.charts[0]).toBe(false);
    expect(stringifyProject(project)).not.toContain('printWidthMm');
  });
});

describe('a palette this version does not have', () => {
  it('is replaced by the default palette, with a note, and a known one is kept', () => {
    const p = createExampleProject();
    const text = stringifyProject({ ...p, charts: p.charts.map((c) => ({ ...c, paletteId: 'gone' })) });
    const r = parseProjectWithNotes(text);
    expect(r.project.charts[0].paletteId).toBe('aaas');
    expect(r.notes.some((n) => /palette/.test(n))).toBe(true);
    expect(parseProjectWithNotes(stringifyProject(p)).notes).toEqual([]);
  });
});

describe('one-sample tests in the file', () => {
  const withTest = (test?: object) => {
    const p = createExampleProject();
    return { ...p, analyses: [{ id: 'os', name: 'Test', kind: 'onesample' as const, dataTableId: p.dataTables[0].id, level: 0.9, ...(test ? { test } : {}) }] } as Project;
  };
  const T = { procedure: 'wilcoxon_signed_rank', mu: 1.5, sides: 'less', adjust: 'holm' };

  it('keep their settings, or none when they were not chosen yet; no result is stored', () => {
    const p = withTest(T);
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].test).toBeUndefined();
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].runs = [{ id: 'old' }];
    expect(parseProject(JSON.stringify(env)).analyses?.[0]).not.toHaveProperty('runs');
  });

  it('keep every adjustment of the p-values, and reset one it does not know', () => {
    for (const adjust of ['none', 'holm', 'bonferroni', 'hochberg', 'hommel', 'bh']) {
      const p = withTest({ ...T, adjust });
      expect(parseProject(stringifyProject(p)).analyses?.[0].test?.adjust).toBe(adjust);
    }
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].test.adjust = 'sidak';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].test?.adjust).toBe('none');
    expect(notes.join(' ')).toMatch(/test.adjust had an invalid value/);
  });

  it('reset a setting that cannot be read, with a note, and refuse a one-sample test of a table that is not a column table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].test.mu = 'zero';
    env.project.analyses[0].test.sides = 'up';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].test).toMatchObject({ mu: 0, sides: 'two', procedure: 'wilcoxon_signed_rank' });
    expect(notes.join(' ')).toMatch(/test.mu had an invalid value/);
    const xy: Any = JSON.parse(stringifyProject(withTest(T)));
    xy.project.dataTables[0].kind = 'xy';
    expect(() => parseProject(JSON.stringify(xy))).toThrow(/column table/);
  });
});

describe('normality tests and asterisks in the file', () => {
  const analysis = (kind: 'descriptive' | 'onesample', extra: object) => {
    const p = createExampleProject();
    return { ...p, analyses: [{ id: 'a', name: 'A', kind, dataTableId: p.dataTables[0].id, level: 0.95, ...extra }] } as Project;
  };

  it('keep the choices of an analysis calculated by R, and leave out the ones not made', () => {
    const p = analysis('descriptive', { normality: true, stars: 'three', precision: 6 });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toMatchObject({ normality: true, stars: 'three', precision: 6 });
    const plain = parseProject(stringifyProject(analysis('descriptive', {}))).analyses?.[0];
    expect(plain).not.toHaveProperty('normality');
    expect(plain).not.toHaveProperty('stars');
    expect(plain).not.toHaveProperty('precision');
    const test = parseProject(stringifyProject(analysis('onesample', { normality: false, stars: 'none', test: { procedure: 'one_sample_t', mu: 0, sides: 'two', adjust: 'none' } }))).analyses?.[0];
    expect(test).toMatchObject({ normality: false, stars: 'none' });
  });

  it('keep the lognormality test as its own choice, written only when it is on, and drop one that cannot be read, with a note', () => {
    expect(parseProject(stringifyProject(analysis('descriptive', { lognormality: true }))).analyses?.[0]).toMatchObject({ lognormality: true });
    expect(parseProject(stringifyProject(analysis('descriptive', {}))).analyses?.[0]).not.toHaveProperty('lognormality');
    const env: Any = JSON.parse(stringifyProject(analysis('descriptive', { lognormality: true })));
    env.project.analyses[0].lognormality = 'yes';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0]).not.toHaveProperty('lognormality');
    expect(notes.join(' ')).toMatch(/lognormality had an invalid value/);
  });

  it('drop a value that cannot be read, with a note', () => {
    const env: Any = JSON.parse(stringifyProject(analysis('descriptive', { normality: true, stars: 'four' })));
    env.project.analyses[0].normality = 'yes';
    env.project.analyses[0].stars = 'five';
    env.project.analyses[0].precision = 1;
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0]).not.toHaveProperty('normality');
    expect(project.analyses?.[0]).not.toHaveProperty('stars');
    expect(project.analyses?.[0]).not.toHaveProperty('precision');
    expect(notes.join(' ')).toMatch(/precision had an invalid value/);
    expect(notes.join(' ')).toMatch(/normality had an invalid value/);
    expect(notes.join(' ')).toMatch(/stars had an invalid value/);
  });
});

describe('tests of two groups in the file', () => {
  const withTest = (twoGroup?: object) => {
    const p = createExampleProject();
    return { ...p, analyses: [{ id: 'tg', name: 'Test', kind: 'twogroup' as const, dataTableId: p.dataTables[0].id, level: 0.9, precision: 5, ...(twoGroup ? { twoGroup } : {}) }] } as Project;
  };
  const T = { procedure: 'two_sample_wilcoxon', paired: true, variances: 'levene', hedges: true, sides: 'greater', adjust: 'none' };

  it('keep their settings and precision, or none when they were not chosen yet', () => {
    const p = withTest(T);
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].twoGroup).toBeUndefined();
  });

  it('keep the Estimation plot switched off, and write nothing when it is on', () => {
    const off = withTest({ ...T, estimation: false });
    expect(parseProject(stringifyProject(off)).analyses?.[0].twoGroup?.estimation).toBe(false);
    expect(stringifyProject(withTest(T))).not.toContain('estimation');
  });

  it('reset a setting that cannot be read, with a note, and refuse a test of two groups of a table that is not a column table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].twoGroup.paired = 'yes';
    env.project.analyses[0].twoGroup.sides = 'both';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].twoGroup).toMatchObject({ paired: false, sides: 'two', procedure: 'two_sample_wilcoxon', hedges: true });
    expect(notes.join(' ')).toMatch(/twoGroup.paired had an invalid value/);
    const xy: Any = JSON.parse(stringifyProject(withTest(T)));
    xy.project.dataTables[0].kind = 'xy';
    expect(() => parseProject(JSON.stringify(xy))).toThrow(/column table/);
  });

  it('read a file written when the test had comparisons and Holm: the comparisons are not a setting any more and are left out; Holm is kept (it adjusts the categories of a grouped table)', () => {
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].twoGroup.comparisons = 'all';
    env.project.analyses[0].twoGroup.adjust = 'holm';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].twoGroup).toEqual({ ...T, adjust: 'holm' });
    expect(notes).toEqual([]);
  });

  it('read the equalVariance of a file written before the variances were a choice', () => {
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    delete env.project.analyses[0].twoGroup.variances;
    env.project.analyses[0].twoGroup.equalVariance = true;
    expect(parseProject(JSON.stringify(env)).analyses?.[0].twoGroup).toMatchObject({ variances: 'student' });
    env.project.analyses[0].twoGroup.equalVariance = false;
    expect(parseProject(JSON.stringify(env)).analyses?.[0].twoGroup).toMatchObject({ variances: 'welch' });
  });
});

describe('tests of three or more groups in the file', () => {
  const withTest = (multiGroup?: object) => {
    const p = createExampleProject();
    return { ...p, analyses: [{ id: 'mg', name: 'Groups', kind: 'multigroup' as const, dataTableId: p.dataTables[0].id, level: 0.9, precision: 5, ...(multiGroup ? { multiGroup } : {}) }] } as Project;
  };
  const T = { procedure: 'kruskal', variances: 'welch', postHoc: 'dunn' };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest(T);
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].multiGroup).toBeUndefined();
  });

  it('reset a setting that cannot be read, or a post-test the procedure does not allow, with a note, and refuse a table that is not a column table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].multiGroup.variances = 'equal';
    env.project.analyses[0].multiGroup.postHoc = 'tukey';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].multiGroup).toEqual({ procedure: 'kruskal', variances: 'classic', postHoc: 'dunn' });
    expect(notes.join(' ')).toMatch(/multiGroup.variances had an invalid value/);
    expect(notes.join(' ')).toMatch(/multiGroup.postHoc: tukey does not go with kruskal/);
    const xy: Any = JSON.parse(stringifyProject(withTest(T)));
    xy.project.dataTables[0].kind = 'xy';
    expect(() => parseProject(JSON.stringify(xy))).toThrow(/column table/);
  });
});

describe('correlations in the file', () => {
  const withTest = (correlation?: object) => {
    const p = createExampleProject();
    const xy = addDataTable('xy', 'xy', { sample: true })(p);
    return { ...xy, analyses: [{ id: 'co', name: 'Correlation', kind: 'correlation' as const, dataTableId: 'xy', level: 0.9, precision: 5, ...(correlation ? { correlation } : {}) }] } as Project;
  };
  const T = { method: 'kendall', sides: 'less', adjust: 'holm', pairs: 'all' };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest(T);
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].correlation).toBeUndefined();
  });

  it('reset a setting that cannot be read, with a note, and keep a correlation of every variable of a column table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].correlation.method = 'cosine';
    env.project.analyses[0].correlation.sides = 'both';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].correlation).toEqual({ method: 'pearson', sides: 'two', adjust: 'holm', pairs: 'all' });
    expect(notes.join(' ')).toMatch(/correlation.method had an invalid value/);
    // A column table is correlated all against all.
    const column: Any = JSON.parse(stringifyProject(withTest(T)));
    column.project.analyses[0].dataTableId = column.project.dataTables[0].id;
    expect(parseProject(JSON.stringify(column)).analyses?.[0]).toMatchObject({ kind: 'correlation' });
  });
});

describe('contingency analyses in the file', () => {
  const withTest = (contingency?: object) => {
    const p = addDataTable('ct', 'contingency', { sample: true })(createExampleProject());
    return { ...p, analyses: [{ id: 'ca', name: 'Contingency', kind: 'contingency' as const, dataTableId: 'ct', level: 0.9, precision: 5, ...(contingency ? { contingency } : {}) }] } as Project;
  };
  const T = { procedure: 'proportion_trend', interval: 'agresti_coull', comparison: 'chisq', response: 'some-row' };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest(T);
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].contingency).toBeUndefined();
  });

  it('keep the settings without a response (the first row), reset a setting that cannot be read, with a note, and refuse another kind of table', () => {
    const noResponse: Any = JSON.parse(stringifyProject(withTest({ procedure: 'response_rate', interval: 'wilson', comparison: 'fisher' })));
    expect(parseProject(JSON.stringify(noResponse)).analyses?.[0].contingency).toEqual({ procedure: 'response_rate', interval: 'wilson', comparison: 'fisher' });
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].contingency.interval = 'exotic';
    env.project.analyses[0].contingency.procedure = 'table_test';
    env.project.analyses[0].contingency.response = 7;
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].contingency).toEqual({ procedure: 'table_test', interval: 'clopper_pearson', comparison: 'chisq' });
    expect(notes.join(' ')).toMatch(/contingency.interval had an invalid value/);
    expect(notes.join(' ')).toMatch(/contingency.response had an invalid value/);
    const column: Any = JSON.parse(stringifyProject(withTest(T)));
    column.project.analyses[0].dataTableId = column.project.dataTables[0].id;
    expect(() => parseProject(JSON.stringify(column))).toThrow(/contingency table/);
  });
});

describe('two-way ANOVAs in the file', () => {
  const withTest = (twoWay?: object) => {
    const p = addDataTable('gr', 'grouped', { sample: true })(createExampleProject());
    return { ...p, analyses: [{ id: 'tw', name: 'Two-way', kind: 'twoway' as const, dataTableId: 'gr', level: 0.9, ...(twoWay ? { twoWay } : {}) }] } as Project;
  };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest({ ssType: 'II', postHoc: 'tukey', repeated: true });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].twoWay).toBeUndefined();
  });

  it('keep the subjects with missing values only with repeated measures, with no comparisons', () => {
    const kept = withTest({ ssType: 'III', postHoc: 'none', repeated: true, keepMissing: true });
    expect(parseProject(stringifyProject(kept)).analyses?.[0]).toEqual(kept.analyses?.[0]);
    const env: Any = JSON.parse(stringifyProject(kept));
    env.project.analyses[0].twoWay.postHoc = 'series';
    expect(parseProject(JSON.stringify(env)).analyses?.[0].twoWay).toEqual({ ssType: 'III', postHoc: 'none', repeated: true, keepMissing: true });
    env.project.analyses[0].twoWay.repeated = false;
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].twoWay).toEqual({ ssType: 'III', postHoc: 'series', repeated: false });
    expect(notes.join(' ')).toMatch(/keepMissing was left out/);
    env.project.analyses[0].twoWay.keepMissing = 'yes';
    expect(parseProjectWithNotes(JSON.stringify(env)).notes.join(' ')).toMatch(/keepMissing could not be read/);
  });

  it('keep the nested-replicates setting, and drop it with a note when it cannot apply or be read', () => {
    const nested = withTest({ ssType: 'III', postHoc: 'none', repeated: false, nested: true });
    expect(parseProject(stringifyProject(nested)).analyses?.[0]).toEqual(nested.analyses?.[0]);
    const wrong = parseProjectWithNotes(stringifyProject(withTest({ ssType: 'III', postHoc: 'none', repeated: true, nested: true })));
    expect(wrong.project.analyses?.[0].twoWay).toEqual({ ssType: 'III', postHoc: 'none', repeated: true });
    expect(wrong.notes.join(' ')).toMatch(/nested was left out/);
    const bad = parseProjectWithNotes(stringifyProject(withTest({ ssType: 'III', postHoc: 'none', repeated: false, nested: 'yes' })));
    expect(bad.notes.join(' ')).toMatch(/nested could not be read/);
  });

  it('reset a setting that cannot be read, with a note, and refuse a table that is not a grouped table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest({ ssType: 'II', postHoc: 'tukey', repeated: true })));
    env.project.analyses[0].twoWay.postHoc = 'exotic';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].twoWay).toEqual({ ssType: 'II', postHoc: 'series', repeated: true });
    expect(notes.join(' ')).toMatch(/twoWay.postHoc had an invalid value/);
    const col: Any = JSON.parse(stringifyProject(withTest({ ssType: 'II', postHoc: 'tukey', repeated: true })));
    col.project.analyses[0].dataTableId = col.project.dataTables[0].id;
    expect(() => parseProject(JSON.stringify(col))).toThrow(/grouped table/);
  });
});

describe('assumption checks in the file', () => {
  const withTest = (assumptions?: object) => {
    const p = createExampleProject();
    return { ...p, analyses: [{ id: 'as', name: 'Assumptions', kind: 'assumptions' as const, dataTableId: p.dataTables[0].id, level: 0.9, ...(assumptions ? { assumptions } : {}) }] } as Project;
  };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest({ center: 'mean' });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].assumptions).toBeUndefined();
  });

  it('reset a setting that cannot be read, with a note, and refuse a table that is not a column table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest({ center: 'mean' })));
    env.project.analyses[0].assumptions.center = 'exotic';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].assumptions).toEqual({ center: 'median' });
    expect(notes.join(' ')).toMatch(/assumptions.center had an invalid value/);
    const xy: Any = JSON.parse(stringifyProject(addDataTable('xy', 'xy', { sample: true })(withTest({ center: 'mean' }))));
    xy.project.analyses[0].dataTableId = 'xy';
    expect(() => parseProject(JSON.stringify(xy))).toThrow(/column table/);
  });
});

describe('repeated-measures analyses in the file', () => {
  const withTest = (repeated?: object) => {
    const p = createExampleProject();
    return { ...p, analyses: [{ id: 'rp', name: 'Repeated', kind: 'repeated' as const, dataTableId: p.dataTables[0].id, level: 0.9, ...(repeated ? { repeated } : {}) }] } as Project;
  };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest({ procedure: 'friedman', postHoc: 'none' });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].repeated).toBeUndefined();
  });

  it('reset a setting that cannot be read, with a note, and refuse a table that is not a column table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest({ procedure: 'friedman', postHoc: 'none' })));
    env.project.analyses[0].repeated.postHoc = 'exotic';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].repeated).toEqual({ procedure: 'friedman', postHoc: 'pairwise' });
    expect(notes.join(' ')).toMatch(/repeated.postHoc had an invalid value/);
    const xy: Any = JSON.parse(stringifyProject(addDataTable('xy', 'xy', { sample: true })(withTest({ procedure: 'friedman', postHoc: 'none' }))));
    xy.project.analyses[0].dataTableId = 'xy';
    expect(() => parseProject(JSON.stringify(xy))).toThrow(/column table/);
  });
});

describe('log-rank analyses in the file', () => {
  const withTest = (logRank?: object) => {
    const p = addDataTable('sv', 'survival', { sample: true })(createExampleProject());
    return { ...p, analyses: [{ id: 'lr', name: 'Log-rank', kind: 'logrank' as const, dataTableId: 'sv', level: 0.9, ...(logRank ? { logRank } : {}) }] } as Project;
  };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest({ weights: 'peto' });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].logRank).toBeUndefined();
  });

  it('keep the Gehan-Breslow-Wilcoxon and trend weights, tau, the step and the reference group; drop what cannot be read', () => {
    const p = withTest({ weights: 'gehan', rmstTau: 12.5, riskStep: 6, reference: 'col-b' });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest({ weights: 'trend' }))).analyses?.[0].logRank).toEqual({ weights: 'trend' });
    const env: Any = JSON.parse(stringifyProject(p));
    env.project.analyses[0].logRank.rmstTau = -3;
    env.project.analyses[0].logRank.reference = 7;
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].logRank).toEqual({ weights: 'gehan', riskStep: 6 });
    expect(notes.join(' ')).toMatch(/logRank.rmstTau had an invalid value/);
  });

  it('keep the parametric survival model, and drop one that is not a distribution of the list, with a note', () => {
    const p = withTest({ weights: 'logrank', parametric: 'loglogistic' });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    const env: Any = JSON.parse(stringifyProject(p));
    env.project.analyses[0].logRank.parametric = 'gamma';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].logRank).toEqual({ weights: 'logrank' });
    expect(notes.join(' ')).toMatch(/logRank.parametric had an invalid value/);
  });

  it('reset a setting that cannot be read, with a note, and refuse a table that is not a survival table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest({ weights: 'peto' })));
    env.project.analyses[0].logRank.weights = 'exotic';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].logRank).toEqual({ weights: 'logrank' });
    expect(notes.join(' ')).toMatch(/logRank.weights had an invalid value/);
    const col: Any = JSON.parse(stringifyProject(withTest({ weights: 'peto' })));
    col.project.analyses[0].dataTableId = col.project.dataTables[0].id;
    expect(() => parseProject(JSON.stringify(col))).toThrow(/survival table/);
  });
});

describe('nonlinear regression analyses in the file', () => {
  const withTest = (nonlinear?: object, kind = 'xy') => {
    const p = addDataTable('xy', kind as 'xy', { sample: true })(createExampleProject());
    return { ...p, analyses: [{ id: 'nl', name: 'Curve', kind: 'nonlinear' as const, dataTableId: 'xy', level: 0.9, ...(nonlinear ? { nonlinear } : {}) }] } as Project;
  };

  it('keep their settings, or none when they were not chosen yet; drop an ECx that is not a percent', () => {
    const p = withTest({ model: 'dr4', xScale: 'log10', ecx: 80 });
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].nonlinear).toBeUndefined();
    const env: Any = JSON.parse(stringifyProject(p));
    env.project.analyses[0].nonlinear.ecx = 150;
    env.project.analyses[0].nonlinear.model = 'exotic';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].nonlinear).toEqual({ model: 'dr4', xScale: 'log10' });
    expect(notes.join(' ')).toMatch(/nonlinear.ecx had an invalid value/);
    expect(notes.join(' ')).toMatch(/nonlinear.model had an invalid value/);
  });

  it('refuse a table that is not an XY table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest({ model: 'dr4', xScale: 'conc' })));
    env.project.analyses[0].dataTableId = env.project.dataTables.find((t: Any) => t.kind !== 'xy').id;
    expect(() => parseProject(JSON.stringify(env))).toThrow(/XY table/);
  });
});

describe('logistic regression, multiple regression and area under the curve analyses in the file', () => {
  const project = (analysis: object, kind: 'xy' | 'column' = 'xy') => {
    const p = addDataTable('t', kind, { sample: true })(createExampleProject());
    return { ...p, analyses: [{ id: 'a', name: 'A', dataTableId: 't', level: 0.9, ...analysis }] } as Project;
  };

  it('keep their settings, or none when they were not chosen yet', () => {
    for (const a of [{ kind: 'logistic', logistic: { xAt: 90 } }, { kind: 'logistic', logistic: {} }, { kind: 'auc', auc: { baseline: -2.5 } }, { kind: 'multiple', multiple: { dependent: 'g1', predictors: ['g2', 'g3'] } }, { kind: 'multiple', multiple: { dependent: 'g1' } }]) {
      const p = project(a, a.kind === 'multiple' ? 'column' : 'xy');
      expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    }
    for (const kind of ['logistic', 'auc', 'multiple']) {
      const read = parseProject(stringifyProject(project({ kind }, kind === 'multiple' ? 'column' : 'xy'))).analyses?.[0];
      expect(read?.kind).toBe(kind);
      expect(read?.logistic ?? read?.auc ?? read?.multiple).toBeUndefined();
    }
  });

  it('drop or reset a setting that cannot be read, with a note', () => {
    const read = (a: object, kind: 'xy' | 'column' = 'xy') => parseProjectWithNotes(stringifyProject(project(a, kind)));
    const lg = read({ kind: 'logistic', logistic: { xAt: 100 } });
    expect(lg.project.analyses?.[0].logistic).toEqual({});
    expect(lg.notes.join(' ')).toMatch(/logistic.xAt had an invalid value/);
    const au = read({ kind: 'auc', auc: { baseline: 'zero' } });
    expect(au.project.analyses?.[0].auc).toEqual({ baseline: 0 });
    expect(au.notes.join(' ')).toMatch(/auc.baseline had an invalid value/);
    const noDependent = read({ kind: 'multiple', multiple: { predictors: ['g2'] } }, 'column');
    expect(noDependent.project.analyses?.[0].multiple).toBeUndefined();
    expect(noDependent.notes.join(' ')).toMatch(/must be chosen again/);
    const badPredictors = read({ kind: 'multiple', multiple: { dependent: 'g1', predictors: ['g1', 'g2'] } }, 'column');
    expect(badPredictors.project.analyses?.[0].multiple).toEqual({ dependent: 'g1' });
    expect(badPredictors.notes.join(' ')).toMatch(/every other variable is a predictor/);
    // The origin and a power (since 21 Dec 2026): kept when they can be read, a power never with the origin.
    expect(read({ kind: 'multiple', multiple: { dependent: 'g1', origin: true } }, 'column').project.analyses?.[0].multiple).toEqual({ dependent: 'g1', origin: true });
    expect(read({ kind: 'multiple', multiple: { dependent: 'g1', predictors: ['g2'], power: -0.5 } }, 'column').project.analyses?.[0].multiple).toEqual({ dependent: 'g1', predictors: ['g2'], power: -0.5 });
    const both = read({ kind: 'multiple', multiple: { dependent: 'g1', origin: true, power: 0 } }, 'column');
    expect(both.project.analyses?.[0].multiple).toEqual({ dependent: 'g1', origin: true });
    expect(both.notes.join(' ')).toMatch(/multiple.power was left out: a power is not fitted through the origin/);
    const badPower = read({ kind: 'multiple', multiple: { dependent: 'g1', power: 3 } }, 'column');
    expect(badPower.project.analyses?.[0].multiple).toEqual({ dependent: 'g1' });
    expect(badPower.notes.join(' ')).toMatch(/multiple.power could not be read/);
    const badOrigin = read({ kind: 'multiple', multiple: { dependent: 'g1', origin: 'yes' } }, 'column');
    expect(badOrigin.project.analyses?.[0].multiple).toEqual({ dependent: 'g1' });
    expect(badOrigin.notes.join(' ')).toMatch(/multiple.origin could not be read/);
  });

  it('refuse a table of the wrong kind', () => {
    expect(() => parseProject(stringifyProject(project({ kind: 'logistic' }, 'column')))).toThrow(/XY table for a logistic regression/);
    expect(() => parseProject(stringifyProject(project({ kind: 'auc' }, 'column')))).toThrow(/XY table for the area under the curve/);
    const p = addDataTable('t', 'grouped', { sample: true })(createExampleProject());
    expect(() => parseProject(stringifyProject({ ...p, analyses: [{ id: 'a', name: 'A', kind: 'multiple', dataTableId: 't', level: 0.95 }] } as Project))).toThrow(/column or XY table for a multiple regression/);
  });
});

describe('matched binary outcome analyses in the file', () => {
  const withTest = (matched?: object) => {
    const p = createExampleProject();
    return { ...p, analyses: [{ id: 'ma', name: 'Matched', kind: 'matched' as const, dataTableId: p.dataTables[0].id, level: 0.9, ...(matched ? { matched } : {}) }] } as Project;
  };
  const T = { procedure: 'cochran_q', test: 'exact' };

  it('keep their settings, or none when they were not chosen yet', () => {
    const p = withTest(T);
    expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    expect(parseProject(stringifyProject(withTest())).analyses?.[0].matched).toBeUndefined();
  });

  it('reset a setting that cannot be read, with a note, and refuse a table that is not a column table', () => {
    const env: Any = JSON.parse(stringifyProject(withTest(T)));
    env.project.analyses[0].matched.test = 'exotic';
    env.project.analyses[0].matched.procedure = 'cochran_q';
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses?.[0].matched).toEqual({ procedure: 'cochran_q', test: 'chisq' });
    expect(notes.join(' ')).toMatch(/matched.test had an invalid value/);
    const xy: Any = JSON.parse(stringifyProject(addDataTable('xy', 'xy', { sample: true })(withTest(T))));
    xy.project.analyses[0].dataTableId = 'xy';
    expect(() => parseProject(JSON.stringify(xy))).toThrow(/column table/);
  });
});

describe('an estimation plot analysis of a development build', () => {
  it('is dropped with a note instead of making the file unreadable', () => {
    const env: Any = JSON.parse(stringifyProject(createExampleProject()));
    env.project.analyses = [{ id: 'old', name: 'Estimation plot of Data 1', kind: 'estimation', dataTableId: env.project.dataTables[0].id, level: 0.95 }];
    const { project, notes } = parseProjectWithNotes(JSON.stringify(env));
    expect(project.analyses ?? []).toHaveLength(0);
    expect(notes.join(' ')).toMatch(/estimation plot analysis, which is now a tab/);
  });
});

describe('the outliers, the mixed-effects model and one pooled SD in the file', () => {
  const project = (analysis: object, kind: 'column' | 'xy' = 'column') => {
    const p = addDataTable('t', kind, { sample: true })(createExampleProject());
    return { ...p, analyses: [{ id: 'a', name: 'A', dataTableId: 't', level: 0.95, ...analysis }] } as Project;
  };

  it('keep their settings, or none when they were not chosen yet', () => {
    for (const a of [{ kind: 'outliers', outliers: { method: 'grubbs', alpha: 0.01, iterate: false, q: 1 } }, { kind: 'repeated', repeated: { procedure: 'rm_mixed', postHoc: 'none' } }]) {
      const p = project(a);
      expect(parseProject(stringifyProject(p)).analyses?.[0]).toEqual(p.analyses?.[0]);
    }
    expect(parseProject(stringifyProject(project({ kind: 'outliers' }))).analyses?.[0].outliers).toBeUndefined();
    const g = project({ kind: 'twogroup', twoGroup: { procedure: 'two_sample_t', paired: false, variances: 'pooled', hedges: false, sides: 'two', adjust: 'bh' } }, 'column');
    expect(parseProject(stringifyProject(g)).analyses?.[0].twoGroup?.variances).toBe('pooled');
  });

  it('keep the yes/no or count outcome of the mixed model, and drop it with a note when it cannot apply, be read, or go with AR(1)', () => {
    const glmm = project({ kind: 'repeated', repeated: { procedure: 'rm_mixed', postHoc: 'none', family: 'binomial' } });
    expect(parseProject(stringifyProject(glmm)).analyses?.[0].repeated).toEqual({ procedure: 'rm_mixed', postHoc: 'none', family: 'binomial' });
    const wrong = parseProjectWithNotes(stringifyProject(project({ kind: 'repeated', repeated: { procedure: 'friedman', postHoc: 'none', family: 'poisson' } })));
    expect(wrong.project.analyses?.[0].repeated).toEqual({ procedure: 'friedman', postHoc: 'none' });
    expect(wrong.notes.join(' ')).toMatch(/family was left out/);
    const bad = parseProjectWithNotes(stringifyProject(project({ kind: 'repeated', repeated: { procedure: 'rm_mixed', postHoc: 'none', family: 'gamma' } })));
    expect(bad.project.analyses?.[0].repeated).toEqual({ procedure: 'rm_mixed', postHoc: 'none' });
    expect(bad.notes.join(' ')).toMatch(/family could not be read/);
    const both = parseProjectWithNotes(stringifyProject(project({ kind: 'repeated', repeated: { procedure: 'rm_mixed', postHoc: 'none', family: 'poisson', correlation: 'ar1' } })));
    expect(both.project.analyses?.[0].repeated).toEqual({ procedure: 'rm_mixed', postHoc: 'none', family: 'poisson' });
    expect(both.notes.join(' ')).toMatch(/cannot be combined with family/);
  });

  it('keep the growth curves of a linear regression, and drop the other options and an unreadable choice, with a note', () => {
    const ok = project({ kind: 'regression', regression: { origin: false, growth: { random: 'intercept' } } }, 'xy');
    expect(parseProject(stringifyProject(ok)).analyses?.[0].regression).toEqual({ origin: false, growth: { random: 'intercept' } });
    const messy = parseProjectWithNotes(stringifyProject(project({ kind: 'regression', regression: { origin: true, degree: 2, growth: { random: 'slope' } } }, 'xy')));
    expect(messy.project.analyses?.[0].regression).toEqual({ origin: false, growth: { random: 'slope' } });
    expect(messy.notes.join(' ')).toMatch(/has growth curves, which have no origin, degree/);
    const bad = parseProjectWithNotes(stringifyProject(project({ kind: 'regression', regression: { origin: false, growth: { random: 'cubic' } } }, 'xy')));
    expect(bad.project.analyses?.[0].regression).toBeUndefined();
    expect(bad.notes.join(' ')).toMatch(/growth could not be read/);
  });

  it('keep the mixed-effects model of a nonlinear regression, and drop the other options and the parameters it cannot have, with a note', () => {
    const ok = project({ kind: 'nonlinear', nonlinear: { model: 'dr4', xScale: 'log10', mixed: { random: ['top', 'bottom'] } } },'xy');
    expect(parseProject(stringifyProject(ok)).analyses?.[0].nonlinear).toEqual({ model: 'dr4', xScale: 'log10', mixed: { random: ['bottom', 'top'] } });
    const messy = parseProjectWithNotes(stringifyProject(project({ kind: 'nonlinear', nonlinear: { model: 'dr4', xScale: 'log10', ecx: 80, profile: true, mixed: { random: ['ec50', 'x'] } } },'xy')));
    expect(messy.project.analyses?.[0].nonlinear).toEqual({ model: 'dr4', xScale: 'log10', mixed: { random: ['logec50'] } });
    expect(messy.notes.join(' ')).toMatch(/mixed\.random could not be read in full/);
    expect(messy.notes.join(' ')).toMatch(/has no profile, ecx/);
    const none = parseProjectWithNotes(stringifyProject(project({ kind: 'nonlinear', nonlinear: { model: 'expDecay', xScale: 'log10', mixed: {} } },'xy')));
    expect(none.project.analyses?.[0].nonlinear).toEqual({ model: 'expDecay', xScale: 'log10', mixed: { random: ['k'] } });
  });

  it('keep the AR(1) correlation of the mixed model, and drop it with a note when it cannot apply or be read', () => {
    const ar1 = project({ kind: 'repeated', repeated: { procedure: 'rm_mixed', postHoc: 'none', correlation: 'ar1' } });
    expect(parseProject(stringifyProject(ar1)).analyses?.[0].repeated).toEqual({ procedure: 'rm_mixed', postHoc: 'none', correlation: 'ar1' });
    const wrong = parseProjectWithNotes(stringifyProject(project({ kind: 'repeated', repeated: { procedure: 'friedman', postHoc: 'none', correlation: 'ar1' } })));
    expect(wrong.project.analyses?.[0].repeated).toEqual({ procedure: 'friedman', postHoc: 'none' });
    expect(wrong.notes.join(' ')).toMatch(/correlation was left out/);
    const bad = parseProjectWithNotes(stringifyProject(project({ kind: 'repeated', repeated: { procedure: 'rm_mixed', postHoc: 'none', correlation: 'ar2' } })));
    expect(bad.project.analyses?.[0].repeated).toEqual({ procedure: 'rm_mixed', postHoc: 'none' });
    expect(bad.notes.join(' ')).toMatch(/correlation could not be read/);
  });

  it('reset a setting that cannot be read, with a note, and refuse a table that is not a column table', () => {
    const read = parseProjectWithNotes(stringifyProject(project({ kind: 'outliers', outliers: { method: 'dixon', alpha: 2, iterate: 'yes', q: 0 } })));
    expect(read.project.analyses?.[0].outliers).toEqual({ method: 'rout', alpha: 0.05, iterate: true, q: 1 });
    expect(read.notes.join(' ')).toMatch(/outliers.method had an invalid value/);
    expect(() => parseProject(stringifyProject(project({ kind: 'outliers' }, 'xy')))).toThrow(/column table for outliers/);
  });
});
