/**
 * The clips of an editor as one keyboard list (#1113), the rules of both
 * editors: a `listbox` with a `group` for each track and an `option` for each
 * clip, and one Tab stop.
 */
import { annotationBoxName } from '../annotations/widgetKeys';
import { formatAnnotationTime } from '../annotations/formatTime';
import { focusAfterRemoval } from '../focusAfterRemoval';
import { isComposingKey, keyBelongsToFocusedControl, matchesKeyBinding } from '../keyboard';
import type { KeyBinding } from '../keyboard';
import type { ShortcutBindings } from '../shortcutBindings';
import type { ClipId, TrackId } from '../ids';
import type { ClipNavigationAction, ClipShortcutAction } from './shortcuts';
import { clipStepOf } from './step';

/** A clip of the list, in seconds. */
export interface ClipListItem {
  readonly id: ClipId;
  readonly start: number;
  /** Its start, for a clip whose length is not known yet. */
  readonly end: number;
}

/** A track of the list, its clips in the order of the timeline. */
export interface ClipListRow {
  readonly trackId: TrackId;
  readonly clips: readonly ClipListItem[];
}

/** What the list knows when a key is pressed on a clip. */
export interface ClipWidgetState {
  /** Its audio is there: it can be moved and trimmed. */
  readonly editable: boolean;
  /** A held key is moving or trimming it. */
  readonly editing: boolean;
}

/**
 * Whether a press is `binding` with any other modifiers down as well: those it
 * names must be held, and Shift, Alt, Ctrl or Meta may be too.
 */
const matchesWithMoreHeld = (event: KeyboardEvent, binding: KeyBinding): boolean =>
  matchesKeyBinding(event, {
    key: binding.key,
    shiftKey: binding.shiftKey || undefined,
    ctrlKey: binding.ctrlKey || event.ctrlKey,
    metaKey: binding.metaKey || event.metaKey,
    altKey: binding.altKey || event.altKey,
  });

/**
 * The clip action a key press on a focused clip means, or `null` when it means
 * none there, and goes on to the shortcuts: a key the focused element owns, a
 * key of an input method, one bound to nothing, a step of a clip that is still
 * loading, and Escape while no key is held. A held key (`event.repeat`) is a
 * step again and no other action: its default is prevented here, or a held arrow
 * that chose a clip would go on to scroll. The first action in `bindings` order
 * whose binding matches decides. When none does and a held key edits the clip,
 * the key of `cancelEdit` takes the edit back with the modifiers of that held key
 * still down.
 */
export function clipWidgetAction(
  event: KeyboardEvent,
  bindings: ShortcutBindings<ClipShortcutAction>,
  state: ClipWidgetState
): ClipShortcutAction | null {
  if (isComposingKey(event) || keyBelongsToFocusedControl(event)) return null;
  const isCancel = () =>
    state.editing && bindings.cancelEdit.some((binding) => matchesWithMoreHeld(event, binding));
  const action =
    (Object.keys(bindings) as ClipShortcutAction[]).find((name) =>
      bindings[name].some((binding) => matchesKeyBinding(event, binding))
    ) ?? (isCancel() ? 'cancelEdit' : undefined);
  if (action === undefined) return null;
  if (clipStepOf(action)) return state.editable ? action : null;
  if (action === 'cancelEdit' && !state.editing) return null;
  if (!event.repeat) return action;
  event.preventDefault();
  return null;
}

/** The place of a clip in the rows, or `null`. */
function placeOf(rows: readonly ClipListRow[], clipId: ClipId | null) {
  for (const [row, { clips }] of rows.entries()) {
    const index = clips.findIndex((clip) => clip.id === clipId);
    if (index >= 0) return { row, index, clip: clips[index] };
  }
  return null;
}

/** The clip nearest to `from`: the least time between the two, then between their starts. */
function nearestClip(clips: readonly ClipListItem[], from: ClipListItem): ClipId | null {
  const gap = (clip: ClipListItem) => Math.max(0, clip.start - from.end, from.start - clip.end);
  const between = (clip: ClipListItem) => Math.abs(clip.start - from.start);
  const nearer = (best: ClipListItem, clip: ClipListItem) =>
    (gap(clip) - gap(best) || between(clip) - between(best)) < 0 ? clip : best;
  return clips.length > 0 ? clips.reduce(nearer).id : null;
}

