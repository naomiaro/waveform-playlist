/**
 * What the two editors say to a screen reader when something happened that the
 * user's focus is not on (WCAG 4.1.3 Status Messages): one table for both. An
 * app replaces any entry (`announcementText` on the React providers,
 * `announcementText` of `<daw-editor>` and `<daw-player>`); these are the English
 * defaults.
 *
 * Not in the table, on purpose: what is heard (a play that starts), what the
 * focused control says itself (mute, solo, loop, a selected track), and
 * anything that changes while something runs (the position, "Loading…").
 */
import { spokenTime } from './spokenTime';

/**
 * What one undo step changed.
 *
 * - `'trackChange'`: a field of a track (its name, how it is drawn).
 * - `'clipChange'`: a clip's fields other than its times (name, gain, fades).
 * - `'tempoChange'`: the song's tempos or time signatures.
 * - `'several'`: changes of more than one kind.
 */
export type ArrangementEditKind =
  | 'trackAdd'
  | 'trackRemove'
  | 'trackMove'
  | 'trackChange'
  | 'clipAdd'
  | 'clipRemove'
  | 'clipMove'
  | 'clipTrim'
  | 'clipSplit'
  | 'clipChange'
  | 'volume'
  | 'mute'
  | 'solo'
  | 'pan'
  | 'panLaw'
  | 'tempoChange'
  | 'several';

/** A clip as it is after the edit (one that was removed: as it was). */
export interface ClipAnnouncement {
  /** The clip's name; its track's for a clip without one. */
  readonly clip: string;
  readonly track: string;
  /** Where it starts and ends on the timeline, in seconds. */
  readonly start: number;
  readonly end: number;
  /** How many clips the edit changed; the other fields are the first one's. */
  readonly count: number;
}

/** A clip that could not be moved or trimmed any further. */
export interface ClipLimitAnnouncement {
  /** The clip's name; its track's for a clip without one. */
  readonly clip: string;
  readonly track: string;
  readonly edit: 'clipMove' | 'clipTrim';
}

export interface TrackAnnouncement {
  readonly track: string;
  /** How many tracks the edit added or removed; `track` is the first one. */
  readonly count: number;
}

export interface TrackMoveAnnouncement {
  readonly track: string;
  /** Its new place, counted from 1. */
  readonly position: number;
  /** How many tracks there are. */
  readonly trackCount: number;
}

/** The edit an undo took back, or a redo made again. */
export interface UndoAnnouncement {
  readonly edit: ArrangementEditKind;
  /** The track, or the clip's track; `''` for `'several'` and `'tempoChange'`. */
  readonly track: string;
  /** The clip; `''` for an edit of tracks or of the mix. */
  readonly clip: string;
  /** How many tracks or clips the edit changed. */
  readonly count: number;
}

export interface PositionAnnouncement {
  /** Where the cursor is, in seconds. */
  readonly position: number;
}

export interface RecordingAnnouncement {
  readonly track: string;
  /** The length of the saved take, in seconds; `null` when none was saved. */
  readonly duration: number | null;
}

/**
 * Every message, as a function of what happened. One that returns `''`
 * silences its message; one that throws or returns something that is not a
 * string says the English default.
 */
export interface AnnouncementText {
  /** Said for a track with an empty name. */
  readonly untitledTrack: string;
  readonly clipMoved: (clip: ClipAnnouncement) => string;
  readonly clipTrimmed: (clip: ClipAnnouncement) => string;
  /** `clip` is the first half: it ends where the clip was split. */
  readonly clipSplit: (clip: ClipAnnouncement) => string;
  readonly clipAdded: (clip: ClipAnnouncement) => string;
  readonly clipRemoved: (clip: ClipAnnouncement) => string;
  /**
   * A key, a button or a typed time asked for a move or a trim, and the clip
   * did not change: a neighbour, the start of the timeline or the end of its
   * audio is in the way.
   */
  readonly clipAtLimit: (clip: ClipLimitAnnouncement) => string;
  readonly trackAdded: (track: TrackAnnouncement) => string;
  readonly trackRemoved: (track: TrackAnnouncement) => string;
  readonly trackMoved: (track: TrackMoveAnnouncement) => string;
  readonly undone: (step: UndoAnnouncement) => string;
  readonly redone: (step: UndoAnnouncement) => string;
  /** Once, when nothing is loading any more. */
  readonly tracksLoaded: (loaded: { readonly tracks: readonly string[] }) => string;
  readonly paused: (at: PositionAnnouncement) => string;
  /** Stopped by the user or the app. */
  readonly stopped: (at: PositionAnnouncement) => string;
  /**
   * A play came to the end it had; the cursor is back at `position`. Not a
   * plain Play of a multitrack editor, which has no end and goes on until Stop
   * or Pause: one of a selection, of an annotation without continuous play, or
   * of an app that gave it an end. Under `MediaElementProvider` and in
   * `<daw-player>` also the end of the audio.
   */
  readonly playbackEnded: (at: PositionAnnouncement) => string;
  readonly exportFinished: () => string;
  /**
   * `''` by default: it would be spoken into the open microphone. A start that
   * fails is always said, so silence means that it records.
   */
  readonly recordingStarted: (take: { readonly track: string }) => string;
  /** After the microphone has stopped. */
  readonly recordingStopped: (take: RecordingAnnouncement) => string;
  /** The clips or tracks whose audio could not be loaded. Interrupts. */
  readonly loadFailed: (failed: { readonly names: readonly string[] }) => string;
  /** Interrupts. */
  readonly exportFailed: (failed: { readonly error: Error }) => string;
  /** A take that was asked for did not start, or was lost. Interrupts. */
  readonly recordingFailed: (failed: { readonly error: Error }) => string;
  /**
   * No microphone, with no take asked for: a refused permission, or one that was
   * unplugged. Interrupts. Said by React's `useIntegratedRecording`;
   * `<daw-editor>`, which is given a stream, says it for one that ends during a take.
   */
  readonly microphoneFailed: (failed: { readonly error: Error }) => string;
}

