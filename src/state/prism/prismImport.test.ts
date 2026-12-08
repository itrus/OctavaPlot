import { describe, expect, it } from 'vitest';
import { createExampleProject } from '../../model/defaults';
import { tableSeriesWidth, xySeries } from '../../model/table/tableLayout';
import { zipStore } from '../../util/zip';
import { parseProjectWithNotes, stringifyProject } from '../serialize';
import { addImportedTables } from './addTables';
import { readPrismFile } from './prismImport';

const enc = (s: string) => new TextEncoder().encode(s);
const file = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length) as ArrayBuffer });
const json = (path: string, value: unknown) => ({ name: path, data: enc(JSON.stringify(value)) });
const csv = (path: string, text: string) => ({ name: path, data: enc(text) });

/** A small Prism 10 file: an XY table of two series with two replicates, a column table, and a grouped table with row titles. */
function prismFile(): Uint8Array {
  return zipStore([
    json('document.json', {
      createdBy: { version: '10.2' },
      formatVersion: '1-0-0',
      sheets: { data: ['S1', 'S2', 'S3'], graphs: ['G1', 'G2'], analyses: ['A1'], info: ['I1'], layouts: [] },
      sheetAttributesMap: {},
    }),
    // XY: X, then Drug A (2 replicates) and Drug B (2 replicates). The second replicate of Drug A at row 1 is struck through.
    json('data/sheets/S1/sheet.json', { title: 'Dose response', table: { uid: 'T1', format: 'xy', dataFormat: 'y_replicates', replicatesCount: 2, dataSets: ['D1', 'D2'], xDataSet: 'X1' } }),
    json('data/tables/T1/content.json', { numberOfColumns: 5, numberOfRows: 3 }),
    csv('data/tables/T1/data.csv', '1,10,11,20,21\n2,12,13,22,23\n3,14,15,24,25\n'),
    json('data/sets/X1.json', { title: 'Dose', format: 'x', replicates: [{}] }),
    json('data/sets/D1.json', { title: 'Drug A', format: 'y_replicates', replicates: [{}, { cellAttributes: [{ rows: '1', attributes: ['EXCLUDED'] }] }] }),
    json('data/sets/D2.json', { title: 'Drug B', format: 'y_replicates', replicates: [{}, {}] }),
    // Column: two columns, the second shorter.
    json('data/sheets/S2/sheet.json', { title: 'Weights', table: { uid: 'T2', format: 'column', dataFormat: 'y_replicates', replicatesCount: 1, dataSets: ['D3', 'D4'] } }),
    json('data/tables/T2/content.json', { numberOfColumns: 2, numberOfRows: 4 }),
    csv('data/tables/T2/data.csv', '1.5,2.5\n1.6,\n1.7,abc\n,\n'),
    json('data/sets/D3.json', { title: 'Control', format: 'y_replicates', replicates: [{}] }),
    json('data/sets/D4.json', { title: 'Treated', format: 'y_replicates', replicates: [{}] }),
    // Grouped: row titles, two groups of three replicates.
    json('data/sheets/S3/sheet.json', { title: 'Counts', table: { uid: 'T3', format: 'grouped', dataFormat: 'y_replicates', replicatesCount: 3, dataSets: ['D5', 'D6'], rowTitlesDataSet: 'R1' } }),
    json('data/tables/T3/content.json', { numberOfColumns: 7, numberOfRows: 2 }),
    csv('data/tables/T3/data.csv', 'Male,1,2,3,4,5,6\nFemale,7,8,9,10,11,12\n'),
    json('data/sets/D5.json', { title: 'Wild type', format: 'y_replicates', replicates: [{}, {}, {}] }),
    json('data/sets/D6.json', { title: 'Mutant', format: 'y_replicates', replicates: [{}, {}, {}] }),
  ]);
}

