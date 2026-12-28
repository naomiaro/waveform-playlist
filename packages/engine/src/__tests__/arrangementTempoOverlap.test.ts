/**
 * A tempo change moves the starts of the clips and leaves their lengths, so
 * clips can come to overlap without an edit (#1343, #1062). The track must
 * still take edits: one is refused only for an overlap it adds.
 */
import { describe, expect, it } from 'vitest';
import { clipEndUnits, clipTimeUnits, withTake } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip } from '@waveform-playlist/core';
import { createArrangement, findAddedClipOverlap } from '../index';
import { TicksEngine as EditorEngine } from './helpers/ticksEngine';
import type { Arrangement } from '../index';

const audioBuffer = {
  duration: 9,
  sampleRate: 48000,
  length: 432000,
  numberOfChannels: 1,
} as unknown as AudioBuffer;

const clip = (id: string, start: number, duration = 1): AudioClip => ({
  id,
  audioBuffer,
  start,
  duration,
  offset: 0,
  sourceDuration: 9,
  gain: 1,
});

const track = (id: string, ...clips: AudioClip[]): ArrangementTrack => ({
  id,
  kind: 'audio',
  name: id,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips,
});

const OVERLAP = /Clips on a track cannot overlap/;

/** Track T at 240 bpm: a (0 to 1 s) and b (0.5 to 1.5 s) overlap, c is at 4 to 5 s. */
function overlapped() {
  const arrangement = createArrangement({
    tracks: [track('T', clip('a', 0), clip('b', 1), clip('c', 8))],
  });
  const engine = new EditorEngine({ arrangement });
  engine.setTempo(240);
  return { arrangement, engine };
}

const clipsOf = (a: Arrangement) => a.getTracks()[0].clips as readonly AudioClip[];
const places = (a: Arrangement) => clipsOf(a).map((c) => [c.id, c.start, c.duration]);
const ids = (a: Arrangement) => clipsOf(a).map((c) => c.id);
const edit = (a: Arrangement, id: string, fields: Partial<AudioClip>) =>
  a.updateTrack('T', (t) => ({
    ...t,
    clips: t.clips.map((c) => (c.id === id ? ({ ...c, ...fields } as AudioClip) : c)),
  }));
const record = (a: Arrangement, take: AudioClip) => {
  const next = withTake(a.getTracks()[0], take, a.getTracks());
  a.updateTrack('T', next.track, { removedClips: next.removedClips });
};