/** The messages: every key of the table but the word for an unnamed track. */
export type AnnouncementName = Exclude<keyof AnnouncementText, 'untitledTrack'>;

/** The most names one failure lists. */
const NAMES_LISTED = 3;

/** The package name in front of an error's message: for the console, not for the ear. */
const PACKAGE_TAG = /^\[[\w-]+\]\s*/;

const withMessage = (what: string, error: Error): string => {
  const message = error.message.replace(PACKAGE_TAG, '');
  return message ? `${what}: ${message}` : what;
};

const clipsOr = ({ clip, count }: { clip: string; count: number }): string =>
  count > 1 ? `${count} clips` : clip;

const editName = ({ edit, track, clip, count }: UndoAnnouncement): string => {
  const clips = count > 1 ? `${count} clips` : `clip ${clip}`;
  const tracks = count > 1 ? `${count} tracks` : `track ${track}`;
  switch (edit) {
    case 'trackAdd':
      return `add ${tracks}`;
    case 'trackRemove':
      return `remove ${tracks}`;
    case 'trackMove':
      return `move ${tracks}`;
    case 'trackChange':
      return `change ${tracks}`;
    case 'clipAdd':
      return `add ${clips}`;
    case 'clipRemove':
      return `remove ${clips}`;
    case 'clipMove':
      return `move ${clips}`;
    case 'clipTrim':
      return `trim ${clips}`;
    case 'clipSplit':
      return `split ${clips}`;
    case 'clipChange':
      return `change ${clips}`;
    case 'volume':
    case 'mute':
    case 'solo':
    case 'pan':
      return `${edit}, ${count > 1 ? `${count} tracks` : track}`;
    case 'panLaw':
      return `pan law, ${count > 1 ? `${count} tracks` : track}`;
    case 'tempoChange':
      return 'tempo or time signature';
    case 'several':
      return 'several changes';
  }
};

/** The English defaults of {@link AnnouncementText}. */
export const DEFAULT_ANNOUNCEMENT_TEXT: AnnouncementText = Object.freeze<AnnouncementText>({
  untitledTrack: 'Untitled',
  clipMoved: (moved) =>
    moved.count > 1
      ? `${moved.count} clips moved`
      : `${moved.clip} moved to ${spokenTime(moved.start)}`,
  clipTrimmed: (trimmed) =>
    trimmed.count > 1
      ? `${trimmed.count} clips trimmed`
      : `${trimmed.clip} trimmed, ${spokenTime(trimmed.start)} to ${spokenTime(trimmed.end)}`,
  clipSplit: (split) =>
    split.count > 1
      ? `${split.count} clips split`
      : `${split.clip} split at ${spokenTime(split.end)}`,
  clipAdded: (added) =>
    added.count > 1
      ? `${added.count} clips added`
      : `${added.clip === added.track ? 'Clip' : added.clip} added to ${added.track}`,
  clipRemoved: (removed) => `${clipsOr(removed)} removed`,
  clipAtLimit: ({ clip, edit }) =>
    `${clip} cannot be ${edit === 'clipMove' ? 'moved' : 'trimmed'} further`,
  trackAdded: ({ track, count }) => (count > 1 ? `${count} tracks added` : `Track ${track} added`),
  trackRemoved: ({ track, count }) =>
    count > 1 ? `${count} tracks removed` : `Track ${track} removed`,
  trackMoved: ({ track, position, trackCount }) =>
    `Track ${track} moved to position ${position} of ${trackCount}`,
  undone: (step) => `Undone: ${editName(step)}`,
  redone: (step) => `Redone: ${editName(step)}`,
  tracksLoaded: ({ tracks }) =>
    tracks.length === 1 ? `${tracks[0]} loaded` : `${tracks.length} tracks loaded`,
  paused: ({ position }) => `Paused at ${spokenTime(position)}`,
  stopped: ({ position }) => `Stopped at ${spokenTime(position)}`,
  playbackEnded: ({ position }) => `Playback ended, cursor at ${spokenTime(position)}`,
  exportFinished: () => 'Export finished',
  recordingStarted: () => '',
  recordingStopped: ({ track, duration }) =>
    duration === null ? 'Recording stopped' : `Recorded ${spokenTime(duration)} on ${track}`,
  loadFailed: ({ names }) => {
    if (names.length === 1) return `${names[0]} could not be loaded`;
    const listed = names.slice(0, NAMES_LISTED).join(', ');
    const more = names.length - NAMES_LISTED;
    return `${names.length} files could not be loaded: ${listed}${more > 0 ? ` and ${more} more` : ''}`;
  },
  exportFailed: ({ error }) => withMessage('Export failed', error),
  recordingFailed: ({ error }) => withMessage('Recording failed', error),
  microphoneFailed: ({ error }) => withMessage('Microphone not available', error),
});
