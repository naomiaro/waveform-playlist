// `arrangement.musicalTime`: the one owner of the tempos and time signatures,
// before, during and between engines. The runs on the real transport are in
// `@dawcore/transport`'s musical-time-owner.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type Arrangement, type PlayoutAdapter } from '../index';
import { mapAdapter } from './helpers/mapAdapter';

const step = (tick: number, bpm: number) => ({ tick, bpm, interpolation: 'step' as const });
const THREE_FOUR = { tick: 0, numerator: 3, denominator: 4 };
const TIME: MusicalTime = { tempos: [step(0, 120), step(1920, 60)], meters: [THREE_FOUR] };

const clipAt = (start: number) =>
  createClipFromSeconds({ start, duration: 0.5, sourceDuration: 10 });
const tracks = (...starts: number[]) => [createTrack({ name: 't', clips: starts.map(clipAt) })];
const startsOf = (arrangement: Arrangement) =>
  arrangement.getTracks().flatMap((track) => track.clips.map((clip) => clip.start));

/** An adapter without `musicalTime`: one tempo, as the Tone.js one. */
function plainAdapter() {
  const adapter = mapAdapter();
  delete (adapter as Partial<PlayoutAdapter>).musicalTime;
  return Object.assign(adapter, { setMeter: vi.fn() });
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
});

describe('arrangement.musicalTime without an engine', () => {
  it('is two empty lists until something is set, and the same object until it changes', () => {
    const arrangement = createArrangement();
    const before = arrangement.musicalTime;
    expect(before).toEqual({ tempos: [], meters: [] });
    expect(arrangement.musicalTime).toBe(before);
    arrangement.setMusicalTime(TIME);
    expect(arrangement.musicalTime).toEqual(TIME);
    expect(arrangement.musicalTime).toBe(arrangement.musicalTime);
    expect(Object.isFrozen(arrangement.musicalTime.tempos[0])).toBe(true);
  });

  it('can be given when the arrangement is made; null is not given', () => {
    expect(createArrangement({ musicalTime: TIME }).musicalTime).toEqual(TIME);
    expect(createArrangement({ musicalTime: null as never }).musicalTime.tempos).toEqual([]);
  });

  it('announces a change, and not one that plays the same', () => {
    const arrangement = createArrangement();
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ tempos: [step(0, 120)], meters: [] });
    expect(told).not.toHaveBeenCalled();
    arrangement.setMusicalTime(TIME);
    arrangement.setMusicalTime(TIME);
    expect(told.mock.calls.map(([change]) => change.type)).toEqual(['recompute']);
    expect(arrangement.canUndo).toBe(false);
  });

  it('refuses what cannot be played, and keeps what it had', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    const bad: Array<[unknown, ErrorConstructor, string]> = [
      [undefined, TypeError, 'tempos must be a list'],
      [{ tempos: [] }, TypeError, 'meters must be a list'],
      [{ tempos: [null], meters: [] }, TypeError, 'tempos must be a list'],
      [{ tempos: [step(1, 120)], meters: [] }, RangeError, 'tick 0'],
      [{ tempos: [step(0, 0)], meters: [] }, RangeError, 'bpm'],
      [{ tempos: [step(0, 90), step(0, 80)], meters: [] }, RangeError, 'after'],
      [{ tempos: [], meters: [{ ...THREE_FOUR, tick: 960 }] }, RangeError, 'tick 0'],
      [{ tempos: [], meters: [{ ...THREE_FOUR, denominator: 5 }] }, RangeError, 'entry 0'],
      [{ tempos: [], meters: [THREE_FOUR, THREE_FOUR] }, RangeError, 'entry 1'],
    ];
    for (const [time, type, message] of bad) {
      const set = () => arrangement.setMusicalTime(time as MusicalTime);
      expect(set, message).toThrow(type);
      expect(set).toThrow(message);
    }
    expect(arrangement.musicalTime).toEqual(TIME);
  });

  it('checks the bar lines once an engine has said what a tick is', () => {
    const offBar = { tempos: [], meters: [THREE_FOUR, { ...THREE_FOUR, tick: 100 }] };
    const arrangement = createArrangement();
    new EditorEngine({ arrangement, adapter: mapAdapter() }).dispose();
    expect(() => arrangement.setMusicalTime(offBar)).toThrow('bar line');

    const early = createArrangement({ musicalTime: offBar });
    const adapter = mapAdapter();
    new EditorEngine({ arrangement: early, adapter });
    expect(adapter.musicalTime.meters).toEqual([]);
    expect(warn.mock.calls.flat().join(' ')).toContain('bar line');
  });
});

