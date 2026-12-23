import type { ValueSource } from '../valueSource';
import { shownValue } from '../shownValue';
import { playTransition, refusedPlayTime } from './transition';
import type {
  PlayEffect,
  PlayEvent,
  PlayFacts,
  PlayFailedEvent,
  PlayNews,
  PlayState,
} from './types';

/** What a player does for the play state it runs on. */
export interface PlaybackPort<A> {
  /** Read once for each event. */
  now(): PlayFacts<A>;
  /**
   * Resolves when a player that will still be there can start; for one that is
   * being replaced, that is the next. Rejects when the play cannot start.
   */
  prepare(): Promise<void>;
  start(from: number, end: number | undefined): void;
  /** The running play goes on from `to`: no new play, and no count-in. */
  move(to: number, end: number | undefined): void;
  setEnd(end: number | undefined): void;
  pause(): void;
  /** Stop the audio, and rest at `at`. */
  silence(at: number): void;
  /** Move a player that is silent. */
  place(at: number): void;
  /** End and save the takes that run (#1294). */
  endTakes(): void;
  /** Last, with the state already changed: events, callbacks, the frame loop. */
  tell(news: PlayNews): void;
}

/** The play state of one player: read it as a `ValueSource`, change it with `send()`. */
export interface Playback<A> extends ValueSource<PlayState<A>> {
  send(event: PlayEvent<A>): void;
  /**
   * The player is at `position`, in seconds: a play that has reached its end
   * stops. For each frame. Returns whether it stopped.
   */
  reached(position: number): boolean;
  /**
   * Resolves when no play waits, or when the one that waits now has started,
   * was replaced, or will not start. Never rejects: `tell` says why it did not.
   */
  settled(): Promise<void>;
}

/** What the engine says inside a call of ours is the echo of that call. */
const ECHOES: ReadonlySet<string> = new Set(['enginePlayed', 'enginePaused', 'engineStopped']);

const warn = (what: string, error: unknown) =>
  console.warn('[waveform-playlist] ' + what + ': ' + String(error));

/**
 * The owner of a player's play state (#1341). `playTransition` says what an
 * event does; this stores the new state, has the player do it, and tells who
 * asked to be told, in that order.
 */
export function createPlayback<A>(port: PlaybackPort<A>, cursor = 0): Playback<A> {
  let state: PlayState<A> = { request: 0, cursor, kind: 'stopped' };
  let published: PlayState<A> = state;
  let isRunningEffects = false;
  let isEndingTakes = false;
  let queue: readonly PlayEvent<A>[] = [];
  const listeners = new Map<symbol, (value: PlayState<A>) => void>();

  const publish = () => {
    if (published === state) return;
    published = state;
    const value = state;
    for (const listener of [...listeners.values()]) {
      // A listener asked for something else: that has told them all.
      if (state !== value) return;
      try {
        listener(value);
      } catch (error) {
        warn('A listener of the play state threw', error);
      }
    }
  };

  const prepare = (request: number) => {
    port.prepare().then(
      () => send({ type: 'prepared', request }),
      (error) => {
        if (state.kind === 'starting' && state.request === request) {
          send({ type: 'refused', request, error });
        } else {
          warn('A play that is no longer waited for could not start', error);
        }
      }
    );
  };

  const run = (effect: Exclude<PlayEffect, { do: 'tell' }>) => {
    switch (effect.do) {
      case 'prepare':
        return prepare(effect.request);
      case 'start':
        return port.start(effect.from, effect.end);
      case 'move':
        return port.move(effect.to, effect.end);
      case 'setEnd':
        return port.setEnd(effect.end);
      case 'pause':
        return port.pause();
      case 'silence':
        return port.silence(effect.at);
      case 'place':
        return port.place(effect.at);
      case 'endTakes':
        isEndingTakes = true;
        try {
          port.endTakes();
        } finally {
          isEndingTakes = false;
        }
    }
  };

  const tellAll = (effects: readonly PlayEffect[]) => {
    for (const effect of effects) {
      if (effect.do !== 'tell') continue;
      try {
        port.tell(effect.news);
      } catch (error) {
        warn('What follows the play state threw', error);
      }
    }
  };

  /** Everything `failed` asks for is tried, whatever throws: the first error is the one told. */
  const fail = (event: PlayFailedEvent, now: PlayFacts<A>): readonly PlayEffect[] => {
    const [next, effects] = playTransition(state, event, now);
    state = next;
    for (const effect of effects) {
      if (effect.do === 'tell') continue;
      try {
        run(effect);
      } catch (error) {
        warn('Playback could not be stopped cleanly', error);
      }
    }
    return effects;
  };

  const handle = (event: PlayEvent<A>) => {
    const now = port.now();
    const wasActive = state.kind !== 'stopped';
    const [next, effects] = playTransition(state, event, now);
    state = next;
    let told = effects;
    isRunningEffects = true;
    try {
      for (const effect of effects) {
        if (effect.do === 'tell') continue;
        try {
          run(effect);
        } catch (error) {
          const at =
            effect.do === 'start' ? effect.from : effect.do === 'move' ? effect.to : undefined;
          told = fail({ type: 'failed', error, during: event.type, at, wasActive }, now);
          break;
        }
      }
    } finally {
      isRunningEffects = false;
    }
    tellAll(told);
    publish();
  };

  function send(event: PlayEvent<A>): void {
    const refused = refusedPlayTime(event);
    if (refused !== null) {
      console.warn(
        '[waveform-playlist] ' +
          event.type +
          ': got ' +
          shownValue(refused.time) +
          ', which is not a time in seconds; nothing changes'
      );
      return;
    }
    if (isRunningEffects) {
      if (ECHOES.has(event.type)) return;
      if (event.type === 'takesEnded' && isEndingTakes) return;
      queue = [...queue, event];
      return;
    }
    handle(event);
    while (queue.length > 0 && !isRunningEffects) {
      const [first, ...rest] = queue;
      queue = rest;
      handle(first);
    }
  }

  return {
    getSnapshot: () => state,
    subscribe(listener) {
      const token = Symbol('subscription');
      listeners.set(token, listener);
      return () => {
        listeners.delete(token);
      };
    },
    send,
    settled() {
      const { kind, request } = state;
      if (kind !== 'starting') return Promise.resolve();
      return new Promise((resolve) => {
        const token = Symbol('settled');
        listeners.set(token, (value) => {
          if (value.kind === 'starting' && value.request === request) return;
          listeners.delete(token);
          resolve();
        });
      });
    },
    reached(position) {
      if (state.kind !== 'playing' || state.play.end === undefined) return false;
      if (position < state.play.end) return false;
      send({ type: 'ended' });
      return true;
    },
  };
}
