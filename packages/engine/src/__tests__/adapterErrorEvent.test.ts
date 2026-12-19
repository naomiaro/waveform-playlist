// #1225, #1237: the engine tells its listeners of every change its playout
// adapter threw on, with `adaptererror`: once for each, whether the change has
// a caller (who also gets the error), came from inside a listener, or is audio
// that arrived by itself.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createTrack, isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';
import { EditorEngine, callPastAdapter, createArrangement } from '../index';
import { recordingAdapter } from './helpers/recordingAdapter';

const loadedClip = (id: string, start: number): AudioClip => ({
  id,
  start,
  duration: 1,
  offset: 0,
  sourceDuration: 1,
  gain: 1,
});
const track = (id: string, clips: ArrangementTrack['clips']): ArrangementTrack =>
  ({ ...createTrack({ name: id, clips: [] }), id, clips }) as ArrangementTrack;

const BUFFER = {
  duration: 1,
  length: 48000,
  sampleRate: 48000,
  numberOfChannels: 1,
} as unknown as AudioBuffer;

function setup() {
  let arrive!: (buffer: AudioBuffer) => void;
  const arrangement = createArrangement({
    tracks: [
      track('A', [loadedClip('a1', 0)]),
      track('B', [{ id: 'L', src: 'x.opus', start: 0 } as LoadingClip]),
    ],
    loadSource: () =>
      new Promise((resolve) => {
        arrive = resolve;
      }),
  });
  const adapter = recordingAdapter();
  const engine = new EditorEngine({ adapter, arrangement });
  const heard = vi.fn();
  const states = vi.fn();
  engine.on('adaptererror', heard);
  engine.on('statechange', states);
  let count = 0;
  /** Every track and mixer call throws an error of its own from now on. */
  const goDown = () => {
    const fail = () => {
      throw new Error(`down ${++count}`);
    };
    adapter.setTracks = fail;
    adapter.updateTrack = fail;
    adapter.setTrackVolume = fail;
  };
  return { arrangement, adapter, engine, heard, states, goDown, arrive: () => arrive(BUFFER) };
}

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const messages = (heard: ReturnType<typeof vi.fn>) =>
  heard.mock.calls.map(([error]) => (error as Error).message);

afterEach(() => {
  vi.restoreAllMocks();
});

describe("EditorEngine 'adaptererror'", () => {
  it('an edit the adapter throws on: told once, before the call throws the same error', () => {
    const { arrangement, engine, heard, states, goDown } = setup();
    goDown();

    const failure = callPastAdapter(arrangement, () => arrangement.moveClip('a1', 1));

    expect(heard.mock.calls).toEqual([[failure?.error]]);
    expect(states).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('a mix change the adapter throws on is told too', () => {
    const { arrangement, engine, heard, goDown } = setup();
    goDown();
    expect(() => arrangement.setTrackVolume('A', 0.5)).toThrow('down 1');
    expect(messages(heard)).toEqual(['down 1']);
    engine.dispose();
  });

  it('a refused edit is not told', () => {
    const { arrangement, engine, heard, goDown } = setup();
    goDown();
    expect(() => arrangement.moveClip('a1', NaN)).toThrow();
    expect(heard).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('audio that arrives: told once, nothing logged, the statechange still sent', async () => {
    const { arrangement, engine, heard, states, goDown, arrive } = setup();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await flush();
    goDown();

    arrive();
    await flush();

    expect(isLoadingClip(arrangement.getTracks()[1].clips[0])).toBe(false);
    expect(messages(heard)).toEqual(['down 1']);
    expect(states).toHaveBeenCalledTimes(1);
    expect(logged).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('with no listener: an edit logs nothing (its caller gets the error), arriving audio is logged', async () => {
    const { arrangement, engine, heard, goDown, arrive } = setup();
    engine.off('adaptererror', heard);
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    await flush();
    goDown();

    expect(() => arrangement.moveClip('a1', 1)).toThrow('down 1');
    expect(logged).not.toHaveBeenCalled();

    arrive();
    await flush();
    expect(logged.mock.calls.map(([, error]) => (error as Error).message)).toEqual(['down 2']);
    engine.dispose();
  });

  it('a change made from inside a listener is told on its own (#1255)', () => {
    const { arrangement, engine, heard, goDown } = setup();
    goDown();
    let nested = false;
    arrangement.subscribe(() => {
      if (nested) return;
      nested = true;
      arrangement.setTrackVolume('A', 0.5);
    });

    expect(() => arrangement.moveClip('a1', 1)).toThrow('down 1');

    expect(messages(heard)).toEqual(['down 1', 'down 2']);
    engine.dispose();
  });

  it('a listener that throws does not replace the error of the call', () => {
    const { arrangement, engine, goDown } = setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.on('adaptererror', () => {
      throw new Error('listener');
    });
    goDown();
    expect(() => arrangement.moveClip('a1', 1)).toThrow('down 1');
    engine.dispose();
  });
});
