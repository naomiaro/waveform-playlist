import { isSelectionPlay, newSelectionPlayEnd, selectionOrCursorPlay } from '../selectionPlay';
import { resumesAnnotationPlay } from '../annotations/resume';
import { annotationPlayEnd } from '../annotations/playEnd';
import type {
  Play,
  PlayEffect,
  PlayEvent,
  PlayEventType,
  PlayFacts,
  PlayFailedEvent,
  PlayNews,
  PlayState,
  ShownPhase,
} from './types';

type Next<A> = readonly [PlayState<A>, readonly PlayEffect[]];
type ActiveState<A> = Exclude<PlayState<A>, { kind: 'stopped' }>;

const tell = (what: Exclude<PlayNews['what'], 'refused' | 'seeked'>): PlayEffect => ({
  do: 'tell',
  news: { what },
});
const tellRefused = (error: unknown, during: PlayEventType): PlayEffect => ({
  do: 'tell',
  news: { what: 'refused', error, during },
});

/** What `isPlaying` and `isPaused` read: a waiting play shows what was there before it. */
export function shownPhase<A>(state: PlayState<A>): ShownPhase {
  return state.kind === 'starting' ? state.shows : state.kind;
}

/** Whether something plays or waits to: a take cannot start then. */
export function isPlayingOrStarting<A>(state: PlayState<A>): boolean {
  return state.kind === 'playing' || state.kind === 'starting';
}

const plainPlay = <A>(origin: number, end?: number): Play<A> => ({
  origin,
  end,
  annotation: null,
  isSelection: end !== undefined,
});

const stoppedAt = <A>(state: PlayState<A>, cursor: number): PlayState<A> => ({
  request: state.request,
  cursor,
  kind: 'stopped',
});

const cursorNow = <A>(state: PlayState<A>, now: PlayFacts<A>): number =>
  state.kind === 'playing' ? now.position : state.cursor;

/** What brings the player to rest: one that is stopped is not stopped again, which an app would hear. */
const restAudio = <A>(state: PlayState<A>): 'silence' | 'place' =>
  state.kind === 'stopped' ? 'place' : 'silence';

/** Playback is over: silent, at rest at `at`, and a running take ends with it (#1294). */
function halt<A>(
  state: PlayState<A>,
  at: number,
  now: PlayFacts<A>,
  audio: 'silence' | 'place' = restAudio(state)
): Next<A> {
  return [
    stoppedAt(state, at),
    [
      { do: audio, at },
      ...(now.isTakeRunning ? [{ do: 'endTakes' } as const] : []),
      ...(state.kind === 'stopped' ? [] : [tell('stopped')]),
    ],
  ];
}

const withoutTake = <A>(now: PlayFacts<A>): PlayFacts<A> => ({ ...now, isTakeRunning: false });

/** The play came to its own end, and was not stopped by anyone. */
const atItsEnd = <A>([state, effects]: Next<A>): Next<A> => [
  state,
  effects.map((effect) =>
    effect.do === 'tell' && effect.news.what === 'stopped'
      ? { do: 'tell', news: { what: 'stopped', atEnd: true } }
      : effect
  ),
];

const withNews = <A>([state, effects]: Next<A>, ...news: readonly PlayEffect[]): Next<A> => [
  state,
  [...effects, ...news],
];

/** A failure rests where the playback was, or where the take began (#1294). */
const failurePosition = <A>(state: ActiveState<A>, now: PlayFacts<A>, at?: number): number =>
  now.isTakeRunning ? state.play.origin : (at ?? cursorNow(state, now));

/**
 * The first time in an event of the user or the app that is no place on the
 * timeline; `null` when there is none. An end may be `Infinity`.
 */
