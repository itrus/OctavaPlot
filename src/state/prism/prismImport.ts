import { parsePrism } from './prismFile';
import { parsePzf } from './pzf';
import { parsePzfx } from './pzfx';
import { toItems, type PrismImport } from './toTables';
import type { PrismParse } from './types';

/** The files the import reads: Prism 10 (.prism), Prism 6 and later (.pzfx) and the older binary format (.pzf). */
const PRISM_EXTENSIONS = ['.prism', '.pzfx', '.pzf'] as const;
/** For the file picker. */
export const PRISM_ACCEPT = PRISM_EXTENSIONS.join(',');

/** Largest Prism file that is read; a larger one is refused before its contents are loaded. */
const MAX_PRISM_BYTES = 64 * 1024 * 1024;

/** What is read from a file: its name, its size and its bytes. */
export interface PrismSource {
  name: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
};

const startsWith = (bytes: Uint8Array, text: string): boolean => text.split('').every((c, i) => bytes[i] === c.charCodeAt(0));

/**
 * Reads a Prism file and says what tables it holds, as OctavaPlot would make them. Nothing is added to the project here. Anything that makes
 * the file unreadable is an Error whose message says what; the caller keeps the project it has.
 */
export async function readPrismFile(file: PrismSource): Promise<PrismImport> {
  const ext = extensionOf(file.name);
  if (!(PRISM_EXTENSIONS as readonly string[]).includes(ext)) throw new Error(`${file.name} is not a Prism file: Prism files end in ${PRISM_EXTENSIONS.join(', ')}.`);
  if (file.size > MAX_PRISM_BYTES) throw new Error(`${file.name} is too large to read (${Math.round(file.size / 1048576)} MB; the limit is ${MAX_PRISM_BYTES / 1048576} MB).`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  let parse: PrismParse;
  // The name says what the file is meant to be; the first bytes say what it is (a file named .pzfx can be the older binary format).
  if (ext === '.prism') {
    parse = await parsePrism(bytes, file.name);
  } else if (ext === '.pzf' || startsWith(bytes, 'PCFF')) {
    const r = parsePzf(bytes);
    parse = { format: 'pzf', source: file.name, tables: r.tables, issues: r.issues, notImported: { graphs: 0, layouts: 0, analyses: 0, infoSheets: r.infoSheets } };
  } else {
    let text: string;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw new Error(`${file.name} is not a Prism .pzfx file: it is not UTF-8 text.`);
    }
    const r = parsePzfx(text);
    parse = { format: 'pzfx', source: file.name, tables: r.tables, issues: r.issues, notImported: { graphs: 0, layouts: 0, analyses: 0, infoSheets: r.infoSheets } };
  }
  const refused = parse.issues.find((i) => i.severity === 'error');
  if (parse.tables.length === 0) throw new Error(refused ? refused.message : `${file.name} holds no tables that could be read.`);
  return toItems(parse);
}
