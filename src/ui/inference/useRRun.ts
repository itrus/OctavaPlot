import { useEffect, useRef, useState } from 'react';
import { postStatsRun } from '../diagnostics/statsServer';

/**
 * The replies of R in this session, by the text of the request: asking again for the same request (the view opened
 * again, Undo) shows the reply at once. Not saved: a project opened later asks R again.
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
export function useRRun(request: unknown): RRunState & { retry: () => void } {
  const key = request === null ? null : JSON.stringify(request);
  const [state, setState] = useState<RRunState>(() => (key !== null && replies.has(key) ? { status: 'done', reply: replies.get(key) } : { status: 'idle' }));
  const [round, setRound] = useState(0);
  const last = useRef<unknown>(undefined);
  if (state.status === 'done') last.current = state.reply;

  useEffect(() => {
    if (key === null) {
      setState({ status: 'idle' });
      return;
    }
    if (replies.has(key)) {
      setState({ status: 'done', reply: replies.get(key) });
      return;
    }
    setState({ status: 'running', previous: last.current });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void postStatsRun(JSON.parse(key) as unknown, controller.signal).then((answer) => {
        if (controller.signal.aborted) return;
        if (answer.ok) {
          remember(key, answer.reply);
          setState({ status: 'done', reply: answer.reply });
        } else setState({ status: 'error', message: answer.message });
      });
    }, DELAY_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, round]);

  return { ...state, retry: () => setRound((r) => r + 1) };
}
