/**
 * One cache for calculation results, keyed by what a result is computed from and by nothing else (roadmap rule 4): the data,
 * the exclusions already applied to it, the method and its parameters, the level, the seed and the version of the algorithm.
 * A colour, a title or an axis edit is not part of the identity, so it never finds a reason to calculate again; a change to
 * any part of the identity, an algorithm version included, never finds a stale result.
 */
export interface CalcIdentity {
  /** What is calculated: 'summary', 'fit' and so on. */
  kind: string;
  /** The version of the algorithm; raise it when the numbers a method gives change. */
  algorithm: number;
  /** The numbers the result is computed from, as they are after exclusions (a missing value is written as such). */
  data: ReadonlyArray<number | null>;
  /** The method, e.g. a fit model or a centre and spread. */
  method: string;
  /** Anything else the result depends on. Only what changes the result belongs here. */
  params?: ReadonlyArray<string | number | boolean | null>;
  level?: number | null;
  seed?: number | null;
}

/** How many results were calculated and how many were found, for the tests. */
export const calcStats = { computed: 0, hits: 0 };

/**
 * What the cache may hold, as the total length of the input data of its entries (a result costs about what its input does).
 * Beyond it the least recently used results go; one input larger than the whole budget is calculated and not kept.
 */
const BUDGET = 4_000_000;
/** A cap on the number of entries too, since many tiny inputs cost little each but their results are not free. */
const MAX_ENTRIES = 20000;
/** The limits in force: the two above, unless a test has set smaller ones (setCalcCacheLimits) to reach them with small inputs. */
let budget = BUDGET;
let maxEntries = MAX_ENTRIES;

interface Entry {
  value: unknown;
  cost: number;
  /** The kind of the identity: a fit is the dearest result and is handed to the screen through this cache, so it goes last. */
  kind: string;
}
const cache = new Map<string, Entry>();
let used = 0;

/** The content signature of each input array object, worked out once per object: a lookup never walks the data again. */
const signatures = new WeakMap<object, string>();
const view = new DataView(new ArrayBuffer(8));

/**
 * Two independent 32-bit hashes of every value (its exact bits; a missing value has a bit pattern of its own) and the length.
 * The array must not be changed after it is first asked about; the callers build a fresh array for each series.
 */
function signatureOf(data: ReadonlyArray<number | null>): string {
  const known = signatures.get(data);
  if (known !== undefined) return known;
  let h1 = 0x811c9dc5;
  let h2 = 0x9747b28c;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v === null) {
      view.setUint32(0, 0x7ff80001);
      view.setUint32(4, 0xdeadbeef);
    } else view.setFloat64(0, v);
    for (let k = 0; k < 8; k += 4) {
      const w = view.getUint32(k);
      h1 = Math.imul(h1 ^ w, 0x01000193);
      h1 ^= h1 >>> 15;
      h2 = Math.imul(h2 + w, 0x85ebca6b) ^ (h2 >>> 13);
    }
  }
  const sig = `${data.length}.${(h1 >>> 0).toString(36)}.${(h2 >>> 0).toString(36)}`;
  signatures.set(data, sig);
  return sig;
}

/** The key of an identity: everything but the data in full, the data by its signature (computed once for each array object). */
export function calcKey(id: CalcIdentity): string {
  return JSON.stringify([id.kind, id.algorithm, id.method, id.params ?? [], id.level ?? null, id.seed ?? null]) + '|' + signatureOf(id.data);
}

/** The result kept for an identity, or undefined; it counts as used. Nothing is calculated. */
function peekCalc<T>(id: CalcIdentity): T | undefined {
  const key = calcKey(id);
  const found = cache.get(key);
  if (!found) return undefined;
  cache.delete(key);
  cache.set(key, found);
  return found.value as T;
}

/** Keep a result that was calculated elsewhere (a worker) under its identity; the oldest results go beyond the budget. */
function storeCalc(id: CalcIdentity, value: unknown): void {
  const key = calcKey(id);
  const cost = id.data.length + 1;
  const old = cache.get(key);
  if (old) {
    cache.delete(key);
    used -= old.cost;
  }
  if (cost > budget) return;
  cache.set(key, { value, cost, kind: id.kind });
  used += cost;
  // The oldest results go first, but a fit only when nothing else is left to drop: a worker's fit reaches the screen through this cache,
  // and thousands of summaries stored after it must not push it out before the redraw asks for it.
  for (const keepFits of [true, false]) {
    for (const [oldest, e] of cache) {
      if (used <= budget && cache.size <= maxEntries) break;
      if (keepFits && e.kind === 'fit' && oldest !== key) continue;
      cache.delete(oldest);
      used -= e.cost;
    }
  }
}

/** The result for an identity: the one kept, or the one `compute` gives (and is then kept). Results are shared: do not change them. */
export function cachedCalc<T>(id: CalcIdentity, compute: () => T): T {
  const found = peekCalc<T>(id);
  if (found !== undefined) {
    calcStats.hits++;
    return found;
  }
  calcStats.computed++;
  // Nothing is stored until a result exists, so a throw leaves no entry; a failure value is kept only under its full key.
  const made = compute();
  storeCalc(id, made);
  return made;
}

/** Forget everything and put back the limits; for the tests. */
export function clearCalcCache(): void {
  cache.clear();
  used = 0;
  budget = BUDGET;
  maxEntries = MAX_ENTRIES;
}

/**
 * Smaller limits, for the tests: the rules of the budget and of the cap on entries are the same at any size, and a test that reaches the
 * real ones needs millions of values. clearCalcCache (run before and after each test) puts the real limits back.
 */
export function setCalcCacheLimits(limits: { budget?: number; maxEntries?: number }): void {
  budget = limits.budget ?? BUDGET;
  maxEntries = limits.maxEntries ?? MAX_ENTRIES;
}

/**
 * Results that depend only on an array of observations and a few settings, kept for as long as the array lives. Commands
 * replace the arrays of the table and never change them, so a style-only edit finds the result it needs.
 */
const memoCaches = new WeakMap<ReadonlyArray<unknown>, Map<string, unknown>>();
const MEMO_LIMIT = 32;

export function memoFor<T>(source: ReadonlyArray<unknown>, key: string, compute: () => T): T {
  let byKey = memoCaches.get(source);
  if (!byKey) {
    byKey = new Map();
    memoCaches.set(source, byKey);
  }
  if (byKey.has(key)) return byKey.get(key) as T;
  const value = compute();
  if (byKey.size >= MEMO_LIMIT) byKey.clear();
  byKey.set(key, value);
  return value;
}
