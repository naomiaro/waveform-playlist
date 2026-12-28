// @vitest-environment jsdom
//
// #892: the Tone.js engine is the app's choice, made with `useToneAdapter`
// from `@waveform-playlist/browser/tone-adapter`. Its `createAdapter` imports
// `@waveform-playlist/playout` only when the provider builds an engine; the
// options that were the provider's props (`effects`, `trackEffects`,
// `soundFontCache`, the Tone side of `sampleRate`) are its own.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { flushSync } from 'react-dom';
import { act, cleanup, render, renderHook, waitFor } from '@testing-library/react';
import type {
  EffectsFunction,
  SoundFontCache,
  TrackEffectsFunction,
} from '@waveform-playlist/playout';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import { createTrack, type ClipTrack } from '@waveform-playlist/core';

const h = vi.hoisted(() => {
  let open: () => void = () => {};
  return {
    /** Holds the import of the engine package while set. */
    gate: null as null | Promise<void>,
    hold() {
      this.gate = new Promise<void>((resolve) => {
        open = resolve;
      });
    },
    open: () => open(),
    imports: 0,
    created: [] as Array<{
      effects?: unknown;
      trackEffects?: (id: string) => unknown;
      soundFontCache?: unknown;
      outputLatency?: number;
      roundTripLatency?: number;
    }>,
    made: [] as Array<{ told: unknown[]; disposed: boolean; latencies: unknown[] }>,
    configured: [] as unknown[],
    /** Runs inside `createToneAdapter`, after it has read its options. */
    whileCreating: null as null | (() => void),
    tellThrows: false,
    configureThrows: false,
    make: null as null | (() => object),
  };
});

vi.mock('@waveform-playlist/playout', async () => {
  h.imports++;
  if (h.gate) await h.gate;
  return {
    configureGlobalContext: (options: unknown) => {
      if (h.configureThrows) throw new Error('configure failed');
      h.configured.push(options);
      return 48000;
    },
    createToneAdapter: (options: (typeof h.created)[number]) => {
      h.created.push(options);
      h.whileCreating?.();
      const record = { told: [] as unknown[], disposed: false, latencies: [] as unknown[] };
      h.made.push(record);
      const adapter = h.make ? h.make() : {};
      for (const name of ['outputLatency', 'roundTripLatency']) {
        Object.defineProperty(adapter, name, {
          set(value: unknown) {
            record.latencies.push([name, value]);
          },
        });
      }
      return Object.assign(adapter, {
        setSoundFontCache: (cache: unknown) => {
          if (h.tellThrows) throw new Error('tell failed');
          record.told.push(cache);
        },
        dispose: () => {
          record.disposed = true;
        },
      });
    },
  };
});

import { useToneAdapter, type UseToneAdapterOptions } from '../playout/useToneAdapter';
import { recordingAdapter, TestProvider } from './helpers/arrangementProvider';

afterEach(() => {
  cleanup();
  h.gate = null;
  h.created.length = 0;
  h.made.length = 0;
  h.configured.length = 0;
  h.whileCreating = null;
  h.tellThrows = false;
  h.configureThrows = false;
  h.make = null;
});

const cacheA = { name: 'A' } as unknown as SoundFontCache;
const cacheB = { name: 'B' } as unknown as SoundFontCache;
const effectsA: EffectsFunction = () => undefined;
const effectsB: EffectsFunction = () => undefined;

function hook(initial: UseToneAdapterOptions = {}) {
  return renderHook((options: UseToneAdapterOptions) => useToneAdapter(options), {
    initialProps: initial,
  });
}

