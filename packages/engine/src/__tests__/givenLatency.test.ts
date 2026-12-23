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
    ['a round trip that is no latency counts as 0', { roundTripLatency: NaN }, 0.1],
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

  it('a given round trip is 0 for a take without playback', async () => {
    const { arrangement, engine } = await playing({ roundTripLatency: 0.05 });
    engine.stop();
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    expect(takeLatency(arrangement, take)).toBe(0);
  });
});