describe('a track whose clips a tempo change made overlap takes edits (#1343)', () => {
  it('starts from an overlap', () => {
    expect(places(overlapped().arrangement)).toEqual([
      ['a', 0, 1],
      ['b', 0.5, 1],
      ['c', 4, 1],
    ]);
  });

  it('removeClip removes a clip, as one undo step, although two others overlap', () => {
    const { arrangement } = overlapped();
    arrangement.removeClip('c');
    expect(ids(arrangement)).toEqual(['a', 'b']);
    arrangement.undo();
    expect(ids(arrangement)).toEqual(['a', 'b', 'c']);
    expect(arrangement.canUndo).toBe(false);
  });

  it('updateTrack takes a list with a clip less, a new name and a new gain', () => {
    const { arrangement } = overlapped();
    arrangement.updateTrack('T', (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== 'c') }));
    arrangement.updateTrack('T', (t) => ({ ...t, name: 'renamed' }));
    edit(arrangement, 'a', { gain: 0.5 });
    expect(arrangement.getTracks()[0].name).toBe('renamed');
    expect(clipsOf(arrangement).map((c) => [c.id, c.gain])).toEqual([
      ['a', 0.5],
      ['b', 1],
    ]);
  });

  it.each([true, false])('addClip adds a clip to a free place (undoable: %s)', (undoable) => {
    const { arrangement } = overlapped();
    arrangement.addClip('T', clip('n', 20), { undoable });
    expect(ids(arrangement)).toEqual(['a', 'b', 'c', 'n']);
  });

  it('a clip added with no undo step stays through an undo to a state with the overlap', () => {
    const { arrangement } = overlapped();
    arrangement.updateTrack('T', (t) => ({ ...t, name: 'renamed' }));
    arrangement.addClip('T', clip('n', 20));
    arrangement.undo();
    expect(arrangement.getTracks()[0].name).toBe('T');
    expect(ids(arrangement)).toEqual(['a', 'b', 'c', 'n']);
  });

  it('an edit that makes the overlap smaller is taken', () => {
    const { arrangement } = overlapped();
    edit(arrangement, 'a', { duration: 0.75 });
    expect(places(arrangement)[0]).toEqual(['a', 0, 0.75]);
  });

  it.each([
    ['away from the overlap', 20, 1],
    ['over the whole overlap', 0.25, 1],
    ['inside the overlap', 0.625, 0.125],
    ['inside a clip that overlaps, so that its tail is a new clip', 0.125, 0.125],
  ])('a take is saved %s', (_, start, duration) => {
    const { arrangement } = overlapped();
    record(arrangement, clip('take', start, duration));
    expect(ids(arrangement)).toContain('take');
    const others = clipsOf(arrangement).filter((c) => c.id !== 'take');
    const from = clipTimeUnits(start);
    const to = clipTimeUnits(start + duration);
    expect(others.filter((c) => clipEndUnits(c) > from && clipTimeUnits(c.start) < to)).toEqual([]);
  });
});

describe('an overlap that an edit adds to such a track is refused (#1343)', () => {
  it.each<[string, (a: Arrangement) => void]>([
    ['a clip moved over another', (a) => edit(a, 'c', { startTick: undefined, start: 1.25 })],
    [
      'a left edge trimmed over another',
      (a) => edit(a, 'c', { startTick: undefined, start: 1.25, duration: 3.75 }),
    ],
    ['a clip made longer over the next', (a) => edit(a, 'b', { duration: 4 })],
    [
      'an overlapping clip moved further in',
      (a) => edit(a, 'b', { startTick: undefined, start: 0.25 }),
    ],
    ['a new clip over one clip', (a) => a.addClip('T', clip('n', 4.5))],
    ['a new clip where two overlap already', (a) => a.addClip('T', clip('n', 0.625, 0.125))],
    ['the same, as an undo step', (a) => a.addClip('T', clip('n', 4.5), { undoable: true })],
  ])('%s', (_, change) => {
    const { arrangement } = overlapped();
    const before = arrangement.getTracks();
    expect(() => change(arrangement)).toThrow(OVERLAP);
    expect(arrangement.getTracks()).toBe(before);
    expect(arrangement.canUndo).toBe(false);
  });

  it('a new clip hidden from its list neighbour by a long one is found', () => {
    const before = [clip('long', 0, 10), clip('held', 1)];
    expect(findAddedClipOverlap([...before, clip('n', 5)], before)).toEqual({
      first: 'long',
      second: 'n',
    });
  });

  it('a clip that ends where the new one starts is not named', () => {
    const before = [clip('ends', 0, 5), clip('long', 1, 9)];
    expect(findAddedClipOverlap([...before, clip('n', 5)], before)).toEqual({
      first: 'long',
      second: 'n',
    });
  });

  it('where two overlapped already, the new clip is one of the two named', () => {
    const before = [clip('a', 0, 2), clip('b', 0.5, 2)];
    expect(findAddedClipOverlap([...before, clip('n', 1, 0.5)], before)).toEqual({
      first: 'a',
      second: 'n',
    });
  });

  it('findAddedClipOverlap names the pair in time order, with a clip that is new or moved', () => {
    const before = [clip('a', 0), clip('b', 0.5), clip('c', 4)];
    expect(findAddedClipOverlap(before, before)).toBeNull();
    expect(findAddedClipOverlap([...before, clip('n', 3.5)], before)).toEqual({
      first: 'n',
      second: 'c',
    });
    expect(findAddedClipOverlap([...before, clip('n', 5)], before)).toBeNull();
    expect(findAddedClipOverlap([clip('x', 0), clip('y', 0.5)], [])).toEqual({
      first: 'x',
      second: 'y',
    });
  });

  it('updateTrack still checks a whole track given for an id no track has', () => {
    const { arrangement } = overlapped();
    const [held] = arrangement.getTracks();
    expect(() => arrangement.updateTrack('none', { ...held, id: 'none' })).toThrow(OVERLAP);
  });

  it('setTracks still refuses the list: it replaces everything', () => {
    const { arrangement } = overlapped();
    expect(() => arrangement.setTracks(arrangement.getTracks())).toThrow(OVERLAP);
  });
});

