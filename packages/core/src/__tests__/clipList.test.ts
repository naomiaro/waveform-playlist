// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import {
  clipAfter,
  clipBoxName,
  clipFocusAfterChange,
  clipTabStop,
  clipWidgetAction,
} from '../clips/list';
import type { ClipListRow } from '../clips/list';
import { DEFAULT_CLIP_SHORTCUTS } from '../clips/shortcuts';
import type { ClipShortcutAction } from '../clips/shortcuts';
import type { KeyBinding } from '../keyboard';
import { remapBindings } from '../shortcuts';

const row = (trackId: string, ...clips: [string, number, number][]): ClipListRow => ({
  trackId,
  clips: clips.map(([id, start, end]) => ({ id, start, end })),
});

const ROWS = [
  row('t1', ['a', 0, 4], ['b', 5, 9], ['c', 20, 30]),
  row('empty'),
  row('t2', ['d', 0, 2], ['e', 8, 10], ['f', 21, 22]),
];

const READY = { editable: true, editing: false };

function keydown(init: KeyboardEventInit, target: Element = document.createElement('div')) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  document.body.replaceChildren(target);
  target.dispatchEvent(event);
  return event;
}
const actionOf = (init: KeyboardEventInit, state = READY, target?: Element) =>
  clipWidgetAction(keydown(init, target), DEFAULT_CLIP_SHORTCUTS, state);

