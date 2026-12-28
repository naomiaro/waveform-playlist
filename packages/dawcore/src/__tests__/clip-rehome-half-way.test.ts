// A subscriber edits the arrangement between a clip's exit from its old track
// and its entry into the new one: the clip is never on no track for good.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTrack, type ArrangementTrack } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { moveClipToTrack, takeOverClips } from '../interactions/clip-rehome';

const clip = (id: string, start: number) => ({ id, name: id, src: '/a.wav', start, duration: 1 });
const track = (id: string, ...clips: ReturnType<typeof clip>[]): ArrangementTrack => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});
const placesOf = (arrangement: Arrangement) =>
  Object.fromEntries(
    arrangement.getTracks().map(({ id, clips }) => [id, clips.map((c) => c.id).sort()])
  );

const songOf = (...tracks: ArrangementTrack[]) =>
  createArrangement({ tracks, loadSource: () => new Promise(() => {}) });

/** Runs `edit` once, as soon as `clipId` is on no track. */
function whenLost(arrangement: Arrangement, clipId: string, edit: () => void) {
  const off = arrangement.subscribe(() => {
    if (arrangement.getTracks().some((t) => t.clips.some((c) => c.id === clipId))) return;
    off();
    edit();
  });
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe.each([
  ['a step of its own', false],
  ['a transaction of the app', true],
])('moveClipToTrack, in %s', (_name, inTransaction) => {
  function move(edit: (arrangement: Arrangement) => void) {
    const arrangement = songOf(track('A', clip('m', 14)), track('B'), track('C'));
    if (inTransaction) arrangement.beginTransaction();
    whenLost(arrangement, 'm', () => edit(arrangement));
    const error = moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio');
    expect(arrangement.inTransaction).toBe(inTransaction);
    if (inTransaction) arrangement.commitTransaction();
    return { arrangement, error };
  }

  it('the track it goes to is removed: the clip is on its old track', () => {
    const { arrangement, error } = move((a) => a.removeTrack('B'));
    expect(error?.message).toBe('track "B" is not in the arrangement');
    expect(placesOf(arrangement).A).toEqual(['m']);
  });

  it('a clip is put in the way: the clip is on its old track', () => {
    const { arrangement, error } = move((a) => a.addClip('B', clip('x', 14)));
    expect(error?.message).toContain('overlap');
    expect(placesOf(arrangement).A).toEqual(['m']);
  });
});

describe('in a transaction of the app, where nothing can be aborted', () => {
  it('a clip a subscriber has put on another track stays there', () => {
    const arrangement = songOf(track('A', clip('m', 14)), track('B'), track('C'));
    arrangement.beginTransaction();
    whenLost(arrangement, 'm', () => arrangement.addClip('C', clip('m', 3)));
    expect(moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio')).toBeInstanceOf(Error);
    expect(placesOf(arrangement)).toEqual({ A: [], B: [], C: ['m'] });
  });

  it('the old track is removed too: the error names it', () => {
    const arrangement = songOf(track('A', clip('m', 14)), track('B'));
    arrangement.beginTransaction();
    whenLost(arrangement, 'm', () => {
      arrangement.removeTrack('B');
      arrangement.removeTrack('A');
    });
    const error = moveClipToTrack(arrangement, 'A', 'B', 'm', 'audio');
    expect(error?.message).toBe('track "A" is not in the arrangement');
  });

  it('clips of two tracks go back each to its own, and one that cannot stops no other', () => {
    const declared = track('Late', clip('m', 14), clip('m2', 17), clip('n', 20));
    const arrangement = songOf(
      track('A', clip('m', 14), clip('m2', 17)),
      track('C', clip('n', 20)),
      track('Late')
    );
    arrangement.beginTransaction();
    whenLost(arrangement, 'n', () => {
      arrangement.addClip('Late', { ...clip('x', 14), name: 'in the new place' });
      arrangement.addClip('A', { ...clip('y', 14), name: 'in the old place' });
    });
    const refused = takeOverClips(
      arrangement,
      declared,
      new Map([
        ['A', new Set(['m', 'm2'])],
        ['C', new Set(['n'])],
      ])
    );
    expect(placesOf(arrangement)).toEqual({ A: ['m2', 'y'], C: ['n'], Late: ['x'] });
    expect(refused.map(({ clipId }) => clipId)).toEqual(['m', 'm2', 'n']);
    const [m, m2, n] = refused.map(({ error }) => error);
    expect(m).not.toBe(m2);
    expect(m2).toBe(n);
  });
});
