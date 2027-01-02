/**
 * What the adapter is called with for `arrangement.setTracks()`: what differs
 * from the tracks before. A track that plays the same gets no call, so it plays
 * on with its effects, also when an app calls it at every frame.
 */
import { describe, it, expect } from 'vitest';
import type {
  AudioClip,
  ClipTrack,
  LoadingClip,
  MidiClip,
  PlayoutTrack,
} from '@waveform-playlist/core';
import { createArrangement } from '../index';
import { EditorEngine } from '../EditorEngine';
import { clip, setupModel as setup, track } from './helpers/modelAdapter';
import { fakeTake } from './helpers/fakeTake';
import { recordingAdapter } from './helpers/recordingAdapter';

/** Not a plain object, like the browser's. */
class Audio {
  readonly duration = 2;
  readonly sampleRate = 48000;
  constructor(readonly numberOfChannels: number) {}
}
const buffer = (channels = 1) => new Audio(channels) as unknown as AudioBuffer;
const withClip = (one: ClipTrack, change: Partial<AudioClip>): ClipTrack => ({
  ...one,
  clips: [{ ...one.clips[0], ...change } as AudioClip, ...one.clips.slice(1)],
});
const notes = (note = 60) => [
  { midi: note, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 },
];
const midi = (id: string, note = 60): ClipTrack =>
  ({
    ...track(id),
    kind: 'midi',
    clips: [
      { id: `${id}1`, startBeat: 0, durationBeats: 1, offsetBeats: 0, midiNotes: notes(note) },
    ] as unknown as MidiClip[],
  }) as ClipTrack;
const three = () => [track('A'), track('B'), track('C')];

describe('setTracks: a track that plays the same gets no call', () => {
  it.each<[string, (arrangement: ReturnType<typeof createArrangement>) => void]>([
    ['the tracks it has', (own) => own.setTracks(own.getTracks())],
    ['copies of them', (own) => own.setTracks([track('A'), midi('M'), track('B')])],
    ['in another order', (own) => own.setTracks([...own.getTracks()].reverse())],
    [
      'with another name',
      (own) => own.setTracks(own.getTracks().map((t) => ({ ...t, name: 'x' }))),
    ],
    [
      'with a field that is undefined',
      (own) =>
        own.setTracks(
          own.getTracks().map((t) => ({
            ...t,
            clips: t.clips.map((c) => ({ ...c, fadeIn: undefined }) as AudioClip),
          }))
        ),
    ],
  ])('%s', (_name, set) => {
    const { arrangement, calls, expectInStep } = setup([track('A'), midi('M'), track('B')]);
    set(arrangement);
    expect(calls()).toEqual([]);
    expectInStep();
  });

  it('a fade that is another object with the same values, and not one that differs', () => {
    const faded = (duration: number) =>
      withClip(track('A'), { fadeIn: { duration, type: 'linear' } });
    const { arrangement, calls } = setup([faded(0.1), track('B')]);
    arrangement.setTracks([faded(0.1), track('B')]);
    expect(calls()).toEqual([]);
    arrangement.setTracks([faded(0.2), track('B')]);
    expect(calls()).toEqual(['updateTrack A']);
    arrangement.setTracks([track('A'), track('B')]);
    expect(calls()).toEqual(['updateTrack A', 'updateTrack A']);
  });

  it('a loading clip comes, goes or changes', () => {
    const loading = (name: string) => ({ id: 'L', src: 'x.wav', start: 5, name }) as LoadingClip;
    const { arrangement, calls } = setup(three());
    const set = (clips: LoadingClip[]) =>
      arrangement.setTracks([{ ...track('A'), clips: [clip('A1'), ...clips] }, track('B')]);
    arrangement.setTracks([track('A'), track('B')]);
    expect(calls()).toEqual(['removeTrack C']);
    set([loading('one')]);
    set([loading('two')]);
    set([]);
    expect(calls()).toEqual(['removeTrack C']);
  });

  it('the mix it is given: the track keeps the one it has', () => {
    const { arrangement, calls, model, expectInStep } = setup(three());
    arrangement.setTrackVolume('A', 0.4);
    arrangement.setTracks([
      { ...track('A'), volume: 1, muted: true, soloed: true, pan: 1 },
      track('B'),
    ]);
    expect(calls()).toEqual(['setTrackVolume A', 'removeTrack C']);
    expect(model.tracks.get('A')).toMatchObject({ volume: 0.4, muted: false });
    expectInStep();
  });
});

