/**
 * Edges found by the review of the arrangement's rules (#812): a failed
 * engine constructor, changes that are delivered later than they were made,
 * mixer entries of tracks that are gone, a track that is given a new id.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import { BeatsEngine as EditorEngine } from './helpers/beatsEngine';
import type { Arrangement } from '../index';
import { recordingAdapter } from './helpers/recordingAdapter';
import type { RecordingAdapter } from './helpers/recordingAdapter';
import { loaded } from './helpers/loadedTracks';
import { sampleClip } from './helpers/samples';

const SAMPLE_RATE = 48000;

function clip(id: string, startSample: number): AudioClip {
  return {
    ...sampleClip({
      startSample,
      durationSamples: 48000,
      offsetSamples: 0,
      sampleRate: SAMPLE_RATE,
      sourceDurationSamples: 96000,
    }),
    id,
  };
}

function track(id: string, clips: AudioClip[], mix: Partial<ClipTrack> = {}): ClipTrack {
  return { ...createTrack({ name: id, clips }), ...mix, id };
}

function fixture(): ClipTrack[] {
  return [track('A', [clip('a1', 0), clip('a2', 96000)]), track('B', [clip('b1', 0)])];
}

const ids = (arrangement: Arrangement) => arrangement.getTracks().map((t) => t.id);

/**
 * The track ids an adapter holds, replayed from the calls it received, and
 * every call that named a track the adapter did not have (or already had).
 */
function replay(adapter: RecordingAdapter) {
  let held: string[] = [];
  const faults: string[] = [];
  for (const call of adapter.rawCalls) {
    if (call.method === 'setTracks') {
      held = (call.args[0] as ClipTrack[]).map((t) => t.id);
    } else if (call.method === 'addTrack') {
      const id = (call.args[0] as ClipTrack).id;
      if (held.includes(id)) faults.push(`addTrack(${id}) for a track it already has`);
      held = [...held, id];
    } else if (call.method === 'removeTrack') {
      const id = call.args[0] as string;
      if (!held.includes(id)) faults.push(`removeTrack(${id}) for a track it does not have`);
      held = held.filter((h) => h !== id);
    } else if (call.method === 'updateTrack') {
      const id = call.args[0] as string;
      if (!held.includes(id)) faults.push(`updateTrack(${id}) for a track it does not have`);
    }
  }
  return { held: [...held].sort(), faults };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an engine constructor that fails', () => {
  it('leaves the arrangement unattached and unfollowed', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const bad = recordingAdapter();
    bad.setTracks = () => {
      throw new Error('boom');
    };
    expect(() => new EditorEngine({ adapter: bad, arrangement, sampleRate: SAMPLE_RATE })).toThrow(
      'boom'
    );

    const good = recordingAdapter();
    new EditorEngine({ adapter: good, arrangement, sampleRate: SAMPLE_RATE });
    expect(warn).not.toHaveBeenCalled(); // no "one engine at a time": the first never attached

    good.reset();
    bad.reset();
    expect(() => arrangement.moveClip('a1', 1000 / SAMPLE_RATE)).not.toThrow();
    expect(good.calls.map((c) => c.method)).toEqual(['updateTrack']);
    expect(bad.calls).toEqual([]); // the failed engine is not following
  });
});

describe('an engine that cannot attach', () => {
  it('leaves the arrangement exactly as it was, and unattached', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE }).dispose();
    arrangement.addTrack(track('C', [clip('c1', 48000)]), { undoable: true });
    const tracks = arrangement.getTracks();
    const version = arrangement.tracksVersion;
    const listener = vi.fn();
    arrangement.subscribe(listener);

    const broken = recordingAdapter();
    broken.setMusicalTime = (time) => {
      if (time) throw new Error('tempo map broke');
    };
    expect(
      () => new EditorEngine({ adapter: broken, arrangement, sampleRate: SAMPLE_RATE })
    ).toThrow('tempo map broke');

    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.tracksVersion).toBe(version);
    expect(listener).not.toHaveBeenCalled();
    expect(arrangement.canUndo).toBe(true);
    // Not attached: the next engine is the only one.
    expect(() => arrangement.moveClip('a1', 1000 / SAMPLE_RATE)).not.toThrow();
    new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });
    expect(warn).not.toHaveBeenCalled();
    expect(loaded(arrangement)[2].clips[0].startBeat).toBe(2);
  });
});

