/** An app's `arrangement.setTracks()` during a play, on the real Tone.js. */
import './helpers/realTone';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArrangementTrack, AudioClip, ClipTrack } from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { createToneAdapter } from '../TonePlayoutAdapter';
import type { TrackEffectsFunction } from '../ToneTrack';
import { newPage } from './helpers/song';

const song = (id: string): ClipTrack => ({
  id,
  name: id,
  kind: 'audio',
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips: [
    {
      id: `${id}1`,
      start: 0,
      duration: 50,
      offset: 0,
      sourceDuration: 60,
      gain: 1,
      audioBuffer: Object.assign(
        Object.create({ duration: 60, numberOfChannels: 1, sampleRate: 48000 }),
        { id }
      ) as AudioBuffer,
    },
  ],
});
const edited = (track: ArrangementTrack, duration: number): ArrangementTrack => ({
  ...track,
  clips: [{ ...(track.clips[0] as AudioClip), duration }],
});

/** Three tracks that play, each with effects that are noted as they are built and taken apart. */
async function playing() {
  const page = await newPage();
  const built: string[] = [];
  let name = 'old';
  const effects =
    (id: string, made: string): TrackEffectsFunction =>
    (input, fader) => {
      built.push(`${made} ${id}`);
      input.connect(fader);
      return () => void built.push(`no ${made} ${id}`);
    };
  const adapter = createToneAdapter({ trackEffects: (id) => effects(id, name) });
  await adapter.init();
  const arrangement = createArrangement({ tracks: ['A', 'B', 'C'].map(song) });
  const engine = new EditorEngine({ adapter, arrangement });
  built.length = 0;
  engine.play(0);
  page.advance(1);
  /** Where each piece of a track's audio is heard, in order: from, to, and its place in the song. */
  const pieces = (id: string) =>
    page.raw.sources
      .filter(({ buffer }) => (buffer as { id: string }).id === id)
      .map(({ when, startedAt, stop, offset }) => {
        const from = Math.max(when, startedAt);
        return { from, to: stop, zero: from - offset };
      })
      .filter(({ from, to }) => to > from);
  const expectNoGap = (id: string) => {
    const all = pieces(id);
    all.forEach(({ from, zero }, i) => {
      if (i > 0) expect(from).toBeCloseTo(all[i - 1].to, 9);
      expect(zero).toBeCloseTo(all[0].zero, 6);
    });
    expect(all[all.length - 1].to).toBe(Infinity);
  };
  const renameEffects = (to: string) => void (name = to);
  return { page, adapter, arrangement, engine, built, pieces, expectNoGap, renameEffects };
}

describe('arrangement.setTracks() during a play, with effects on every track', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each<[string, (track: ArrangementTrack, call: number) => ArrangementTrack, string[]]>([
    ['none changes', (track) => track, []],
    ['one changes', (track, call) => (track.id === 'A' ? edited(track, 50 - call) : track), ['A']],
    ['all change', (track, call) => edited(track, 50 - call), ['A', 'B', 'C']],
  ])('at every frame, %s: each plays on with its effects', async (_name, change, changed) => {
    const { page, arrangement, built, pieces, expectNoGap } = await playing();
    for (let call = 1; call <= 30; call++) {
      arrangement.setTracks(arrangement.getTracks().map((track) => change(track, call)));
      page.advance(0.016);
    }
    page.advance(1);
    for (const id of ['A', 'B', 'C']) {
      expectNoGap(id);
      expect(pieces(id).length > 1).toBe(changed.includes(id));
    }
    expect(built).toEqual([]);
  });

  it('a track that is taken out and added again in one task gets what trackEffects returns now', async () => {
    const warn = vi.spyOn(console, 'warn');
    const error = vi.spyOn(console, 'error');
    const { page, arrangement, built, pieces, expectNoGap, renameEffects } = await playing();
    renameEffects('new');
    arrangement.setTracks(arrangement.getTracks());
    expect(built).toEqual([]);

    const [, track] = arrangement.getTracks();
    arrangement.removeTrack('B', { undoable: false });
    arrangement.addTrack({ ...track, ...arrangement.getMixer().get('B') }, { index: 1 });

    expect(built).toEqual(['no old B', 'new B']);
    expect(arrangement.getTracks().map(({ id }) => id)).toEqual(['A', 'B', 'C']);
    page.advance(1);
    for (const id of ['A', 'C']) {
      expectNoGap(id);
      expect(pieces(id)).toHaveLength(1);
    }
    const [before, after] = pieces('B');
    expect(after.from - before.to).toBeGreaterThan(0);
    expect(after.from - before.to).toBeLessThan(0.05);
    expect(after.zero).toBeCloseTo(before.zero, 6);
    expect(after.to).toBe(Infinity);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
