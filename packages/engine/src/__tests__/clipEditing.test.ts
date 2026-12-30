import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnnouncer, createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipShortcutAction } from '@waveform-playlist/core';
import {
  announceArrangement,
  clipFacts,
  clipRows,
  createArrangement,
  createClipEditing,
  isClipInPlace,
} from '../index';
import type { Arrangement, ClipEdit, ClipStepView } from '../index';
import { sampleClip } from './helpers/samples';

const RATE = 48000;

/** A clip of `seconds` from `offset` in a source of 10 s. */
const clip = (id: string, start: number, seconds: number, offset = 0): AudioClip => ({
  ...sampleClip({
    startSample: start * RATE,
    durationSamples: seconds * RATE,
    offsetSamples: offset * RATE,
    sourceDurationSamples: 10 * RATE,
  }),
  id,
  name: id,
});
const track = (id: string, clips: ArrangementTrack['clips']): ArrangementTrack => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});

function setup(
  clips: ArrangementTrack['clips'],
  view: ClipStepView | ((at: number) => ClipStepView) = { pixel: 0.125 }
) {
  const arrangement = createArrangement({ tracks: [track('Drums', clips)] });
  const previews: (ClipEdit | null)[] = [];
  const commits: ClipEdit[] = [];
  /** What was asked to stay in view, and how many previews were drawn before. */
  const followed: [part: string, delta: number, drawn: number][] = [];
  const history = { isHeld: false };
  const announcer = createAnnouncer();
  announceArrangement(arrangement, announcer);
  const said: string[] = [];
  const seen = new Set<unknown>();
  announcer.regions.subscribe(({ polite }) => {
    for (const { id, text } of polite) {
      if (!seen.has(id)) said.push(text);
      seen.add(id);
    }
  });
  const editing = createClipEditing({
    arrangement: () => arrangement,
    view: (at) => (typeof view === 'function' ? view(at) : view),
    preview: (edit) => previews.push(edit),
    follow: ({ part, delta }) => followed.push([part, delta, previews.length]),
    commit: (edit, run) => {
      commits.push(edit);
      run();
    },
    begin: () => {
      history.isHeld = true;
      return () => {
        history.isHeld = false;
      };
    },
    announcer: () => announcer,
  });
  return { arrangement, editing, previews, commits, followed, history, said };
}

const held = (arrangement: Arrangement, id: string) =>
  arrangement
    .getTracks()
    .flatMap(({ clips }) => clips)
    .find((c) => c.id === id) as AudioClip;
const times = (arrangement: Arrangement, id: string) => {
  const { start, duration, offset } = held(arrangement, id);
  return { start, duration, offset };
};
const down = (key: string, repeat = false) => ({ key, code: key, repeat });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});
const settle = () => vi.advanceTimersByTime(320);