describe('two engines on one arrangement', () => {
  it('disposing the first after the second attached leaves the second its time base', () => {
    const arrangement = createArrangement();
    const first = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });
    new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE, bpm: 120 });
    first.dispose();
    arrangement.addTrack(track('A', [clip('a1', 48000)]));
    expect(loaded(arrangement)[0].clips[0].startBeat).toBe(2);
  });
});

describe('changes delivered later than they were made', () => {
  /** Runs `changes` from inside a statechange listener, once, during the delivery of a first change. */
  function fromInsideAListener(changes: (engine: EditorEngine) => void, incremental = true) {
    const adapter = recordingAdapter({ incremental });
    const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    let done = false;
    engine.on('statechange', () => {
      if (done) return;
      done = true;
      changes(engine);
    });
    engine.setTrackVolume('A', 0.5);
    return { adapter, engine };
  }

  const sequences: Array<[string, (engine: EditorEngine) => void]> = [
    [
      'setTracks then addTrack',
      (e) => {
        e.setTracks([track('X', [])]);
        e.addTrack(track('Y', []));
      },
    ],
    [
      'an undo that changes the set, then addTrack',
      (e) => {
        e.removeTrack('B');
        e.undo();
        e.addTrack(track('Y', []));
      },
    ],
    [
      'addTrack then removeTrack of it',
      (e) => {
        e.addTrack(track('Y', []));
        e.removeTrack('Y');
      },
    ],
    [
      'updateTrack then removeTrack of it',
      (e) => {
        e.updateTrack('B', track('B', [clip('b9', 0)]));
        e.removeTrack('B');
      },
    ],
    [
      'addTrack then an edit of it then another addTrack',
      (e) => {
        e.addTrack(track('Y', [clip('y1', 0)]));
        e.moveClip('y1', 1000 / SAMPLE_RATE);
        e.addTrack(track('Z', []));
      },
    ],
    [
      'addTrack, its undo, and addTrack again',
      (e) => {
        e.addTrack(track('Y', []));
        e.undo();
        e.addTrack(track('Y', []));
      },
    ],
    [
      'removeTrack, its undo, and removeTrack again',
      (e) => {
        e.removeTrack('B');
        e.undo();
        e.removeTrack('B');
      },
    ],
    [
      'removeTrack then addTrack of the same id',
      (e) => {
        e.removeTrack('B');
        e.addTrack(track('B', [clip('b2', 0)]));
      },
    ],
  ];

  it.each(sequences)(
    '%s: the adapter ends with the arrangement’s tracks and is never told about a track twice',
    (_, changes) => {
      const { adapter, engine } = fromInsideAListener(changes);
      const { held, faults } = replay(adapter);
      expect(faults).toEqual([]);
      expect(held).toEqual(
        engine
          .getState()
          .tracks.map((t) => t.id)
          .sort()
      );
    }
  );

  it.each(sequences)('%s: the same with an adapter that has setTracks only', (_, changes) => {
    const { adapter, engine } = fromInsideAListener(changes, false);
    expect(replay(adapter).held).toEqual(
      engine
        .getState()
        .tracks.map((t) => t.id)
        .sort()
    );
  });

  // Once the adapter has been sent every track, the changes from before that
  // moment are already in what it was sent: no second rebuild, no resend.
  it.each([
    [
      'two setTracks',
      (e: EditorEngine) => {
        e.setTracks([track('X', [])]);
        e.setTracks([track('Y', [])]);
      },
      ['Y'],
    ],
    [
      'setTracks then an edit',
      (e: EditorEngine) => {
        e.setTracks([track('X', [clip('x1', 0)])]);
        e.moveClip('x1', 1000 / SAMPLE_RATE);
      },
      ['X'],
    ],
    [
      'a track added and removed, then an edit and its undo',
      (e: EditorEngine) => {
        e.addTrack(track('Y', []));
        e.removeTrack('Y');
        e.moveClip('a1', 1000 / SAMPLE_RATE);
        e.undo();
      },
      ['A', 'B'],
    ],
  ] as const)(
    '%s: the adapter is sent every track once, and nothing after',
    (_, changes, expected) => {
      const { adapter } = fromInsideAListener(changes);
      const trackCalls = adapter.calls.filter((c) => c.method !== 'setTrackVolume');
      expect(trackCalls.map((c) => c.method)).toEqual(['setTracks', 'setTracks']);
      // The first is the fixture, from before the listener ran.
      expect((adapter.rawCalls[2].args[0] as ClipTrack[]).map((t) => t.id)).toEqual(expected);
    }
  );

  // Only a change that is followed by ANOTHER track change before it is
  // delivered costs a full send. One edit from inside a listener is still the
  // current state when it is delivered, and goes as the small update.
  const singleEdits: Array<[string, (engine: EditorEngine) => void, string[]]> = [
    ['a move', (e: EditorEngine) => void e.moveClip('b1', 500 / SAMPLE_RATE), ['updateTrack']],
    ['an addTrack', (e: EditorEngine) => e.addTrack(track('Y', [])), ['addTrack']],
    ['a removeTrack', (e: EditorEngine) => e.removeTrack('B'), ['removeTrack']],
    [
      'a move and a fader',
      (e: EditorEngine) => {
        e.moveClip('b1', 500 / SAMPLE_RATE);
        e.setTrackPan('B', 0.5);
      },
      ['updateTrack', 'setTrackPan'],
    ],
  ];

  it.each(singleEdits)(
    'one track edit from inside a listener (%s) is sent as itself, with no full send',
    (_, change, expected) => {
      const { adapter } = fromInsideAListener(change);
      // [setTracks (the fixture), setTrackVolume (the outer change), ...]
      expect(adapter.calls.slice(2).map((c) => c.method)).toEqual(expected);
    }
  );

  it('a full send that fails is not taken as done: the changes after it still reach the adapter', () => {
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    const setTracks = adapter.setTracks.bind(adapter);
    let failures = 1;
    adapter.setTracks = (tracks) => {
      if (failures-- > 0) throw new Error('boom');
      setTracks(tracks);
    };
    let done = false;
    engine.on('statechange', () => {
      if (done) return;
      done = true;
      engine.setTracks([track('X', [])]);
      engine.addTrack(track('Y', []));
    });
    expect(() => engine.setTrackVolume('A', 0.5)).toThrow('boom');
    expect(replay(adapter).held).toEqual(['X', 'Y']);
  });

  it('an engine built during a delivery is not told about changes from before it existed', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const late = recordingAdapter();
    let built = false;
    arrangement.subscribe(() => {
      if (built) return;
      built = true;
      arrangement.removeTrack('A');
      arrangement.removeTrack('B');
      arrangement.removeTrack('C');
      new EditorEngine({ adapter: late, arrangement, sampleRate: SAMPLE_RATE });
    });
    arrangement.addTrack(track('C', []));
    expect(arrangement.getTracks()).toEqual([]);
    expect(late.calls).toEqual([]);
  });

  it('each of those changes is still one statechange, in order', () => {
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    const versions: number[] = [];
    let done = false;
    engine.on('statechange', (state) => {
      versions.push(state.tracksVersion);
      if (done) return;
      done = true;
      engine.setTracks([track('X', [])]);
      engine.addTrack(track('Y', []));
    });
    const start = engine.getState().tracksVersion;
    engine.setTrackVolume('A', 0.5);
    // The state a listener is handed is the engine's state when it is told.
    expect(versions).toEqual([start, start + 2, start + 2]);
  });

  it('a change made in the ordinary way after such a sequence is forwarded as usual', () => {
    const { adapter, engine } = fromInsideAListener((e) => {
      e.setTracks([track('X', [clip('x1', 0)])]);
      e.addTrack(track('Y', []));
    });
    adapter.reset();
    engine.moveClip('x1', 1000 / SAMPLE_RATE);
    engine.addTrack(track('Z', []));
    expect(adapter.calls.map((c) => c.method)).toEqual(['updateTrack', 'addTrack']);
  });
});

