/**
 * What the adapter is called with when the tracks that are there change by more
 * than one `addTrack` or `removeTrack`: an undo, a redo or an abort that brings
 * tracks back or takes some away, and a track that is given a new id. A track
 * that plays the same gets no call: its effects would be silent for a moment.
 */
import { describe, it, expect } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, PlayoutTrack } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import { EditorEngine } from '../EditorEngine';
import { recordingAdapter } from './helpers/recordingAdapter';
import type { RecordingAdapterOptions } from './helpers/recordingAdapter';
import { fakeTake } from './helpers/fakeTake';

const clip = (id: string, start = 0): AudioClip => ({
  id,
  start,
  duration: 1,
  offset: 0,
  sourceDuration: 2,
  gain: 1,
});
const track = (id: string, fields: Partial<ClipTrack> = {}): ClipTrack => ({
  ...createTrack({ name: id, clips: [clip(`${id}1`)] }),
  ...fields,
  id,
});

interface Model {
  readonly tracks: Map<string, PlayoutTrack>;
  /** The ids that could be heard after each call. */
  readonly heard: string[][];
}

/** Also keeps the tracks the adapter has, and refuses a call about one it does not have. */
function setup(tracks: ClipTrack[], options: RecordingAdapterOptions = {}) {
  const adapter = recordingAdapter(options);
  const model: Model = { tracks: new Map(), heard: [] };
  const known = (id: string): PlayoutTrack => {
    const found = model.tracks.get(id);
    if (!found) throw new Error(`told of ${id}, which it does not have`);
    return found;
  };
  const apply: Record<string, (...args: never[]) => void> = {
    setTracks: (all: readonly PlayoutTrack[]) => {
      model.tracks.clear();
      for (const one of all) model.tracks.set(one.id, one);
    },
    addTrack: (one: PlayoutTrack) => {
      if (model.tracks.has(one.id)) throw new Error(`given ${one.id} twice`);
      model.tracks.set(one.id, one);
    },
    removeTrack: (id: string) => {
      known(id);
      model.tracks.delete(id);
    },
    updateTrack: (id: string, one: PlayoutTrack) => {
      known(id);
      model.tracks.set(id, one);
    },
    setTrackSolo: (id: string, soloed: boolean) =>
      void model.tracks.set(id, { ...known(id), soloed }),
    setTrackMute: (id: string, muted: boolean) =>
      void model.tracks.set(id, { ...known(id), muted }),
    setTrackVolume: (id: string, volume: number) =>
      void model.tracks.set(id, { ...known(id), volume }),
  };
  const methods = adapter as unknown as Record<string, (...args: unknown[]) => void>;
  for (const [name, change] of Object.entries(apply)) {
    const record = methods[name];
    if (!record) continue;
    methods[name] = (...args) => {
      record(...args);
      change(...(args as never[]));
      const all = [...model.tracks.values()];
      const isSolo = all.some((t) => t.soloed);
      model.heard.push(all.filter((t) => !t.muted && (t.soloed || !isSolo)).map((t) => t.id));
    };
  }
  const arrangement = createArrangement({ tracks });
  const engine = new EditorEngine({ adapter, arrangement });
  const forget = () => {
    adapter.reset();
    model.heard.length = 0;
  };
  forget();
  /** Each call as its method and the track it names. */
  const calls = () =>
    adapter.calls.map(({ method, args }) => {
      const [first] = args as [string | { id: string } | readonly { id: string }[]];
      if (Array.isArray(first)) return `${method} ${first.map((t) => t.id).join(' ')}`;
      return `${method} ${typeof first === 'string' ? first : (first as { id: string }).id}`;
    });
  const transaction = (edit: () => void) => {
    arrangement.beginTransaction();
    edit();
    arrangement.commitTransaction();
    forget();
  };
  /** The adapter has what the engine plays. */
  const expectInStep = () => {
    const wanted = new Map(engine.getState().tracks.map((t) => [t.id, t]));
    expect([...model.tracks.keys()].sort()).toEqual([...wanted.keys()].sort());
    for (const [id, one] of model.tracks) {
      const { clips, volume, muted, soloed } = wanted.get(id)!;
      expect(one).toMatchObject({ clips, volume, muted, soloed });
    }
  };
  return { adapter, arrangement, engine, model, forget, calls, transaction, expectInStep };
}

const undoable = { undoable: true } as const;

