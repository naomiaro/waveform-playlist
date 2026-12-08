import { describe, expect, it, vi } from 'vitest';
import { createFetchQueue } from '../fetchQueue';

/** A task that runs until its `end()` is called. */
function makeTasks() {
  const started: number[] = [];
  const enders = new Map<number, () => void>();
  const task = (id: number) => () =>
    new Promise<number>((resolve) => {
      started.push(id);
      enders.set(id, () => resolve(id));
    });
  return { started, end: (id: number) => enders.get(id)!(), task };
}

describe('createFetchQueue', () => {
  it('runs at most the limit at once and starts the waiting calls in order', async () => {
    const queue = createFetchQueue(2);
    const { started, end, task } = makeTasks();
    const runs = [1, 2, 3, 4].map((id) => queue.run(task(id)));

    expect(started).toEqual([1, 2]);
    end(2);
    await expect(runs[1]).resolves.toBe(2);
    expect(started).toEqual([1, 2, 3]);
    end(1);
    await expect(runs[0]).resolves.toBe(1);
    expect(started).toEqual([1, 2, 3, 4]);
    end(3);
    end(4);
    await expect(Promise.all(runs)).resolves.toEqual([1, 2, 3, 4]);
  });

  it('frees the place of a call that rejects, also one that throws before its promise', async () => {
    const queue = createFetchQueue(1);
    const failure = new Error('failed');
    await expect(queue.run(() => Promise.reject(failure))).rejects.toBe(failure);
    await expect(
      queue.run(() => {
        throw failure;
      })
    ).rejects.toBe(failure);
    await expect(queue.run(async () => 'next')).resolves.toBe('next');
  });

  it('rejects a waiting call at once when its signal aborts, without calling it or taking a place', async () => {
    const queue = createFetchQueue(1);
    const { started, end, task } = makeTasks();
    const first = queue.run(task(1));
    const controller = new AbortController();
    const reason = new DOMException('aborted', 'AbortError');
    const secondFn = vi.fn(async () => 2);
    const second = queue.run(secondFn, controller.signal);
    const third = queue.run(task(3));

    controller.abort(reason);
    await expect(second).rejects.toBe(reason);
    end(1);
    await first;
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(started).toEqual([1, 3]);
    expect(secondFn).not.toHaveBeenCalled();
    end(3);
    await expect(third).resolves.toBe(3);
  });

  it('removes its abort listener when a waiting call starts (a long-lived signal collects none)', async () => {
    const queue = createFetchQueue(1);
    const { end, task } = makeTasks();
    const signal = new AbortController().signal;
    const add = vi.spyOn(signal, 'addEventListener');
    const remove = vi.spyOn(signal, 'removeEventListener');
    const runs = [1, 2, 3].map((id) => queue.run(task(id), signal));
    expect(add).toHaveBeenCalledTimes(2); // the two waiting calls
    for (const id of [1, 2, 3]) {
      end(id);
      await runs[id - 1];
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    expect(remove).toHaveBeenCalledTimes(2);
    expect(remove.mock.calls.map(([, l]) => l)).toEqual(add.mock.calls.map(([, l]) => l));
  });

  it('rejects at once for a signal already aborted', async () => {
    const queue = createFetchQueue(1);
    const fn = vi.fn(async () => 1);
    const reason = new Error('gone');
    await expect(queue.run(fn, AbortSignal.abort(reason))).rejects.toBe(reason);
    expect(fn).not.toHaveBeenCalled();
  });

  it.each([0, 1.5, Number.NaN])('refuses a limit of %s', (limit: number) => {
    expect(() => createFetchQueue(limit)).toThrow(RangeError);
  });
});
