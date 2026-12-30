/**
 * The running takes (#1294): the arrangement holds them, outside the history,
 * and derives `recordingTrackIds` (the take's mute) from them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { ArrangementImpl as Arrangement } from '../arrangement/Arrangement';
import type { ArrangementChange } from '../arrangement/Arrangement';
import {
  createArrangement,
  playbackSampleRate,
  playbackSamplesPerPixel,
  attachPlayback,
  endTakes,
  takePosition,
  takeRefusal,
} from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { fakeTake } from './helpers/fakeTake';
import { recordingAdapter } from './helpers/recordingAdapter';

function setup() {
  const arrangement = new Arrangement();
  arrangement.setTracks(['A', 'B'].map((id) => ({ ...createTrack({ name: id, clips: [] }), id })));
  const changes: ArrangementChange[] = [];
  arrangement.onChange((change) => changes.push(change));
  return { arrangement, changes };
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('arrangement.takes', () => {
  it('holds an added take until the returned function removes it', () => {
    const { arrangement } = setup();
    const none = arrangement.takes;
    expect(none).toEqual([]);
    const { take } = fakeTake('A');
    const remove = arrangement.addTake(take);
    const held = arrangement.takes;
    expect(held).toEqual([take]);
    expect(arrangement.takes).toBe(held);
    remove();
    expect(arrangement.takes).toEqual([]);
    expect([...arrangement.recordingTrackIds]).toEqual([]);
    remove();
    expect(arrangement.takes).toEqual([]);
  });

  it('a take that is starting is held and mutes nothing until it records', () => {
    const { arrangement, changes } = setup();
    const { take, publish } = fakeTake('A', 'starting');
    const before = arrangement.recordingTrackIds;
    const { mixerVersion } = arrangement;
    arrangement.addTake(take);
    expect(arrangement.takes).toEqual([take]);
    expect(arrangement.recordingTrackIds).toBe(before);
    expect(arrangement.mixerVersion).toBe(mixerVersion);
    expect(changes).toEqual([{ type: 'recording', trackId: 'A', muteChanged: false }]);
    publish('recording');
    expect([...arrangement.recordingTrackIds]).toEqual(['A']);
    expect(arrangement.mixerVersion).toBe(mixerVersion + 1);
  });

  it('a take that is stopping is no running take, and its track plays muted until it is removed', () => {
    const { arrangement } = setup();
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    expect(arrangement.takes).toEqual([]);
    expect([...arrangement.recordingTrackIds]).toEqual(['A']);
    remove();
    expect([...arrangement.recordingTrackIds]).toEqual([]);
  });

  it('a start that is cancelled never mutes its track', () => {
    const { arrangement } = setup();
    const { take, publish } = fakeTake('A', 'starting');
    const remove = arrangement.addTake(take);
    publish('stopping');
    expect(arrangement.takes).toEqual([]);
    expect(arrangement.recordingTrackIds.size).toBe(0);
    remove();
  });

  it('a removed take is followed no more', () => {
    const { arrangement, changes } = setup();
    const { take, publish } = fakeTake('A');
    arrangement.addTake(take)();
    changes.length = 0;
    publish('stopping');
    expect(changes).toEqual([]);
  });

  it('two takes on one track: the track is recorded onto until both are removed', () => {
    const { arrangement } = setup();
    const first = arrangement.addTake(fakeTake('A').take);
    const second = arrangement.addTake(fakeTake('A').take);
    first();
    expect([...arrangement.recordingTrackIds]).toEqual(['A']);
    second();
    expect(arrangement.recordingTrackIds.size).toBe(0);
  });

  it('is outside the history', () => {
    const { arrangement } = setup();
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    expect(arrangement.canUndo).toBe(false);
    arrangement.removeTrack('B');
    arrangement.undo();
    expect(arrangement.takes).toEqual([take]);
  });

  it('an adapter that throws does not reach the capture: the engine reports it', () => {
    const { arrangement } = setup();
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ arrangement, adapter, sampleRate: 48000 });
    const failure = new Error('mute failed');
    adapter.setTrackMute = () => {
      throw failure;
    };
    const heard = vi.fn();
    engine.on('adaptererror', heard);
    const { take } = fakeTake('A');
    const remove = arrangement.addTake(take);
    expect(arrangement.takes).toEqual([take]);
    remove();
    expect(arrangement.takes).toEqual([]);
    expect(heard.mock.calls).toEqual([[failure], [failure]]);
  });
});

describe('a loop during a take', () => {
  function playing(loop = true) {
    const { arrangement } = setup();
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ arrangement, adapter, sampleRate: 48000 });
    engine.setLoopRegion(1, 4);
    if (loop) engine.setLoopEnabled(true);
    adapter.reset();
    const setLoop = vi.spyOn(adapter, 'setLoop');
    const loops = () => setLoop.mock.calls.map((call) => call[0]);
    return { arrangement, engine, adapter, loops };
  }

  it('a play during the take does not wrap; the setting stays, and the next play loops', () => {
    const { arrangement, engine, loops } = playing();
    const remove = arrangement.addTake(fakeTake('A', 'starting').take);
    engine.play(0);
    expect(loops()).not.toContain(true);
    expect(loops().slice(-1)[0]).toBe(false);
    expect(engine.getState()).toMatchObject({ isLoopEnabled: true, loopStart: 1, loopEnd: 4 });
    engine.stop();
    remove();
    engine.play(0);
    expect(loops().slice(-1)[0]).toBe(true);
  });

  it('an engine built during a take does not wrap either', () => {
    const { arrangement } = setup();
    arrangement.addTake(fakeTake('A').take);
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ arrangement, adapter, sampleRate: 48000 });
    const setLoop = vi.spyOn(adapter, 'setLoop');
    engine.setLoopRegion(1, 4);
    engine.setLoopEnabled(true);
    engine.play(0);
    expect(setLoop.mock.calls.map((call) => call[0])).not.toContain(true);
  });

  it('a loop switched on or moved during the take does not start', () => {
    const { arrangement, engine, loops } = playing(false);
    arrangement.addTake(fakeTake('A').take);
    engine.play(0);
    engine.setLoopEnabled(true);
    engine.setLoopRegion(2, 5);
    expect(loops()).not.toContain(true);
  });

  it('a play that is moved, or whose end is moved, during the take does not start one', () => {
    const { arrangement, engine, adapter, loops } = playing();
    adapter.setPlayEnd = vi.fn();
    adapter.isPlaying = () => true;
    arrangement.addTake(fakeTake('A').take);
    engine.play(0);
    engine.seek(2);
    engine.setPlayEnd(6);
    engine.setPlayEnd(undefined);
    expect(adapter.setPlayEnd).toHaveBeenCalledTimes(2);
    expect(loops()).not.toContain(true);
  });

  it('the playhead is drawn on past the end of the loop, and at a jump back too', () => {
    const { arrangement, engine, adapter } = playing();
    const clock = { currentTime: 10, outputLatency: 0.1 };
    let position = 0;
    Object.assign(adapter, { audioContext: clock, getCurrentTime: () => position });
    const at = (time: number, now: number) => {
      position = time;
      clock.currentTime = now;
      return engine.getAudibleTime();
    };
    arrangement.addTake(fakeTake('A').take);
    engine.play(0);
    expect(at(3.9, 13.9)).toBeCloseTo(3.8);
    expect(at(4.05, 14.05)).toBeCloseTo(3.95);
    expect(at(6, 16)).toBeCloseTo(5.9);
    // With the loop this would be a wrap, whose end is heard first (3.98).
    expect(at(1.02, 16.02)).toBeCloseTo(0.92);
  });
});

describe('a take starts at rest (maintainer)', () => {
  async function played() {
    const { arrangement } = setup();
    const engine = new EditorEngine({
      arrangement,
      adapter: recordingAdapter(),
      sampleRate: 48000,
    });
    // The first ready comes in a microtask.
    await vi.waitFor(() => expect(arrangement.canPlay).toBe(true));
    return { arrangement, engine };
  }
  const PLAYING = /the playlist is playing/;

  it('while the engine plays, a take is refused and playback goes on', async () => {
    const { arrangement, engine } = await played();
    engine.play(1);
    expect(takeRefusal(arrangement, 'A')?.message).toMatch(PLAYING);
    expect(() => arrangement.addTake(fakeTake('A').take)).toThrow(PLAYING);
    expect(arrangement.takes).toEqual([]);
    expect(engine.getState().isPlaying).toBe(true);
  });

  it('from a pause and from a stop it starts', async () => {
    const { arrangement, engine } = await played();
    engine.play(1);
    engine.pause();
    expect(takeRefusal(arrangement, 'A')).toBeNull();
    arrangement.addTake(fakeTake('A').take)();
    engine.play(1);
    engine.stop();
    expect(takeRefusal(arrangement, 'A')).toBeNull();
  });

  it('an editor also refuses for a play that waits, until it detaches', async () => {
    const { arrangement } = await played();
    const detach = attachPlayback(arrangement, { isPlaying: () => true, position: () => 3 });
    expect(takeRefusal(arrangement, 'A')?.message).toMatch(PLAYING);
    detach();
    expect(takeRefusal(arrangement, 'A')).toBeNull();
  });

  it("a take is placed at the editor's position, else at the engine's, else at 0", async () => {
    const { arrangement, engine } = await played();
    vi.spyOn(engine, 'getCurrentTime').mockReturnValue(2);
    expect(takePosition(arrangement)).toBe(2);
    const detach = attachPlayback(arrangement, { isPlaying: () => false, position: () => 3 });
    expect(takePosition(arrangement)).toBe(3);
    detach();
    engine.dispose();
    expect(takePosition(arrangement)).toBe(0);
  });

  it('an editor also says the rate and the zoom of its view, which an engine alone does not know', async () => {
    const { arrangement } = await played();
    expect(playbackSampleRate(arrangement)).toBeNull();
    expect(playbackSamplesPerPixel(arrangement)).toBeNull();
    const player = { isPlaying: () => false, position: () => 3 };
    const detach = attachPlayback(arrangement, {
      ...player,
      sampleRate: () => 44100,
      samplesPerPixel: () => 512,
    });
    expect(playbackSampleRate(arrangement)).toBe(44100);
    expect(playbackSamplesPerPixel(arrangement)).toBe(512);
    detach();
    expect(playbackSampleRate(arrangement)).toBeNull();
    attachPlayback(arrangement, player);
    expect(playbackSampleRate(arrangement)).toBeNull();
    expect(playbackSamplesPerPixel(arrangement)).toBeNull();
    expect(playbackSampleRate(createArrangement())).toBeNull();
  });
});

describe('endTakes', () => {
  it('given the takes of a moment ends those that still run, and no later one', () => {
    const { arrangement } = setup();
    const [over, running, later] = [fakeTake('A'), fakeTake('B'), fakeTake('A')];
    const removeOver = arrangement.addTake(over.take);
    arrangement.addTake(running.take);
    const { takes } = arrangement;
    removeOver();
    arrangement.addTake(later.take);
    endTakes(arrangement, takes);
    expect(over.stop).not.toHaveBeenCalled();
    expect(running.stop).toHaveBeenCalledTimes(1);
    expect(later.stop).not.toHaveBeenCalled();
  });

  it('ends every take, also when one of them throws or rejects', async () => {
    const { arrangement } = setup();
    const [a, b, c] = [fakeTake('A'), fakeTake('B'), fakeTake('B', 'starting')];
    a.stop.mockImplementation(() => {
      throw new Error('thrown');
    });
    b.stop.mockImplementation(() => Promise.reject(new Error('rejected')));
    for (const { take } of [a, b, c]) arrangement.addTake(take);
    endTakes(arrangement);
    await Promise.resolve();
    expect(c.stop).toHaveBeenCalledTimes(1);
    const warned = vi.mocked(console.warn).mock.calls.map((call) => String(call[0]));
    expect(warned).toEqual([
      expect.stringContaining('thrown'),
      expect.stringContaining('rejected'),
    ]);
  });
});