describe('an undo that changes which tracks are there', () => {
  it('of a removal: the track is added and the others get no call', () => {
    const { arrangement, calls, forget, expectInStep } = setup([
      track('A'),
      track('B'),
      track('C'),
    ]);
    arrangement.removeTrack('A');
    forget();
    arrangement.undo();
    expect(calls()).toEqual(['addTrack A']);
    expectInStep();
    forget();
    arrangement.redo();
    expect(calls()).toEqual(['removeTrack A']);
    expectInStep();
  });

  it('of an addition: the track is removed and the others get no call', () => {
    const { arrangement, calls, forget, expectInStep } = setup([track('A'), track('B')]);
    arrangement.addTrack(track('C'), undoable);
    forget();
    arrangement.undo();
    expect(calls()).toEqual(['removeTrack C']);
    forget();
    arrangement.redo();
    expect(calls()).toEqual(['addTrack C']);
    expectInStep();
  });

  it('of several edits: what came, what differs, what went, and not the track that stayed', () => {
    const { arrangement, calls, transaction, expectInStep } = setup([
      track('A'),
      track('B'),
      track('C'),
    ]);
    transaction(() => {
      arrangement.removeTrack('A');
      arrangement.moveClip('B1', 1);
      arrangement.addTrack(track('D'), undoable);
      arrangement.reorderTrack('C', 0);
    });
    arrangement.undo();
    expect(calls()).toEqual(['addTrack A', 'updateTrack B', 'removeTrack D']);
    expectInStep();
  });

  it('of an aborted transaction', () => {
    const { arrangement, calls, forget, expectInStep } = setup([track('A'), track('B')]);
    arrangement.beginTransaction();
    arrangement.removeTrack('A');
    forget();
    arrangement.abortTransaction();
    expect(calls()).toEqual(['addTrack A']);
    expectInStep();
  });

  it('to no track at all and back', () => {
    const { arrangement, calls, forget, expectInStep } = setup([]);
    arrangement.addTrack(track('A'), undoable);
    forget();
    arrangement.undo();
    arrangement.redo();
    expect(calls()).toEqual(['removeTrack A', 'addTrack A']);
    expectInStep();
  });

  // An undo takes the tempo back in a step of its own, so only an abort does both.
  it('of an aborted transaction with a tempo: every track that stays is sent', () => {
    const { arrangement, calls, forget, expectInStep } = setup([
      track('A'),
      track('B'),
      track('C'),
    ]);
    arrangement.beginTransaction();
    arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] }, undoable);
    arrangement.removeTrack('A');
    arrangement.setTrackVolume('B', 0.5);
    arrangement.addTrack(track('D'), undoable);
    forget();
    arrangement.abortTransaction();
    expect(calls()).toEqual([
      'addTrack A',
      'updateTrack B',
      'updateTrack C',
      'setTrackVolume B',
      'removeTrack D',
    ]);
    expectInStep();
  });

  it('with a take: the track it records onto stays muted', () => {
    const { arrangement, calls, model, transaction, expectInStep } = setup([
      track('A'),
      track('B'),
      track('C'),
    ]);
    transaction(() => {
      arrangement.removeTrack('A');
      arrangement.moveClip('B1', 1);
    });
    arrangement.addTake(fakeTake('B').take);
    model.heard.length = 0;
    arrangement.undo();
    expect(calls().slice(-2)).toEqual(['addTrack A', 'updateTrack B']);
    expect(model.heard.flat()).not.toContain('B');
    expectInStep();
  });
});

describe('the mix of an undo that changes which tracks are there', () => {
  it('a returned track comes with its mix, and the setters follow for the others', () => {
    const { arrangement, calls, transaction, expectInStep } = setup([track('A'), track('B')]);
    arrangement.setTrackVolume('A', 0.5);
    transaction(() => {
      arrangement.removeTrack('A');
      arrangement.setTrackVolume('B', 0.25);
    });
    arrangement.undo();
    expect(calls()).toEqual(['addTrack A', 'setTrackVolume B']);
    expectInStep();
  });

  it('of an aborted transaction with a time signature, which changes no track: the setter alone', () => {
    const { arrangement, calls, forget, expectInStep } = setup([track('A')]);
    arrangement.beginTransaction();
    arrangement.setMusicalTime(
      { tempos: [], meters: [{ beat: 0, numerator: 3, denominator: 4 }] },
      undoable
    );
    arrangement.setTrackVolume('A', 0.5);
    forget();
    arrangement.abortTransaction();
    expect(calls()).toEqual(['setTrackVolume A']);
    expectInStep();
  });

  const others = ['X', 'Y'];
  it.each<[string, ClipTrack[], (own: ReturnType<typeof createArrangement>) => void]>([
    [
      'one soloed track for another',
      [track('S', { soloed: true })],
      (own) => {
        own.addTrack(track('T', { soloed: true }), undoable);
        own.removeTrack('S');
      },
    ],
    [
      'a soloed track that goes for one that stays',
      [track('S'), track('T')],
      (own) => {
        own.addTrack(track('U', { soloed: true }), undoable);
        own.setTrackSolo('S', false);
      },
    ],
    [
      'a soloed track that goes for one that stays and has other clips',
      [track('S'), track('T')],
      (own) => {
        own.addTrack(track('U', { soloed: true }), undoable);
        own.setTrackSolo('S', false);
        own.moveClip('S1', 1);
      },
    ],
    [
      'a soloed track that stays for one that comes, with other clips',
      [track('S'), track('T')],
      (own) => {
        own.setTrackSolo('T', true);
        own.moveClip('T1', 1);
        own.removeTrack('S');
      },
    ],
  ])('%s: at no moment are the others heard', (_, soloable, edit) => {
    const { arrangement, model, transaction, expectInStep } = setup([
      ...soloable,
      ...others.map((id) => track(id)),
    ]);
    arrangement.setTrackSolo('S', true);
    transaction(() => edit(arrangement));
    arrangement.undo();
    expectInStep();
    arrangement.redo();
    expectInStep();
    expect(model.heard.length).toBeGreaterThan(2);
    for (const heard of model.heard) {
      expect(heard).not.toEqual([]);
      for (const id of others) expect(heard).not.toContain(id);
    }
  });
});

