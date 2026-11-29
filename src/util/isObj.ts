/** A plain object read from outside (a file, a reply, the clipboard): nothing is known of its fields. */
export type Obj = Record<string, unknown>;

/** Whether a value is a plain object: not null and not an array. */
export const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