export function refusedPlayTime<A>(event: PlayEvent<A>): { readonly time: unknown } | null {
  const refused = (time: unknown) => (Number.isFinite(time) ? null : { time });
  switch (event.type) {
    case 'play':
      if (event.end !== undefined && !(typeof event.end === 'number' && !Number.isNaN(event.end))) {
        return { time: event.end };
      }
      return event.from === undefined ? null : refused(event.from);
    case 'playAnnotation':
    case 'select':
      return refused(event.start) ?? refused(event.end);
    case 'seek':
      return refused(event.to);
    default:
      return null;
  }
}

interface PlayRequest<A> {
  readonly from: number;
  readonly end: number | undefined;
  readonly annotation: A | null;
  /** An open-ended play from the cursor may carry a paused one on. */
  readonly mayResume: boolean;
}

/** What a play is: a paused play of an annotation carried on, the selection's, or a plain one. */
function planPlay<A>(state: PlayState<A>, request: PlayRequest<A>, now: PlayFacts<A>): Play<A> {
  const { from, end, annotation } = request;
  const paused =
    state.kind === 'paused' || (state.kind === 'starting' && state.shows === 'paused')
      ? state.play
      : null;
  if (paused !== null && paused.annotation !== null && request.mayResume && !now.isTakeRunning) {
    const pausedAnnotation = now.annotation(paused.annotation);
    const resumes = resumesAnnotationPlay({
      pausedAnnotation,
      start: from,
      cursor: state.cursor,
      hasEnd: end !== undefined,
      continuousPlay: now.isContinuous(paused.annotation),
    });
    if (resumes && pausedAnnotation) {
      return { ...paused, end: pausedAnnotation.end, isSelection: false };
    }
  }
  const { start: selectionStart, end: selectionEnd } = now.selection;
  // During a take it is a plain play: a Stop returns to where the take began.
  const isSelection =
    !now.isTakeRunning && isSelectionPlay({ start: from, end, selectionStart, selectionEnd });
  return { origin: isSelection ? selectionStart : from, end, annotation, isSelection };
}

/**
 * The play as it is when it starts, not when it was asked for (#1271, #1295):
 * continuous play switched on meanwhile takes the annotation's end away, and
 * an edited annotation gives its new one.
 */
function playAtStart<A>(play: Play<A>, from: number, now: PlayFacts<A>): Play<A> {
  if (play.annotation === null || play.end === undefined) return play;
  if (now.isContinuous(play.annotation) && !play.isSelection) {
    return { ...play, annotation: null, end: undefined };
  }
  const annotation = now.annotation(play.annotation);
  return { ...play, end: annotationPlayEnd({ annotation, heldEnd: play.end, position: from }).end };
}

function start<A>(state: PlayState<A>, from: number, asked: Play<A>, now: PlayFacts<A>): Next<A> {
  const play = playAtStart(asked, from, now);
  // Over before it began.
  if (play.end !== undefined && from >= play.end) return halt(state, play.origin, now);
  return [
    { request: state.request, cursor: from, kind: 'playing', play },
    [{ do: 'start', from, end: play.end }, tell('playing')],
  ];
}

function requestPlay<A>(state: PlayState<A>, request: PlayRequest<A>, now: PlayFacts<A>): Next<A> {
  const play = planPlay(state, request, now);
  const { from } = request;
  const next = { ...state, request: state.request + 1 };
  // One that ends where it starts has nothing to wait for.
  if (now.isReady || (play.end !== undefined && from >= play.end))
    return start(next, from, play, now);
  return [
    { request: next.request, cursor: from, kind: 'starting', play, shows: shownPhase(state) },
    [
      { do: restAudio(state), at: from },
      { do: 'prepare', request: next.request },
      // One `starting` for each play that is told of afterwards.
      ...(state.kind === 'starting' ? [] : [tell('starting')]),
    ],
  ];
}

