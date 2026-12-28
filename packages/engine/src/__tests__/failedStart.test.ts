// An engine whose adapter throws on the tempo it starts with is not built, and
// leaves the arrangement as it found it, in every state it can go back to.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { TicksEngine as EditorEngine } from './helpers/ticksEngine';
import { mapAdapter, playAt, single, throwsAt } from './helpers/mapAdapter';

const loaded = (id: string, start: number) => ({
  ...createClipFromSeconds({ start, duration: 1, sourceDuration: 9 }),
  id,
});
const trackOf = (id: string, clips: Parameters<Arrangement['addClip']>[1][]) => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});

afterEach(() => vi.restoreAllMocks());

const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A loaded and a loading clip, three undo steps, one of them undone, and a tempo set since. */
function made(): Arrangement {
  const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
  const engine = playAt(arrangement, 90);
  arrangement.setTracks([trackOf('t', [loaded('a', 2), { id: 'l', src: 'l.mp3', start: 8 }])]);
  engine.moveClip('a', 1.3);
  engine.moveClip('a', 0.7);
  arrangement.updateTrack('t', (t) => ({ ...t, name: 'x' }));
  arrangement.undo();
  engine.dispose();
  arrangement.setMusicalTime(single(60));
  return arrangement;
}

function everyState(arrangement: Arrangement) {
  const states = [arrangement.getTracks()];
  while (arrangement.canUndo) {
    arrangement.undo();
    states.push(arrangement.getTracks());
  }
  while (arrangement.canRedo) {
    arrangement.redo();
    states.push(arrangement.getTracks());
  }
  return states;
}

describe('an engine whose adapter throws on the bpm it is given', () => {
  const fail = (arrangement: Arrangement, adapter = throwsAt(100, mapAdapter(480))) =>
    expect(() => new EditorEngine({ adapter, arrangement, bpm: 100 })).toThrow('no tempo');

  it('leaves every clip where it was, in the undo and redo states too', () => {
    const arrangement = made();
    const before = arrangement.getTracks();
    fail(arrangement);
    expect(arrangement.getTracks()).toBe(before);
    expect(everyState(arrangement)).toEqual(everyState(made()));
  });

  it('is not attached: a clip that is added gets no tick, and the next engine warns of nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = made();
    fail(arrangement);
    arrangement.addTrack(trackOf('q', [loaded('z', 2)]));
    expect(arrangement.getTracks()[1].clips[0]).toMatchObject({ startTick: undefined });
    const direct = made();
    direct.addTrack(trackOf('q', [loaded('z', 2)]));
    const next = mapAdapter();
    new EditorEngine({ adapter: next, arrangement });
    new EditorEngine({ adapter: mapAdapter(), arrangement: direct });
    expect(next.time.tempos.map(({ bpm }) => bpm)).toEqual([60]);
    expect(everyState(arrangement)).toEqual(everyState(direct));
    expect(warn).not.toHaveBeenCalled();
  });

  it('tells those who follow the arrangement that the clips are back', () => {
    const arrangement = made();
    const starts: unknown[] = [];
    arrangement.subscribe(() => starts.push(arrangement.getTracks()[0].clips[0].start));
    const [{ start }] = arrangement.getTracks()[0].clips;
    fail(arrangement);
    expect(starts).toHaveLength(2);
    expect(starts[0]).not.toBe(start);
    expect(starts[1]).toBe(start);
  });

  it('announces nothing when no clip had moved', () => {
    const arrangement = createArrangement();
    const announced = vi.fn();
    arrangement.subscribe(announced);
    fail(arrangement);
    expect(announced).not.toHaveBeenCalled();
  });

  it('a transaction that is open goes back to where it began', () => {
    const arrangement = made();
    const [{ start }] = arrangement.getTracks()[0].clips;
    arrangement.beginTransaction();
    arrangement.updateTrack('t', (t) => ({ ...t, name: 'y' }));
    fail(arrangement);
    arrangement.abortTransaction();
    expect(arrangement.getTracks()[0].clips[0].start).toBe(start);
    expect(arrangement.getTracks()[0].name).toBe('t');
  });

  it('a mixer gesture that ends where it began brings its redo step back, unmoved', () => {
    const arrangement = made();
    const direct = made();
    for (const each of [arrangement, direct]) each.setTrackVolume('t', 0.5, { gesture: 'g' });
    fail(arrangement);
    for (const each of [arrangement, direct]) each.setTrackVolume('t', 1, { gesture: 'g' });
    expect(arrangement.canRedo).toBe(true);
    expect(everyState(arrangement)).toEqual(everyState(direct));
  });

  it('a loading clip no engine had counted is counted by the next one', () => {
    const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
    arrangement.setTracks([trackOf('t', [{ id: 'l', src: 'l.mp3', start: 8 }])]);
    fail(arrangement);
    const engine = playAt(arrangement, 120, 960);
    engine.setTempo(60);
    expect(arrangement.getTracks()[0].clips[0].start).toBe(16);
  });

  it('an edit that a listener made meanwhile stays', () => {
    const arrangement = made();
    let isDone = false;
    arrangement.subscribe(() => {
      if (isDone) return;
      isDone = true;
      arrangement.addTrack(trackOf('q', []));
    });
    fail(arrangement);
    expect(arrangement.getTracks().map(({ id }) => id)).toEqual(['t', 'q']);
  });

  it('leaves nothing on its adapter that listens for the end of a play', () => {
    const adapter = throwsAt(100, mapAdapter(480));
    adapter.onPlaybackEnded = vi.fn();
    fail(made(), adapter);
    expect(adapter.onPlaybackEnded).not.toHaveBeenCalled();
  });

  it('an engine that is not disposed can still become ready: its audio arrives', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let arrive!: (buffer: AudioBuffer) => void;
    const arrangement = createArrangement({
      loadSource: () => new Promise((resolve) => (arrive = resolve)),
    });
    playAt(arrangement, 120);
    arrangement.setTracks([trackOf('t', [{ id: 'l', src: 'l.mp3', start: 8 }])]);
    await turn();
    fail(arrangement);
    expect(arrangement.canPlay).toBe(false);
    arrive({ duration: 9, sampleRate: 48000, length: 432000, numberOfChannels: 1 } as AudioBuffer);
    await turn();
    expect(arrangement.canPlay).toBe(true);
  });

  it('an engine that is not disposed goes on playing the arrangement', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = createArrangement();
    const first = playAt(arrangement, 120);
    arrangement.setTracks([trackOf('t', [loaded('a', 2)])]);
    fail(arrangement);
    first.setTempo(60);
    expect(arrangement.getTracks()[0].clips[0].start).toBe(4);
    arrangement.addTrack(trackOf('q', [loaded('z', 1)]));
    expect(arrangement.getTracks()[1].clips[0]).toMatchObject({ startTick: 960 });
  });
});