describe('the first engine', () => {
  it('plays what the arrangement was given, over what the app set on its adapter', () => {
    const arrangement = createArrangement({ tracks: tracks(1), musicalTime: TIME });
    const adapter = mapAdapter({ tempos: [step(0, 90)] });
    const engine = new EditorEngine({ arrangement, adapter });
    expect(adapter.musicalTime).toEqual(TIME);
    expect(engine.getState().bpm).toBe(120);
  });

  it('leaves a list the arrangement was not asked for to the adapter', () => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: [THREE_FOUR] } });
    const adapter = mapAdapter({ tempos: [step(0, 90)] });
    new EditorEngine({ arrangement, adapter });
    expect(arrangement.musicalTime).toEqual({ tempos: [step(0, 90)], meters: [THREE_FOUR] });
  });

  it('goes over the time signatures of the adapter too', () => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: [THREE_FOUR] } });
    const adapter = mapAdapter({ meters: [{ tick: 0, numerator: 7, denominator: 8 }] });
    new EditorEngine({ arrangement, adapter });
    expect(adapter.musicalTime.meters).toEqual([THREE_FOUR]);
  });

  it('has what was asked for; the engine after it leaves its adapter its own', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    new EditorEngine({ arrangement, adapter: mapAdapter() }).dispose();
    const own = { tempos: [step(0, 90)], meters: [{ tick: 0, numerator: 7, denominator: 8 }] };
    new EditorEngine({ arrangement, adapter: mapAdapter(own) });
    expect(arrangement.musicalTime).toEqual(own);
  });

  it('tells the subscribers of a tempo the adapter brought', () => {
    const arrangement = createArrangement();
    const told = vi.fn();
    arrangement.subscribe(told);
    new EditorEngine({ arrangement, adapter: mapAdapter({ tempos: [step(0, 90)] }) });
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('that fails to start leaves what was asked for to the next one', () => {
    const arrangement = createArrangement({ tracks: tracks(1), musicalTime: TIME });
    const broken = mapAdapter();
    broken.setTracks = () => {
      throw new Error('no');
    };
    expect(() => new EditorEngine({ arrangement, adapter: broken })).toThrow('no');
    expect(arrangement.musicalTime).toEqual(TIME);
    const adapter = mapAdapter({ tempos: [step(0, 90)] });
    new EditorEngine({ arrangement, adapter });
    expect(adapter.musicalTime).toEqual(TIME);
  });
});

describe('setMusicalTime while an engine plays the arrangement', () => {
  it('moves the clips and the loop with their beats, once', () => {
    const arrangement = createArrangement({ tracks: tracks(2) }); // beat 4
    const adapter = mapAdapter();
    const engine = new EditorEngine({ arrangement, adapter });
    engine.setLoopRegion(1, 2);
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime(TIME); // beats 0-2 at 120, then 60
    expect(startsOf(arrangement)).toEqual([3]);
    expect(engine.getState()).toMatchObject({ bpm: 120, loopStart: 1, loopEnd: 3 });
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('a change of the meters alone sends no track to the adapter', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter });
    adapter.log.length = 0;
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ ...arrangement.musicalTime, meters: [THREE_FOUR] });
    expect(adapter.log).toEqual(['musicalTime']);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('refuses a tempo that puts a clip past the limit, and changes nothing', () => {
    const arrangement = createArrangement({ tracks: tracks(4_000_000) });
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter });
    const before = arrangement.musicalTime;
    expect(() => arrangement.setMusicalTime(TIME)).toThrow(RangeError);
    expect(arrangement.musicalTime).toBe(before);
    expect(startsOf(arrangement)).toEqual([4_000_000]);
  });

  it('an empty list is 120 bpm and 4/4 again', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const engine = new EditorEngine({ arrangement, adapter: mapAdapter() });
    arrangement.setMusicalTime(TIME);
    arrangement.setMusicalTime({ tempos: [], meters: [] });
    expect(startsOf(arrangement)).toEqual([2]);
    expect(engine.getState().bpm).toBe(120);
  });
});