describe('a step at once', () => {
  it.each<[ClipShortcutAction, { start: number; duration: number; offset: number }]>([
    ['moveEarlier', { start: 3.875, duration: 2, offset: 1 }],
    ['moveLater', { start: 4.125, duration: 2, offset: 1 }],
    ['moveFarLater', { start: 5.25, duration: 2, offset: 1 }],
    ['trimStartEarlier', { start: 3.875, duration: 2.125, offset: 0.875 }],
    ['trimStartLater', { start: 4.125, duration: 1.875, offset: 1.125 }],
    ['trimEndEarlier', { start: 4, duration: 1.875, offset: 1 }],
    ['trimEndLater', { start: 4, duration: 2.125, offset: 1 }],
  ])('%s', (action, expected) => {
    const { arrangement, editing, previews } = setup([clip('a', 4, 2, 1)]);
    editing.step('a', action);
    expect(times(arrangement, 'a')).toEqual(expected);
    expect(previews).toEqual([]);
    arrangement.undo();
    expect(times(arrangement, 'a')).toEqual({ start: 4, duration: 2, offset: 1 });
    expect(arrangement.canUndo).toBe(false);
  });

  it('is as long as a pixel is at the edge it moves: a tempo change gives them different times', () => {
    const view = (at: number) => ({ pixel: at < 6 ? 0.125 : 0.5 });
    const { arrangement, editing } = setup([clip('a', 4, 2)], view);
    editing.step('a', 'moveLater');
    expect(times(arrangement, 'a').start).toBe(4.125);
    editing.step('a', 'trimEndLater');
    expect(times(arrangement, 'a').duration).toBe(2.5);
  });

  it('goes to the next line with snap on, ten lines with the larger step', () => {
    const view: ClipStepView = { pixel: 0.01, snap: (s) => Math.round(s / 0.5) * 0.5 };
    const { arrangement, editing } = setup([clip('a', 4.2, 2)], view);
    editing.step('a', 'moveLater');
    expect(held(arrangement, 'a').start).toBe(4.5);
    editing.step('a', 'moveFarLater');
    expect(held(arrangement, 'a').start).toBe(9.5);
    // The end of the clip is what a trim of the end puts on a line.
    editing.setDuration('a', 1.2);
    editing.step('a', 'trimEndLater');
    expect(held(arrangement, 'a').duration).toBe(1.5);
  });

  it('stops at a neighbour, also at one that is loading, and says when it can go no further', () => {
    const loading = { id: 'l', src: 'l.opus', start: 3 };
    const { arrangement, editing, said, commits } = setup(
      [clip('a', 0, 1), clip('b', 1.0625, 1), loading],
      { pixel: 0.125 }
    );
    editing.step('b', 'moveEarlier');
    expect(held(arrangement, 'b').start).toBe(1);
    settle();
    expect(said).toEqual(['b moved to 1 second']);
    expect(commits).toHaveLength(1);
    editing.step('b', 'moveEarlier');
    settle();
    expect(said).toEqual(['b moved to 1 second', 'b cannot be moved further']);
    expect(commits).toHaveLength(1);
    for (let i = 0; i < 20; i++) editing.step('b', 'moveLater');
    expect(held(arrangement, 'b').start).toBe(2);
  });

  it('says a trim that is stopped by the source', () => {
    const { editing, said } = setup([clip('a', 4, 2)]);
    editing.step('a', 'trimStartEarlier');
    settle();
    expect(said).toEqual(['a cannot be trimmed further']);
  });

  it('does nothing for a clip that is loading or gone, and for an action that is no step', () => {
    const { editing, commits, said } = setup([
      { id: 'l', src: 'l.opus', start: 3 },
      clip('a', 0, 1),
    ]);
    editing.step('l', 'moveLater');
    editing.step('gone', 'moveLater');
    editing.step('a', 'removeClip');
    settle();
    expect(commits).toEqual([]);
    expect(said).toEqual([]);
  });
});

