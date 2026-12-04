import { crc32 } from './zip';

/**
 * Reading a ZIP file (a GraphPad Prism 10 `.prism` file is one), without a library: the entries are found in the central directory at
 * the end of the file, and a deflated entry is inflated by the browser's `DecompressionStream('deflate-raw')`.
 *
 * Supported: stored (0) and deflated (8) entries, with the sizes in the central directory (as every writer gives them). Refused, with a
 * ZipError that says why: ZIP64 (more than 65535 entries, or 4 GB), encrypted entries, other methods, damaged structure, two entries of
 * one name, an entry that inflates to more than its declared size or than the limit, a wrong size or a wrong CRC-32.
 * The names are only keys: they are never used as file paths here, and a name with ".." or a leading "/" is just a name.
 * Pure; the only layer below is the CRC-32 of zip.ts.
 */

export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipError';
  }
}

interface ZipEntry {
  /** The path inside the archive, with "/" between folders; a folder ends with "/". */
  name: string;
  /** The size of the file once inflated. */
  size: number;
  /** The size in the archive. */
  packedSize: number;
  method: 0 | 8;
  crc: number;
  /** Where its local header starts. */
  offset: number;
}

export interface ZipLimits {
  /** Most entries in the archive (the default is 50000). */
  maxEntries?: number;
  /** Largest file, inflated (the default is 64 MiB). */
  maxEntryBytes?: number;
  /** Most inflated bytes read from the archive in all (the default is 256 MiB). */
  maxTotalBytes?: number;
}

export interface ZipArchive {
  /** Every entry, folders included, in the order of the central directory. */
  entries: readonly ZipEntry[];
  /** The files only (no folders). */
  files: readonly ZipEntry[];
  has(name: string): boolean;
  /** The bytes of a file, inflated and checked; a folder gives no bytes. Throws a ZipError for a missing name. */
  read(name: string): Promise<Uint8Array>;
  /** The file as UTF-8 text (a leading byte order mark is dropped). */
  text(name: string): Promise<string>;
}

const DEFAULTS = { maxEntries: 50_000, maxEntryBytes: 64 * 1024 * 1024, maxTotalBytes: 256 * 1024 * 1024 };

const SIG_END = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_DIRECTORY = 0x02014b50;
const SIG_LOCAL = 0x04034b50;
const MAX16 = 0xffff;
const MAX32 = 0xffffffff;

/** Inflate raw deflate data, giving up as soon as more than `limit` bytes come out. */
async function inflate(packed: Uint8Array, limit: number, name: string): Promise<Uint8Array> {
  const source = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(packed);
      controller.close();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > limit) {
        await reader.cancel();
        throw new ZipError(`"${name}" inflates to more than ${limit} bytes: refused.`);
      }
      chunks.push(value);
    }
  } catch (e) {
    if (e instanceof ZipError) throw e;
    throw new ZipError(`"${name}" cannot be inflated: its data are damaged.`);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** Open an archive: read its central directory (nothing is inflated yet). */
export function openZip(bytes: Uint8Array, limits: ZipLimits = {}): ZipArchive {
  const { maxEntries, maxEntryBytes, maxTotalBytes } = { ...DEFAULTS, ...limits };
  if (bytes.length < 22) throw new ZipError('This is not a ZIP file (too short).');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  // The end record is the last 22 bytes unless a comment follows it (at most 65535 bytes).
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - MAX16); i--) {
    if (view.getUint32(i, true) === SIG_END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('This is not a ZIP file (no end of directory record).');
  if (end >= 20 && view.getUint32(end - 20, true) === SIG_ZIP64_LOCATOR) throw new ZipError('ZIP64 archives are not supported.');
  const count = view.getUint16(end + 10, true);
  const directorySize = view.getUint32(end + 12, true);
  const directoryAt = view.getUint32(end + 16, true);
  if (count === MAX16 || directorySize === MAX32 || directoryAt === MAX32) throw new ZipError('ZIP64 archives are not supported.');
  if (view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0) throw new ZipError('Archives in several parts are not supported.');
  if (count > maxEntries) throw new ZipError(`The archive has ${count} entries; at most ${maxEntries} are read.`);
  if (directoryAt + directorySize > end) throw new ZipError('The directory of the archive is damaged.');

  const entries: ZipEntry[] = [];
  const byName = new Map<string, ZipEntry>();
  const decoder = new TextDecoder('utf-8');
  let at = directoryAt;
  for (let k = 0; k < count; k++) {
    if (at + 46 > end || view.getUint32(at, true) !== SIG_DIRECTORY) throw new ZipError('The directory of the archive is damaged.');
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const crc = view.getUint32(at + 16, true);
    const packedSize = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const offset = view.getUint32(at + 42, true);
    if (at + 46 + nameLength + extraLength + commentLength > end) throw new ZipError('The directory of the archive is damaged.');
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    if (flags & 1 || flags & 0x40) throw new ZipError(`"${name}" is encrypted: not supported.`);
    if (packedSize === MAX32 || size === MAX32 || offset === MAX32) throw new ZipError('ZIP64 archives are not supported.');
    if (method !== 0 && method !== 8) throw new ZipError(`"${name}" uses compression method ${method}: only stored and deflated entries are supported.`);
    if (byName.has(name)) throw new ZipError(`The name "${name}" is used twice in the archive: refused.`);
    if (method === 0 && packedSize !== size) throw new ZipError(`"${name}" is damaged (stored, with two sizes).`);
    const entry: ZipEntry = { name, size, packedSize, method, crc, offset };
    entries.push(entry);
    byName.set(name, entry);
  }

  let budget = maxTotalBytes;
  const read = async (name: string): Promise<Uint8Array> => {
    const entry = byName.get(name);
    if (!entry) throw new ZipError(`The archive has no "${name}".`);
    if (name.endsWith('/')) return new Uint8Array(0);
    if (entry.size > maxEntryBytes) throw new ZipError(`"${name}" is ${entry.size} bytes; at most ${maxEntryBytes} are read.`);
    if (entry.size > budget) throw new ZipError('The archive holds more data than may be read (the limit for the whole file).');
    if (entry.offset + 30 > end || view.getUint32(entry.offset, true) !== SIG_LOCAL) throw new ZipError(`"${name}" is damaged (no local header).`);
    // The name and the extra field of the local header may differ in length from those of the directory.
    const start = entry.offset + 30 + view.getUint16(entry.offset + 26, true) + view.getUint16(entry.offset + 28, true);
    if (start + entry.packedSize > directoryAt) throw new ZipError(`"${name}" is damaged (its data run past the directory).`);
    const packed = bytes.subarray(start, start + entry.packedSize);
    const data = entry.method === 0 ? packed.slice() : await inflate(packed, entry.size, name);
    if (data.length !== entry.size) throw new ZipError(`"${name}" has the wrong size (${data.length} bytes, ${entry.size} declared).`);
    if (crc32(data) !== entry.crc) throw new ZipError(`"${name}" is damaged (its CRC-32 differs).`);
    budget -= data.length;
    return data;
  };
  return {
    entries,
    files: entries.filter((e) => !e.name.endsWith('/')),
    has: (name) => byName.has(name),
    read,
    text: async (name) => decoder.decode(await read(name)).replace(/^﻿/, ''),
  };
}
