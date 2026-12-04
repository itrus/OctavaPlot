import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { openZip, ZipError } from './unzip';
import { crc32, zipStore } from './zip';

const text = (s: string) => new TextEncoder().encode(s);

interface Spec {
  name: string;
  data: Uint8Array;
  /** 0 stored, 8 deflated (the default); any other number is written as the method without compressing. */
  method?: number;
  flags?: number;
  /** What to write instead of the true values. */
  crc?: number;
  size?: number;
  packed?: Uint8Array;
  extra?: Uint8Array;
}

/** An archive written the way a Prism-style writer does: deflated files, folder entries, sizes in the headers (no data descriptors). */
function build(specs: Spec[], endOverrides: { count?: number; comment?: Uint8Array; zip64Locator?: boolean } = {}): Uint8Array {
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let at = 0;
  const push = (b: Uint8Array) => {
    parts.push(b);
    at += b.length;
  };
  const header = (size: number): { view: DataView; bytes: Uint8Array } => {
    const bytes = new Uint8Array(size);
    return { view: new DataView(bytes.buffer), bytes };
  };
  for (const s of specs) {
    const name = text(s.name);
    const method = s.method ?? 8;
    const packed = s.packed ?? (s.name.endsWith('/') ? new Uint8Array(0) : method === 8 ? new Uint8Array(deflateRawSync(s.data)) : s.data);
    const extra = s.extra ?? new Uint8Array(0);
    const crc = s.crc ?? crc32(s.data);
    const size = s.size ?? s.data.length;
    const offset = at;
    const local = header(30 + name.length + extra.length);
    local.view.setUint32(0, 0x04034b50, true);
    local.view.setUint16(4, 20, true);
    local.view.setUint16(6, s.flags ?? 0, true);
    local.view.setUint16(8, method, true);
    local.view.setUint32(14, crc, true);
    local.view.setUint32(18, packed.length, true);
    local.view.setUint32(22, size, true);
    local.view.setUint16(26, name.length, true);
    local.view.setUint16(28, extra.length, true);
    local.bytes.set(name, 30);
    local.bytes.set(extra, 30 + name.length);
    push(local.bytes);
    push(packed);
    const entry = header(46 + name.length);
    entry.view.setUint32(0, 0x02014b50, true);
    entry.view.setUint16(4, 20, true);
    entry.view.setUint16(6, 20, true);
    entry.view.setUint16(8, s.flags ?? 0, true);
    entry.view.setUint16(10, method, true);
    entry.view.setUint32(16, crc, true);
    entry.view.setUint32(20, packed.length, true);
    entry.view.setUint32(24, size, true);
    entry.view.setUint16(28, name.length, true);
    entry.view.setUint32(42, offset, true);
    entry.bytes.set(name, 46);
    directory.push(entry.bytes);
  }
  const directoryAt = at;
  directory.forEach(push);
  const directorySize = at - directoryAt;
  if (endOverrides.zip64Locator) push(new Uint8Array(20).map((_, i) => (i < 4 ? [0x50, 0x4b, 0x06, 0x07][i] : 0)));
  const comment = endOverrides.comment ?? new Uint8Array(0);
  const end = header(22 + comment.length);
  end.view.setUint32(0, 0x06054b50, true);
  end.view.setUint16(8, endOverrides.count ?? specs.length, true);
  end.view.setUint16(10, endOverrides.count ?? specs.length, true);
  end.view.setUint32(12, directorySize, true);
  end.view.setUint32(16, directoryAt, true);
  end.view.setUint16(20, comment.length, true);
  end.bytes.set(comment, 22);
  push(end.bytes);
  const out = new Uint8Array(at);
  let p = 0;
  for (const b of parts) {
    out.set(b, p);
    p += b.length;
  }
  return out;
}

const JSON_TEXT = JSON.stringify({ sheets: { data: ['a', 'b'] }, note: 'Prism-like '.repeat(50) });

