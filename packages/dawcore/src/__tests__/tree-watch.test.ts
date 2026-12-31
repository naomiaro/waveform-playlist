import { describe, it, expect, vi, afterEach } from 'vitest';
import { watchTree } from '../utils/tree-watch';

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('watchTree', () => {
  it('one observer serves every listener of a tree, until the last one ends', async () => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnect = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const [first, second] = [vi.fn(), vi.fn()];
    const endFirst = watchTree(document, first);
    const endSecond = watchTree(document, second);
    expect(observe).toHaveBeenCalledTimes(1);

    document.body.append(document.createElement('p'));
    await flush();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);

    endFirst();
    endFirst();
    expect(disconnect).not.toHaveBeenCalled();
    document.body.firstElementChild!.id = 'named';
    await flush();
    expect(first).toHaveBeenCalledTimes(1);
    expect(second.mock.lastCall![0][0]).toMatchObject({ type: 'attributes', attributeName: 'id' });

    endSecond();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  it('a tree watched again after its last listener ended is heard again', async () => {
    watchTree(document, vi.fn())();
    const listener = vi.fn();
    const end = watchTree(document, listener);
    document.body.append(document.createElement('p'));
    await flush();
    expect(listener).toHaveBeenCalledTimes(1);
    end();
  });
});