describe('an adapter without all of the track methods', () => {
  it.each(['addTrack', 'removeTrack'] as const)('without %s: one setTracks', (method) => {
    const { adapter, arrangement, calls, transaction, expectInStep } = setup([
      track('A'),
      track('B'),
    ]);
    transaction(() => {
      arrangement.removeTrack('A');
      arrangement.addTrack(track('C'), undoable);
    });
    delete adapter[method];
    arrangement.undo();
    expect(calls()).toEqual(['setTracks A B']);
    expectInStep();
  });

  it('with a removeTrack that is null, in plain JavaScript: one setTracks', () => {
    const { adapter, arrangement, calls, forget } = setup([track('A'), track('B')]);
    arrangement.addTrack(track('C'), undoable);
    forget();
    Object.assign(adapter, { removeTrack: null });
    arrangement.undo();
    expect(calls()).toEqual(['setTracks A B']);
  });

  it('without updateTrack: one setTracks when a track that stays differs, and nothing after it', () => {
    const { adapter, arrangement, calls, transaction, expectInStep } = setup([
      track('A'),
      track('B'),
      track('C'),
    ]);
    transaction(() => {
      arrangement.moveClip('B1', 1);
      arrangement.moveClip('C1', 1);
      arrangement.addTrack(track('D'), undoable);
    });
    delete adapter.updateTrack;
    arrangement.undo();
    expect(calls()).toEqual(['setTracks A B C']);
    expectInStep();
  });

  it('without updateTrack: the removal alone when the others play the same', () => {
    const { adapter, arrangement, calls, forget } = setup([track('A'), track('B')]);
    arrangement.addTrack(track('C'), undoable);
    forget();
    delete adapter.updateTrack;
    arrangement.undo();
    expect(calls()).toEqual(['removeTrack C']);
  });

  it('without updateTrack and a setter for the pan law: the track that went is not removed twice', () => {
    const { adapter, arrangement, calls, transaction, expectInStep } = setup(
      [track('A'), track('B')],
      { panLaw: false }
    );
    transaction(() => {
      arrangement.setTrackPanLaw('A', 'stereo');
      arrangement.addTrack(track('C'), undoable);
    });
    delete adapter.updateTrack;
    arrangement.undo();
    expect(calls()).toEqual(['setTracks A B']);
    expectInStep();
  });
});

describe('an adapter that throws in the middle of such an undo', () => {
  it.each(['addTrack', 'updateTrack', 'setTrackVolume', 'removeTrack'] as const)(
    'in %s: the next change sends every track',
    (method) => {
      const { adapter, arrangement, calls, forget, transaction, expectInStep } = setup([
        track('A'),
        track('B'),
        track('C'),
      ]);
      transaction(() => {
        arrangement.removeTrack('A');
        arrangement.moveClip('B1', 1);
        arrangement.setTrackVolume('C', 0.5);
        arrangement.addTrack(track('D'), undoable);
      });
      const own = adapter as unknown as Record<string, () => void>;
      const works = own[method];
      own[method] = () => {
        throw new Error('adapter');
      };
      expect(() => arrangement.undo()).toThrow('adapter');
      own[method] = works;
      forget();
      arrangement.moveClip('C1', 1);
      expect(calls()).toEqual(['setTracks A B C']);
      expectInStep();
      forget();
      arrangement.moveClip('C1', 1);
      expect(calls()).toEqual(['updateTrack C']);
    }
  );
});

describe('a track that is given a new id', () => {
  it('is added under it and removed under the old one; the others get no call', () => {
    const { arrangement, calls, forget, expectInStep } = setup([track('A'), track('B')]);
    arrangement.setTrackVolume('A', 0.5);
    forget();
    arrangement.updateTrack('A', (current) => ({ ...current, id: 'Z' }));
    expect(calls()).toEqual(['addTrack Z', 'removeTrack A']);
    expectInStep();
    forget();
    arrangement.undo();
    expect(calls()).toEqual(['addTrack A', 'removeTrack Z']);
    expectInStep();
  });

  it('soloed: at no moment are the others heard', () => {
    const { arrangement, model } = setup([track('A', { soloed: true }), track('B')]);
    arrangement.updateTrack('A', (current) => ({ ...current, id: 'Z' }));
    expect(model.heard).toEqual([['A', 'Z'], ['Z']]);
  });

  it.each(['addTrack', 'removeTrack'] as const)(
    'for an adapter without %s: one setTracks',
    (method) => {
      const { adapter, arrangement, calls, expectInStep } = setup([track('A'), track('B')]);
      delete adapter[method];
      arrangement.updateTrack('A', (current) => ({ ...current, id: 'Z' }));
      expect(calls()).toEqual(['setTracks Z B']);
      expectInStep();
    }
  );
});
