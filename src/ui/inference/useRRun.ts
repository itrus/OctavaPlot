import { useEffect, useRef, useState } from 'react';
import { sharedRun } from '../diagnostics/sharedRun';

/**
 * The replies of R in this session, by the text of the request: asking again for the same request (the view opened
 * again, Undo) shows the reply at once. The result of an analysis kept in the project file is put here when its view opens, so a
 * project opened later shows it without asking R again.
 */
const replies = new Map<string, unknown>();
const MAX_REPLIES = 40;
const remember = (key: string, reply: unknown) => {
  replies.delete(key);
  replies.set(key, reply);
  if (replies.size > MAX_REPLIES) replies.delete(replies.keys().next().value as string);
};

/**
 * The text of a request, made once for each request object: a hook pair (useStoredRun, which files the reply, and useRRun, which asks for it)
 * would otherwise write the same large request out twice at every render.
 */
const keys = new WeakMap<object, string>();
export function requestKey(request: unknown): string | null {
  if (request === null || request === undefined) return null;
  if (typeof request !== 'object') return JSON.stringify(request);
  let key = keys.get(request);
  if (key === undefined) {
    key = JSON.stringify(request);
    keys.set(request, key);
  }
  return key;
}

/** A short pause before sending, so that several quick changes send one request. */
const DELAY_MS = 250;

export type RRunState =
  | { status: 'idle' }
  | { status: 'running'; previous: unknown }
  | { status: 'done'; reply: unknown }
  | { status: 'error'; message: string };

/**
 * Runs a request in R whenever it changes (null: nothing to run), and gives its state: running (with the reply of the
 * request before, to keep on screen meanwhile), done, or failed with the reason. `retry` asks again after a failure.
 */
export function useRRun(request: unknown, stored?: { key: string; reply: unknown }): RRunState & { retry: () => void; recalculate: () => void; shown: unknown } {
  const key = requestKey(request);
  // The stored result is taken in once: what the view then asks again for (Recalculate) is not put back.
  const taken = useRef<unknown>(undefined);
  if (stored && taken.current !== stored) {
    taken.current = stored;
    // The file's own reply wins over one this session has for the same request (another file opened before, with another version of R): what the file records is what it shows.
    remember(stored.key, stored.reply);
  }
  // The state belongs to the request it was made for: when the request changes, the first render already shows the right
  // thing (idle, the reply remembered, or running), not the reply of the request before.
  const [held, setHeld] = useState<{ key: string | null; run: RRunState }>({ key: null, run: { status: 'idle' } });
  const [round, setRound] = useState(0);
  const last = useRef<unknown>(undefined);
  const state: RRunState =
    key === null ? { status: 'idle' } : held.key === key ? held.run : replies.has(key) ? { status: 'done', reply: replies.get(key) } : { status: 'running', previous: last.current };
  if (state.status === 'done') last.current = state.reply;
  if (key === null) last.current = undefined;

  useEffect(() => {
    if (key === null || replies.has(key)) return;
    setHeld({ key, run: { status: 'running', previous: last.current } });
    let cancelled = false;
    let leave: (() => void) | undefined;
    const timer = setTimeout(() => {
      // The same request may already be on its way for another view (a graph and its export page, a layout probe): it is joined, not sent again.
      const joined = sharedRun(key);
      leave = joined.leave;
      void joined.answer.then((answer) => {
        if (cancelled) return;
        if (answer.ok) {
          remember(key, answer.reply);
          setHeld({ key, run: { status: 'done', reply: answer.reply } });
        } else setHeld({ key, run: { status: 'error', message: answer.message } });
      });
    }, DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      leave?.();
    };
  }, [key, round]);

  // What the results show: the reply, or while running the reply before (nothing when there is none).
  const shown = state.status === 'done' ? state.reply : state.status === 'running' ? state.previous : undefined;
  // Forgets the reply for this request and asks R again (a result kept in the file is replaced by the new one).
  const recalculate = () => {
    if (key === null) return;
    replies.delete(key);
    setHeld({ key, run: { status: 'running', previous: last.current } });
    setRound((r) => r + 1);
  };
  return { ...state, shown, retry: () => setRound((r) => r + 1), recalculate };
}
