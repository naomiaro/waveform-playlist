import { describe, it, expect, vi, afterEach } from 'vitest';
import '../index';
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
    // Checked here: happy-dom's records have the old value without it.
    expect(observe.mock.calls[0][1]).toMatchObject({ attributeOldValue: true });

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

  it.each([
    '<daw-transport for="x"></daw-transport>',
    '<daw-mute-button for="x"></daw-mute-button>',
    '<daw-clip-controls for="x"></daw-clip-controls>',
  ])('%s watches the page while it is in it', (markup) => {
    const observe = vi.spyOn(MutationObserver.prototype, 'observe');
    const watchesOfPage = () => observe.mock.calls.filter(([root]) => root === document).length;
    document.body.insertAdjacentHTML('beforeend', markup);
    expect(watchesOfPage()).toBe(1);
    document.body.firstElementChild!.remove();
    // Nobody watches any more: the next listener starts a watch of its own.
    watchTree(document, vi.fn())();
    expect(watchesOfPage()).toBe(2);
  });
});
