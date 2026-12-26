import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnnouncer, createTrack } from '@waveform-playlist/core';
import type { AnnouncementText, ArrangementTrack, AudioClip } from '@waveform-playlist/core';
import {
  EditorEngine,
  announceArrangement,
  announceFailure,
  attachDecodeContext,
  createArrangement,
} from '../index';
import { attachTimeBase } from '../arrangement/attach';
import { TAKE_SAVE_WAIT } from '../arrangement/announce';
import { fakeTake } from './helpers/fakeTake';
import { mapAdapter } from './helpers/mapAdapter';
import { sampleClip } from './helpers/samples';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const audio = {
  sampleRate: 48000,
  length: 480000,
  duration: 10,
  numberOfChannels: 1,
} as AudioBuffer;

const clip = (id: string, start: number, seconds = 2): AudioClip => ({
  ...sampleClip({
    startSample: start * 48000,
    durationSamples: seconds * 48000,
    audioBuffer: { ...audio } as AudioBuffer,
  }),
  id,
  name: id,
});
const track = (id: string, clips: ArrangementTrack['clips'] = []): ArrangementTrack => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});
const loading = (name: string) => track(name, [{ id: `${name}-clip`, src: `${name}.opus` }]);

/** The delay before a message, twice: what comes after a failure is said one later. */
const settle = () => vi.advanceTimersByTimeAsync(320);

function setup(tracks: ArrangementTrack[], text?: Partial<AnnouncementText>) {
  const loads = new Map<string, { resolve(b: AudioBuffer): void; reject(e: Error): void }>();
  const arrangement = createArrangement({
    tracks,
    loadSource: (src) =>
      new Promise((resolve, reject) => loads.set(String(src), { resolve, reject })),
  });
  const said: string[] = [];
  const announcer = createAnnouncer({ text: () => text });
  announcer.regions.subscribe(({ polite, assertive }) => {
    for (const { id, text: words } of [
      ...assertive.map((a) => ({ ...a, text: `! ${a.text}` })),
      ...polite,
    ]) {
      if (!ids.has(id)) said.push(words);
      ids.add(id);
    }
  });
  const ids = new Set<number>();
  const attachEngine = () => {
    const detach = [
      attachTimeBase(arrangement, {
        ppqn: 960,
        secondsToTicks: (s) => Math.round(s * 1920),
        ticksToSeconds: (t) => t / 1920,
      }),
      attachDecodeContext(arrangement, async () => ({}) as BaseAudioContext),
    ];
    return () => detach.forEach((stop) => stop());
  };
  const stop = announceArrangement(arrangement, announcer);
  return { arrangement, announcer, loads, said, attachEngine, stop };
}

