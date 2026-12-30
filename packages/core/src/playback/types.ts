import type { StoredSelection } from '../selectionPlay';

/**
 * What is played. `A` is how a player names an annotation: its id under the
 * React providers, the track with the id in `<daw-editor>`.
 */
export interface Play<A> {
  /** Where a Stop, and the play's own end, return the cursor, in seconds. */
  readonly origin: number;
  /** Where it ends, in seconds; `undefined` for a play with no end. */
  readonly end: number | undefined;
  /** The annotation this is a play OF, whose end it follows; `null` for any other play. */
  readonly annotation: A | null;
  /** The highlighted selection is what plays: continuous play has no effect on it. */
  readonly isSelection: boolean;
}

/** What `isPlaying` and `isPaused` say. */
export type ShownPhase = 'stopped' | 'playing' | 'paused';

interface PlayStateBase {
  /** Counts the preparations asked for: an answer to an older one is ignored. */
  readonly request: number;
  /**
   * Stopped or paused: where the cursor rests. Starting: where the play
   * starts. Playing: where it last started or was moved to. In seconds.
   */
  readonly cursor: number;
}

/** The one play state of a player. */
export type PlayState<A> = PlayStateBase &
  (
    | { readonly kind: 'stopped' }
    | {
        /** Asked for, and waiting for an engine, a player or the audio context. */
        readonly kind: 'starting';
        readonly play: Play<A>;
        /** What was shown when it was asked for, and is until it starts. */
        readonly shows: ShownPhase;
      }
    | { readonly kind: 'playing'; readonly play: Play<A> }
    | { readonly kind: 'paused'; readonly play: Play<A> }
  );

/** What a player knows when an event is sent. */
export interface PlayFacts<A> {
  /** The player's own position, in seconds; the cursor when there is no player. */
  readonly position: number;
  /** A start may follow at once: nothing has to be built, initialised or resumed. */
  readonly isReady: boolean;
  /** Whether a play does anything (#1203). */
  readonly canPlay: boolean;
  /** A take starts or records (#1294). */
  readonly isTakeRunning: boolean;
  readonly isLooping: boolean;
  /** The highlighted selection; an end not above the start is none. */
  readonly selection: StoredSelection;
  /** The annotation as it is now; `undefined` when it is gone. */
  annotation(id: A): { readonly start: number; readonly end: number } | undefined;
  /** Whether continuous play is on for this annotation. */
  isContinuous(id: A): boolean;
}

/** What happens to playback: asked for by the user or the app, or reported by the player. */
export type PlayEvent<A> =
  /** From the cursor without a `from`; `end` in seconds of the timeline. */
  | { readonly type: 'play'; readonly from?: number; readonly end?: number }
  | {
      readonly type: 'playAnnotation';
      readonly annotation: A;
      readonly start: number;
      readonly end: number;
    }
  /** Space and the Play/Pause button. */
  | { readonly type: 'toggle' }
  | { readonly type: 'pause' }
  | { readonly type: 'stop' }
  | { readonly type: 'seek'; readonly to: number }
  /** A new selection, or a click (`start` and `end` the same), as it is stored. */
  | { readonly type: 'select'; readonly start: number; readonly end: number }
  /** The player is ready for the play `request`. */
  | { readonly type: 'prepared'; readonly request: number }
  /** The play `request` cannot start; without a `request`, the one that plays was refused late. */
  | { readonly type: 'refused'; readonly error: unknown; readonly request?: number }
  /** The play has reached its end, or the audio has. */
  | { readonly type: 'ended' }
  /** The app plays, pauses or stops the engine itself (#1297), or the engine ended the play. */
  | {
      readonly type: 'enginePlayed';
      readonly from: number;
      /** Where the play is to stop. Without one it has no end, or that of the paused annotation play it carries on. */
      readonly end?: number;
    }
  | { readonly type: 'enginePaused' }
  /** `atEnd`: the play came to the end it was given, and nobody stopped the engine. */
  | { readonly type: 'engineStopped'; readonly atEnd?: true }
  /** The annotations are other ones now: the end of the one that plays may have moved. */
  | { readonly type: 'annotationsChanged' }
  /** `renamed` gives an annotation the name it has now. Sent before the change it came with. */
  | { readonly type: 'annotationsRenamed'; readonly renamed: (id: A) => A }
  | { readonly type: 'continuousPlayChanged' }
  /** Another player takes over: a running play goes on there. Sent before the old one goes. */
  | { readonly type: 'playerReplaced' }
  /** The player is gone and none follows. */
  | { readonly type: 'playerGone' }
  /** Another player for the same audio: a play that waits goes on there, a running one does not. */
  | { readonly type: 'playerSwapped' }
  | { readonly type: 'audioChanged' }
  /** No player: its build failed, or the media element did. Reported elsewhere. */
  | { readonly type: 'playerFailed' }
  /** At rest: `moved` gives a place in seconds the time its beat has now. The player has moved already. */
  | { readonly type: 'tempoChanged'; readonly moved: (seconds: number) => number }
  | { readonly type: 'takeBegan' }
  | { readonly type: 'takesEnded' };

export type PlayEventType = PlayEvent<unknown>['type'];

/** The player threw while it did what an event asked for. Sent by `createPlayback` alone. */
export interface PlayFailedEvent {
  readonly type: 'failed';
  readonly error: unknown;
  /** What it was asked for. */
  readonly during: PlayEventType;
  /** Where a start or a move was to go, in seconds. */
  readonly at?: number;
  /** Something played, was paused or waited before that event. */
  readonly wasActive: boolean;
}

/** What a player is told once its audio has been dealt with. */
export type PlayNews =
  | { readonly what: 'starting' | 'playing' | 'paused' }
  /** `atEnd`: the play came to the end it had, and was not stopped. A play without an end has none. */
  | { readonly what: 'stopped'; readonly atEnd?: true }
  /** The cursor, or what plays or waits, went to `at`, in seconds. */
  | { readonly what: 'seeked'; readonly at: number }
  | { readonly what: 'refused'; readonly error: unknown; readonly during: PlayEventType };

/** What a change of the state asks of the player, in order. */
export type PlayEffect =
  | { readonly do: 'prepare'; readonly request: number }
  | { readonly do: 'start'; readonly from: number; readonly end: number | undefined }
  | { readonly do: 'move'; readonly to: number; readonly end: number | undefined }
  | { readonly do: 'setEnd'; readonly end: number | undefined }
  | { readonly do: 'pause' }
  | { readonly do: 'silence'; readonly at: number }
  | { readonly do: 'place'; readonly at: number }
  | { readonly do: 'endTakes' }
  | { readonly do: 'tell'; readonly news: PlayNews };
