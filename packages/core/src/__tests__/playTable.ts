import { playTransition } from '../playback';
import type { PlayEffect, PlayEvent, PlayFacts, PlayFailedEvent, PlayState } from '../playback';

/** The states of the table. Each began at 2; the player is at 4 while it plays. */
export const STATES: Readonly<Record<string, PlayState<string>>> = (() => {
  const play = { origin: 2, end: undefined, annotation: null, isSelection: false };
  const base = { request: 5, cursor: 3 };
  return {
    stopped: { ...base, kind: 'stopped' },
    'starting (from stopped)': { ...base, kind: 'starting', play, shows: 'stopped' },
    'starting (from playing)': { ...base, kind: 'starting', play, shows: 'playing' },
    'starting (from paused)': { ...base, kind: 'starting', play, shows: 'paused' },
    playing: { ...base, kind: 'playing', play },
    paused: { ...base, kind: 'paused', play },
  };
})();

export const EVENTS: Readonly<Record<string, PlayEvent<string> | PlayFailedEvent>> = {
  play: { type: 'play', from: 6 },
  'play from the cursor': { type: 'play' },
  playAnnotation: { type: 'playAnnotation', annotation: 'a', start: 7, end: 9 },
  toggle: { type: 'toggle' },
  pause: { type: 'pause' },
  stop: { type: 'stop' },
  seek: { type: 'seek', to: 6 },
  select: { type: 'select', start: 6, end: 8 },
  prepared: { type: 'prepared', request: 5 },
  'prepared, an older request': { type: 'prepared', request: 4 },
  refused: { type: 'refused', request: 5, error: 'no' },
  'refused, an older request': { type: 'refused', request: 4, error: 'no' },
  'refused, late': { type: 'refused', error: 'no' },
  failed: { type: 'failed', error: 'no', during: 'stop', wasActive: true },
  ended: { type: 'ended' },
  enginePlayed: { type: 'enginePlayed', from: 6 },
  'enginePlayed, to an end': { type: 'enginePlayed', from: 6, end: 8 },
  enginePaused: { type: 'enginePaused' },
  engineStopped: { type: 'engineStopped' },
  'engineStopped, at its end': { type: 'engineStopped', atEnd: true },
  annotationsChanged: { type: 'annotationsChanged' },
  annotationsRenamed: { type: 'annotationsRenamed', renamed: () => 'z' },
  continuousPlayChanged: { type: 'continuousPlayChanged' },
  playerReplaced: { type: 'playerReplaced' },
  playerGone: { type: 'playerGone' },
  playerSwapped: { type: 'playerSwapped' },
  audioChanged: { type: 'audioChanged' },
  playerFailed: { type: 'playerFailed' },
  'tempoChanged, to half': { type: 'tempoChanged', moved: (seconds) => seconds * 2 },
  takeBegan: { type: 'takeBegan' },
  takesEnded: { type: 'takesEnded' },
};

export function facts(given: Partial<PlayFacts<string>> = {}): PlayFacts<string> {
  return {
    position: 4,
    isReady: true,
    canPlay: true,
    isTakeRunning: false,
    isLooping: false,
    selection: { start: 0, end: 0 },
    annotation: () => undefined,
    isContinuous: () => false,
    ...given,
  };
}

function effectText(effect: PlayEffect): string {
  switch (effect.do) {
    case 'start':
      return 'start ' + effect.from + (effect.end === undefined ? '' : ' to ' + effect.end);
    case 'move':
      return 'move ' + effect.to + (effect.end === undefined ? '' : ' to ' + effect.end);
    case 'setEnd':
      return 'end ' + effect.end;
    case 'silence':
    case 'place':
      return effect.do + ' ' + effect.at;
    case 'tell':
      return (
        'tell ' +
        effect.news.what +
        (effect.news.what === 'stopped' && effect.news.atEnd ? ' at its end' : '')
      );
    default:
      return effect.do;
  }
}

/** One cell: the state after, and what the player is asked. "–" changes nothing. */
export function cell(
  state: PlayState<string>,
  event: PlayEvent<string> | PlayFailedEvent,
  now: PlayFacts<string>
): string {
  const [next, effects] = playTransition(state, event, now);
  const asked = effects.map(effectText).join(', ');
  if (next === state) return asked === '' ? '–' : 'same: ' + asked;
  const origin = next.kind === 'stopped' ? '' : ' (stop ' + next.play.origin + ')';
  return next.kind + ' ' + next.cursor + origin + (asked === '' ? '' : ': ' + asked);
}

export function table(now: PlayFacts<string>): Record<string, Record<string, string>> {
  const rows: Record<string, Record<string, string>> = {};
  for (const [name, event] of Object.entries(EVENTS)) {
    rows[name] = {};
    for (const [key, state] of Object.entries(STATES)) rows[name][key] = cell(state, event, now);
  }
  return rows;
}
