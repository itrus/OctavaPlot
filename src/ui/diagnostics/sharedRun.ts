import { postStatsRun, type RunAnswer } from './statsServer';

/** A request that is on its way to R, and how many views are waiting for its answer. */
interface Flight {
  answer: Promise<RunAnswer>;
  controller: AbortController;
  users: number;
}

const flights = new Map<string, Flight>();

/**
 * Sends the request (given as its text) to R, or joins the one already on its way: a graph, its export page and a layout probe that all
 * ask for the same result send one request, and each gets its answer. The request is stopped only when the last of them leaves before the
 * answer. `leave` is for the cleanup of the view that asked; after the answer it does nothing.
 */
export function sharedRun(key: string, post: typeof postStatsRun = postStatsRun): { answer: Promise<RunAnswer>; leave: () => void } {
  let flight = flights.get(key);
  if (!flight) {
    const controller = new AbortController();
    const made: Flight = { answer: Promise.resolve({ ok: false, message: '' } as RunAnswer), controller, users: 0 };
    made.answer = post(JSON.parse(key) as unknown, controller.signal).finally(() => {
      if (flights.get(key) === made) flights.delete(key);
    });
    flights.set(key, made);
    flight = made;
  }
  const joined = flight;
  joined.users += 1;
  let left = false;
  return {
    answer: joined.answer,
    leave: () => {
      if (left) return;
      left = true;
      joined.users -= 1;
      if (joined.users === 0 && flights.get(key) === joined) {
        flights.delete(key);
        joined.controller.abort();
      }
    },
  };
}
