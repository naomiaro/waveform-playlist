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
});