describe('announceArrangement: edits', () => {
  it('says each edit that is an undo step, whoever made it', async () => {
    const { arrangement, said } = setup([
      track('A', [clip('kick', 0), clip('snare', 4)]),
      track('B'),
    ]);
    const steps: Array<[() => void, string]> = [
      [() => arrangement.moveClip('snare', 1), 'snare moved to 5 seconds'],
      [
        () => arrangement.trimClip('snare', 'right', -0.5),
        'snare trimmed, 5 seconds to 6.5 seconds',
      ],
      [() => arrangement.splitClip('snare', 6), 'snare split at 6 seconds'],
      [() => arrangement.removeClip('kick'), 'kick removed'],
      [() => arrangement.addClip('B', clip('hat', 0), { undoable: true }), 'hat added to B'],
      [() => arrangement.reorderTrack('B', 0), 'Track B moved to position 1 of 2'],
      [() => arrangement.addTrack(track('C'), { undoable: true }), 'Track C added'],
      [() => arrangement.removeTrack('C'), 'Track C removed'],
      [() => arrangement.undo(), 'Undone: remove track C'],
      [() => arrangement.redo(), 'Redone: remove track C'],
    ];
    for (const [act, expected] of steps) {
      said.length = 0;
      act();
      await settle();
      expect(said).toEqual([expected]);
    }
  });

  it('says nothing of a tempo that moves the clips, and its undo steps at the tempo there is', async () => {
    const { arrangement, said } = setup([track('A', [clip('kick', 4)])]);
    const engine = new EditorEngine({ arrangement, bpm: 120 });
    arrangement.moveClip('kick', 2);
    await settle();
    expect(said).toEqual(['kick moved to 6 seconds']);
    const startOf = () => (arrangement.getTracks()[0].clips[0] as AudioClip).start;
    const change = vi.fn();
    arrangement.subscribe(change);
    engine.setTempo(60);
    expect(startOf()).toBe(12);
    expect(change).toHaveBeenCalledTimes(1);
    await settle();
    expect(said).toHaveLength(1);
    arrangement.undo();
    expect(startOf()).toBe(8);
    await settle();
    arrangement.redo();
    await settle();
    arrangement.moveClip('kick', 1);
    await settle();
    expect(said.slice(1)).toEqual([
      'Undone: move clip kick',
      'Redone: move clip kick',
      'kick moved to 13 seconds',
    ]);
    // Another engine at another tempo moves them too.
    engine.dispose();
    new EditorEngine({ arrangement, bpm: 120 });
    expect(startOf()).toBe(6.5);
    await settle();
    expect(said).toHaveLength(4);
  });

  it('says nothing of an engine that could not be built, whose tempo had moved the clips', async () => {
    const { arrangement, said } = setup([track('A', [clip('kick', 4)])]);
    new EditorEngine({ arrangement, bpm: 120 }).dispose();
    const starts: number[] = [];
    arrangement.subscribe(() =>
      starts.push((arrangement.getTracks()[0].clips[0] as AudioClip).start)
    );
    const adapter = Object.assign(mapAdapter({ tempos: [{ tick: 0, bpm: 60 }] }), {
      setTempo: () => {
        throw new Error('no tempo');
      },
    });
    expect(() => new EditorEngine({ arrangement, adapter, bpm: 90 })).toThrow('no tempo');
    expect(starts).toEqual([8, 4]);
    await settle();
    expect(said).toEqual([]);
    arrangement.removeClip('kick');
    await settle();
    expect(said).toEqual(['kick removed']);
  });

  it('says nothing of the mix or a name, which the control says, and names them on undo', async () => {
    const { arrangement, said } = setup([track('A')]);
    arrangement.setTrackVolume('A', 0.5);
    arrangement.setTrackMute('A', true);
    arrangement.updateTrack('A', (t) => ({ ...t, name: 'Bass' }));
    await settle();
    expect(said).toEqual([]);
    arrangement.undo();
    await settle();
    arrangement.undo();
    await settle();
    expect(said).toEqual(['Undone: change track Bass', 'Undone: mute, A']);
  });

  it('says nothing of an undo that changes nothing', async () => {
    const { arrangement, said } = setup([track('A', [clip('kick', 0)])]);
    arrangement.setTrackVolume('A', 0.5);
    arrangement.updateTrack('A', (t) => ({ ...t, clips: t.clips.map((held) => ({ ...held })) }));
    arrangement.undo();
    await settle();
    expect(said).toEqual([]);
    arrangement.undo();
    await settle();
    expect(said).toEqual(['Undone: volume, A']);
  });

  it('says nothing of an edit that is no undo step', async () => {
    const { arrangement, said } = setup([track('A')]);
    arrangement.addTrack(track('B'));
    arrangement.addClip('A', clip('x', 0));
    arrangement.removeTrack('A', { undoable: false });
    arrangement.setTracks([track('C')]);
    await settle();
    expect(said).toEqual([]);
  });

  it('says only the undo when it comes right after its edit', async () => {
    const { arrangement, said } = setup([track('A', [clip('kick', 0)])]);
    arrangement.moveClip('kick', 1);
    arrangement.undo();
    await settle();
    expect(said).toEqual(['Undone: move clip kick']);
  });

  it('still says the edits before the one that was undone', async () => {
    const { arrangement, said } = setup([track('A', [clip('kick', 0)]), track('B'), track('C')]);
    arrangement.removeTrack('B');
    arrangement.setTrackMute('C', true);
    arrangement.undo();
    arrangement.moveClip('kick', 1);
    arrangement.removeTrack('C');
    arrangement.undo();
    await settle();
    expect(said).toEqual([
      'Track B removed',
      'Undone: mute, C',
      'kick moved to 1 second',
      'Undone: remove track C',
    ]);
  });

  it('still says an edit when another kind of edit of the same clip was undone', async () => {
    const { arrangement, said } = setup([track('A', [clip('kick', 0)])]);
    arrangement.moveClip('kick', 1);
    arrangement.updateTrack(
      'A',
      (t) => ({ ...t, clips: t.clips.map((c) => ({ ...c, gain: 0.5 })) }) as ArrangementTrack
    );
    arrangement.undo();
    await settle();
    expect(said).toEqual(['kick moved to 1 second', 'Undone: change clip kick']);
  });

  it('says every track of several removed at once', async () => {
    const { arrangement, said } = setup([track('A'), track('B')]);
    arrangement.removeTrack('A');
    arrangement.removeTrack('B');
    await settle();
    expect(said).toEqual(['Track A removed', 'Track B removed']);
  });

  it('says two different undos, also at once, and one of the same thing once', async () => {
    const { arrangement, said } = setup([track('A', [clip('kick', 0)]), track('B'), track('C')]);
    const { said: held, arrangement: nudged } = setup([track('A', [clip('hat', 0)])]);
    arrangement.moveClip('kick', 1);
    arrangement.removeTrack('B');
    await settle();
    said.length = 0;
    arrangement.undo();
    arrangement.undo();
    await settle();
    expect(said).toEqual(['Undone: remove track B', 'Undone: move clip kick']);
    said.length = 0;
    arrangement.redo();
    arrangement.undo();
    await settle();
    // The announcer ends a repeat in a no-break space, or VoiceOver does not say it in Chrome.
    expect(said).toEqual(['Undone: move clip kick\u00a0']);

    for (let i = 0; i < 3; i++) nudged.moveClip('hat', 1);
    for (let i = 0; i < 3; i++) nudged.undo();
    await settle();
    expect(held).toEqual(['Undone: move clip hat']);
  });

  it('says the last two of a run of undos: a key that is held', async () => {
    const { arrangement, said } = setup(['A', 'B', 'C', 'D'].map((id) => track(id)));
    for (const id of ['A', 'B', 'C', 'D']) arrangement.removeTrack(id);
    await settle();
    said.length = 0;
    for (let i = 0; i < 4; i++) {
      arrangement.undo();
      await vi.advanceTimersByTimeAsync(33);
    }
    await settle();
    expect(said).toEqual(['Undone: remove track B', 'Undone: remove track A']);
  });

  it('says nothing of an added track or clip that is gone again', async () => {
    const { arrangement, said } = setup([track('A')]);
    const add = (...ids: string[]) => {
      arrangement.beginTransaction();
      for (const id of ids) arrangement.addTrack(track(id), { undoable: true });
      arrangement.commitTransaction();
    };
    add('B', 'C');
    for (const id of ['B', 'C']) arrangement.removeTrack(id, { undoable: false });
    await settle();
    expect(said).toEqual([]);
    arrangement.addTrack(track('page'));
    add('D', 'E', 'F');
    arrangement.removeTrack('D', { undoable: false });
    await settle();
    expect(said).toEqual(['2 tracks added']);
    said.length = 0;
    add('G', 'H');
    arrangement.removeTrack('G', { undoable: false });
    arrangement.addClip('A', clip('x', 0), { undoable: true });
    arrangement.removeClip('x', { undoable: false });
    await settle();
    expect(said).toEqual(['Track H added']);
  });

  it('names the added track that is an undo step, not the one the page adds with it', async () => {
    const { arrangement, said } = setup([track('A')]);
    arrangement.beginTransaction();
    arrangement.addTrack(track('mine'), { undoable: true });
    arrangement.addTrack(track('page'));
    arrangement.commitTransaction();
    await settle();
    expect(said).toEqual(['Track mine added']);
  });

  it('says nothing after it has ended that was waiting, but how a recording ended', async () => {
    const { arrangement, said, stop } = setup([track('A'), track('B')]);
    arrangement.removeTrack('A');
    arrangement.undo();
    arrangement.removeTrack('B');
    announceFailure(arrangement, { what: 'file', name: 'notes.txt' });
    announceFailure(arrangement, { what: 'recording', error: new Error('lost') });
    stop();
    await settle();
    expect(said).toEqual(['! Recording failed: lost']);
  });

  it('still says a take that was saved just before it ended, and not one that ends with it', async () => {
    const { arrangement, said, stop } = setup([track('A')]);
    const saved = fakeTake('A');
    const removeSaved = arrangement.addTake(saved.take);
    saved.publish('stopping');
    arrangement.addClip('A', clip('take', 0, 3), { undoable: true });
    removeSaved();
    stop();
    await settle();
    expect(said).toEqual(['Recorded 3 seconds on A']);

    const other = setup([track('A')]);
    const { take, publish } = fakeTake('A');
    const remove = other.arrangement.addTake(take);
    other.stop();
    publish('stopping');
    remove();
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(other.said).toEqual([]);
  });

  it('gives a nameless track the word of the app', async () => {
    const { arrangement, said } = setup([{ ...track('A'), name: ' ' }], {
      untitledTrack: 'Ohne Titel',
    });
    arrangement.removeTrack('A');
    await settle();
    expect(said).toEqual(['Track Ohne Titel removed']);
  });

  it('ends', async () => {
    const { arrangement, said, stop } = setup([track('A')]);
    stop();
    arrangement.removeTrack('A');
    announceFailure(arrangement, { what: 'recording', error: new Error('x') });
    await settle();
    expect(said).toEqual([]);
  });
});