describe('clipWidgetAction', () => {
  it.each<[KeyboardEventInit, ClipShortcutAction]>([
    [{ key: 'ArrowLeft' }, 'previousClip'],
    [{ key: 'ArrowRight' }, 'nextClip'],
    [{ key: 'ArrowUp' }, 'previousTrack'],
    [{ key: 'ArrowDown' }, 'nextTrack'],
    [{ key: 'Home' }, 'firstClip'],
    [{ key: 'End' }, 'lastClip'],
    [{ key: 'ArrowLeft', shiftKey: true }, 'moveEarlier'],
    [{ key: 'ArrowRight', shiftKey: true }, 'moveLater'],
    [{ key: 'ArrowLeft', shiftKey: true, altKey: true }, 'moveFarEarlier'],
    [{ key: 'ArrowRight', shiftKey: true, altKey: true }, 'moveFarLater'],
    [{ key: '[' }, 'trimStartEarlier'],
    [{ key: ']' }, 'trimStartLater'],
    [{ key: '{', shiftKey: true }, 'trimEndEarlier'],
    [{ key: '}', shiftKey: true }, 'trimEndLater'],
    [{ key: '[', altKey: true }, 'trimStartFarEarlier'],
    [{ key: '\u201c', altKey: true }, 'trimStartFarEarlier'],
    [{ key: '\u2018', altKey: true }, 'trimStartFarLater'],
    [{ key: '\u201d', altKey: true, shiftKey: true }, 'trimEndFarEarlier'],
    [{ key: '\u2019', altKey: true, shiftKey: true }, 'trimEndFarLater'],
    [{ key: 'Delete' }, 'removeClip'],
    [{ key: 'Backspace' }, 'removeClip'],
  ])('%j is %s', (init, action) => {
    expect(actionOf(init)).toBe(action);
  });

  it.each<KeyboardEventInit>([
    { key: ' ' },
    { key: 's' },
    { key: 'Enter' },
    { key: 'ArrowLeft', altKey: true },
    { key: 'ArrowLeft', metaKey: true },
    { key: 'ArrowRight', shiftKey: true, ctrlKey: true },
    { key: 'Home', shiftKey: true },
    { key: '\u201c' },
  ])('%j is not a clip key', (init) => {
    expect(actionOf(init)).toBeNull();
  });

  it('takes Escape only while a held key edits the clip', () => {
    expect(actionOf({ key: 'Escape' })).toBeNull();
    expect(actionOf({ key: 'Escape' }, { editable: true, editing: true })).toBe('cancelEdit');
  });

  const HOLDING = { editable: true, editing: true };

  it.each<KeyboardEventInit>([
    { altKey: true },
    { shiftKey: true },
    { altKey: true, shiftKey: true },
    { ctrlKey: true },
    { metaKey: true },
  ])('takes Escape with the modifiers of the held key still down: %j', (modifiers) => {
    expect(actionOf({ key: 'Escape', ...modifiers }, HOLDING)).toBe('cancelEdit');
    // With nothing held it is not the clip's, and goes on.
    const event = keydown({ key: 'Escape', ...modifiers });
    expect(clipWidgetAction(event, DEFAULT_CLIP_SHORTCUTS, READY)).toBeNull();
    expect(event.defaultPrevented).toBe(false);
  });

  it('takes a remapped cancel key with other modifiers down too, not without its own', () => {
    const cancel = (binding: KeyBinding, init: KeyboardEventInit, state = HOLDING) =>
      clipWidgetAction(
        keydown(init),
        remapBindings(DEFAULT_CLIP_SHORTCUTS, { cancelEdit: binding }),
        state
      );
    expect(cancel({ key: 'q' }, { key: 'Q', shiftKey: true, altKey: true })).toBe('cancelEdit');
    expect(cancel({ key: 'q' }, { key: 'q', altKey: true }, READY)).toBeNull();
    expect(cancel({ key: 'q' }, { key: 'Escape' })).toBeNull();
    expect(cancel({ key: 'q', shiftKey: false }, { key: 'Q', shiftKey: true })).toBe('cancelEdit');
    const own = { key: 'q', ctrlKey: true };
    expect(cancel(own, { ...own, altKey: true })).toBe('cancelEdit');
    expect(cancel(own, { key: 'q', altKey: true })).toBeNull();
  });

  it('gives a press to the action that is bound to it exactly, before the cancel', () => {
    const bindings = remapBindings(DEFAULT_CLIP_SHORTCUTS, {
      nextClip: { key: 'Escape', altKey: true },
    });
    const press = keydown({ key: 'Escape', altKey: true });
    expect(clipWidgetAction(press, bindings, HOLDING)).toBe('nextClip');
  });

  it('takes a repeat for a step, and for nothing else', () => {
    expect(actionOf({ key: 'ArrowRight', shiftKey: true, repeat: true })).toBe('moveLater');
    expect(actionOf({ key: 'ArrowRight', repeat: true })).toBeNull();
    expect(actionOf({ key: 'Delete', repeat: true })).toBeNull();
  });

  it('keeps a held key it does nothing with from scrolling, and only such a key', () => {
    const defaultPrevented = (init: KeyboardEventInit, target?: Element) => {
      const event = keydown({ ...init, repeat: true }, target);
      clipWidgetAction(event, DEFAULT_CLIP_SHORTCUTS, READY);
      return event.defaultPrevented;
    };
    expect(defaultPrevented({ key: 'ArrowRight' })).toBe(true);
    expect(defaultPrevented({ key: 'ArrowDown' })).toBe(true);
    // Not used by the clip, held or not.
    expect(defaultPrevented({ key: 'Escape' })).toBe(false);
    expect(defaultPrevented({ key: 'PageDown' })).toBe(false);
    expect(defaultPrevented({ key: 'ArrowRight' }, document.createElement('input'))).toBe(false);
  });

  it('moves and trims no clip that is loading, which can be left and removed', () => {
    const loading = { editable: false, editing: false };
    expect(actionOf({ key: ']' }, loading)).toBeNull();
    expect(actionOf({ key: 'ArrowRight', shiftKey: true }, loading)).toBeNull();
    expect(actionOf({ key: 'ArrowRight' }, loading)).toBe('nextClip');
    expect(actionOf({ key: 'Delete' }, loading)).toBe('removeClip');
  });

  it('leaves the keys of a focused field and of an input method alone', () => {
    expect(actionOf({ key: 'ArrowRight' }, READY, document.createElement('input'))).toBeNull();
    expect(actionOf({ key: 'ArrowRight', isComposing: true })).toBeNull();
  });

  it('matches a remapped action by its new binding only', () => {
    const bindings = remapBindings(DEFAULT_CLIP_SHORTCUTS, { removeClip: { key: 'x' } });
    expect(clipWidgetAction(keydown({ key: 'x' }), bindings, READY)).toBe('removeClip');
    expect(clipWidgetAction(keydown({ key: 'Delete' }), bindings, READY)).toBeNull();
  });
});

