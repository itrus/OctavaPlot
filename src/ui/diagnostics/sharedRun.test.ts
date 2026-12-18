import { describe, expect, it } from 'vitest';
import type { RunAnswer } from './statsServer';
import { sharedRun } from './sharedRun';

/** A post that waits for the test to answer, and notes how many requests were sent and whether each was stopped. */
function gate() {
  const sent: Array<{ request: unknown; signal: AbortSignal | undefined; answer: (a: RunAnswer) => void }> = [];
  const post = (request: unknown, signal?: AbortSignal) =>
    new Promise<RunAnswer>((resolve) => {
      sent.push({ request, signal, answer: resolve });
      signal?.addEventListener('abort', () => resolve({ ok: false, message: 'The run was stopped.' }));
    });
  return { sent, post };
}

describe('sharedRun', () => {
  it('sends one request for the same text asked by several views, and gives each the answer', async () => {
    const { sent, post } = gate();
    const a = sharedRun('{"x":1}', post);
    const b = sharedRun('{"x":1}', post);
    const c = sharedRun('{"x":2}', post);
    expect(sent).toHaveLength(2);
    expect(sent[0].request).toEqual({ x: 1 });
    sent[0].answer({ ok: true, reply: 'r1' });
    sent[1].answer({ ok: true, reply: 'r2' });
    expect(await a.answer).toEqual({ ok: true, reply: 'r1' });
    expect(await b.answer).toEqual({ ok: true, reply: 'r1' });
    expect(await c.answer).toEqual({ ok: true, reply: 'r2' });
  });

  it('stops the request only when the last view that waits for it has left', async () => {
    const { sent, post } = gate();
    const a = sharedRun('{"y":1}', post);
    const b = sharedRun('{"y":1}', post);
    a.leave();
    a.leave(); // leaving twice is leaving once
    expect(sent[0].signal?.aborted).toBe(false);
    b.leave();
    expect(sent[0].signal?.aborted).toBe(true);
    // A view that asks after that sends a new request.
    sharedRun('{"y":1}', post);
    expect(sent).toHaveLength(2);
  });

  it('asks again after an answer, and a view that leaves after the answer stops nothing', async () => {
    const { sent, post } = gate();
    const a = sharedRun('{"z":1}', post);
    sent[0].answer({ ok: false, message: 'down' });
    expect(await a.answer).toEqual({ ok: false, message: 'down' });
    const b = sharedRun('{"z":1}', post);
    expect(sent).toHaveLength(2);
    a.leave();
    expect(sent[1].signal?.aborted).toBe(false);
    b.leave();
  });
});
