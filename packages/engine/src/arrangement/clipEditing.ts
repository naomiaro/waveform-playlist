/**
 * Moving and trimming a clip without a drag (#1113), the rules of both editors:
 * a step of a key or of a button, a held key, a typed time. The arrangement
 * holds the clips and their limits; a held key is kept here until it is
 * released, as a drag is by its handler.
 */
import {
  clipStepOf,
  beatOfUnits,
  clipTimeSeconds,
  clipTimeUnits,
  isLoadingClip,
  isMidiClip,
  loadingClipSpan,
  nextSnapPosition,
  shownClipName,
  shownTrackName,
} from '@waveform-playlist/core';
import type {
  Announcer,
  ArrangementTrack,
  TrackClip,
  ClipId,
  ClipListRow,
  ClipShortcutAction,
  ClipStep,
  SongTempo,
  TrackId,
} from '@waveform-playlist/core';
import {
  constrainClipDrag,
  timesAfterMove,
  timesAfterTrim,
  trackClipSpans,
} from '../operations/clipOperations';
import type { ClipTimes } from '../operations/clipOperations';
import { songTempoOf } from '../musicalTime';
import { beatUnitsAt } from '../operations/midiClipOperations';
import { isClipInPlace, trackOfClip } from './clipEdits';
import type { Arrangement } from './types';

type Tracks = readonly ArrangementTrack[];

/** The tracks as the list of clips has them: each track's clips in the order of the timeline. */
export function clipRows(tracks: Tracks): readonly ClipListRow[] {
  return tracks.map(({ id, clips }) => ({
    trackId: id,
    clips: trackClipSpans(clips).map(({ id: clipId, start, duration }) => ({
      id: clipId,
      start,
      end: start + duration,
    })),
  }));
}

/** A clip as the list and the panel say it, in seconds. */
export interface ClipFacts {
  readonly trackId: TrackId;
  readonly clipId: ClipId;
  /** Its name, else its track's, else the word for a track without one. */
  readonly name: string;
  readonly start: number;
  /** `null` for a clip that is loading and has not said its length. */
  readonly duration: number | null;
  /** Its audio is there: it can be moved and trimmed. */
  readonly editable: boolean;
}

/** What is said of a clip, or `null` when no track holds it. */
export function clipFacts(tracks: Tracks, clipId: ClipId, untitled: string): ClipFacts | null {
  const track = trackOfClip(tracks, clipId);
  const clip = track?.clips.find(({ id }) => id === clipId);
  if (!track || !clip) return null;
  const facts = { trackId: track.id, clipId, name: shownClipName(clip.name, track.name, untitled) };
  if (!isLoadingClip(clip)) {
    return { ...facts, start: clip.start, duration: clip.duration, editable: true };
  }
  const { start, end } = loadingClipSpan(clip) ?? { start: 0, end: null };
  return { ...facts, start, duration: end === null ? null : end - start, editable: false };
}

/** A move or a trim of a clip: what a held key has made so far, or one that is being made. */
export interface ClipEdit extends ClipTimes {
  readonly trackId: TrackId;
  readonly clipId: ClipId;
  /** `'move'`, or the edge that is trimmed. */
  readonly part: ClipStep['part'];
  /** What `moveClip` and `trimClip` are given, in seconds. */
  readonly delta: number;
}

/** How far one step goes in the view: times in seconds. */
export interface ClipStepView {
  /** The time of one screen pixel at the current zoom, where the step starts. */
  readonly pixel: number;
  /** The place nearest to a time, with snap on. */
  readonly snap?: (seconds: number) => number;
}

/** What an editor gives its clip editing. Every member is read when it is needed. */
export interface ClipEditingHost {
  readonly arrangement: () => Arrangement;
  /** For a step that starts at `at` seconds: over a beats ruler a pixel's time follows the tempo there. */
  readonly view: (at: number) => ClipStepView;
  /** Draw the clip where a held key has it; `null`: where the arrangement has it. */
  readonly preview: (edit: ClipEdit | null) => void;
  /**
   * Keep the clip in view (core's `holdClipInView`). Called before each step
   * of a held key is drawn, also one that could go no further, and before the
   * clip is drawn where the key's release or its cancel leaves it.
   */
  readonly follow?: (edit: ClipEdit) => void;
  /**
   * Make the edit by calling `run`, which changes the arrangement and throws
   * what the arrangement throws (`callPastAdapter`).
   */
  readonly commit: (edit: ClipEdit, run: () => void) => void;
  /** A held key began: no undo or redo until the returned function is called. */
  readonly begin?: () => () => void;
  readonly announcer?: () => Pick<Announcer, 'say' | 'untitledTrack'> | null;
}

type StepKey = Pick<KeyboardEvent, 'key' | 'code' | 'repeat'>;

