/**
 * How late the musician hears the playback a take runs with (#1294): what its
 * preview and its clip skip, in both editors.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { attachPlayback, createArrangement, takeLatency } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { fakeTake } from './helpers/fakeTake';
import { recordingAdapter } from './helpers/recordingAdapter';

const NONE = { lookAhead: 0, outputLatency: 0 };

/** An engine on an adapter whose context says `context.outputLatency`. */
async function playlist(context: { outputLatency?: number }, lookAhead?: number) {
  const arrangement = createArrangement({
    tracks: [{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }],
  });
  const audioContext = context as unknown as AudioContext;
  const engine = new EditorEngine({
    arrangement,
    adapter: { ...recordingAdapter(), audioContext, lookAhead },
  });
  await engine.init();
  // The editor around it says no latency.
  attachPlayback(arrangement, { isPlaying: () => false, position: () => 0 });
  return { arrangement, engine };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('takeLatency', () => {
  it('is the look-ahead and the output latency of the adapter that plays', async () => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    arrangement.addTake(fakeTake('A').take);
    engine.play();
    expect(takeLatency(arrangement)).toEqual({ lookAhead: 0.1, outputLatency: 0.02 });
  });

  it('is 0 for a take without playback, and for an arrangement nothing plays', async () => {
    const { arrangement } = await playlist({ outputLatency: 0.02 }, 0.1);
    expect(takeLatency(arrangement)).toEqual(NONE);
    arrangement.addTake(fakeTake('A').take);
    expect(takeLatency(arrangement)).toEqual(NONE);
    expect(takeLatency(createArrangement())).toEqual(NONE);
  });

  it('an adapter without a look-ahead on a context without an output latency: 0', async () => {
    const { arrangement, engine } = await playlist({});
    arrangement.addTake(fakeTake('A').take);
    engine.play();
    expect(takeLatency(arrangement)).toEqual(NONE);
  });

  it('takes an output latency the browser says late, and keeps it for the whole take', async () => {
    const context = { outputLatency: 0 };
    const { arrangement, engine } = await playlist(context, 0.1);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    engine.play();
    expect(takeLatency(arrangement)).toEqual({ lookAhead: 0.1, outputLatency: 0 });
    context.outputLatency = 0.024;
    const heard = takeLatency(arrangement);
    expect(heard).toEqual({ lookAhead: 0.1, outputLatency: 0.024 });
    context.outputLatency = 0.2; // another output device
    expect(takeLatency(arrangement)).toBe(heard);
    // The take is saved after playback has stopped.
    engine.stop();
    publish('stopping');
    expect(takeLatency(arrangement)).toBe(heard);
    remove();
    expect(takeLatency(arrangement)).toEqual(NONE);
  });

  it('keeps the look-ahead of a context that says no output latency, once stopped', async () => {
    const { arrangement, engine } = await playlist({}, 0.1);
    arrangement.addTake(fakeTake('A').take);
    engine.play();
    takeLatency(arrangement);
    engine.stop();
    expect(takeLatency(arrangement)).toEqual({ lookAhead: 0.1, outputLatency: 0 });
  });

  it('the next take reads its own', async () => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    const remove = arrangement.addTake(fakeTake('A').take);
    engine.play();
    takeLatency(arrangement);
    engine.stop();
    remove();
    arrangement.addTake(fakeTake('A').take);
    expect(takeLatency(arrangement)).toEqual(NONE);
  });
});