describe('announceArrangement: loads', () => {
  it('says once that all tracks have loaded', async () => {
    const { loads, said, attachEngine } = setup([loading('A'), loading('B'), loading('C')]);
    attachEngine();
    await settle();
    loads.get('A.opus')!.resolve(audio);
    await settle();
    loads.get('B.opus')!.resolve(audio);
    await settle();
    expect(said).toEqual([]);
    loads.get('C.opus')!.resolve(audio);
    await settle();
    expect(said).toEqual(['3 tracks loaded']);
  });

  it('waits for a track that starts to load before it was said', async () => {
    const { arrangement, loads, said, attachEngine } = setup([loading('A')]);
    attachEngine();
    await settle();
    loads.get('A.opus')!.resolve(audio);
    await vi.advanceTimersByTimeAsync(50);
    arrangement.addTrack(loading('B'));
    await settle();
    expect(said).toEqual([]);
    loads.get('B.opus')!.resolve(audio);
    await settle();
    expect(said).toEqual(['2 tracks loaded']);
  });

  it('waits for the tracks a page is still adding', async () => {
    const { arrangement, loads, said, attachEngine } = setup([loading('A')]);
    const release = arrangement.holdFirstReady();
    attachEngine();
    await settle();
    loads.get('A.opus')!.resolve(audio);
    await settle();
    expect(said).toEqual([]);
    release();
    await settle();
    expect(said).toEqual(['A loaded']);
  });

  it('says nothing of a failure that was retried before it was said', async () => {
    const { arrangement, loads, said, attachEngine } = setup([loading('A')]);
    attachEngine();
    await settle();
    loads.get('A.opus')!.reject(new Error('404'));
    await vi.advanceTimersByTimeAsync(50);
    arrangement.retry('A.opus');
    await settle();
    loads.get('A.opus')!.resolve(audio);
    await settle();
    expect(said).toEqual(['A loaded']);
  });

  it('says nothing of a clip that could not be made and was put right before it was said', async () => {
    const { arrangement, loads, said, attachEngine } = setup([
      track('A', [{ id: 'bad', src: 'A.opus', gain: -1 }]),
    ]);
    attachEngine();
    await settle();
    loads.get('A.opus')!.resolve(audio);
    await vi.advanceTimersByTimeAsync(50);
    expect(arrangement.sources.getSnapshot().failedCount).toBe(1);
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [{ ...t.clips[0], gain: 1 }] as never }));
    await settle();
    expect(said).toEqual(['A loaded']);
  });

  it('says nothing again when the engine is built again', async () => {
    const { loads, said, attachEngine } = setup([loading('A')]);
    const detach = attachEngine();
    await settle();
    loads.get('A.opus')!.resolve(audio);
    await settle();
    detach();
    await settle();
    attachEngine();
    await settle();
    expect(said).toEqual(['A loaded']);
  });

  it('says which could not be loaded, first, and then what could', async () => {
    const { loads, said, attachEngine } = setup([loading('A'), loading('B'), loading('C')]);
    attachEngine();
    await settle();
    loads.get('A.opus')!.reject(new Error('404'));
    loads.get('B.opus')!.reject(new Error('404'));
    loads.get('C.opus')!.resolve(audio);
    await settle();
    expect(said).toEqual(['! 2 files could not be loaded: A, B', 'C loaded']);
  });

  it('says a failure of a file whose track the page takes out at once', async () => {
    const { arrangement, loads, said, attachEngine } = setup([loading('A')]);
    arrangement.sources.subscribe(({ failedCount }) => {
      if (failedCount > 0) queueMicrotask(() => arrangement.removeTrack('A', { undoable: false }));
    });
    attachEngine();
    await settle();
    loads.get('A.opus')!.reject(new Error('404'));
    await settle();
    expect(said).toEqual(['! A could not be loaded']);
  });

  it('says a failure from while the track was undone when a redo brings the track back', async () => {
    const { arrangement, loads, said, attachEngine } = setup([]);
    attachEngine();
    arrangement.addTrack(loading('A'), { undoable: true });
    await settle();
    arrangement.undo();
    await settle();
    loads.get('A.opus')!.reject(new Error('404'));
    await settle();
    expect(said).toEqual(['Track A added', 'Undone: add track A']);
    said.length = 0;
    arrangement.redo();
    // As a page does with a dropped file that failed.
    arrangement.removeTrack('A', { undoable: false });
    await settle();
    expect(said).toEqual(['! A could not be loaded', 'Redone: add track A']);
  });

  it('says a failure from before it began, of a track that was undone, when a redo brings it back', async () => {
    const { arrangement, announcer, loads, said, attachEngine, stop } = setup([]);
    attachEngine();
    arrangement.addTrack(loading('A'), { undoable: true });
    await settle();
    arrangement.undo();
    stop();
    loads.get('A.opus')!.reject(new Error('404'));
    await settle();
    said.length = 0;
    announceArrangement(arrangement, announcer);
    await settle();
    expect(said).toEqual([]);
    arrangement.redo();
    await settle();
    expect(said).toEqual(['! A could not be loaded', 'Redone: add track A']);
  });

  it('says a failure once, however often its track comes back', async () => {
    const { arrangement, loads, said, attachEngine } = setup([]);
    attachEngine();
    arrangement.addTrack(loading('A'), { undoable: true });
    await settle();
    loads.get('A.opus')!.reject(new Error('404'));
    await settle();
    arrangement.undo();
    await settle();
    arrangement.redo();
    await settle();
    expect(said.filter((words) => words.startsWith('!'))).toEqual(['! A could not be loaded']);
  });

  it('says that a file which failed has loaded at last, and a second failure again', async () => {
    const { arrangement, loads, said, attachEngine } = setup([loading('A')]);
    attachEngine();
    await settle();
    for (let i = 0; i < 2; i++) {
      loads.get('A.opus')!.reject(new Error('404'));
      await settle();
      arrangement.retry('A.opus');
      await settle();
    }
    loads.get('A.opus')!.resolve(audio);
    await settle();
    expect(said).toEqual(['! A could not be loaded', '! A could not be loaded\u00a0', 'A loaded']);
  });

  it('says nothing of what had failed or loaded before it began', async () => {
    const { arrangement, announcer, loads, said, attachEngine, stop } = setup([loading('A')]);
    stop();
    attachEngine();
    await settle();
    loads.get('A.opus')!.reject(new Error('404'));
    await settle();
    announceArrangement(arrangement, announcer);
    await settle();
    expect(said).toEqual([]);
  });

  it('says files that were refused in one list, with those that could not be loaded', async () => {
    const { arrangement, loads, said, attachEngine } = setup([loading('A')]);
    attachEngine();
    await settle();
    loads.get('A.opus')!.reject(new Error('404'));
    announceFailure(arrangement, { what: 'file', name: 'notes.txt' });
    announceFailure(arrangement, { what: 'file', name: 'notes.txt' });
    await settle();
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^! 3 files could not be loaded: /);
    for (const name of ['A', 'notes.txt, notes.txt']) expect(said[0]).toContain(name);
  });

  it('names every track of a file that could not be loaded', async () => {
    const same = (id: string) => track(id, [{ id: `${id}-clip`, src: 'same.opus' }]);
    const { loads, said, attachEngine } = setup([same('A'), same('B')]);
    attachEngine();
    await settle();
    loads.get('same.opus')!.reject(new Error('404'));
    await settle();
    expect(said).toEqual(['! 2 files could not be loaded: A, B']);
  });

  it('does not look at the clips for a change of the mix', async () => {
    const { arrangement } = setup([track('A', [clip('kick', 0)])]);
    await settle();
    const read = vi.spyOn(arrangement, 'getTracks');
    arrangement.setTrackVolume('A', 0.5);
    expect(read).not.toHaveBeenCalled();
  });
});