/** The edits of one editor's clips without a drag. */
export interface ClipEditing {
  /** The clip a held key is moving or trimming. */
  readonly heldClipId: ClipId | null;
  /**
   * A step key went down on a clip, or repeats. The first press begins an edit
   * that is only drawn, each repeat takes it a step further, and `keyUp` or
   * `release` makes it: one undo step, and one change for the audio. Any other
   * action does nothing.
   */
  keyDown(event: StepKey, clipId: ClipId, action: ClipShortcutAction): void;
  /**
   * A key came up: the one that is held makes its edit. So does Cmd (Meta),
   * and also when it goes down, so call this for that key-down too: on macOS
   * most browsers never hear of a key that comes up while Cmd is held.
   */
  keyUp(event: Pick<StepKey, 'key' | 'code'>): void;
  /** Make the edit of the held key: the focus or the window was left. */
  release(): void;
  /** Take the held key's edit back. Its repeats do nothing until it is pressed again. */
  cancel(): void;
  /** One step at once, one undo step: a button's press. */
  step(clipId: ClipId, action: ClipShortcutAction): void;
  /** Move the clip to a typed start, as far as it can go. */
  setStart(clipId: ClipId, seconds: number): void;
  /** Trim the clip's end to a typed length, as far as it can go. */
  setDuration(clipId: ClipId, seconds: number): void;
}

/** The clip as it is, when it can be edited. */
function editableClip(tracks: Tracks, clipId: ClipId) {
  const track = trackOfClip(tracks, clipId);
  const clip = track?.clips.find(({ id }) => id === clipId);
  return track && clip && !isLoadingClip(clip) ? { track, clip } : null;
}

/** How much of `delta` the clip can be moved or trimmed by, in units of the clip-time grid. */
function allowedUnits(
  arrangement: Arrangement,
  { track, clip }: { track: ArrangementTrack; clip: TrackClip },
  part: ClipEdit['part'],
  delta: number
): number {
  if (part !== 'move') return clipTimeUnits(arrangement.constrainTrimDelta(clip.id, part, delta));
  const spans = trackClipSpans(track.clips);
  return clipTimeUnits(
    constrainClipDrag(clip, delta, spans, spans.indexOf(clip), songTempoOf(arrangement))
  );
}

/**
 * A step of a MIDI clip, whose edges are on the beat grid: at least a unit of it
 * for each step. At a slow tempo a pixel can be less than half a unit, and the
 * key would do nothing.
 */
function atLeastUnits(from: number, to: number, units: number, tempo: SongTempo): number {
  const least = tempo.beatToSeconds(beatOfUnits(beatUnitsAt(tempo, from) + units));
  return units > 0 ? Math.max(to, least) : Math.min(to, least);
}

/** The edit that takes `clip` by `units`. */
function editOf(
  trackId: TrackId,
  clip: TrackClip,
  part: ClipEdit['part'],
  units: number,
  tempo: SongTempo
): ClipEdit {
  const delta = clipTimeSeconds(units);
  const times =
    part === 'move' ? timesAfterMove(clip, delta, tempo) : timesAfterTrim(clip, part, delta, tempo);
  return { trackId, clipId: clip.id, part, delta, ...times };
}

/** Which key it is, also when Shift comes up before it. */
const keyId = ({ code, key }: Pick<StepKey, 'key' | 'code'>): string => code || key.toLowerCase();

interface Held {
  readonly key: string;
  readonly action: ClipShortcutAction;
  readonly arrangement: Arrangement;
  readonly edit: ClipEdit;
  /** That it can go no further was said: once for a press. */
  readonly isAtLimit: boolean;
  readonly end: () => void;
}