describe('useToneAdapter', () => {
  it('imports nothing until its function is called', async () => {
    const before = h.imports;
    hook({ effects: effectsA, soundFontCache: cacheA });
    await act(async () => {});
    expect(h.imports).toBe(before);
    expect(h.created).toHaveLength(0);
  });

  it('makes the Tone.js adapter with its options when called', async () => {
    const lookup = vi.fn(() => undefined);
    const { result } = hook({ effects: effectsA, trackEffects: lookup, soundFontCache: cacheA });
    const adapter = await act(() => result.current());
    expect(h.created).toHaveLength(1);
    expect(h.created[0].effects).toBe(effectsA);
    expect(h.created[0].soundFontCache).toBe(cacheA);
    h.created[0].trackEffects?.('t1');
    expect(lookup).toHaveBeenCalledWith('t1');
    expect(adapter).toBeDefined();
  });

  it('configures the global context only when a sampleRate is given', async () => {
    const view = hook({ sampleRate: 44100 });
    await act(() => view.result.current());
    expect(h.configured).toEqual([{ sampleRate: 44100 }]);
    view.rerender({});
    await act(() => view.result.current());
    expect(h.configured).toEqual([{ sampleRate: 44100 }]);
  });

  it('makes the adapter with the ppqn of the latest render', async () => {
    const view = hook({ ppqn: 480 });
    const first = view.result.current;
    await act(() => first());
    expect(h.created[0]).toMatchObject({ ppqn: 480 });
    view.rerender({ ppqn: 960 });
    // Read when an adapter is made: a new one makes no new engine.
    expect(view.result.current).toBe(first);
    expect(h.made).toHaveLength(1);
    await act(() => first());
    expect(h.created[1]).toMatchObject({ ppqn: 960 });
  });

  it('a failed configureGlobalContext warns and the adapter is still made', async () => {
    h.configureThrows = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = hook({ sampleRate: 44100 });
    await act(() => view.result.current());
    expect(h.made).toHaveLength(1);
    expect(warn.mock.calls.some((args) => String(args[0]).includes('configure failed'))).toBe(true);
    warn.mockRestore();
  });

  it('is a new function only when `effects` changes', () => {
    const lookupA = () => undefined;
    const view = hook({ effects: effectsA, trackEffects: lookupA, soundFontCache: cacheA });
    const first = view.result.current;
    view.rerender({
      effects: effectsA,
      trackEffects: () => undefined,
      soundFontCache: cacheB,
      sampleRate: 22050,
    });
    expect(view.result.current).toBe(first);
    view.rerender({ effects: effectsB });
    expect(view.result.current).not.toBe(first);
  });

  it('the adapter asks the latest trackEffects function', async () => {
    const fnA = (() => undefined) as unknown as TrackEffectsFunction;
    const fnB = (() => undefined) as unknown as TrackEffectsFunction;
    const view = hook({ trackEffects: () => fnA });
    await act(() => view.result.current());
    expect(h.created[0].trackEffects?.('t')).toBe(fnA);
    view.rerender({ trackEffects: () => fnB });
    expect(h.created[0].trackEffects?.('t')).toBe(fnB);
  });

  it('tells the adapter it made last of a new cache, once per change', async () => {
    const view = hook({ soundFontCache: cacheA });
    await act(() => view.result.current());
    view.rerender({ soundFontCache: cacheA });
    expect(h.made[0].told).toEqual([]);
    view.rerender({ soundFontCache: cacheB });
    expect(h.made[0].told).toEqual([cacheB]);
    view.rerender({ soundFontCache: undefined });
    expect(h.made[0].told).toEqual([cacheB, undefined]);
  });

  it('makes the adapter with the latest latencies, and sets each that changes on it', async () => {
    const view = hook({ outputLatency: 0.1 });
    view.rerender({ outputLatency: 0.2, roundTripLatency: 0.25 });
    const createAdapter = view.result.current;
    await act(() => createAdapter());
    expect(h.created[0]).toMatchObject({ outputLatency: 0.2, roundTripLatency: 0.25 });
    view.rerender({ outputLatency: 0.2, roundTripLatency: 0.25 });
    expect(h.made[0].latencies).toEqual([]);
    view.rerender({ outputLatency: 0.03, roundTripLatency: 0.25 });
    view.rerender({ outputLatency: 0.03 });
    expect(h.made[0].latencies).toEqual([
      ['outputLatency', 0.03],
      ['roundTripLatency', undefined],
    ]);
    // No new engine for it.
    expect(view.result.current).toBe(createAdapter);
  });

  it('latencies that change while the engine package is imported are what it is made with', async () => {
    h.hold();
    const view = hook({ outputLatency: 0.1 });
    let pending!: Promise<PlayoutAdapter>;
    act(() => {
      pending = Promise.resolve(view.result.current());
    });
    view.rerender({ outputLatency: 0.2, roundTripLatency: 0.3 });
    h.open();
    await act(() => pending);
    expect(h.created[0]).toMatchObject({ outputLatency: 0.2, roundTripLatency: 0.3 });
  });

  it('an <Activity> shown again does not tell the adapter the cache it has', async () => {
    let createAdapter!: () => PlayoutAdapter | Promise<PlayoutAdapter>;
    function Probe() {
      createAdapter = useToneAdapter({ soundFontCache: cacheA });
      return null;
    }
    const ui = (mode: 'visible' | 'hidden') => (
      <React.Activity mode={mode}>
        <Probe />
      </React.Activity>
    );
    const view = render(ui('visible'));
    await act(() => createAdapter());
    view.rerender(ui('hidden'));
    view.rerender(ui('visible'));
    expect(h.made[0].told).toEqual([]);
  });

  it('a cache that changes while the engine package is imported is the one the adapter is made with', async () => {
    h.hold();
    const view = hook({ soundFontCache: cacheA });
    let pending!: Promise<PlayoutAdapter>;
    act(() => {
      pending = Promise.resolve(view.result.current());
    });
    view.rerender({ soundFontCache: cacheB });
    await act(async () => {
      h.open();
      await pending;
    });
    expect(h.created.map((c) => c.soundFontCache)).toEqual([cacheB]);
    expect(h.made[0].told).toEqual([]);
  });

  it('a cache that changes while the adapter is being made is told to it afterwards', async () => {
    const view = hook({ soundFontCache: cacheA });
    h.whileCreating = () => flushSync(() => view.rerender({ soundFontCache: cacheB }));
    await act(() => view.result.current());
    expect(h.created.map((c) => c.soundFontCache)).toEqual([cacheA]);
    expect(h.made[0].told).toEqual([cacheB]);
  });

  it('after a late cache is told, a change back to the first cache is told too', async () => {
    const view = hook({ soundFontCache: cacheA });
    h.whileCreating = () => flushSync(() => view.rerender({ soundFontCache: cacheB }));
    await act(() => view.result.current());
    expect(h.made[0].told).toEqual([cacheB]);
    view.rerender({ soundFontCache: cacheA });
    expect(h.made[0].told).toEqual([cacheB, cacheA]);
  });

  it('disposes an adapter whose late cache write throws, and rejects', async () => {
    const view = hook({ soundFontCache: cacheA });
    h.tellThrows = true;
    h.whileCreating = () => flushSync(() => view.rerender({ soundFontCache: cacheB }));
    await expect(act(() => view.result.current())).rejects.toThrow('tell failed');
    expect(h.made[0].disposed).toBe(true);
  });
});