describe('a move or a trim on such a track stops at every clip (#1343)', () => {
  /** long (0 to 4 s) reaches past held (2 to 2.5 s), the clip next to n (6 to 7 s). */
  function hidden() {
    const arrangement = createArrangement({
      tracks: [
        track('T', clip('long', 0, 4), clip('held', 4, 0.5), { ...clip('n', 12), offset: 5 }),
      ],
    });
    const engine = new EditorEngine({ arrangement });
    engine.setTempo(240);
    return { arrangement, engine };
  }

  it('a clip moved left stops at the end of the long one', () => {
    const { arrangement, engine } = hidden();
    engine.moveClip('n', -100);
    expect(places(arrangement)[2]).toEqual(['n', 4, 1]);
  });

  it('a left edge stops at the end of the long one', () => {
    const { arrangement, engine } = hidden();
    engine.trimClip('n', 'left', -3);
    expect(places(arrangement)[2]).toEqual(['n', 4, 3]);
  });

  it('a right edge under the long one can only move back', () => {
    const { arrangement, engine } = hidden();
    engine.trimClip('held', 'right', 1);
    expect(places(arrangement)[1]).toEqual(['held', 2, 0.5]);
    engine.trimClip('held', 'right', -0.25);
    expect(places(arrangement)[1]).toEqual(['held', 2, 0.25]);
  });

  it('a right edge past the end of the earlier clip can still grow', () => {
    const { arrangement, engine } = overlapped();
    engine.trimClip('b', 'right', 1);
    expect(places(arrangement)[1]).toEqual(['b', 0.5, 2]);
  });

  it('a clip under the long one can be moved out of it', () => {
    const { arrangement, engine } = hidden();
    engine.moveClip('held', 2.5);
    expect(places(arrangement)[1]).toEqual(['held', 4.5, 0.5]);
  });
});

describe('takes on tracks with random overlaps', { timeout: 60_000 }, () => {
  function mulberry32(seed: number): () => number {
    let a = seed;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it('every take is saved, whatever the tempo did to the clips', () => {
    let overlaps = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const random = mulberry32(seed);
      let at = 0;
      const clips = Array.from({ length: 6 }, (_, i) => {
        const placed = clip(`c${i}`, at, 0.2 + random() * 2);
        // Half of the clips touch the next one.
        at = placed.start + placed.duration + (random() < 0.5 ? 0 : random());
        return placed;
      });
      const arrangement = createArrangement({ tracks: [track('T', ...clips)] });
      const engine = new EditorEngine({ arrangement });
      engine.setTempo(random() < 0.5 ? 119.99 : 60 + random() * 240);
      if (findAddedClipOverlap(clipsOf(arrangement), [])) overlaps++;
      for (let take = 0; take < 4; take++) {
        const id = `take${take}`;
        record(arrangement, clip(id, random() * 10, 0.05 + random() * 2));
        expect(ids(arrangement), `seed ${seed}, ${id}`).toContain(id);
      }
    }
    // Without overlaps in most of the runs the test would show nothing.
    expect(overlaps).toBeGreaterThan(150);
  });
});