function onPlay<A>(
  state: PlayState<A>,
  event: { readonly from?: number; readonly end?: number },
  now: PlayFacts<A>
): Next<A> {
  const cursor = cursorNow(state, now);
  const asked = event.from ?? cursor;
  const { end } = event;
  if (!now.canPlay) return [state, []];
  const from = Math.max(0, asked);
  // During a take this is the play an overdub starts with: from the cursor or
  // not at all, and once (#1294).
  if (now.isTakeRunning && (isPlayingOrStarting(state) || from !== cursor)) return [state, []];
  return requestPlay(state, { from, end, annotation: null, mayResume: true }, now);
}

function onPlayAnnotation<A>(
  state: PlayState<A>,
  event: { readonly annotation: A; readonly start: number; readonly end: number },
  now: PlayFacts<A>
): Next<A> {
  if (!now.canPlay || now.isTakeRunning) return [state, []];
  const isOpen = now.isContinuous(event.annotation);
  return requestPlay(
    state,
    {
      from: event.start,
      end: isOpen ? undefined : event.end,
      annotation: isOpen ? null : event.annotation,
      mayResume: false,
    },
    now
  );
}

function onStop<A>(state: PlayState<A>, now: PlayFacts<A>): Next<A> {
  if (state.kind !== 'stopped') return halt(state, state.play.origin, now);
  return [state, now.isTakeRunning ? [{ do: 'endTakes' }] : []];
}

function onPause<A>(state: PlayState<A>, now: PlayFacts<A>, isEngines: boolean): Next<A> {
  if (isEngines && state.kind !== 'playing') return [state, []];
  // A take cannot be paused: it ends (#1294).
  if (now.isTakeRunning) return onStop(state, now);
  if (state.kind === 'playing') {
    return [
      { request: state.request, cursor: now.position, kind: 'paused', play: state.play },
      [...(isEngines ? [] : [{ do: 'pause' } as const]), tell('paused')],
    ];
  }
  if (state.kind !== 'starting') return [state, []];
  // The wait is cancelled.
  if (state.shows === 'stopped') return halt(state, state.cursor, now);
  return [
    { request: state.request, cursor: state.cursor, kind: 'paused', play: state.play },
    [{ do: 'silence', at: state.cursor }, tell('paused')],
  ];
}

/** A seek, a click or a new selection: whatever plays goes on from there, as another play. */
function moveTo<A>(state: PlayState<A>, asked: number, end: number | undefined): Next<A> {
  const to = Math.max(0, asked);
  switch (state.kind) {
    case 'playing':
      return [{ ...state, cursor: to, play: plainPlay(to, end) }, [{ do: 'move', to, end }]];
    case 'starting':
      return [{ ...state, cursor: to, play: plainPlay(to, end) }, [{ do: 'place', at: to }]];
    case 'paused':
      return [{ ...state, cursor: to, play: plainPlay(to) }, [{ do: 'place', at: to }]];
    case 'stopped':
      return [{ ...state, cursor: to }, [{ do: 'place', at: to }]];
  }
}

function onAnnotationsRenamed<A>(state: PlayState<A>, renamed: (id: A) => A): Next<A> {
  if (state.kind === 'stopped' || state.play.annotation === null) return [state, []];
  const annotation = renamed(state.play.annotation);
  if (annotation === state.play.annotation) return [state, []];
  return [{ ...state, play: { ...state.play, annotation } }, []];
}

function onAnnotationsChanged<A>(state: PlayState<A>, now: PlayFacts<A>): Next<A> {
  // A play that waits, or is paused, reads the end when it starts.
  if (state.kind !== 'playing') return [state, []];
  const { play } = state;
  if (play.annotation === null || play.end === undefined) return [state, []];
  const next = annotationPlayEnd({
    annotation: now.annotation(play.annotation),
    heldEnd: play.end,
    position: now.position,
  });
  if (next.end === play.end) return [state, []];
  if (next.isOver) return atItsEnd(halt(state, play.origin, now));
  return [{ ...state, play: { ...play, end: next.end } }, [{ do: 'setEnd', end: next.end }]];
}