describe('setTracks: what differs', () => {
  it.each<[string, Partial<AudioClip>]>([
    ['start', { start: 3, startBeat: undefined }],
    ['offset', { offset: 0.5 }],
    ['duration', { duration: 0.5 }],
    ['gain', { gain: 0.5 }],
    ['audio', { audioBuffer: buffer() }],
  ])('the %s of a clip: that track alone', (_name, change) => {
    const { arrangement, calls, expectInStep } = setup(three());
    arrangement.setTracks([track('A'), withClip(track('B'), change), track('C')]);
    expect(calls()).toEqual(['updateTrack B']);
    expectInStep();
  });

  it('one note of a MIDI clip', () => {
    const { arrangement, calls } = setup([midi('M'), track('B')]);
    arrangement.setTracks([midi('M', 62), track('B')]);
    expect(calls()).toEqual(['updateTrack M']);
  });

  it('audio with the same length is other audio', () => {
    const of = (audio: AudioBuffer) => withClip(track('A'), { audioBuffer: audio });
    const { arrangement, calls } = setup([of(buffer()), track('B')]);
    arrangement.setTracks([of(buffer()), track('B')]);
    expect(calls()).toEqual(['updateTrack A']);
  });

  it('the kind of a track', () => {
    const { arrangement, calls, expectInStep } = setup(three());
    arrangement.setTracks([midi('A'), track('B'), track('C')]);
    expect(calls()).toEqual(['updateTrack A']);
    expectInStep();
  });

  it('the order of the clips, and how many there are', () => {
    const two = (...ids: string[]) => ({
      ...track('A'),
      clips: ids.map((id) => clip(id, id === 'x' ? 0 : 3)),
    });
    const { arrangement, calls, forget } = setup([two('x', 'y'), track('B')]);
    arrangement.setTracks([two('x'), track('B')]);
    expect(calls()).toEqual(['updateTrack A']);
    forget();
    arrangement.setTracks([{ ...track('A'), clips: [] }, track('B')]);
    expect(calls()).toEqual(['updateTrack A']);
  });

  it('a field of an app, also one that goes round in a circle', () => {
    const circle: Record<string, unknown> = {};
    circle.self = circle;
    const own = (extra: unknown) => ({ ...track('A'), extra }) as ClipTrack;
    const { arrangement, calls, forget } = setup([own(circle), track('B')]);
    arrangement.setTracks([own(circle), track('B')]);
    expect(calls()).toEqual([]);
    const other: Record<string, unknown> = {};
    other.self = other;
    arrangement.setTracks([own(other), track('B')]);
    expect(calls()).toEqual(['updateTrack A']);
    forget();
    arrangement.setTracks([own([1]), track('B')]);
    arrangement.setTracks([own({ 0: 1 }), track('B')]);
    arrangement.setTracks([own([1, 2]), track('B')]);
    expect(calls()).toEqual(['updateTrack A', 'updateTrack A', 'updateTrack A']);
  });

  it('what came, what differs, and last what went', () => {
    const { arrangement, calls, expectInStep } = setup(three());
    arrangement.setTracks([track('D'), withClip(track('B'), { gain: 0.5 }), track('C')]);
    expect(calls()).toEqual(['addTrack D', 'updateTrack B', 'removeTrack A']);
    expectInStep();
  });

  it('a new track comes with its mix, and no one is heard beside a solo', () => {
    const solo = (id: string) => ({ ...track(id), soloed: true, volume: 0.3 });
    const { arrangement, model, expectInStep } = setup([solo('A'), track('B')]);
    arrangement.setTracks([track('B'), solo('D')]);
    expect(model.heard.flat()).not.toContain('B');
    expect(model.tracks.get('D')).toMatchObject({ volume: 0.3 });
    expectInStep();
  });

  it('the pan law that its first audio decides', () => {
    const { arrangement, adapter } = setup([track('A'), track('B')]);
    arrangement.setTracks([withClip(track('A'), { audioBuffer: buffer(2) }), track('B')]);
    expect(adapter.rawCalls[0].args[1]).toMatchObject({ panLaw: 'stereo' });
  });

  it('with a take: its track stays muted', () => {
    const { arrangement, model, calls } = setup(three());
    arrangement.addTake(fakeTake('A').take);
    arrangement.setTracks([withClip(track('A'), { gain: 0.5 }), track('B')]);
    expect(calls()).toContain('updateTrack A');
    expect(model.tracks.get('A')?.muted).toBe(true);
  });
});