export function createClipEditing(host: ClipEditingHost): ClipEditing {
  let held: Held | null = null;

  const sayAtLimit = ({ trackId, clipId, part }: ClipEdit) => {
    const announcer = host.announcer?.();
    announcer?.say(
      'clipAtLimit',
      () => {
        const tracks = host.arrangement().getTracks();
        const untitled = announcer.untitledTrack();
        const facts = clipFacts(tracks, clipId, untitled);
        if (!facts) return null;
        const track = tracks.find(({ id }) => id === trackId);
        return {
          clip: facts.name,
          track: shownTrackName(track?.name, untitled),
          edit: part === 'move' ? 'clipMove' : 'clipTrim',
        };
      },
      `clip limit ${clipId}`
    );
  };

  /** `from`, a step further, or as it is when the clip can go no further. */
  const stepped = (arrangement: Arrangement, from: ClipEdit, step: ClipStep): ClipEdit => {
    const found = editableClip(arrangement.getTracks(), from.clipId);
    if (!found) return from;
    const { part, direction, count } = step;
    const at = part === 'right' ? from.start + from.duration : from.start;
    const { pixel, snap } = host.view(at);
    let to = at;
    for (let i = 0; i < count; i++) to = nextSnapPosition(to, direction, pixel, snap);
    if (isMidiClip(found.clip)) {
      to = atLeastUnits(at, to, direction * count, songTempoOf(arrangement));
    }
    const units = allowedUnits(arrangement, found, part, from.delta + (to - at));
    if (units === clipTimeUnits(from.delta)) return from;
    return editOf(from.trackId, found.clip, part, units, songTempoOf(arrangement));
  };

  const make = (arrangement: Arrangement, edit: ClipEdit) => {
    const { clipId, part, delta } = edit;
    host.commit(edit, () => {
      if (part === 'move') arrangement.moveClip(clipId, delta);
      else arrangement.trimClip(clipId, part, delta);
    });
  };

  /** Lets go of the held key, and says what it had made. */
  const letGo = (): Held | null => {
    const last = held;
    if (!last) return null;
    held = null;
    last.end();
    return last;
  };

  const release = () => {
    const last = letGo();
    if (!last) return;
    host.follow?.(last.edit);
    try {
      if (last.edit.delta !== 0) make(last.arrangement, last.edit);
    } finally {
      host.preview(null);
    }
  };

  const cancel = () => {
    const last = letGo();
    if (!last) return;
    host.follow?.(last.edit);
    host.preview(null);
  };

  /** Something else changed: the held edit goes as far as it still can (shorter audio, a neighbour that came closer). */
  const limitAgain = () => {
    const found = held && editableClip(held.arrangement.getTracks(), held.edit.clipId);
    if (!held || !found) return;
    const { trackId, part, delta } = held.edit;
    const units = allowedUnits(held.arrangement, found, part, delta);
    if (units === clipTimeUnits(delta)) return;
    const edit = editOf(trackId, found.clip, part, units, songTempoOf(held.arrangement));
    held = { ...held, edit };
    host.follow?.(edit);
    host.preview(edit);
  };

  /** The clip and what is to happen to it, with nothing done yet. */
  const beginning = (clipId: ClipId, part: ClipEdit['part']) => {
    const arrangement = host.arrangement();
    const found = editableClip(arrangement.getTracks(), clipId);
    if (!found) return null;
    return {
      arrangement,
      ...found,
      edit: editOf(found.track.id, found.clip, part, 0, songTempoOf(arrangement)),
    };
  };

  const begin = (key: string, clipId: ClipId, action: ClipShortcutAction, step: ClipStep) => {
    const start = beginning(clipId, step.part);
    if (!start) return;
    const { arrangement, edit } = start;
    // `edit` has done nothing yet: the clip where it is now.
    const unsubscribe = arrangement.subscribe(() => {
      if (isClipInPlace(arrangement.getTracks(), edit)) limitAgain();
      else cancel(); // Another edit, an undo or a removal took it from under the key.
    });
    const allowHistory = host.begin?.();
    const end = () => {
      unsubscribe();
      allowHistory?.();
    };
    held = { key, action, arrangement, edit, isAtLimit: false, end };
  };

  const further = (step: ClipStep) => {
    if (!held) return;
    const next = stepped(held.arrangement, held.edit, step);
    const isStopped = next === held.edit;
    if (isStopped && !held.isAtLimit) sayAtLimit(held.edit);
    held = { ...held, edit: next, isAtLimit: isStopped };
    host.follow?.(next);
    if (!isStopped) host.preview(next);
  };

  /** One edit at once: `delta` is what is asked for, and what is done is as much as can be. */
  const editNow = (clipId: ClipId, part: ClipEdit['part'], asked: (clip: TrackClip) => number) => {
    release();
    const start = beginning(clipId, part);
    if (!start) return;
    const { arrangement, track, clip } = start;
    const delta = asked(clip);
    if (clipTimeUnits(delta) === 0) return;
    const units = allowedUnits(arrangement, start, part, delta);
    if (units === 0) sayAtLimit(start.edit);
    else make(arrangement, editOf(track.id, clip, part, units, songTempoOf(arrangement)));
  };

  return {
    get heldClipId() {
      return held?.edit.clipId ?? null;
    },
    keyDown(event, clipId, action) {
      const step = clipStepOf(action);
      if (!step) return;
      if (event.repeat) {
        // The key that went down last repeats. It is another action once Shift
        // came up, and nobody's after a cancel.
        if (held?.action === action) further(step);
        return;
      }
      release();
      begin(keyId(event), clipId, action, step);
      further(step);
    },
    keyUp(event) {
      if (event.key === 'Meta' || held?.key === keyId(event)) release();
    },
    release,
    cancel,
    step(clipId, action) {
      const step = clipStepOf(action);
      if (!step) return;
      release();
      const start = beginning(clipId, step.part);
      if (!start) return;
      const next = stepped(start.arrangement, start.edit, step);
      if (next === start.edit) sayAtLimit(next);
      else make(start.arrangement, next);
    },
    setStart: (clipId, seconds) => editNow(clipId, 'move', (clip) => seconds - clip.start),
    setDuration: (clipId, seconds) => editNow(clipId, 'right', (clip) => seconds - clip.duration),
  };
}