function onContinuousPlayChanged<A>(state: PlayState<A>, now: PlayFacts<A>): Next<A> {
  if (state.kind !== 'playing' && state.kind !== 'starting') return [state, []];
  const { play } = state;
  if (play.annotation === null || play.isSelection || !now.isContinuous(play.annotation)) {
    return [state, []];
  }
  return [
    { ...state, play: { ...play, annotation: null, end: undefined } },
    state.kind === 'playing' ? [{ do: 'setEnd', end: undefined }] : [],
  ];
}

/**
 * How far a player may go on while it is being paused, in seconds: its audio
 * clock runs beside the page (5 ms were seen in Chromium).
 */
const PAUSE_DRIFT = 0.05;

/**
 * The cursor and the place a Stop returns to stay on their beats. The tempo does
 * not change during a play. The player has moved too, but one that changes in the
 * player's own stop or pause is put at the old time of the cursor after that.
 * One that is there already is left alone: a seek at a pause would also move
 * where its own stop returns to.
 */
function onTempoChanged<A>(
  state: PlayState<A>,
  moved: (seconds: number) => number,
  { position }: PlayFacts<A>
): Next<A> {
  if (state.kind === 'playing') return [state, []];
  const cursor = moved(state.cursor);
  const effects: readonly PlayEffect[] =
    cursor === state.cursor || Math.abs(cursor - position) < PAUSE_DRIFT
      ? []
      : [{ do: 'place', at: cursor }];
  if (state.kind === 'stopped') {
    return [cursor === state.cursor ? state : { ...state, cursor }, effects];
  }
  const { play } = state;
  const origin = moved(play.origin);
  const end = play.end === undefined ? undefined : moved(play.end);
  if (cursor === state.cursor && origin === play.origin && end === play.end) return [state, []];
  return [{ ...state, cursor, play: { ...play, origin, end } }, effects];
}

/** A play that waited for a player that goes, or has just come, waits for the next one. */
function waitForNextPlayer<A>(state: PlayState<A>): Next<A> {
  if (state.kind !== 'starting') return [state, []];
  const request = state.request + 1;
  return [{ ...state, request }, [{ do: 'prepare', request }]];
}

function onPlayerReplaced<A>(state: PlayState<A>, now: PlayFacts<A>): Next<A> {
  if (state.kind !== 'playing') return waitForNextPlayer(state);
  const request = state.request + 1;
  return [
    { request, cursor: now.position, kind: 'starting', play: state.play, shows: 'playing' },
    [{ do: 'prepare', request }, tell('starting')],
  ];
}

function onRefused<A>(
  state: PlayState<A>,
  event: { readonly error: unknown; readonly request?: number },
  now: PlayFacts<A>
): Next<A> {
  const isOurs =
    event.request === undefined
      ? state.kind === 'playing'
      : state.kind === 'starting' && event.request === state.request;
  if (!isOurs || state.kind === 'stopped') return [state, []];
  return withNews(halt(state, failurePosition(state, now), now), tellRefused(event.error, 'play'));
}

/** The player threw. From any state: silent, the take saved, and the app told. */
function onFailed<A>(state: PlayState<A>, event: PlayFailedEvent, now: PlayFacts<A>): Next<A> {
  const at = state.kind === 'playing' ? failurePosition(state, now, event.at) : state.cursor;
  return [
    stoppedAt(state, at),
    [
      { do: 'silence', at },
      ...(now.isTakeRunning ? [{ do: 'endTakes' } as const] : []),
      ...(event.wasActive ? [tell('stopped')] : []),
      tellRefused(event.error, event.during),
    ],
  ];
}

/**
 * The one rule of playback for `WebAudioProvider`, `MediaElementProvider`,
 * `<daw-editor>` and `<daw-player>` (#1341): what each event does in each
 * state, and what the player is asked to do for it. Pure: everything it knows is in `state`,
 * `event` and `now`. The same `state` object comes back when nothing changes.
 */
