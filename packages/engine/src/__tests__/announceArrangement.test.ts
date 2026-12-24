import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnnouncer, createTrack } from '@waveform-playlist/core';
import type { AnnouncementText, ArrangementTrack, AudioClip } from '@waveform-playlist/core';
import {
  announceArrangement,
  announceFailure,
  attachDecodeContext,
  createArrangement,
} from '../index';
import { attachTimeBase } from '../arrangement/attach';
import { TAKE_SAVE_WAIT } from '../arrangement/announce';
import { fakeTake } from './helpers/fakeTake';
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
    expect(said).toEqual(['Track B removed', 'kick moved to 1 second', 'Undone: remove track C']);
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
    expect(said).toEqual(['! A could not be loaded', '! A could not be loaded', 'A loaded']);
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

  it('says a file that was refused before it was a track', async () => {
    const { arrangement, said } = setup([]);
    announceFailure(arrangement, { what: 'file', name: 'notes.txt' });
    announceFailure(arrangement, { what: 'file', name: 'todo.txt' });
    await settle();
    expect(said).toEqual(['! notes.txt could not be loaded', '! todo.txt could not be loaded']);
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
    announceFailure(arrangement, { what: 'recording', error: new Error('too short') });
    await vi.advanceTimersByTimeAsync(TAKE_SAVE_WAIT * 2);
    expect(said).toEqual(['! Recording failed: too short']);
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