describe('reading a .prism file', () => {
  it('lists its tables as OctavaPlot tables and counts what it leaves out', async () => {
    const r = await readPrismFile(file('study.prism', prismFile()));
    expect(r.format).toBe('prism');
    expect(r.prismVersion).toBe('10.2');
    expect(r.notImported).toEqual({ graphs: 2, layouts: 0, analyses: 1, infoSheets: 1 });
    expect(r.items.map((i) => [i.name, i.kind, i.prismType])).toEqual([
      ['Dose response', 'xy', 'XY'],
      ['Weights', 'column', 'Column'],
      ['Counts', 'grouped', 'Grouped'],
    ]);
  });

  it('keeps the X column, the replicates of each series, and the struck-through cell of an XY table', async () => {
    const [xy] = (await readPrismFile(file('study.prism', prismFile()))).items;
    expect(xy.layout).toEqual({ kind: 'replicates', n: 2 });
    expect(xy.seriesNames).toEqual(['Drug A', 'Drug B']);
    expect(xy.data.names).toEqual(['Dose', 'Y1', 'Y2', 'Y1', 'Y2']);
    expect(xy.data.values).toEqual([[1, 10, 11, 20, 21], [2, 12, 13, 22, 23], [3, 14, 15, 24, 25]]);
    expect(xy.data.excluded?.[1][2]).toEqual({ reason: '' });
    expect(xy.data.excluded?.[0][2]).toBeNull();
    expect(xy.rowCount).toBe(3);
  });

  it('drops the padding rows, empties a cell that is not a number and says so', async () => {
    const col = (await readPrismFile(file('study.prism', prismFile()))).items[1];
    expect(col.data.names).toEqual(['Control', 'Treated']);
    expect(col.data.values).toEqual([[1.5, 2.5], [1.6, null], [1.7, null]]);
    expect(col.rowCount).toBe(3);
    expect(col.notes.join(' ')).toMatch(/1 cell was not a number/);
  });

  it('gives a grouped table its row titles and a series for each group', async () => {
    const g = (await readPrismFile(file('study.prism', prismFile()))).items[2];
    expect(g.layout).toEqual({ kind: 'replicates', n: 3 });
    expect(g.seriesNames).toEqual(['Wild type', 'Mutant']);
    expect(g.data.titles).toEqual(['Male', 'Female']);
    expect(g.data.values[1]).toEqual([7, 8, 9, 10, 11, 12]);
  });

  it('adds the chosen tables to a project as one command, and the project survives being saved and opened', async () => {
    const { items } = await readPrismFile(file('study.prism', prismFile()));
    const project = createExampleProject();
    const { command, ids } = addImportedTables([items[0], items[2]]);
    const next = command(project);
    expect(next.dataTables).toHaveLength(project.dataTables.length + 2);
    const xy = next.dataTables.find((t) => t.id === ids[0])!;
    expect(xy.name).toBe('Dose response');
    expect(xy.kind).toBe('xy');
    expect(tableSeriesWidth(xy)).toBe(2);
    expect(xySeries(xy).map((s) => s.name)).toEqual(['Drug A', 'Drug B']);
    expect(xy.groups[0].observations.map((o) => o.value)).toEqual([1, 2, 3]);
    expect(xy.groups[2].observations[1].excluded).toBe(true);
    const grouped = next.dataTables.find((t) => t.id === ids[1])!;
    expect(grouped.rows.map((r) => r.title)).toEqual(['Male', 'Female']);
    // Adding the same table again keeps both, the second with a new name.
    const again = addImportedTables([items[0]]).command(next);
    expect(again.dataTables.filter((t) => t.name.startsWith('Dose response')).map((t) => t.name)).toEqual(['Dose response', 'Dose response (2)']);
    // The file round trip.
    const back = parseProjectWithNotes(stringifyProject(next));
    expect(back.notes).toEqual([]);
    expect(back.project.dataTables.find((t) => t.id === ids[0])?.groups[2].observations[1].excluded).toBe(true);
  });

  it('refuses a file that is not a ZIP, and a name that is not a Prism name', async () => {
    await expect(readPrismFile(file('x.prism', enc('not a zip at all, but long enough to be looked at')))).rejects.toThrow(/isn't a Prism 10 \.prism file/);
    await expect(readPrismFile(file('x.csv', enc('a,b')))).rejects.toThrow(/not a Prism file/);
  });
});

const pzfx = (tables: string, extra = '') =>
  `<?xml version="1.0" encoding="UTF-8"?><GraphPadPrismFile PrismXMLVersion="5.00" xmlns="http://graphpad.com/prism/Prism.htm">${extra}${tables}</GraphPadPrismFile>`;
const d = (v: string, excluded = false) => `<d${excluded ? ' Excluded="1"' : ''}>${v}</d>`;
const sub = (...cells: string[]) => `<Subcolumn>${cells.join('')}</Subcolumn>`;

describe('reading a .pzfx file', () => {
  it('reads a column table, an XY table with mean, SD and N, and tells nested and 1024-column tables from the rest', async () => {
    const xml = pzfx(
      `<Table ID="Table0" TableType="OneWay" XFormat="none" YFormat="replicates" Replicates="1"><Title>Weights</Title>
         <YColumn Width="81" Decimals="1" Subcolumns="1"><Title>Control</Title>${sub(d('1.5'), d('1,6'), d('1.7', true))}</YColumn></Table>
       <Table ID="Table1" TableType="XY" XFormat="numbers" YFormat="SDN" Replicates="3"><Title>Growth</Title>
         <XColumn Width="81" Decimals="0" Subcolumns="1">${sub(d('1'), d('2'))}</XColumn>
         <YColumn Width="243" Decimals="2" Subcolumns="3"><Title>Line</Title>${sub(d('5'), d('6'))}${sub(d('0.5'), d('0.6'))}${sub(d('3'), d('3'))}</YColumn></Table>
       <Table1024 ID="Table2" TableType="OneWay" XFormat="none" YFormat="replicates" Replicates="1"><Title>Wide</Title>
         <YColumn Width="81" Decimals="1" Subcolumns="1">${sub(d('1'))}</YColumn></Table1024>
       <Table ID="Table3" TableType="TwoWay" ExtTableType="Nested" XFormat="none" YFormat="replicates" Replicates="2"><Title>Nest</Title>
         <YColumn Width="81" Decimals="1" Subcolumns="2"><Title>A</Title>${sub(d('1'))}${sub(d('2'))}</YColumn></Table>`,
      '<Info ID="Info0"><Title>Project info</Title></Info>',
    );
    const r = await readPrismFile(file('s.pzfx', enc(xml)));
    expect(r.format).toBe('pzfx');
    expect(r.items.map((i) => [i.name, i.kind])).toEqual([['Weights', 'column'], ['Growth', 'xy'], ['Wide', 'column'], ['Nest', 'column']]);
    expect(r.notImported.infoSheets).toBe(1);
    const [col, xy, , nest] = r.items;
    expect(col.data.values).toEqual([[1.5], [1.6], [1.7]]);
    expect(col.data.excluded?.[2][0]).toEqual({ reason: '' });
    expect(xy.layout).toEqual({ kind: 'summary', format: 'mean-sd-n' });
    expect(xy.seriesNames).toEqual(['Line']);
    expect(xy.data.values).toEqual([[1, 5, 0.5, 3], [2, 6, 0.6, 3]]);
    expect(nest.notes.join(' ')).toMatch(/nested/);
  });

  it('turns mean with a plus and a minus error into separate series, and says why', async () => {
    const xml = pzfx(`<Table ID="Table0" TableType="XY" XFormat="numbers" YFormat="low-high" Replicates="3"><Title>Limits</Title>
         <XColumn Width="81" Decimals="0" Subcolumns="1">${sub(d('1'))}</XColumn>
         <YColumn Width="243" Decimals="2" Subcolumns="3"><Title>Y</Title>${sub(d('5'))}${sub(d('1'))}${sub(d('2'))}</YColumn></Table>`);
    const [t] = (await readPrismFile(file('s.pzfx', enc(xml)))).items;
    expect(t.layout).toBeUndefined();
    expect(t.data.names).toHaveLength(4);
    expect(t.notes.join(' ')).toMatch(/plus and a minus error/);
  });

  it('reads a file named .pzfx that is really the older binary format as one', async () => {
    const bytes = new Uint8Array(64);
    bytes.set(enc('PCFFGRA4'));
    await expect(readPrismFile(file('old.pzfx', bytes))).rejects.toThrow(/No tables|holds no tables/);
  });
});

/** A tagged, NUL-terminated string as the binary format writes it: [u16 tag][u32 length incl. NUL][bytes][0]. */
function tagged(tag: number, text: string): number[] {
  const b = [...enc(text), 0];
  return [tag & 0xff, tag >> 8, ...u32(b.length), ...b];
}
function u32(v: number): number[] {
  return [v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff];
}
function f32(v: number): number[] {
  const dv = new DataView(new ArrayBuffer(4));
  dv.setFloat32(0, v, true);
  return [...new Uint8Array(dv.buffer)];
}
/** One data column: its title, then tag 0x0010, the block length, 0x0000, the count and 12 bytes a cell [flag][tag][f32]. */
function pzfColumn(title: string, cells: Array<number | null | { value: number; excluded: true }>): number[] {
  const records = cells.flatMap((c) => {
    if (c === null) return [...u32(0), ...u32(0), ...f32(0)];
    const v = typeof c === 'number' ? c : c.value;
    return [...u32(typeof c === 'number' ? 1 : 3), ...u32(0), ...f32(v)];
  });
  return [...tagged(0x0009, title), 0x10, 0x00, ...u32(cells.length * 12 + 6), 0x00, 0x00, ...u32(cells.length), ...records];
}

describe('reading a .pzf file', () => {
  it('recovers the columns of a table as a Column table, with the struck-through cell, and says the type was not recorded', async () => {
    const bytes = new Uint8Array([
      ...enc('PCFFGRA4'),
      ...tagged(0x0009, 'Assay'), 0x0a, 0x00, ...u32(1000),
      ...pzfColumn('WT', [1.5, 2.5, null]),
      ...pzfColumn('KO', [3, { value: 99, excluded: true }, 5]),
    ]);
    const r = await readPrismFile(file('old.pzf', bytes));
    expect(r.format).toBe('pzf');
    const [t] = r.items;
    expect(t.name).toBe('Assay');
    expect(t.kind).toBe('column');
    expect(t.data.names).toEqual(['WT', 'KO']);
    expect(t.data.values).toEqual([[1.5, 3], [2.5, 99], [null, 5]]);
    expect(t.data.excluded?.[1][1]).toEqual({ reason: '' });
    expect(t.notes.join(' ')).toMatch(/doesn't record the table type/);
  });

  it('refuses a compact .pzf (a ZIP) and says what to do', async () => {
    await expect(readPrismFile(file('c.pzf', new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0, 0, 0])))).rejects.toThrow(/compact/);
  });
});