describe('an adapter without musicalTime', () => {
  it('plays one tempo and is told the first meter; the meters can be read', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const adapter = plainAdapter();
    const engine = new EditorEngine({ arrangement, adapter });
    arrangement.setMusicalTime({ tempos: [step(0, 60)], meters: [THREE_FOUR] });
    expect(startsOf(arrangement)).toEqual([4]);
    expect(engine.getState().bpm).toBe(60);
    expect(adapter.setMeter).toHaveBeenLastCalledWith(3, 4);
    expect(arrangement.musicalTime).toEqual({ tempos: [step(0, 60)], meters: [THREE_FOUR] });
  });

  it('refuses several tempos', () => {
    const arrangement = createArrangement();
    new EditorEngine({ arrangement, adapter: plainAdapter() });
    expect(() => arrangement.setMusicalTime(TIME)).toThrow('one tempo');
    expect(arrangement.musicalTime.tempos).toEqual([{ tick: 0, bpm: 120 }]);
  });

  it('refuses a tempo that puts a clip past the limit, or that the adapter refuses', () => {
    const arrangement = createArrangement({ tracks: tracks(4_000_000) });
    const adapter = plainAdapter();
    new EditorEngine({ arrangement, adapter });
    const slow = { tempos: [step(0, 60)], meters: [] };
    expect(() => arrangement.setMusicalTime(slow)).toThrow(RangeError);
    adapter.setTempo = () => false;
    const fast = { tempos: [step(0, 240)], meters: [THREE_FOUR] };
    expect(() => arrangement.setMusicalTime(fast)).toThrow('refused 240 bpm');
    expect(arrangement.musicalTime).toEqual({ tempos: [{ tick: 0, bpm: 120 }], meters: [] });
    expect(startsOf(arrangement)).toEqual([4_000_000]);
  });

  it('is told the bpm again when it was changed behind the engine', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const adapter = plainAdapter();
    new EditorEngine({ arrangement, adapter });
    adapter.setTempo(60); // nobody hears it
    arrangement.setMusicalTime({ tempos: [step(0, 120)], meters: [] });
    expect(adapter.ticksToSeconds(960)).toBe(0.5);
  });

  it('at the build, says that several are kept for the next adapter', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    const engine = new EditorEngine({ arrangement, adapter: plainAdapter() });
    expect(warn.mock.calls.flat().join(' ')).toContain('one tempo');
    expect(arrangement.musicalTime.tempos).toEqual([{ tick: 0, bpm: 120 }]);
    engine.dispose();
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter });
    expect(adapter.musicalTime).toEqual(TIME);
  });

  it('gets the one tempo that was asked for, over its own', () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [step(0, 60)], meters: [THREE_FOUR] },
    });
    const adapter = plainAdapter();
    adapter.setTempo(90);
    const engine = new EditorEngine({ arrangement, adapter });
    expect(engine.getState().bpm).toBe(60);
    expect(adapter.setMeter).toHaveBeenLastCalledWith(3, 4);
  });
});

describe('between engines', () => {
  it('has what the last one played, and what is set then goes over the next adapter', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const first = new EditorEngine({ arrangement, adapter: mapAdapter() });
    first.setTempo(60, 1920);
    const played = arrangement.musicalTime;
    first.dispose();
    expect(arrangement.musicalTime).toBe(played);
    expect(startsOf(arrangement)).toEqual([3]);

    arrangement.setMusicalTime({ tempos: [step(0, 60)], meters: [] });
    // Its clips are on their beats again when something plays them.
    expect(startsOf(arrangement)).toEqual([3]);
    new EditorEngine({ arrangement, adapter: mapAdapter({ tempos: [step(0, 90)] }) });
    expect(startsOf(arrangement)).toEqual([4]);
  });

  it('counts in the ticks of the engine that plays, and loses nothing on the way back', () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [step(0, 120), step(1921, 60)], meters: [] },
    });
    new EditorEngine({ arrangement, adapter: mapAdapter() }).dispose();
    new EditorEngine({ arrangement, adapter: mapAdapter({}, 192) }).dispose();
    expect(arrangement.musicalTime.tempos[1].tick).toBe(384);
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    expect(arrangement.musicalTime.tempos[1].tick).toBe(1921);
  });
});

describe('a change on the adapter itself (onMusicalTimeChange)', () => {
  function heardAdapter(own: Partial<MusicalTime> = {}) {
    const adapter = mapAdapter(own);
    let listener: (() => void) | null = null;
    const set = adapter.setTempo;
    return Object.assign(adapter, {
      onMusicalTimeChange: vi.fn((next: (() => void) | null) => {
        listener = next;
      }),
      /** As `transport.setTempo()` of the app. */
      change: (bpm: number) => {
        set(bpm, 0);
        listener?.();
      },
    });
  }

  it('moves nothing of an arrangement that another engine plays by now', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const first = heardAdapter();
    new EditorEngine({ arrangement, adapter: first });
    const second = new EditorEngine({ arrangement, adapter: heardAdapter() });
    const told = vi.fn();
    arrangement.subscribe(told);
    first.change(60);
    expect(told).not.toHaveBeenCalled();
    expect(second.getState().bpm).toBe(120);
  });

  it('is not listened to after dispose()', () => {
    const adapter = heardAdapter();
    const engine = new EditorEngine({ adapter });
    engine.dispose({ keepAdapter: true });
    expect(adapter.onMusicalTimeChange).toHaveBeenLastCalledWith(null);
  });

  it('leaves the playhead at what is still heard when the adapter goes back into its loop', () => {
    const context = { sampleRate: 48000, currentTime: 100 };
    let position = 0;
    const adapter = Object.assign(heardAdapter(), {
      audioContext: context as unknown as AudioContext,
      lookAhead: 0.1,
      getCurrentTime: () => position,
      isPlaying: () => true,
    });
    const engine = new EditorEngine({ adapter });
    engine.setLoopRegion(2, 4);
    engine.setLoopEnabled(true);
    engine.play(2);
    position = 3.5;
    context.currentTime += 1.5;
    expect(engine.getAudibleTime()).toBeCloseTo(3.4, 9);
    // The loop is 1 s to 2 s now, and the adapter goes on inside it.
    position = 1.5;
    adapter.change(240);
    expect(engine.getAudibleTime()).toBeCloseTo(3.4, 9);
    context.currentTime += 0.2;
    position = 1.7;
    expect(engine.getAudibleTime()).toBeCloseTo(1.6, 9);
  });
});