describe('announceArrangement: takes', () => {
  const saveTake = (arrangement: ReturnType<typeof setup>['arrangement']) =>
    arrangement.updateTrack(
      'A',
      (t) => ({ ...t, clips: [...t.clips, clip('take', 0, 3)] }) as ArrangementTrack
    );

  it('is silent while it starts and records, and then says what was recorded', async () => {
    const { arrangement, said } = setup([track('A'), track('B')]);
    const { take, publish } = fakeTake('A', 'starting');
    const remove = arrangement.addTake(take);
    arrangement.reorderTrack('B', 0);
    publish('recording');
    await settle();
    expect(said).toEqual([]);
    publish('stopping');
    saveTake(arrangement);
    remove();
    await settle();
    expect(said).toEqual(['Track B moved to position 1 of 2', 'Recorded 3 seconds on A']);
  });

  it('waits for a take that is saved after it is over, and does not say its clip too', async () => {
    const { arrangement, said } = setup([track('A')]);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    remove();
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT - 1000);
    expect(said).toEqual([]);
    saveTake(arrangement);
    await settle();
    expect(said).toEqual(['Recorded 3 seconds on A']);
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT);
    expect(said).toHaveLength(1);
  });

  it('waits no longer for a take that keeps its track until its clip is in', async () => {
    const { arrangement, said } = setup([track('A'), track('B')]);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT - 1000);
    arrangement.reorderTrack('B', 0);
    await settle();
    expect(said).toEqual([]);
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT);
    expect([...said].sort()).toEqual(['Recording stopped', 'Track B moved to position 1 of 2']);
    // Not said again when it is let go: this one is of the take on B.
    said.length = 0;
    arrangement.addTake(fakeTake('B').take)();
    remove();
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(said).toEqual(['Recording stopped\u00a0']);
  });

  it('says the length of a take that was saved some time after its stop, once it is let go', async () => {
    const { arrangement, said } = setup([track('A')]);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT - 1000);
    saveTake(arrangement);
    remove();
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(said).toEqual(['Recorded 3 seconds on A']);
  });

  it('says that the recording stopped when no clip comes of it', async () => {
    const { arrangement, said } = setup([track('A')]);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    remove();
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT);
    await settle();
    expect(said).toEqual(['Recording stopped']);
  });

  it('says a failure at once, and not also that it stopped', async () => {
    const { arrangement, said } = setup([track('A')]);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    remove();
    announceFailure(arrangement, { what: 'recording', error: new Error('too short'), take });
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(said).toEqual(['! Recording failed: too short']);
  });

  it('still says a take that is being saved when another one fails', async () => {
    const { arrangement, said } = setup([track('A'), track('B')]);
    const end = (id: string) => {
      const { take, publish } = fakeTake(id);
      const remove = arrangement.addTake(take);
      publish('stopping');
      remove();
      return take;
    };
    end('A');
    // A start that is refused has no take.
    announceFailure(arrangement, { what: 'recording', error: new Error('refused') });
    const lost = end('A');
    announceFailure(arrangement, { what: 'recording', error: new Error('too short'), take: lost });
    saveTake(arrangement);
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(said).toEqual([
      '! Recording failed: refused',
      '! Recording failed: too short',
      'Recorded 3 seconds on A',
    ]);
  });

  it.each([1, 2])(
    'says one take saved and one lost on one track, the second saved first (told %i times)',
    async (times) => {
      const { arrangement, said } = setup([track('A')]);
      const [first] = [1, 2].map(() => {
        const { take, publish } = fakeTake('A');
        const remove = arrangement.addTake(take);
        publish('stopping');
        remove();
        return take;
      });
      saveTake(arrangement);
      for (let i = 0; i < times; i++) {
        announceFailure(arrangement, { what: 'recording', error: new Error('gone'), take: first });
      }
      await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
      expect(said.filter((words) => !words.startsWith('!'))).toEqual(['Recorded 3 seconds on A']);
      expect(said).toContain('! Recording failed: gone');
    }
  );

  it('still says a take that is being saved when an older one fails twice', async () => {
    const { arrangement, said } = setup([track('A')]);
    const end = () => {
      const { take, publish } = fakeTake('A');
      const remove = arrangement.addTake(take);
      publish('stopping');
      remove();
      return take;
    };
    const first = end();
    end();
    saveTake(arrangement);
    const fail = () =>
      announceFailure(arrangement, { what: 'recording', error: new Error('gone'), take: first });
    fail();
    end();
    fail();
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(said).toContain('Recording stopped');
  });

  it('still says a running take when the one before it, taken for saved, was lost', async () => {
    const { arrangement, said } = setup([track('A')]);
    const start = () => {
      const { take, publish } = fakeTake('A');
      const remove = arrangement.addTake(take);
      return () => {
        publish('stopping');
        remove();
        return take;
      };
    };
    const first = start()();
    arrangement.addClip('A', clip('k', 5), { undoable: true });
    await settle();
    const endSecond = start();
    announceFailure(arrangement, { what: 'recording', error: new Error('gone'), take: first });
    endSecond();
    saveTake(arrangement);
    await settle();
    expect(said).toEqual([
      'Recorded 2 seconds on A',
      '! Recording failed: gone',
      'Recorded 3 seconds on A',
    ]);
  });

  it('drops no other take when one is lost', async () => {
    const { arrangement, said } = setup([track('A'), track('B')]);
    const end = (id: string) => {
      const { take, publish } = fakeTake(id);
      const remove = arrangement.addTake(take);
      publish('stopping');
      remove();
      return take;
    };
    const lose = (take: ReturnType<typeof end>) =>
      announceFailure(arrangement, { what: 'recording', error: new Error('gone'), take });
    // Lost after it was given up: the one being saved then is not it.
    const givenUp = end('A');
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT);
    await settle();
    end('A');
    lose(givenUp);
    saveTake(arrangement);
    await settle();
    expect(said).toEqual([
      'Recording stopped',
      '! Recording failed: gone',
      'Recorded 3 seconds on A',
    ]);
    arrangement.updateTrack('A', (t) => ({ ...t, clips: [] }));
    await settle();
    // The clip of A was the second take's: B's is still being saved.
    said.length = 0;
    end('B');
    const lost = end('A');
    end('A');
    saveTake(arrangement);
    lose(lost);
    await settle();
    arrangement.updateTrack(
      'B',
      (t) => ({ ...t, clips: [clip('take B', 0, 4)] }) as ArrangementTrack
    );
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(said).toContain('Recorded 4 seconds on B');
    expect(said).not.toContain('Recording stopped');
  });

  it('says a clip the app adds to a track whose take is only starting', async () => {
    const { arrangement, said } = setup([track('A')]);
    const { take, publish } = fakeTake('A', 'starting');
    const remove = arrangement.addTake(take);
    arrangement.addClip('A', clip('k', 5), { undoable: true });
    publish('stopping');
    remove();
    await settle();
    expect(said).toEqual(['k added to A']);
  });

  it('says each of two takes that end together, and the one that was not lost', async () => {
    const save = (arrangement: ReturnType<typeof setup>['arrangement'], id: string) =>
      arrangement.updateTrack(
        id,
        (t) => ({ ...t, clips: [...t.clips, clip(`take ${id}`, 0, 3)] }) as ArrangementTrack
      );
    const { arrangement, said } = setup([track('A'), track('B')]);
    for (const isLost of [false, true]) {
      said.length = 0;
      const ends = ['A', 'B'].map((id) => {
        const { take, publish } = fakeTake(id);
        const remove = arrangement.addTake(take);
        return () => {
          publish('stopping');
          remove();
          return take;
        };
      });
      const [take] = ends.map((end) => end());
      const error = new Error('gone');
      if (isLost) announceFailure(arrangement, { what: 'recording', error, take });
      else save(arrangement, 'A');
      save(arrangement, 'B');
      await settle();
      expect(said).toEqual([
        isLost ? '! Recording failed: gone' : 'Recorded 3 seconds on A',
        'Recorded 3 seconds on B',
      ]);
      for (const id of ['A', 'B']) arrangement.updateTrack(id, (t) => ({ ...t, clips: [] }));
      await settle();
    }
  });

  it('does not take a clip added to another track for the take', async () => {
    const { arrangement, said } = setup([track('A'), track('B')]);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    remove();
    arrangement.addClip('B', clip('x', 0), { undoable: true });
    saveTake(arrangement);
    arrangement.addClip('A', clip('y', 5), { undoable: true });
    await settle();
    expect(said).toEqual(['x added to B', 'Recorded 3 seconds on A', 'y added to A']);
  });

  it('takes a second clip added before the take is over for an edit', async () => {
    const { arrangement, said } = setup([track('A')]);
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    publish('stopping');
    saveTake(arrangement);
    arrangement.addClip('A', clip('y', 5), { undoable: true });
    remove();
    await settle();
    expect(said).toEqual(['y added to A', 'Recorded 3 seconds on A']);
  });

  it('says a microphone that is not available with no take asked for, also after its end', async () => {
    const { arrangement, said, stop } = setup([track('A')]);
    announceFailure(arrangement, { what: 'microphone', error: new Error('denied') });
    stop();
    await settle();
    expect(said).toEqual(['! Microphone not available: denied']);
  });

  it('says nothing of a start that was cancelled, and speaks again after it', async () => {
    const { arrangement, said } = setup([track('A'), track('B')]);
    const { take, publish } = fakeTake('A', 'starting');
    const remove = arrangement.addTake(take);
    publish('stopping');
    remove();
    await settle();
    expect(said).toEqual([]);
    arrangement.removeTrack('B');
    await settle();
    expect(said).toEqual(['Track B removed']);
  });

  it('says that it records when the app gives the words for it', async () => {
    const text = {
      recordingStarted: ({ track: name }: { track: string }) => `Recording on ${name}`,
    };
    for (const initial of ['starting', 'recording'] as const) {
      const { arrangement, said } = setup([track('A')], text);
      const { take, publish } = fakeTake('A', initial);
      arrangement.addTake(take);
      if (initial === 'starting') publish('recording');
      await settle();
      expect(said).toEqual(['Recording on A']);
    }
  });

  it('lets the announcer speak again when it ends during a take', async () => {
    const { arrangement, announcer, said, stop } = setup([track('A')]);
    arrangement.addTake(fakeTake('A').take);
    announcer.say('exportFinished', () => undefined);
    await settle();
    expect(said).toEqual([]);
    stop();
    await settle();
    expect(said).toEqual(['Export finished']);
  });

  it('keeps quiet for a take that already ran when it began', async () => {
    const { arrangement, announcer, said, stop } = setup([track('A'), track('B')]);
    stop();
    const { take, publish } = fakeTake('A');
    const remove = arrangement.addTake(take);
    announceArrangement(arrangement, announcer);
    arrangement.removeTrack('B');
    await settle();
    expect(said).toEqual([]);
    publish('stopping');
    saveTake(arrangement);
    remove();
    await settle();
    expect(said).toEqual(['Track B removed', 'Recorded 3 seconds on A']);
  });
});
