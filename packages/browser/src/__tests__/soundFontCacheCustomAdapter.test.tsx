// @vitest-environment jsdom
//
// #934: with `createAdapter`, an adapter that has `setSoundFontCache` is given
// the provider's `soundFontCache` when it is built, at the first build and at
// every rebuild, once each. Before, it was told only of a cache that changed
// while it was live, so a cache present from mount never reached it and a
// rebuilt adapter had none while the provider still held one.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, waitFor, cleanup } from '@testing-library/react';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import type { EffectsFunction, SoundFontCache } from '@waveform-playlist/playout';
import { renderWithArrangement, recordingAdapter } from './helpers/arrangementProvider';

afterEach(cleanup);

type CacheAdapter = PlayoutAdapter & { setSoundFontCache: ReturnType<typeof vi.fn> };

/** A `createAdapter` whose adapters take a SoundFont cache, and the adapters it made. */
function cacheAdapters() {
  const made: CacheAdapter[] = [];
  const createAdapter = (): PlayoutAdapter => {
    const adapter = Object.assign(recordingAdapter(), { setSoundFontCache: vi.fn() });
    made.push(adapter);
    return adapter;
  };
  /** The caches adapter `index` was given, in order. */
  const given = (index: number) => made[index].setSoundFontCache.mock.calls.map((call) => call[0]);
  return { made, createAdapter, given };
}

const cacheA = { name: 'A' } as unknown as SoundFontCache;
const cacheB = { name: 'B' } as unknown as SoundFontCache;
const effectsOne: EffectsFunction = () => undefined as never;
const effectsTwo: EffectsFunction = () => undefined as never;

describe('soundFontCache with createAdapter', () => {
  it('gives a custom adapter the cache once at the first build', async () => {
    const { made, createAdapter, given } = cacheAdapters();
    renderWithArrangement([], { createAdapter, soundFontCache: cacheA });
    await waitFor(() => expect(made).toHaveLength(1));
    await act(async () => {});
    expect(given(0)).toEqual([cacheA]);
  });

  it('gives a rebuilt adapter the cache the provider holds, once', async () => {
    const { made, createAdapter, given } = cacheAdapters();
    const view = renderWithArrangement([], {
      createAdapter,
      soundFontCache: cacheA,
      effects: effectsOne,
    });
    await waitFor(() => expect(made).toHaveLength(1));
    await act(async () => {});

    // A cache that changes while the adapter is live: told once, no rebuild.
    view.update({ soundFontCache: cacheB });
    await act(async () => {});
    expect(made).toHaveLength(1);
    expect(given(0)).toEqual([cacheA, cacheB]);

    // A new `effects` function builds a new engine and adapter.
    view.update({ effects: effectsTwo });
    await waitFor(() => expect(made).toHaveLength(2));
    await act(async () => {});
    expect(given(1)).toEqual([cacheB]);
    expect(given(0)).toEqual([cacheA, cacheB]);
  });

  it('does not call an adapter when the provider has no cache', async () => {
    const { made, createAdapter, given } = cacheAdapters();
    renderWithArrangement([], { createAdapter });
    await waitFor(() => expect(made).toHaveLength(1));
    await act(async () => {});
    expect(given(0)).toEqual([]);
  });

  it('builds an adapter without setSoundFontCache as before', async () => {
    const onError = vi.fn();
    const view = renderWithArrangement([], { soundFontCache: cacheA, onError });
    await waitFor(() => expect(view.adapters).toHaveLength(1));
    await act(async () => {});
    expect(onError).not.toHaveBeenCalled();
  });

  // Found by the review of #934's fixes: the cache was read before the
  // factory was awaited, and the provider's effect for a changed cache ran
  // while there was no adapter to tell (or the old one), so an adapter whose
  // factory was still pending got the cache the provider no longer held.
  it('gives a rebuilt adapter the cache the provider holds when its factory settles', async () => {
    const { made, given } = cacheAdapters();
    const view = renderWithArrangement([], { soundFontCache: cacheA });
    let open!: () => void;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });
    const createAdapter = () => {
      const adapter = Object.assign(recordingAdapter(), { setSoundFontCache: vi.fn() });
      made.push(adapter);
      return held.then(() => adapter) as unknown as PlayoutAdapter;
    };
    // A new `effects` function rebuilds, on a factory that is held.
    view.update({ createAdapter, effects: effectsOne });
    await waitFor(() => expect(made).toHaveLength(1));
    view.update({ soundFontCache: cacheB });
    await act(async () => {});
    await act(async () => {
      open();
      await held;
    });
    await act(async () => {});
    expect(given(0)).toEqual([cacheB]);
  });

  it('a cache that arrives while the factory is pending reaches the adapter', async () => {
    const { made, given } = cacheAdapters();
    let open!: () => void;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });
    const createAdapter = () => {
      const adapter = Object.assign(recordingAdapter(), { setSoundFontCache: vi.fn() });
      made.push(adapter);
      return held.then(() => adapter) as unknown as PlayoutAdapter;
    };
    const view = renderWithArrangement([], { createAdapter });
    await waitFor(() => expect(made).toHaveLength(1));
    view.update({ soundFontCache: cacheA });
    await act(async () => {});
    await act(async () => {
      open();
      await held;
    });
    await act(async () => {});
    expect(given(0)).toEqual([cacheA]);
  });

  // A `setSoundFontCache` that throws fails the build as any later step
  // does: the error reaches `onError`, and the adapter the factory returned
  // is disposed, not left behind.
  it('a setSoundFontCache that throws fails the build and disposes the adapter', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const made: Array<ReturnType<typeof recordingAdapter>> = [];
    const createAdapter = (): PlayoutAdapter => {
      const adapter = Object.assign(recordingAdapter(), {
        setSoundFontCache: () => {
          throw new Error('no cache for me');
        },
      });
      made.push(adapter);
      return adapter;
    };
    const onError = vi.fn();
    renderWithArrangement([], { createAdapter, soundFontCache: cacheA, onError });
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(String(onError.mock.calls[0][0])).toMatch(/no cache for me/);
    expect(made).toHaveLength(1);
    expect(made[0].disposed).toBe(true);
  });
});
