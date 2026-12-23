/**
 * The latencies an adapter carries: what the app gave (`outputLatency`,
 * `roundTripLatency`), what the browser says (`contextOutputLatency`, or the
 * context itself), and which of them the playhead and a take use.
 */
import { describe, expect, it } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement, takeLatency } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import type { PlayoutAdapter } from '../types';
import { fakeTake } from './helpers/fakeTake';
import { recordingAdapter } from './helpers/recordingAdapter';

interface Latencies {
  outputLatency?: number;
  roundTripLatency?: number;
  contextOutputLatency?: number;
}

/** Plays at 1 s, on an adapter 0.1 s ahead; `context` is what its context reports. */
async function playing(given: Latencies = {}, context: { outputLatency?: number } = {}) {
  const arrangement = createArrangement({
    tracks: [{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }],
  });
  const base = recordingAdapter() as unknown as PlayoutAdapter;
  const adapter = Object.assign({}, base, given, {
    audioContext: context as AudioContext,
    lookAhead: 0.1,
    getCurrentTime: () => 1,
  }) as PlayoutAdapter & Latencies;
  const engine = new EditorEngine({ arrangement, adapter });
  await engine.init();
  const { take } = fakeTake('A');
  arrangement.addTake(take);
  engine.play(0);
  return { arrangement, engine, adapter, take, skipped: () => takeLatency(arrangement, take) };
}

describe('EditorEngine.outputLatency', () => {
  it.each<[string, Latencies, number | undefined, number]>([
    ['nothing anywhere', {}, undefined, 0],
    ['what the context reports', {}, 0.02, 0.02],
    [
      'the adapter’s figure for a context that reports none',
      { contextOutputLatency: 0.03 },
      undefined,
      0.03,
    ],
    ['the app’s value before both', { outputLatency: 0.2, contextOutputLatency: 0.03 }, 0.02, 0.2],
    ['a 0 of the app before the browser', { outputLatency: 0 }, 0.02, 0],
    // What our own adapters refuse, on an adapter that does not check it.
    ['NaN from the app is not given', { outputLatency: NaN }, 0.02, 0.02],
    ['Infinity from the app is not given', { outputLatency: Infinity }, 0.02, 0.02],
    [
      'a negative value from the app is not given',
      { outputLatency: -1, contextOutputLatency: 0.03 },
      0.02,
      0.03,
    ],
    ['NaN from the browser', {}, NaN, 0],
    ['Infinity from the adapter', { contextOutputLatency: Infinity }, 0.02, 0],
    ['a negative value from the browser', {}, -0.05, 0],
    ['a round trip does not move it', { roundTripLatency: 0.3 }, 0.02, 0.02],
  ])('%s', async (_name, given, reported, expected) => {
    const { engine } = await playing(given, { outputLatency: reported });
    expect(engine.outputLatency).toBe(expected);
    expect(engine.getAudibleTime()).toBeCloseTo(1 - 0.1 - expected, 9);
  });

  it('is 0 without an adapter', () => {
    expect(new EditorEngine().outputLatency).toBe(0);
  });

  it('follows a change while playing, and back to the browser', async () => {
    const { engine, adapter } = await playing({}, { outputLatency: 0.02 });
    adapter.outputLatency = 0.2;
    expect(engine.getAudibleTime()).toBeCloseTo(0.7, 9);
    adapter.outputLatency = undefined;
    expect(engine.getAudibleTime()).toBeCloseTo(0.88, 9);
  });
});

