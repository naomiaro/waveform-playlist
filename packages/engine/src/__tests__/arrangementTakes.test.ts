/**
 * The running takes (#1294): the arrangement holds them, outside the history,
 * and derives `recordingTrackIds` (the take's mute) from them.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { ArrangementImpl as Arrangement } from '../arrangement/Arrangement';
import type { ArrangementChange } from '../arrangement/Arrangement';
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

  it('a pause and a resume are announced and keep the same recording set', () => {
    const { arrangement } = setup();
    const { take } = fakeTake('A');
    arrangement.addTake(take);
    const ids = arrangement.recordingTrackIds;
    const subscriber = vi.fn();
    arrangement.subscribe(subscriber);
    take.pause();
    take.resume();
    expect(subscriber.mock.calls).toEqual([[{ type: 'recording' }], [{ type: 'recording' }]]);
    expect(arrangement.recordingTrackIds).toBe(ids);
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
    publish('paused');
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

  it('does not wrap from the start of the take, and wraps again after it; the setting stays', () => {
    const { arrangement, engine, loops } = playing();
    engine.play(0);
    expect(loops()).toEqual([true]);
    const { take, publish } = fakeTake('A', 'starting');
    const remove = arrangement.addTake(take);
    expect(loops()).toEqual([true, false]);
    publish('recording');
    publish('paused');
    expect(loops()).toEqual([true, false]);
    expect(engine.getState().isLoopEnabled).toBe(true);
    remove();
    expect(loops()).toEqual([true, false, true]);
    expect(engine.getState()).toMatchObject({ isLoopEnabled: true, loopStart: 1, loopEnd: 4 });
  });

  it('a play during the take does not wrap', () => {
    const { arrangement, engine, loops } = playing();
    arrangement.addTake(fakeTake('A', 'starting').take);
    engine.play(0);
    expect(loops()).not.toContain(true);
    expect(loops().slice(-1)[0]).toBe(false);
  });

  it('a loop switched on or moved during the take waits for its end', () => {
    const { arrangement, engine, loops } = playing(false);
    engine.play(0);
    const remove = arrangement.addTake(fakeTake('A').take);
    engine.setLoopEnabled(true);
    engine.setLoopRegion(2, 5);
    expect(loops()).not.toContain(true);
    remove();
    expect(loops().slice(-1)[0]).toBe(true);
  });

  it('a take that ends during a play with an end does not start the loop', () => {
    const { arrangement, engine, loops } = playing();
    engine.play(0, 3);
    const remove = arrangement.addTake(fakeTake('A').take);
    remove();
    expect(loops()).not.toContain(true);
  });
});
