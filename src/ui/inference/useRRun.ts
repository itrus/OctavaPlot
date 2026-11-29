import { useEffect, useRef, useState } from 'react';
import { postStatsRun } from '../diagnostics/statsServer';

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
  const key = request === null ? null : JSON.stringify(request);
  // The stored result is taken in once: what the view then asks again for (Recalculate) is not put back.
  const taken = useRef<unknown>(undefined);
  if (stored && taken.current !== stored) {
    taken.current = stored;
    if (!replies.has(stored.key)) remember(stored.key, stored.reply);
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
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void postStatsRun(JSON.parse(key) as unknown, controller.signal).then((answer) => {
        if (controller.signal.aborted) return;
        if (answer.ok) {
          remember(key, answer.reply);
          setHeld({ key, run: { status: 'done', reply: answer.reply } });
        } else setHeld({ key, run: { status: 'error', message: answer.message } });
      });
    }, DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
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