describe('takeLatency', () => {
  it.each<[string, Latencies, number]>([
    ['nothing given: the look-ahead and the browser’s figure', {}, 0.12],
    ['an output latency corrects the take too', { outputLatency: 0.2 }, 0.3],
    [
      'a round trip takes its place, and the look-ahead is still added',
      { outputLatency: 0.2, roundTripLatency: 0.05 },
      0.15,
    ],
    ['a round trip of 0', { roundTripLatency: 0 }, 0.1],
    ['a round trip that is no latency is not given', { roundTripLatency: NaN }, 0.12],
    ['and the app’s output latency counts then', { roundTripLatency: -1, outputLatency: 0.2 }, 0.3],
  ])('%s', async (_name, given, expected) => {
    const { skipped } = await playing(given, { outputLatency: 0.02 });
    expect(skipped()).toBeCloseTo(expected, 9);
  });

  it.each<[string, Latencies]>([
    ['an output latency of 0', { outputLatency: 0 }],
    ['a round trip of 0', { roundTripLatency: 0 }],
    ['a round trip', { roundTripLatency: 0.05 }],
  ])('%s stands for the whole take; the next one has the new value', async (_name, given) => {
    const { arrangement, engine, adapter, skipped } = await playing(given);
    const before = skipped();
    adapter.outputLatency = 0.2;
    adapter.roundTripLatency = 0.3;
    expect(skipped()).toBe(before);
    engine.stop();
    const next = fakeTake('A').take;
    arrangement.addTake(next);
    engine.play(0);
    expect(takeLatency(arrangement, next)).toBeCloseTo(0.4, 9);
  });

  // The browser says 0 or nothing at first: nothing is known yet, and the app
  // has still said what it had to say.
  describe.each([
    ['0', { outputLatency: 0 }],
    ['nothing', {}],
  ] as [string, { outputLatency?: number }][])('while the browser says %s', (_name, reported) => {
    it.each<[string, Latencies, Latencies, number]>([
      ['nothing given, then a round trip', {}, { roundTripLatency: 0.3 }, 0.1],
      ['nothing given, then an output latency', {}, { outputLatency: 0.3 }, 0.1],
      ['0 given, then a round trip', { outputLatency: 0 }, { roundTripLatency: 0.3 }, 0.1],
      [
        'a round trip given, then taken away',
        { roundTripLatency: 0.05 },
        { roundTripLatency: undefined },
        0.15,
      ],
    ])('%s: the take keeps what its playback began with', async (_case, given, later, expected) => {
      const { adapter, skipped } = await playing(given, { ...reported });
      // Before anything has asked for the latency: the playback has begun.
      Object.assign(adapter, later);
      expect(skipped()).toBeCloseTo(expected, 9);
      expect(skipped()).toBeCloseTo(expected, 9);
    });

    it('a figure the browser says later still arrives, beside a value the app gives', async () => {
      const context = { ...reported };
      const { adapter, skipped } = await playing({}, context);
      expect(skipped()).toBeCloseTo(0.1, 9);
      adapter.outputLatency = 0.5;
      context.outputLatency = 0.024;
      expect(skipped()).toBeCloseTo(0.124, 9);
    });

    it('a 0 the app gave stands with the look-ahead of its first reading', async () => {
      const { adapter, skipped } = await playing({ roundTripLatency: 0 }, { ...reported });
      Object.assign(adapter, { lookAhead: 0.4 });
      expect(skipped()).toBeCloseTo(0.1, 9);
    });

    it('it does not arrive for a take the app gave a value for, 0 included', async () => {
      const context = { ...reported };
      const { adapter, skipped } = await playing({ roundTripLatency: 0 }, context);
      adapter.roundTripLatency = undefined;
      context.outputLatency = 0.024;
      expect(skipped()).toBeCloseTo(0.1, 9);
    });
  });

  // Chromium, as a context starts: a first figure, then 0, then its own (#1338).
  it.each<[string, Latencies, number]>([
    ['nothing given', {}, 0.124],
    ['a value that is no latency', { roundTripLatency: NaN }, 0.124],
    ['a round trip given', { roundTripLatency: 0.05 }, 0.15],
    ['a 0 given', { roundTripLatency: 0 }, 0.1],
  ])('%s: a figure the browser has only at play() does not count', async (_name, given, last) => {
    const context = { outputLatency: 0.032 };
    const { adapter, engine, skipped } = await playing(given, context);
    // What the app does from here is for the next take, whatever the browser says.
    Object.assign(adapter, { roundTripLatency: 0.3 });
    context.outputLatency = 0;
    skipped();
    context.outputLatency = 0.024;
    expect(skipped()).toBeCloseTo(last, 9);
    context.outputLatency = 0.032;
    engine.stop();
    expect(skipped()).toBeCloseTo(last, 9);
  });

  it('a play that begins while a take without playback is saved is not its playback', async () => {
    const { arrangement, engine } = await playing({ roundTripLatency: 0.05 });
    engine.stop();
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take);
    publish('stopping');
    engine.play(0);
    expect(takeLatency(arrangement, take)).toBe(0);
  });

  it('a second play during a take does not give it another value', async () => {
    const { adapter, engine, skipped } = await playing();
    engine.stop();
    adapter.outputLatency = 0.3;
    engine.play(0);
    expect(skipped()).toBeCloseTo(0.1, 9);
  });

  it.each<[string, Latencies, number]>([
    ['the browser’s figure', {}, 0.124],
    ['a given output latency', { outputLatency: 0.3 }, 0.4],
    ['a given round trip', { roundTripLatency: 0.05 }, 0.15],
  ])('a tempo change during a take leaves what it skips: %s', async (_name, given, expected) => {
    const { adapter, engine, skipped } = await playing(given, { outputLatency: 0.024 });
    engine.setTempo(140);
    expect(skipped()).toBeCloseTo(expected, 9);
    Object.assign(adapter, { outputLatency: 0.2, roundTripLatency: 0.2 });
    engine.setTempo(90);
    expect(skipped()).toBeCloseTo(expected, 9);
    engine.stop();
    expect(skipped()).toBeCloseTo(expected, 9);
  });

  it('a given round trip is 0 for a take without playback', async () => {
    const { arrangement, engine } = await playing({ roundTripLatency: 0.05 });
    engine.stop();
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    expect(takeLatency(arrangement, take)).toBe(0);
  });
});