describe('a held key', () => {
  it('is drawn while it is down, and is one edit and one undo step when it comes up', () => {
    const { arrangement, editing, previews, commits, history, said } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    expect(editing.heldClipId).toBe('a');
    expect(history.isHeld).toBe(true);
    editing.keyDown(down('ArrowRight', true), 'a', 'moveLater');
    editing.keyDown(down('ArrowRight', true), 'a', 'moveLater');
    expect(previews.map((edit) => edit?.start)).toEqual([4.125, 4.25, 4.375]);
    expect(held(arrangement, 'a').start).toBe(4);
    editing.keyUp(down('Shift'));
    expect(commits).toEqual([]);
    editing.keyUp(down('ArrowRight'));
    expect(held(arrangement, 'a').start).toBe(4.375);
    expect(commits).toHaveLength(1);
    expect(commits[0]).toMatchObject({ trackId: 'Drums', part: 'move', delta: 0.375 });
    expect(previews[3]).toBeNull();
    expect(editing.heldClipId).toBeNull();
    expect(history.isHeld).toBe(false);
    settle();
    expect(said).toEqual(['a moved to 4.38 seconds']);
    arrangement.undo();
    expect(held(arrangement, 'a').start).toBe(4);
  });

  it('draws the times a trim of the start leaves', () => {
    const { editing, previews } = setup([clip('a', 4, 2, 1)]);
    editing.keyDown(down('['), 'a', 'trimStartEarlier');
    editing.keyDown(down('[', true), 'a', 'trimStartEarlier');
    expect(previews[1]).toEqual({
      trackId: 'Drums',
      clipId: 'a',
      part: 'left',
      delta: -0.25,
      start: 3.75,
      duration: 2.25,
      offset: 0.75,
    });
  });

  it('makes its edit when the focus leaves', () => {
    const { arrangement, editing } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    editing.release();
    expect(held(arrangement, 'a').start).toBe(4.125);
    editing.release();
    expect(held(arrangement, 'a').start).toBe(4.125);
  });

  it('is taken back by a cancel, and its repeats do nothing after that', () => {
    const { arrangement, editing, previews, commits, history } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    editing.cancel();
    expect(previews[1]).toBeNull();
    expect(history.isHeld).toBe(false);
    editing.keyDown(down('ArrowRight', true), 'a', 'moveLater');
    editing.keyUp(down('ArrowRight'));
    expect(commits).toEqual([]);
    expect(arrangement.canUndo).toBe(false);
  });

  it('stays as it is when Shift comes up first, which makes its repeats another action', () => {
    const { arrangement, editing } = setup([clip('a', 4, 2)]);
    editing.keyDown(down(']'), 'a', 'trimEndLater');
    editing.keyDown(down(']', true), 'a', 'trimStartLater');
    editing.keyUp(down(']'));
    expect(times(arrangement, 'a')).toEqual({ start: 4, duration: 2.125, offset: 0 });
  });

  it('gives way to another key, whose own edit is a second step', () => {
    const { arrangement, editing, commits } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    editing.keyDown(down('ArrowLeft'), 'a', 'moveEarlier');
    editing.keyUp(down('ArrowRight'));
    expect(editing.heldClipId).toBe('a');
    editing.keyUp(down('ArrowLeft'));
    expect(commits.map(({ delta }) => delta)).toEqual([0.125, -0.125]);
    expect(held(arrangement, 'a').start).toBe(4);
  });

  it('says once that it can go no further, and makes no edit of nothing', () => {
    const { arrangement, editing, commits, previews, said } = setup([clip('a', 0, 2)]);
    editing.keyDown(down('ArrowLeft'), 'a', 'moveEarlier');
    settle();
    for (let i = 0; i < 5; i++) {
      editing.keyDown(down('ArrowLeft', true), 'a', 'moveEarlier');
      settle();
    }
    editing.keyUp(down('ArrowLeft'));
    expect(said).toEqual(['a cannot be moved further']);
    expect(previews).toEqual([null]);
    expect(commits).toEqual([]);
    expect(arrangement.canUndo).toBe(false);
  });

  it('is let go when something else changes or removes its clip, and not another clip', () => {
    const { arrangement, editing, previews, commits } = setup([clip('a', 4, 1), clip('b', 8, 1)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    arrangement.moveClip('b', 1);
    expect(editing.heldClipId).toBe('a');
    arrangement.moveClip('a', -1);
    expect(editing.heldClipId).toBeNull();
    expect(previews[previews.length - 1]).toBeNull();
    editing.keyDown(down('ArrowRight', true), 'a', 'moveLater');
    editing.keyUp(down('ArrowRight'));
    expect(commits).toEqual([]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    arrangement.removeClip('a');
    expect(editing.heldClipId).toBeNull();
  });

  /** The app gives a clip other fields: an undo step of its own. */
  const change = (arrangement: Arrangement, id: string, fields: Partial<AudioClip>) =>
    arrangement.updateTrack('Drums', (t) => ({
      ...t,
      clips: t.clips.map((c) => (c.id === id ? ({ ...c, ...fields } as AudioClip) : c)),
    }));

  it.each<[string, ClipShortcutAction, Partial<ReturnType<typeof times>>]>([
    ['move', 'moveLater', { start: 4.25 }],
    ['trim of the start', 'trimStartLater', { start: 4.25, duration: 1.75, offset: 0.25 }],
    ['trim of the end', 'trimEndLater', { duration: 2.25 }],
  ])('goes on when its clip changes in its place: a %s', (_what, action, moved) => {
    const { arrangement, editing } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('k'), 'a', action);
    change(arrangement, 'a', { name: 'renamed', gain: 0.5 });
    editing.keyDown(down('k', true), 'a', action);
    editing.keyUp(down('k'));
    const place = { start: 4, duration: 2, offset: 0 };
    const state = () => ({ ...times(arrangement, 'a'), name: held(arrangement, 'a').name });
    expect(state()).toEqual({ ...place, ...moved, name: 'renamed' });
    expect(held(arrangement, 'a').gain).toBe(0.5);
    // The app's change and the edit are a step each.
    arrangement.undo();
    expect(state()).toEqual({ ...place, name: 'renamed' });
    arrangement.undo();
    expect(state()).toEqual({ ...place, name: 'a' });
    expect(arrangement.canUndo).toBe(false);
    arrangement.redo();
    expect(state()).toEqual({ ...place, name: 'renamed' });
    arrangement.redo();
    expect(state()).toEqual({ ...place, ...moved, name: 'renamed' });
  });

  it('puts the changed clip back in its place after a cancel', () => {
    const { arrangement, editing, commits } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    change(arrangement, 'a', { name: 'renamed' });
    editing.cancel();
    expect(commits).toEqual([]);
    expect(held(arrangement, 'a')).toMatchObject({ name: 'renamed', start: 4 });
  });

  it('goes only as far as shorter audio lets it, at once and without a repeat', () => {
    const { arrangement, editing, previews, commits, followed } = setup([clip('a', 4, 2)]);
    editing.keyDown(down(']'), 'a', 'trimEndLater');
    for (let i = 0; i < 7; i++) editing.keyDown(down(']', true), 'a', 'trimEndLater');
    expect(previews[previews.length - 1]).toMatchObject({ delta: 1, duration: 3 });
    const drawn = previews.length;
    change(arrangement, 'a', { sourceDuration: 2.5 });
    expect(previews).toHaveLength(drawn + 1);
    expect(previews[drawn]).toMatchObject({ delta: 0.5, duration: 2.5 });
    expect(followed[followed.length - 1]).toEqual(['right', 0.5, drawn]);
    editing.keyUp(down(']'));
    expect(times(arrangement, 'a')).toEqual({ start: 4, duration: 2.5, offset: 0 });
    // What the editor tells the page.
    expect(commits).toMatchObject([{ part: 'right', delta: 0.5 }]);
  });

  it('goes only as far as a neighbour that came closer lets it, and is drawn anew only then', () => {
    const { arrangement, editing, previews } = setup([clip('a', 4, 1), clip('b', 8, 1)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    for (let i = 0; i < 7; i++) editing.keyDown(down('ArrowRight', true), 'a', 'moveLater');
    const drawn = previews.length;
    arrangement.moveClip('b', -1);
    expect(previews).toHaveLength(drawn);
    arrangement.moveClip('b', -1.5);
    expect(previews).toHaveLength(drawn + 1);
    expect(previews[drawn]).toMatchObject({ delta: 0.5, start: 4.5 });
  });

  it('goes on after a setTracks() with its clip in its place: the edit is the one step', () => {
    const { arrangement, editing } = setup([clip('a', 4, 2)]);
    arrangement.moveClip('a', 1);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    arrangement.setTracks([track('Drums', [clip('a', 5, 2)])]);
    expect(editing.heldClipId).toBe('a');
    editing.keyUp(down('ArrowRight'));
    expect(times(arrangement, 'a').start).toBe(5.125);
    arrangement.undo();
    expect(times(arrangement, 'a').start).toBe(5);
    expect(arrangement.canUndo).toBe(false);
  });

  it.each([
    ['at another place', [track('Drums', [clip('a', 5, 2)])]],
    ['on another track', [track('Bass', [clip('a', 4, 2)])]],
    ['under another id', [track('Drums', [clip('x', 4, 2)])]],
  ])('is let go after a setTracks() with its clip %s', (_where, tracks) => {
    const { arrangement, editing } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    arrangement.setTracks(tracks);
    expect(editing.heldClipId).toBeNull();
  });

  it('is made before a press of a button, which is a step of its own', () => {
    const { arrangement, editing, commits } = setup([clip('a', 4, 2)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    editing.step('a', 'trimEndLater');
    expect(commits.map(({ part }) => part)).toEqual(['move', 'right']);
    expect(times(arrangement, 'a')).toEqual({ start: 4.125, duration: 2.125, offset: 0 });
  });

  it('is made before a typed time', () => {
    const { arrangement, editing, commits } = setup([clip('a', 4, 2)]);
    editing.keyDown(down(']'), 'a', 'trimEndLater');
    editing.setStart('a', 1);
    expect(commits.map(({ part }) => part)).toEqual(['right', 'move']);
    expect(times(arrangement, 'a')).toEqual({ start: 1, duration: 2.125, offset: 0 });
  });

  it('is not let go for a change after an earlier one was made', () => {
    const { arrangement, editing } = setup([clip('a', 4, 1), clip('b', 8, 1)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    editing.keyUp(down('ArrowRight'));
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    arrangement.moveClip('b', 1);
    expect(editing.heldClipId).toBe('a');
  });

  it('is over, with the clip drawn in its place, when the edit throws', () => {
    const arrangement = createArrangement({ tracks: [track('Drums', [clip('a', 4, 2)])] });
    const preview = vi.fn();
    const editing = createClipEditing({
      arrangement: () => arrangement,
      view: () => ({ pixel: 0.125 }),
      preview,
      commit: () => {
        throw new Error('refused');
      },
    });
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    expect(() => editing.keyUp(down('ArrowRight'))).toThrow('refused');
    expect(preview).toHaveBeenLastCalledWith(null);
    expect(editing.heldClipId).toBeNull();
  });

  it('knows its key by the name of it when the browser gives no code', () => {
    const { arrangement, editing } = setup([clip('a', 4, 2)]);
    editing.keyDown({ key: 'M', code: '', repeat: false }, 'a', 'moveLater');
    editing.keyUp({ key: 'm', code: '' });
    expect(held(arrangement, 'a').start).toBe(4.125);
  });

  it('is made when Cmd goes down or comes up: macOS says nothing of a key that comes up meanwhile', () => {
    const { arrangement, editing, commits, history } = setup([clip('a', 4, 2, 1)]);
    editing.keyDown(down('ArrowRight'), 'a', 'moveLater');
    editing.keyUp({ key: 'Meta', code: 'MetaLeft' });
    expect(times(arrangement, 'a').start).toBe(4.125);
    expect(history.isHeld).toBe(false);
    editing.keyDown(down('ArrowRight', true), 'a', 'moveLater');
    editing.keyUp({ key: 'Meta', code: 'MetaRight' });
    expect(commits).toHaveLength(1);
  });
});

describe('what a held key asks to keep in view', () => {
  it('is the clip at each step, before it is drawn, also at a limit, and at the release', () => {
    const { editing, followed, previews } = setup([clip('a', 0.125, 1)]);
    editing.keyDown(down('ArrowLeft'), 'a', 'moveEarlier');
    editing.keyDown(down('ArrowLeft', true), 'a', 'moveEarlier');
    expect(followed).toEqual([
      ['move', -0.125, 0],
      ['move', -0.125, 1],
    ]);
    editing.keyUp(down('ArrowLeft'));
    expect(followed).toHaveLength(3);
    expect(followed[2]).toEqual(['move', -0.125, 1]);
    expect(previews).toHaveLength(2);
  });

  it('is the clip after a cancel, and nothing for a step at once', () => {
    const { editing, followed } = setup([clip('a', 1, 1)]);
    editing.keyDown(down(']'), 'a', 'trimStartLater');
    editing.cancel();
    expect(followed).toEqual([
      ['left', 0.125, 0],
      ['left', 0.125, 1],
    ]);
    editing.step('a', 'moveLater');
    editing.setStart('a', 5);
    editing.cancel();
    expect(followed).toHaveLength(2);
  });
});

describe('a typed time', () => {
  it('moves the clip to a start, and trims its end to a length', () => {
    const { arrangement, editing } = setup([clip('a', 4, 2)]);
    editing.setStart('a', 6.5);
    editing.setDuration('a', 3);
    expect(times(arrangement, 'a')).toEqual({ start: 6.5, duration: 3, offset: 0 });
  });

  it('goes as far as the neighbours and the source allow', () => {
    const { arrangement, editing } = setup([clip('a', 0, 1), clip('b', 4, 2, 7)]);
    editing.setStart('b', 0);
    expect(held(arrangement, 'b').start).toBe(1);
    editing.setDuration('b', 60);
    expect(held(arrangement, 'b').duration).toBe(3);
  });

  it('says when nothing could be done, and nothing for the time it has', () => {
    const { editing, said, commits } = setup([clip('a', 0, 1), clip('b', 1, 2)]);
    editing.setStart('b', 1);
    settle();
    expect(said).toEqual([]);
    editing.setStart('b', 0.5);
    settle();
    expect(said).toEqual(['b cannot be moved further']);
    expect(commits).toEqual([]);
  });
});

describe('the list', () => {
  const tracks = [
    track('Drums', [
      clip('late', 8, 1),
      clip('early', 0, 2),
      { id: 'long', src: 'x', start: 3, duration: 2 },
      { id: 'unknown', src: 'y', start: 6 },
    ]),
    track('', [{ ...clip('b', 1, 1), name: undefined }]),
  ];

  it('has the clips of a track in the order of the timeline, the loading ones too', () => {
    const [drums, other] = clipRows(tracks);
    expect(drums.trackId).toBe('Drums');
    expect(drums.clips.map(({ id }) => id)).toEqual(['early', 'long', 'unknown', 'late']);
    expect(drums.clips[1]).toEqual({ id: 'long', start: 3, end: 5 });
    expect(other.clips).toEqual([{ id: 'b', start: 1, end: 2 }]);
  });

  it('says a clip, and whether it can be edited', () => {
    expect(clipFacts(tracks, 'late', 'Untitled')).toEqual({
      trackId: 'Drums',
      clipId: 'late',
      name: 'late',
      start: 8,
      duration: 1,
      editable: true,
    });
    expect(clipFacts(tracks, 'b', 'Untitled')?.name).toBe('Untitled');
    expect(clipFacts(tracks, 'long', 'Untitled')).toMatchObject({
      name: 'Drums',
      start: 3,
      duration: 2,
      editable: false,
    });
    expect(clipFacts(tracks, 'unknown', 'Untitled')).toMatchObject({ start: 6, duration: null });
    expect(clipFacts(tracks, 'gone', 'Untitled')).toBeNull();
  });
});

describe('isClipInPlace', () => {
  const place = { trackId: 'Drums', clipId: 'a', start: 4, duration: 2, offset: 1 };
  const inPlace = (given: ArrangementTrack['clips'][number], id = 'Drums') =>
    isClipInPlace([track('Other', []), track(id, [given])], place);

  it('asks for the clip, its track and its three times, and nothing else', () => {
    const there = clip('a', 4, 2, 1);
    expect(inPlace(there)).toBe(true);
    expect(inPlace({ ...there, name: 'x', gain: 0, sourceDuration: 5 })).toBe(true);
    expect(inPlace(there, 'Bass')).toBe(false);
    expect(inPlace(clip('b', 4, 2, 1))).toBe(false);
    expect(inPlace(clip('a', 4.5, 2, 1))).toBe(false);
    expect(inPlace(clip('a', 4, 2.5, 1))).toBe(false);
    // The same end and offset.
    expect(inPlace(clip('a', 3.5, 2.5, 1))).toBe(false);
    expect(inPlace(clip('a', 4, 2, 1.5))).toBe(false);
  });

  it('compares on the clip-time grid', () => {
    expect(inPlace({ ...clip('a', 4, 2, 1), start: 4 + 1e-12, offset: 1 - 1e-12 })).toBe(true);
    expect(inPlace({ ...clip('a', 4, 2, 1), start: 4 + 1e-8 })).toBe(false);
  });

  it('is false for a clip that is loading', () => {
    expect(inPlace({ id: 'a', src: '/a.wav', start: 4, duration: 2, offset: 1 } as never)).toBe(
      false
    );
  });
});