describe('openZip', () => {
  it('reads deflated and stored files, and folders, as a Prism file has them', async () => {
    const zip = openZip(
      build([
        { name: 'data/', data: new Uint8Array(0), method: 0 },
        { name: 'data/sheets/', data: new Uint8Array(0), method: 0 },
        { name: 'document.json', data: text(JSON_TEXT), flags: 4 },
        { name: 'data/tables/t1/data.csv', data: text('"a",1\n,2.5\n'), flags: 4 },
        { name: 'misc/used_fonts.bin', data: new Uint8Array([1, 2, 3, 0, 255]), method: 0 },
        { name: 'empty.json', data: new Uint8Array(0) },
      ]),
    );
    expect(zip.entries.map((e) => e.name)).toEqual(['data/', 'data/sheets/', 'document.json', 'data/tables/t1/data.csv', 'misc/used_fonts.bin', 'empty.json']);
    expect(zip.files.map((e) => e.name)).toEqual(['document.json', 'data/tables/t1/data.csv', 'misc/used_fonts.bin', 'empty.json']);
    expect(await zip.text('document.json')).toBe(JSON_TEXT);
    expect(await zip.text('data/tables/t1/data.csv')).toBe('"a",1\n,2.5\n');
    expect([...(await zip.read('misc/used_fonts.bin'))]).toEqual([1, 2, 3, 0, 255]);
    expect((await zip.read('empty.json')).length).toBe(0);
    expect((await zip.read('data/')).length).toBe(0);
    expect(zip.has('document.json')).toBe(true);
    expect(zip.has('nope')).toBe(false);
    await expect(zip.read('nope')).rejects.toThrow(ZipError);
  });

  it('reads what zipStore writes, with UTF-8 names', async () => {
    const zip = openZip(zipStore([{ name: 'čárka/výsledek.txt', data: text('ahoj') }, { name: 'b.svg', data: text('<svg/>') }]));
    expect(zip.files.map((e) => e.name)).toEqual(['čárka/výsledek.txt', 'b.svg']);
    expect(await zip.text('čárka/výsledek.txt')).toBe('ahoj');
  });

  it('drops a byte order mark from text, and finds the end record behind a comment', async () => {
    const zip = openZip(build([{ name: 'a.txt', data: new Uint8Array([0xef, 0xbb, 0xbf, 0x68, 0x69]) }], { comment: text('made by a test') }));
    expect(await zip.text('a.txt')).toBe('hi');
  });

  it('uses the local header for the start of the data when its extra field differs from the directory’s', async () => {
    const zip = openZip(build([{ name: 'a.txt', data: text('data after an extra field'), extra: new Uint8Array([9, 9, 4, 0, 1, 2, 3, 4]) }]));
    expect(await zip.text('a.txt')).toBe('data after an extra field');
  });

  it('refuses what is not an archive', () => {
    expect(() => openZip(new Uint8Array(0))).toThrow(ZipError);
    expect(() => openZip(text('this is just text, long enough to hold a record'))).toThrow(/not a ZIP/);
    expect(() => openZip(build([{ name: 'a', data: text('x') }]).subarray(0, 40))).toThrow(ZipError);
  });

  it('refuses ZIP64, encrypted files, other methods and two files of one name', () => {
    expect(() => openZip(build([{ name: 'a', data: text('x') }], { zip64Locator: true }))).toThrow(/ZIP64/);
    expect(() => openZip(build([{ name: 'a', data: text('x') }], { count: 0xffff }))).toThrow(/ZIP64/);
    expect(() => openZip(build([{ name: 'secret', data: text('x'), flags: 1 }]))).toThrow(/encrypted/);
    expect(() => openZip(build([{ name: 'b.bz2', data: text('x'), method: 12 }]))).toThrow(/method 12/);
    expect(() => openZip(build([{ name: 'a', data: text('x') }, { name: 'a', data: text('y') }]))).toThrow(/twice/);
  });

  it('refuses a directory that lies about the number of entries, and too many entries', () => {
    expect(() => openZip(build([{ name: 'a', data: text('x') }], { count: 5 }))).toThrow(/damaged/);
    expect(() => openZip(build([{ name: 'a', data: text('x') }, { name: 'b', data: text('y') }]), { maxEntries: 1 })).toThrow(/2 entries/);
  });

  it('checks the CRC-32, the size and the data of a file', async () => {
    const wrongCrc = openZip(build([{ name: 'a.txt', data: text('hello hello hello'), crc: 123 }]));
    await expect(wrongCrc.read('a.txt')).rejects.toThrow(/CRC-32/);
    const wrongSize = openZip(build([{ name: 'a.txt', data: text('hello hello hello'), size: 5 }]));
    await expect(wrongSize.read('a.txt')).rejects.toThrow(ZipError);
    const damaged = openZip(build([{ name: 'a.txt', data: text('hello'), packed: new Uint8Array([0xff, 0xff, 0xff, 0xff]), size: 5, crc: crc32(text('hello')) }]));
    await expect(damaged.read('a.txt')).rejects.toThrow(/damaged/);
  });

  it('stops an entry that inflates to more than it declares (a zip bomb) without inflating it all', async () => {
    const big = new Uint8Array(5_000_000);
    const bomb = openZip(build([{ name: 'bomb.bin', data: big, size: 100, crc: crc32(big) }]));
    await expect(bomb.read('bomb.bin')).rejects.toThrow(/more than 100 bytes/);
  });

  it('keeps to the limits for one file and for the whole archive', async () => {
    const data = text('x'.repeat(1000));
    const bytes = build([{ name: 'a.txt', data }, { name: 'b.txt', data }, { name: 'c.txt', data }]);
    await expect(openZip(bytes, { maxEntryBytes: 999 }).read('a.txt')).rejects.toThrow(/at most 999/);
    const small = openZip(bytes, { maxTotalBytes: 2500 });
    await small.read('a.txt');
    await small.read('b.txt');
    await expect(small.read('c.txt')).rejects.toThrow(/limit for the whole file/);
  });

  it('keeps odd names as plain keys', async () => {
    const zip = openZip(build([{ name: '../outside.txt', data: text('k') }, { name: '/abs.txt', data: text('l') }]));
    expect(await zip.text('../outside.txt')).toBe('k');
    expect(await zip.text('/abs.txt')).toBe('l');
  });
});