describe('skipAdapter when the arrangement call throws', () => {
  it('leaves no mark behind: the next change is sent to the adapter', () => {
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    adapter.reset();

    expect(() => engine.moveClip('a1', NaN, true)).toThrow();

    engine.moveClip('a1', 1000 / SAMPLE_RATE);
    expect(adapter.calls.map((c) => c.method)).toEqual(['updateTrack']);
  });
});

describe('mixer entries of tracks that are gone', () => {
  it('an entry is not in the current Map while only the redo state holds its track, and is not found again once a new step clears it', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.addTrack(track('C', [], { volume: 0.2 }), { undoable: true });
    arrangement.undo(); // only the redo stack holds C
    // Rule (#843): the current Map holds the current tracks only (the redo
    // state holds C's entry in its own Map); before, `true`.
    expect(arrangement.getMixer().has('C')).toBe(false);
    arrangement.moveClip('a1', 1000 / SAMPLE_RATE); // the redo stack is cleared
    expect(arrangement.getMixer().has('C')).toBe(false);
    arrangement.addTrack(track('C', [], { volume: 0.9 }), { undoable: true });
    expect(arrangement.getMixer().get('C')?.volume).toBe(0.9);
  });

  it('an entry is dropped when the undo limit evicts the last step that held its track', () => {
    const arrangement = createArrangement({ tracks: fixture(), undoLimit: 2 });
    arrangement.setTrackVolume('B', 0.2);
    arrangement.removeTrack('B');
    // Rule (#843): the current Map holds the current tracks only; the undo
    // step holds B's entry in its own Map. Before, `true` here and below.
    expect(arrangement.getMixer().has('B')).toBe(false);
    arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    expect(arrangement.getMixer().has('B')).toBe(false); // the removal is still undoable
    arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    expect(arrangement.getMixer().has('B')).toBe(false);
  });

  it('a commit that evicts a step drops the entry too', () => {
    const arrangement = createArrangement({ tracks: fixture(), undoLimit: 1 });
    arrangement.removeTrack('B');
    arrangement.beginTransaction();
    arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    arrangement.commitTransaction();
    expect(arrangement.getMixer().has('B')).toBe(false);
  });

  it('an entry is dropped when an aborted transaction was the only thing that held its track', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.beginTransaction();
    arrangement.addTrack(track('C', [], { volume: 0.2 }), { undoable: true });
    arrangement.abortTransaction();
    expect(arrangement.getMixer().has('C')).toBe(false);
    arrangement.addTrack(track('C', [], { volume: 0.9 }), { undoable: true });
    expect(arrangement.getMixer().get('C')?.volume).toBe(0.9);
  });

  it('an entry is dropped when its track was added and removed inside one transaction', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.beginTransaction();
    arrangement.addTrack(track('C', [], { volume: 0.2 }), { undoable: true });
    arrangement.removeTrack('C');
    arrangement.moveClip('a1', 100 / SAMPLE_RATE);
    arrangement.commitTransaction();
    expect(arrangement.getMixer().has('C')).toBe(false);
  });

  it('with no undo history at all (undoLimit 0), a removed track’s entry goes at once', () => {
    const arrangement = createArrangement({ tracks: fixture(), undoLimit: 0 });
    arrangement.removeTrack('B');
    expect(arrangement.canUndo).toBe(false);
    expect(arrangement.getMixer().has('B')).toBe(false);
  });

  it('setTracks keeps the mix of an id that is in the tracks it replaces, and of no other', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.setTrackVolume('A', 0.3);
    arrangement.setTrackVolume('B', 0.2);
    arrangement.removeTrack('B'); // B is held by the undo history only
    arrangement.setTracks([track('A', [], { volume: 1 }), track('B', [], { volume: 0.9 })]);
    expect(arrangement.getMixer().get('A')?.volume).toBe(0.3);
    expect(arrangement.getMixer().get('B')?.volume).toBe(0.9);
  });

  it('a setter for a removed track changes nothing, although its entry is kept for an undo', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.setTrackVolume('B', 0.2);
    arrangement.removeTrack('B');
    const mixer = arrangement.getMixer();
    const version = arrangement.mixerVersion;
    const listener = vi.fn();
    arrangement.subscribe(listener);

    arrangement.setTrackVolume('B', 0.9);

    expect(arrangement.getMixer()).toBe(mixer);
    expect(arrangement.mixerVersion).toBe(version);
    expect(listener).not.toHaveBeenCalled();
    arrangement.undo();
    expect(arrangement.getMixer().get('B')?.volume).toBe(0.2);
  });

  it('through the engine: a setter for a removed track still reaches the adapter, with no statechange', () => {
    const adapter = recordingAdapter();
    const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    engine.removeTrack('B');
    adapter.reset();
    const listener = vi.fn();
    engine.on('statechange', listener);
    engine.setTrackMute('B', true);
    expect(adapter.calls).toEqual([{ method: 'setTrackMute', args: ['B', true] }]);
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('a track that is given a new id', () => {
  it('takes its current mix with it', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.setTrackVolume('A', 0.3);
    arrangement.setTrackPan('A', -0.5);
    arrangement.updateTrack('A', (current) => ({ ...current, id: 'Z' }));
    expect(ids(arrangement)).toEqual(['Z', 'B']);
    expect(arrangement.getMixer().get('Z')).toEqual({
      volume: 0.3,
      muted: false,
      soloed: false,
      pan: -0.5,
      panLaw: 'auto',
    });
  });

  it('takes its current mix with it when a track object is given, whatever that object’s fields say', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.setTrackVolume('A', 0.3);
    arrangement.updateTrack('A', track('Z', [], { volume: 1 }));
    expect(arrangement.getMixer().get('Z')?.volume).toBe(0.3);
  });

  it('takes its mix with it also to an id whose removed track still has an entry', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.setTrackVolume('A', 0.3);
    arrangement.setTrackVolume('B', 0.2);
    arrangement.removeTrack('B'); // B's entry is kept for an undo
    arrangement.updateTrack('A', (current) => ({ ...current, id: 'B' }));
    expect(arrangement.getMixer().get('B')?.volume).toBe(0.3);
  });

  it('the old id’s entry goes when no state holds a track of that id any more', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.beginTransaction();
    arrangement.addTrack(track('C', [], { volume: 0.2 }));
    arrangement.updateTrack('C', (current) => ({ ...current, id: 'D' }));
    arrangement.commitTransaction();
    expect([...arrangement.getMixer().keys()].sort()).toEqual(['A', 'B', 'D']);
    // The same id entering again is a new track.
    arrangement.addTrack(track('C', [], { volume: 0.9 }));
    expect(arrangement.getMixer().get('C')?.volume).toBe(0.9);
  });

  it('the old id’s entry leaves the current Map; the undo step holds it in its own', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.setTrackVolume('A', 0.3);
    arrangement.updateTrack('A', (current) => ({ ...current, id: 'Z' }));
    // Rule (#843): the current Map holds the current tracks only; before, `true`.
    expect(arrangement.getMixer().has('A')).toBe(false);
  });

  it('undoing the change gives the old id its mix back', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.setTrackVolume('A', 0.3);
    arrangement.updateTrack('A', (current) => ({ ...current, id: 'Z' }));
    arrangement.undo();
    expect(ids(arrangement)).toEqual(['A', 'B']);
    expect(arrangement.getMixer().get('A')?.volume).toBe(0.3);
  });

  it('through the engine: the selected track id is cleared when it named the old id', () => {
    const engine = new EditorEngine({ sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    engine.selectTrack('A');
    engine.updateTrack('A', track('Z', []));
    expect(engine.getState().selectedTrackId).toBeNull();
  });

  it('through the engine: setTracks leaves the selected track id alone, as it always has', () => {
    const engine = new EditorEngine({ sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    engine.selectTrack('A');
    // A host empties the tracks and adds them again (the React provider does): the selection stays.
    engine.setTracks([]);
    expect(engine.getState().selectedTrackId).toBe('A');
    engine.addTrack(track('C', []));
    engine.setTempo(90);
    expect(engine.getState().selectedTrackId).toBe('A');
  });

  it('through the engine: the selected track id stays for an ordinary update', () => {
    const engine = new EditorEngine({ sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    engine.selectTrack('A');
    engine.updateTrack('A', track('A', []));
    expect(engine.getState().selectedTrackId).toBe('A');
  });

  it('through the engine: a selected id that never named a track survives updates and removals of other tracks', () => {
    const engine = new EditorEngine({ sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    engine.selectTrack('ghost');
    engine.updateTrack('A', track('A', []));
    engine.removeTrack('B');
    engine.undo();
    expect(engine.getState().selectedTrackId).toBe('ghost');
  });

  it('through the engine: after setTracks drops the selected track, updating or removing another track keeps it', () => {
    const engine = new EditorEngine({ sampleRate: SAMPLE_RATE });
    engine.setTracks(fixture());
    engine.selectTrack('A');
    engine.setTracks([track('B', [])]);
    engine.updateTrack('B', track('B', []));
    expect(engine.getState().selectedTrackId).toBe('A');
    engine.removeTrack('B');
    expect(engine.getState().selectedTrackId).toBe('A');
    engine.undo();
    expect(engine.getState().selectedTrackId).toBe('A');
    // Once it returns, removing it clears the selection.
    engine.setTracks(fixture());
    engine.removeTrack('A');
    expect(engine.getState().selectedTrackId).toBeNull();
  });
});

describe('the selected track of an engine whose app answers a change with another one', () => {
  const answered = (answer: (arrangement: Arrangement) => void) => {
    const arrangement = createArrangement({ tracks: [...fixture(), track('C', [])] });
    const engine = new EditorEngine({ sampleRate: SAMPLE_RATE, arrangement });
    engine.selectTrack('A');
    let isAnswered = false;
    arrangement.subscribe(() => {
      if (isAnswered) return;
      isAnswered = true;
      answer(arrangement);
    });
    return { arrangement, engine };
  };

  it.each<[string, (arrangement: Arrangement) => void]>([
    ['addTrack', (arrangement) => arrangement.addTrack(track('D', []))],
    ['setTracks', (arrangement) => arrangement.setTracks([...arrangement.getTracks()].reverse())],
    ['a volume', (arrangement) => arrangement.setTrackVolume('B', 0.5)],
    ['reorderTrack', (arrangement) => arrangement.reorderTrack('B', 0)],
  ])('%s, answered by its removal: none', (_name, change) => {
    const { arrangement, engine } = answered((own) => own.removeTrack('A'));
    change(arrangement);
    expect(engine.getState().selectedTrackId).toBeNull();
  });

  it('a change answered by an update of it and a setTracks without it: kept', () => {
    const { arrangement, engine } = answered((own) => {
      own.updateTrack('A', track('A', []));
      own.setTracks([track('B', [])]);
    });
    arrangement.setTrackVolume('B', 0.5);
    expect(engine.getState().selectedTrackId).toBe('A');
  });

  it('a change answered by its removal and its return: kept', () => {
    const { arrangement, engine } = answered((own) => {
      own.removeTrack('A');
      own.addTrack(track('A', []));
    });
    arrangement.setTrackVolume('B', 0.5);
    expect(engine.getState().selectedTrackId).toBe('A');
  });

  it('a removal of another track, answered by a setTracks without it: kept', () => {
    const { arrangement, engine } = answered((own) => own.setTracks([track('B', [])]));
    arrangement.removeTrack('C');
    expect(engine.getState().selectedTrackId).toBe('A');
  });
});

describe('removedTrackIds of a change', () => {
  /** What each change says, as `type` or `type: ids`. */
  const told = (arrangement: Arrangement) => {
    const seen: string[] = [];
    arrangement.subscribe(({ type, removedTrackIds }) =>
      seen.push(removedTrackIds ? type + ': ' + removedTrackIds.join() : type)
    );
    return seen;
  };

  it('are the track of a removal, the old id of a new one, and what an undo, a redo or an abort takes', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const seen = told(arrangement);
    arrangement.updateTrack('A', track('Z', []));
    arrangement.undo();
    arrangement.redo();
    arrangement.removeTrack('Z');
    arrangement.undo();
    arrangement.beginTransaction();
    arrangement.addTrack(track('C', []), { undoable: true });
    arrangement.addTrack(track('D', []), { undoable: true });
    arrangement.abortTransaction();
    expect(seen).toEqual([
      'update: A',
      'restore: Z',
      'restore: A',
      'remove: Z',
      'restore',
      'add',
      'add',
      'restore: C,D',
    ]);
  });

  it('are absent when no track went, and for a track that setTracks left out', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const seen = told(arrangement);
    arrangement.updateTrack('A', track('A', []));
    arrangement.reorderTrack('A', 1);
    arrangement.setTrackVolume('A', 0.5);
    arrangement.setTracks([track('A', [])]);
    expect(seen).toEqual(['update', 'reorder', 'mixer', 'set']);
  });

  it('are those of the change, for a subscriber told after another one answered it', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    let isAnswered = false;
    arrangement.subscribe(() => {
      if (isAnswered) return;
      isAnswered = true;
      arrangement.removeTrack('B');
      arrangement.addTrack(track('A', []));
    });
    const seen = told(arrangement);
    arrangement.removeTrack('A');
    expect(seen).toEqual(['remove: A', 'remove: B', 'add']);
  });

  it('cannot be changed by a subscriber', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    let ids: readonly string[] | undefined;
    arrangement.subscribe((change) => (ids = change.removedTrackIds));
    arrangement.removeTrack('A');
    expect(Object.isFrozen(ids)).toBe(true);
  });
});

describe('a transaction that ends where it began', () => {
  it('adds no step: a track added and then removed for good inside it', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.beginTransaction();
    arrangement.addTrack(track('C', []));
    arrangement.removeTrack('C', { undoable: false });
    arrangement.commitTransaction();
    expect(arrangement.canUndo).toBe(false);
  });

  it('still adds a step when the tracks are in another order', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.beginTransaction();
    arrangement.reorderTrack('A', 1);
    arrangement.commitTransaction();
    expect(arrangement.canUndo).toBe(true);
  });
});

