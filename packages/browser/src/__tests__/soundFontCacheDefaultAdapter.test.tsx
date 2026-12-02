// @vitest-environment jsdom
//
// #934: the default (Tone.js) adapter is created with the provider's
// `soundFontCache` after the engine package has been imported. The cache the
// provider holds THEN is the one it gets, also when it changed while the
// import was pending: the provider's effect for a changed cache had no
// adapter to tell at that time.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, waitFor, cleanup } from '@testing-library/react';
import type { SoundFontCache } from '@waveform-playlist/playout';

const h = vi.hoisted(() => {
  let open!: () => void;
  const imported = new Promise<void>((resolve) => {
    open = resolve;
  });
  return {
    imported,
    open: () => open(),
    createdWith: [] as unknown[],
    given: [] as unknown[],
    make: null as null | (() => object),
  };
});

// The import of the engine package is held until the test opens it.
vi.mock('@waveform-playlist/playout', async () => {
  await h.imported;
  return {
    configureGlobalContext: () => 48000,
    createToneAdapter: (options: { soundFontCache?: unknown }) => {
      h.createdWith.push(options.soundFontCache);
      return Object.assign(h.make!(), {
        setSoundFontCache: (cache: unknown) => h.given.push(cache),
      });
    },
  };
});

import { renderWithArrangement, recordingAdapter } from './helpers/arrangementProvider';

afterEach(cleanup);

const cacheA = { name: 'A' } as unknown as SoundFontCache;
const cacheB = { name: 'B' } as unknown as SoundFontCache;

describe('soundFontCache with the default adapter', () => {
  it('a cache that changes while the engine package is imported is the one the adapter has', async () => {
    h.make = () => recordingAdapter();
    const view = renderWithArrangement([], { createAdapter: undefined, soundFontCache: cacheA });
    await act(async () => {});
    view.update({ soundFontCache: cacheB });
    await act(async () => {});
    await act(async () => {
      h.open();
      await h.imported;
    });
    await waitFor(() => expect(h.createdWith).toHaveLength(1));
    await act(async () => {});
    // One write in all: created with the cache the provider holds, told
    // nothing more.
    expect([...h.createdWith, ...h.given]).toEqual([cacheB]);
  });
});