describe('setTracks: one setTracks', () => {
  it.each<[string, ClipTrack[], ClipTrack[]]>([
    ['the first tracks', [], three()],
    ['none of the tracks stays', [track('A')], [track('D'), track('E')]],
    ['no track at all', [track('A')], []],
  ])('%s', (_name, before, after) => {
    const { arrangement, calls, expectInStep } = setup(before);
    arrangement.setTracks(after);
    expect(calls()).toEqual([`setTracks ${after.map((t) => t.id).join(' ')}`]);
    expectInStep();
  });

  it.each(['addTrack', 'removeTrack', 'updateTrack'] as const)('without %s', (method) => {
    const { adapter, arrangement, calls } = setup(three());
    delete adapter[method];
    const quiet = (id: string) => withClip(track(id), { gain: 0.5 });
    arrangement.setTracks([quiet('A'), quiet('B'), track('C')]);
    expect(calls()).toEqual(['setTracks A B C']);
    arrangement.setTracks(arrangement.getTracks());
    expect(calls()).toEqual(['setTracks A B C', 'setTracks A B C']);
  });

  it('changed again inside a listener, and after a call that threw', () => {
    const { adapter, arrangement, calls, forget, expectInStep } = setup(three());
    const stop = arrangement.subscribe((info) => {
      if (info.type !== 'set') return;
      stop();
      arrangement.setTracks([track('A'), track('B')]);
      arrangement.removeTrack('B');
    });
    arrangement.setTracks([track('A'), track('B'), track('C')]);
    expect(calls()).toEqual(['setTracks A']);
    expectInStep();
    forget();
    const real = adapter.updateTrack;
    adapter.updateTrack = () => {
      throw new Error('no');
    };
    expect(() => arrangement.setTracks([withClip(track('A'), { gain: 0.5 })])).toThrow('no');
    adapter.updateTrack = real;
    arrangement.setTracks(arrangement.getTracks());
    expect(calls()).toEqual(['setTracks A']);
    expectInStep();
  });
});

describe('setTracks while a clip is dragged (skipAdapter)', () => {
  it('sends the track at the place it is given, also the one it is dragged to', () => {
    const { arrangement, calls, engine, forget, expectInStep } = setup(three());
    engine.moveClip('A1', 1, true);
    expect(calls()).toEqual([]);
    arrangement.setTracks(arrangement.getTracks());
    expect(calls()).toEqual(['updateTrack A']);
    expectInStep();
    forget();
    arrangement.setTracks(arrangement.getTracks());
    expect(calls()).toEqual([]);
  });

  it.each<[string, (engine: EditorEngine) => void]>([
    ['the drop', (engine) => engine.updateTrack('A')],
    [
      'every track was sent',
      (engine) => {
        engine.updateTrack('A', track('A'));
        engine.moveClip('A1', 1, true);
        engine.setTracks([track('D')]);
        engine.setTracks([track('A')]);
      },
    ],
    [
      'a new track of that id',
      (engine) => {
        engine.removeTrack('A');
        engine.addTrack(track('A'));
      },
    ],
  ])('not after %s', (_name, end) => {
    const { arrangement, calls, engine, forget } = setup(three());
    engine.moveClip('A1', 1, true);
    end(engine);
    forget();
    arrangement.setTracks(arrangement.getTracks());
    expect(calls()).toEqual([]);
  });
});