describe('another engine takes over', () => {
  const engineFor = (arrangement: Arrangement) =>
    new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE, bpm: 120 });

  it('changes no state, and nobody is told', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    arrangement.moveClip('a2', 1);
    engineFor(arrangement).dispose();
    const tracks = arrangement.getTracks();
    const version = arrangement.tracksVersion;
    const listener = vi.fn();
    arrangement.subscribe(listener);
    engineFor(arrangement);
    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.tracksVersion).toBe(version);
    expect(listener).not.toHaveBeenCalled();
  });

  it('a tempo change after it moves the undo and redo states and a transaction too', () => {
    const startOf = (arrangement: Arrangement, clipId: string) =>
      loaded(arrangement)
        .flatMap(({ clips }) => clips)
        .find(({ id }) => id === clipId)?.start;
    const arrangement = createArrangement({ tracks: fixture() }); // a2 at 2 s, b1 at 0
    arrangement.moveClip('a2', 1);
    arrangement.moveClip('b1', 1);
    arrangement.undo();
    const second = engineFor(arrangement);
    second.setTempo(60);
    second.redo();
    expect(startOf(arrangement, 'b1')).toBe(2);
    second.undo();
    second.undo();
    expect(startOf(arrangement, 'a2')).toBe(4);
    arrangement.beginTransaction();
    arrangement.moveClip('a2', 1);
    arrangement.setMusicalTime({ tempos: [], meters: [] });
    arrangement.abortTransaction();
    expect(startOf(arrangement, 'a2')).toBe(2);
  });

  it('states go on sharing a clip they hold in two track objects (#996)', () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 48000)])] });
    const engine = engineFor(arrangement);
    // The undo state holds the track from before a2: another track object, the same a1.
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [...t.clips, clip('a2', 144000)] }));
    engine.setTempo(60);
    const a1 = loaded(arrangement)[0].clips[0];
    expect(a1.startBeat).toBe(2);
    arrangement.undo();
    expect(loaded(arrangement)[0].clips[0]).toBe(a1);
    arrangement.redo();
    arrangement.undo(); // a2 is in the redo state only
    arrangement.removeClip('a2', { undoable: false });
    expect(arrangement.canRedo).toBe(false);
  });

  it('a clip added over an older one of its id then leaves no undo that changes nothing (#996)', () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 48000)])] });
    const engine = engineFor(arrangement);
    arrangement.addClip('A', clip('a2', 144000)); // not an undo step
    arrangement.removeClip('a2'); // a step: a2 is in the undo state only
    engine.setTempo(60);
    expect(arrangement.canUndo).toBe(true);
    arrangement.addClip('A', clip('a2', 480000)); // the older a2 goes from every state first
    expect(arrangement.canUndo).toBe(false);
  });
});

describe('a disposed engine', () => {
  it('does not ask its adapter for a tempo change', () => {
    const adapter = recordingAdapter({ timed: true });
    const arrangement = createArrangement({ tracks: fixture() });
    const engine = new EditorEngine({ adapter, arrangement, sampleRate: SAMPLE_RATE });
    engine.dispose();
    adapter.reset();
    engine.setTempo(90);
    engine.moveClip('a1', 1000 / SAMPLE_RATE, true);
    expect(adapter.calls).toEqual([]);
    expect(engine.getState().bpm).toBe(120);
  });
});