// Checked by `pnpm typecheck` (vitest does not type-check).
describe('a track is plain data', () => {
  it('has no `effects` field on ClipTrack', () => {
    const track: ClipTrack = {
      ...createTrack({ name: 't1', clips: [] }),
      // @ts-expect-error effects go through useToneAdapter's `trackEffects`
      effects: () => undefined,
    };
    expect(track.name).toBe('t1');
  });
});

describe('useToneAdapter under WebAudioProvider', () => {
  const App: React.FC<UseToneAdapterOptions> = (options) => {
    const createAdapter = useToneAdapter(options);
    return <TestProvider createAdapter={createAdapter}>{null}</TestProvider>;
  };

  it('builds one engine with the Tone.js adapter, and another for new effects', async () => {
    h.make = () => recordingAdapter();
    const view = render(<App effects={effectsA} soundFontCache={cacheA} />);
    await waitFor(() => expect(h.made).toHaveLength(1));
    view.rerender(
      <App effects={effectsA} soundFontCache={cacheA} trackEffects={() => undefined} />
    );
    await act(async () => {});
    expect(h.made).toHaveLength(1);
    view.rerender(<App effects={effectsB} soundFontCache={cacheA} />);
    await waitFor(() => expect(h.made).toHaveLength(2));
    expect(h.made[0].disposed).toBe(true);
    expect(h.created[1].effects).toBe(effectsB);
  });

  it('a new cache reaches the live adapter without a new engine', async () => {
    h.make = () => recordingAdapter();
    const view = render(<App soundFontCache={cacheA} />);
    await waitFor(() => expect(h.made).toHaveLength(1));
    view.rerender(<App soundFontCache={cacheB} />);
    await act(async () => {});
    expect(h.made).toHaveLength(1);
    expect(h.made[0].told).toEqual([cacheB]);
  });
});