it('each engine of an arrangement sends its adapter the same', () => {
  const { arrangement, calls } = setup(three());
  const other = recordingAdapter();
  new EditorEngine({ adapter: other, arrangement });
  other.reset();
  arrangement.setTracks([track('A'), withClip(track('B'), { gain: 0.5 }), track('C')]);
  expect(calls()).toEqual(['updateTrack B']);
  expect(other.calls.map((c) => c.method)).toEqual(['updateTrack']);
});

describe('random edits with setTracks among them', () => {
  const RUNS = 300;
  const numbers = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };

  it('the adapter has what the engine plays after each, and no call for a track that did not change', () => {
    for (let seed = 1; seed <= RUNS; seed++) {
      const next = numbers(seed);
      const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
      const { arrangement, adapter, engine, model, forget, expectInStep } = setup(three());
      let made = 0;
      const audio = [buffer(), buffer(2)];
      const fresh = (): ClipTrack => {
        const id = `n${++made}`;
        if (next() < 0.2) return midi(id);
        return { ...track(id), volume: pick([1, 0.5]), soloed: next() < 0.2 };
      };
      const changed = (one: ClipTrack): ClipTrack => {
        if (next() < 0.5 || one.clips.length === 0) return { ...one, clips: [...one.clips] };
        if (one.kind === 'midi') return midi(one.id, pick([60, 62]));
        return withClip(
          one,
          pick<Partial<AudioClip>>([
            { gain: pick([1, 0.5]) },
            { start: pick([0, 1]), startBeat: undefined },
            { audioBuffer: pick(audio) },
            { name: 'x' },
          ])
        );
      };
      const ids = () => arrangement.getTracks().map((t) => t.id);
      const set = () => {
        const kept = (arrangement.getTracks() as ClipTrack[])
          .filter(() => next() < 0.8)
          .map(changed);
        const all = next() < 0.3 ? [...kept, fresh()] : kept;
        arrangement.setTracks(next() < 0.3 ? [...all].reverse() : all);
      };
      const edits: Array<() => void> = [
        set,
        set,
        set,
        () => arrangement.addTrack(fresh(), { undoable: next() < 0.5 }),
        () => ids().length > 0 && arrangement.removeTrack(pick(ids())),
        () =>
          ids().length > 0 && arrangement.updateTrack(pick(ids()), (t) => changed(t as ClipTrack)),
        () => ids().length > 0 && arrangement.setTrackSolo(pick(ids()), next() < 0.5),
        () => ids().length > 0 && arrangement.setTrackVolume(pick(ids()), pick([1, 0.5, 0.2])),
        () => arrangement.undo(),
        () => arrangement.redo(),
      ];
      for (let step = 0; step < 20; step++) {
        const before = new Map(model.tracks);
        const nested = next() < 0.1 ? pick(edits) : null;
        const stop = arrangement.subscribe(() => {
          stop();
          nested?.();
        });
        forget();
        const edit = pick(edits);
        edit();
        stop();
        expectInStep();
        if (edit !== set || nested || adapter.calls.some((c) => c.method === 'setTracks')) continue;
        for (const { method, args } of adapter.rawCalls) {
          if (method !== 'updateTrack') continue;
          const [id, sent] = args as [string, PlayoutTrack];
          expect(sent, `seed ${seed}, step ${step}`).not.toEqual(before.get(id));
        }
      }
      engine.dispose();
    }
  });
});