describe('clipAfter', () => {
  it.each<[ClipShortcutAction, string, string]>([
    ['nextClip', 'a', 'b'],
    ['nextClip', 'c', 'a'],
    ['previousClip', 'b', 'a'],
    ['previousClip', 'a', 'c'],
    ['firstClip', 'c', 'a'],
    ['lastClip', 'a', 'c'],
    // Over the track without clips, to the clip nearest in time.
    ['nextTrack', 'a', 'd'],
    ['nextTrack', 'b', 'e'],
    ['nextTrack', 'c', 'f'],
    ['previousTrack', 'e', 'b'],
    ['previousTrack', 'f', 'c'],
    ['previousTrack', 'a', 'a'],
    ['nextTrack', 'f', 'f'],
  ])('%s from %s goes to %s', (action, from, to) => {
    expect(clipAfter(action, ROWS, from)).toBe(to);
  });

  it('takes the clip under it over one whose start is nearer', () => {
    const rows = [row('t1', ['a', 10, 12]), row('t2', ['long', 0, 11], ['near', 13, 14])];
    expect(clipAfter('nextTrack', rows, 'a')).toBe('long');
  });

  it('of two clips under it takes the one that starts nearest', () => {
    const rows = [row('t1', ['a', 0, 20]), row('t2', ['late', 9, 12], ['later', 12, 13])];
    expect(clipAfter('nextTrack', rows, 'a')).toBe('late');
    expect(clipAfter('nextTrack', [row('t1', ['a', 11, 20]), rows[1]], 'a')).toBe('later');
  });

  it('goes to the nearest track with clips that way, not to the first', () => {
    const rows = [row('t1', ['a', 0, 1]), row('t2', ['b', 0, 1]), row('t3', ['c', 0, 1])];
    expect(clipAfter('previousTrack', rows, 'c')).toBe('b');
    expect(clipAfter('nextTrack', rows, 'a')).toBe('b');
  });

  it('chooses no clip for another action, or from a clip that is not there', () => {
    expect(clipAfter('moveLater', ROWS, 'a')).toBeNull();
    expect(clipAfter('nextClip', ROWS, 'gone')).toBeNull();
  });
});

describe('clipTabStop', () => {
  it('is the selected clip, else the last selected one, else the first', () => {
    expect(clipTabStop(ROWS, 'e', 'b')).toBe('e');
    expect(clipTabStop(ROWS, null, 'b')).toBe('b');
    expect(clipTabStop(ROWS, null, 'gone')).toBe('a');
    expect(clipTabStop([row('empty'), ROWS[2]], null, null)).toBe('d');
    expect(clipTabStop([row('empty')], null, null)).toBeNull();
  });
});

describe('clipFocusAfterChange', () => {
  const without = (...ids: string[]) =>
    ROWS.map((r) => ({ ...r, clips: r.clips.filter((clip) => !ids.includes(clip.id)) }));

  it('stays on a clip that is there, also on another track', () => {
    expect(clipFocusAfterChange('b', ROWS, ROWS)).toBe('b');
    const moved = [ROWS[0], row('empty', ['e', 8, 10]), row('t2', ['d', 0, 2])];
    expect(clipFocusAfterChange('e', ROWS, moved)).toBe('e');
  });

  it('goes to the next clip of the track, else to the previous one', () => {
    expect(clipFocusAfterChange('a', ROWS, without('a'))).toBe('b');
    expect(clipFocusAfterChange('c', ROWS, without('c'))).toBe('b');
  });

  it('goes to the nearest clip of another track when its own has none left', () => {
    expect(clipFocusAfterChange('c', ROWS, without('a', 'b', 'c'))).toBe('f');
    expect(clipFocusAfterChange('e', ROWS, without('d', 'e', 'f'))).toBe('b');
  });

  it('does the same when the whole track is gone', () => {
    expect(clipFocusAfterChange('b', ROWS, ROWS.slice(1))).toBe('e');
  });

  it('is null with no clip left, or for a clip that was not listed', () => {
    expect(clipFocusAfterChange('a', ROWS, [row('t1')])).toBeNull();
    expect(clipFocusAfterChange('gone', ROWS, ROWS)).toBeNull();
  });
});

describe('clipBoxName', () => {
  it('is the name and the time range', () => {
    expect(clipBoxName('Kick', 4, 12)).toBe('Kick 0:04.000–0:12.000');
  });

  it('is the name and the start while the length is not known', () => {
    expect(clipBoxName(' Kick ', 4, null)).toBe('Kick 0:04.000');
    expect(clipBoxName('', 4, null)).toBe('0:04.000');
  });
});