export function playTransition<A>(
  state: PlayState<A>,
  event: PlayEvent<A> | PlayFailedEvent,
  now: PlayFacts<A>
): Next<A> {
  if (event.type !== 'failed' && refusedPlayTime(event) !== null) return [state, []];
  switch (event.type) {
    case 'play':
      return onPlay(state, event, now);
    case 'playAnnotation':
      return onPlayAnnotation(state, event, now);
    case 'toggle': {
      if (now.isTakeRunning) return onStop(state, now);
      if (isPlayingOrStarting(state)) return onPause(state, now, false);
      const { start: from, end } = selectionOrCursorPlay({
        selectionStart: now.selection.start,
        selectionEnd: now.selection.end,
        cursor: state.cursor,
        isLooping: now.isLooping,
      });
      return onPlay(state, { from, end }, now);
    }
    case 'pause':
      return onPause(state, now, false);
    case 'enginePaused':
      return onPause(state, now, true);
    case 'stop':
      return onStop(state, now);
    case 'seek': {
      if (now.isTakeRunning) return [state, []];
      const at = Math.max(0, event.to);
      return withNews(moveTo(state, at, undefined), { do: 'tell', news: { what: 'seeked', at } });
    }
    case 'select': {
      if (now.isTakeRunning) return [state, []];
      return moveTo(state, event.start, newSelectionPlayEnd(event, now.isLooping));
    }
    case 'prepared':
      return state.kind === 'starting' && event.request === state.request
        ? start(state, state.cursor, state.play, now)
        : [state, []];
    case 'refused':
      return onRefused(state, event, now);
    case 'failed':
      return onFailed(state, event, now);
    case 'ended':
      return state.kind === 'playing' ? atItsEnd(halt(state, state.play.origin, now)) : [state, []];
    case 'engineStopped': {
      if (state.kind !== 'playing' && state.kind !== 'paused') return [state, []];
      // It is silent already: stopped again, it would tell the app twice.
      const next = halt(state, state.play.origin, now, 'place');
      return event.atEnd ? atItsEnd(next) : next;
    }
    case 'enginePlayed': {
      const { from, end } = event;
      const request = { from, end, annotation: null, mayResume: true };
      const play = planPlay(state, request, now);
      return [
        { request: state.request + 1, cursor: from, kind: 'playing', play },
        [
          ...(play.end === undefined ? [] : [{ do: 'setEnd', end: play.end } as const]),
          tell('playing'),
        ],
      ];
    }
    case 'annotationsChanged':
      return onAnnotationsChanged(state, now);
    case 'annotationsRenamed':
      return onAnnotationsRenamed(state, event.renamed);
    case 'continuousPlayChanged':
      return onContinuousPlayChanged(state, now);
    case 'tempoChanged':
      return onTempoChanged(state, event.moved, now);
    case 'playerReplaced':
      return onPlayerReplaced(state, now);
    case 'playerGone':
      if (state.kind === 'stopped') return [state, []];
      // A take that runs while this player is paused does not run with it.
      return halt(state, state.play.origin, state.kind === 'paused' ? withoutTake(now) : now);
    case 'playerSwapped':
      return state.kind === 'playing' ? halt(state, now.position, now) : waitForNextPlayer(state);
    case 'audioChanged':
      return halt(state, 0, state.kind === 'stopped' ? withoutTake(now) : now);
    case 'playerFailed':
      return state.kind === 'playing' || state.kind === 'starting'
        ? halt(state, failurePosition(state, now), now)
        : [state, []];
    case 'takeBegan':
      return state.kind === 'paused'
        ? [{ ...state, play: plainPlay(state.cursor) }, []]
        : [state, []];
    case 'takesEnded':
      return isPlayingOrStarting(state) && state.kind !== 'stopped'
        ? halt(state, state.play.origin, now)
        : [state, []];
  }
}
