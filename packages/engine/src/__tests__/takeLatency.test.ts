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
const HEARD = { lookAhead: 0.1, outputLatency: 0.02 };

/** An engine on an adapter whose context says `context.outputLatency`. */
async function playlist(context: { outputLatency?: number }, lookAhead?: number) {
  const arrangement = createArrangement({
    tracks: [{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }],
  });
  const audioContext = context as unknown as AudioContext;
  const adapter = { ...recordingAdapter(), audioContext, lookAhead };
  const engine = new EditorEngine({ arrangement, adapter });
  await engine.init();
  // The editor around it says no latency.
  attachPlayback(arrangement, { isPlaying: () => false, position: () => 0 });
  return { arrangement, engine, adapter };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('takeLatency', () => {
  it('is the look-ahead and the output latency of the adapter that plays', async () => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    engine.play();
    expect(takeLatency(arrangement, take)).toEqual({ lookAhead: 0.1, outputLatency: 0.02 });
    // A preview knows the track its take is on.
    expect(takeLatency(arrangement, 'A')).toBe(takeLatency(arrangement, take));
  });

  it('is 0 for a take without playback, and for an arrangement nothing plays', async () => {
    const { arrangement } = await playlist({ outputLatency: 0.02 }, 0.1);
    const { take } = fakeTake('A');
    expect(takeLatency(arrangement, 'A')).toEqual(NONE);
    arrangement.addTake(take);
    expect(takeLatency(arrangement, take)).toEqual(NONE);
    expect(takeLatency(createArrangement(), take)).toEqual(NONE);
  });

  it('a track no take is on: what plays now', async () => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    engine.play();
    expect(takeLatency(arrangement, 'A')).toEqual(HEARD);
    // A take that is not there has none.
    expect(takeLatency(arrangement, fakeTake('A').take)).toEqual(NONE);
  });

  it('an adapter without a look-ahead on a context without an output latency: 0', async () => {
    const { arrangement, engine } = await playlist({});
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    engine.play();
    expect(takeLatency(arrangement, take)).toEqual(NONE);
  });

  it('takes an output latency the browser says late, and keeps it for the whole take', async () => {
    const context = { outputLatency: 0 };
    const { arrangement, engine } = await playlist(context, 0.1);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    engine.play();
    expect(takeLatency(arrangement, take)).toEqual({ lookAhead: 0.1, outputLatency: 0 });
    context.outputLatency = 0.024;
    const heard = takeLatency(arrangement, take);
    expect(heard).toEqual({ lookAhead: 0.1, outputLatency: 0.024 });
    context.outputLatency = 0.2; // another output device
    expect(takeLatency(arrangement, take)).toBe(heard);
    // The take is saved after playback has stopped.
    engine.stop();
    publish('stopping');
    expect(takeLatency(arrangement, take)).toBe(heard);
    remove();
    expect(takeLatency(arrangement, take)).toEqual(NONE);
  });

  it('keeps the look-ahead of a context that says no output latency, once stopped', async () => {
    const { arrangement, engine } = await playlist({}, 0.1);
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    engine.play();
    takeLatency(arrangement, take);
    engine.stop();
    expect(takeLatency(arrangement, take)).toEqual({ lookAhead: 0.1, outputLatency: 0 });
  });

  it('what plays while the take is being saved is not its playback', async () => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take);
    publish('stopping');
    engine.play();
    expect(takeLatency(arrangement, take)).toEqual(NONE);
    expect(takeLatency(arrangement, 'A')).toEqual(NONE);
  });

  it('each take has its own, also while another is being saved', async () => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    const first = fakeTake('A');
    arrangement.addTake(first.take);
    engine.play();
    engine.stop();
    first.publish('stopping');
    const second = fakeTake('A');
    arrangement.addTake(second.take);
    expect(takeLatency(arrangement, first.take)).toEqual(HEARD);
    expect(takeLatency(arrangement, second.take)).toEqual(NONE);
    expect(takeLatency(arrangement, 'A')).toEqual(NONE);
  });

  it.each([
    ['a stop', (engine: EditorEngine) => engine.stop()],
    ['a pause', (engine: EditorEngine) => engine.pause()],
    ['an engine that is disposed', (engine: EditorEngine) => engine.dispose()],
  ])('%s: a take nothing asked for before has it', async (_name, end) => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take);
    engine.play();
    end(engine);
    publish('stopping');
    expect(takeLatency(arrangement, take)).toEqual(HEARD);
  });

  it.each([
    ['stop', 'stop', (engine: EditorEngine) => engine.stop()],
    ['pause', 'pause', (engine: EditorEngine) => engine.pause()],
    ['dispose', 'dispose', (engine: EditorEngine) => engine.dispose()],
    [
      'dispose({ keepAdapter: true })',
      'stop',
      (engine: EditorEngine) => engine.dispose({ keepAdapter: true }),
    ],
  ] as const)('an adapter that cannot say its latency: %s', async (_name, method, end) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = new Error('no latency');
    const context = {
      get outputLatency(): number {
        throw error;
      },
    };
    const { arrangement, engine, adapter } = await playlist(context, 0.1);
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take);
    engine.play();
    // With each message of the capture; it warns once.
    takeLatency(arrangement, take);
    takeLatency(arrangement, take);
    const ended = vi.spyOn(adapter, method);
    end(engine);
    expect(ended).toHaveBeenCalledTimes(1);
    publish('stopping');
    expect(takeLatency(arrangement, take)).toEqual(NONE);
    expect(warn.mock.calls.filter((call) => call[1] === error)).toHaveLength(1);
  });

  it('a take ends although the adapter that plays cannot say its latency', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const context = {
      get outputLatency(): number {
        throw new Error('no latency');
      },
    };
    const { arrangement, engine } = await playlist(context, 0.1);
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take);
    engine.play();
    publish('stopping');
    expect(arrangement.takes).toEqual([]);
  });

  it('a take that ends before its playback does has it too', async () => {
    const { arrangement, engine } = await playlist({ outputLatency: 0.02 }, 0.1);
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take);
    engine.play();
    publish('stopping');
    engine.stop();
    expect(takeLatency(arrangement, take)).toEqual(HEARD);
  });
});