const NAVIGATION: ReadonlySet<string> = new Set<ClipNavigationAction>([
  'previousClip',
  'nextClip',
  'previousTrack',
  'nextTrack',
  'firstClip',
  'lastClip',
]);

/**
 * The clip a navigation key goes to from `clipId`. Next and previous stay on
 * the track and wrap, as the annotation keys do; up and down go to the nearest
 * clip of the next track that way with clips, and stay on the clip when there
 * is none. `null` for an action that chooses no clip, and for a clip that is
 * not in the rows.
 */
export function clipAfter(
  action: ClipShortcutAction,
  rows: readonly ClipListRow[],
  clipId: ClipId
): ClipId | null {
  const place = placeOf(rows, clipId);
  if (!place || !NAVIGATION.has(action)) return null;
  const { clips } = rows[place.row];
  switch (action as ClipNavigationAction) {
    case 'firstClip':
      return clips[0].id;
    case 'lastClip':
      return clips[clips.length - 1].id;
    case 'nextClip':
      return clips[(place.index + 1) % clips.length].id;
    case 'previousClip':
      return clips[(place.index - 1 + clips.length) % clips.length].id;
    case 'nextTrack':
      return firstNearest(rows.slice(place.row + 1), place.clip) ?? clipId;
    case 'previousTrack':
      return firstNearest(rows.slice(0, place.row).reverse(), place.clip) ?? clipId;
  }
}

/** The nearest clip of the first of `rows` that has any. */
function firstNearest(rows: readonly ClipListRow[], from: ClipListItem): ClipId | null {
  const row = rows.find(({ clips }) => clips.length > 0);
  return row ? nearestClip(row.clips, from) : null;
}

/**
 * The clip the list's one Tab stop is on: the selected one, else the one
 * selected last, else the first. `null` for a list without clips.
 */
export function clipTabStop(
  rows: readonly ClipListRow[],
  selectedId: ClipId | null,
  lastSelectedId: ClipId | null
): ClipId | null {
  const held = [selectedId, lastSelectedId].find((id) => placeOf(rows, id) !== null);
  return held ?? rows.find(({ clips }) => clips.length > 0)?.clips[0].id ?? null;
}

/**
 * The clip that has the focus after the clips changed while it was on `clipId`
 * (a removal, and an Undo that takes the clip away): the clip itself while it
 * is there, on whichever track. Else the next one of its track, in the order
 * `before` the change, else the previous one; else the nearest one of the next
 * track with clips, else of the previous. `null` when none of them is left, and
 * for a clip that was not in the list.
 */
export function clipFocusAfterChange(
  clipId: ClipId,
  before: readonly ClipListRow[],
  after: readonly ClipListRow[]
): ClipId | null {
  if (placeOf(after, clipId)) return clipId;
  const place = placeOf(before, clipId);
  if (!place) return null;
  const { trackId, clips } = before[place.row];
  const now = new Map(after.map((row) => [row.trackId, row]));
  const ids = (row: ClipListRow | undefined) => (row?.clips ?? []).map((clip) => clip.id);
  const onTrack = focusAfterRemoval(clipId, ids({ trackId, clips }), ids(now.get(trackId)))[0];
  if (onTrack !== undefined) return onTrack;
  const others = [...before.slice(place.row + 1), ...before.slice(0, place.row).reverse()];
  return firstNearest(
    others.flatMap((row) => now.get(row.trackId) ?? []),
    place.clip
  );
}

/** The spoken name of the list, the default of its label. */
export const DEFAULT_CLIP_LIST_LABEL = 'Clips';

/**
 * The spoken name of a clip: its name (`shownClipName`) and its time range,
 * `Kick 0:04.000–0:12.000`, as an annotation box has. With no `end` (a clip
 * that is still loading and has not said its length) its start alone.
 */
export function clipBoxName(name: string, start: number, end: number | null): string {
  if (end !== null) return annotationBoxName(name, start, end);
  return (name.trim() + ' ' + formatAnnotationTime(start)).trim();
}
