import { describe, expect, it } from 'vitest';
import { playTransition, shownPhase } from '../playback';
import type { PlayEffect, PlayEvent, PlayFailedEvent, PlayState } from '../playback';
import { facts } from './playTable';

/** mulberry32. */
function randomOf(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TIMES = [0, 1, 2, 3, 4, 5, 6, 8];
const RUNS = 4000;
const STEPS = 25;
const THROWS = 0.04;

/**
 * A player that does what it is asked, throws now and then, and checks after
 * every event that it and the state agree.
 */
function playAtRandom(seed: number, seen: Set<string>): string[] {
  const random = randomOf(seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const faults: string[] = [];
  let state = { request: 0, cursor: 0, kind: 'stopped' } as PlayState<string>;
  let isAudible = false;
  let position = 0;
  let isReady = random() < 0.5;
  let isTakeRunning = false;
  /** Where the running take began; `null` once another play has replaced its own. */
  let takeAt: number | null = null;
  let isContinuous = false;
  let selection = { start: 0, end: 0 };
  let annotations: Record<string, { start: number; end: number }> = {
    a: { start: 2, end: 5 },
    b: { start: 5, end: 8 },
  };
  /** `starting` was told, and what became of it was not yet. */
  let isOpen = false;

  const send = (event: PlayEvent<string> | PlayFailedEvent) => {
    const held = annotations;
    const now = facts({
      position,
      isReady,
      isTakeRunning,
      selection,
      annotation: (id) => held[id],
      isContinuous: () => isContinuous,
    });
    const before = state;
    const copy = JSON.stringify(before);
    const [next, effects] = playTransition(before, event, now);
    const fault = (what: string) =>
      faults.push(what + ' ' + JSON.stringify({ seed, event, before, state, position }));
    seen.add(before.kind + ' ' + event.type);
    if (JSON.stringify(before) !== copy) fault('the state was changed in place');
    if (JSON.stringify(playTransition(before, event, now)) !== JSON.stringify([next, effects])) {
      fault('another answer to the same question');
    }
    state = next;
    if (next === before && event.type !== 'failed' && effects.some((e) => e.do === 'tell')) {
      fault('told of nothing');
    }
    if (next.kind === 'starting' && before.kind === 'playing' && shownPhase(next) !== 'playing') {
      fault('isPlaying dropped by a wait');
    }
    const hadTake = isTakeRunning;
    if (event.type === 'enginePlayed') takeAt = null;

    for (const effect of effects) {
      if (event.type !== 'failed' && effect.do !== 'tell' && random() < THROWS) {
        const at =
          effect.do === 'start' ? effect.from : effect.do === 'move' ? effect.to : undefined;
        const wasActive = before.kind !== 'stopped';
        send({ type: 'failed', error: 'x', during: event.type, at, wasActive });
        if (state.kind !== 'stopped' || isTakeRunning) fault('a failure left something running');
        return;
      }
      perform(effect, fault);
    }
    if (hadTake && !isTakeRunning && takeAt !== null && state.cursor !== takeAt) {
      fault('the cursor is not where the take began');
    }
    if (event.type === 'playerReplaced' && state.kind === 'starting') {
      isAudible = false;
      isReady = false;
    }
    if ((state.kind === 'playing') !== isAudible) fault('the audio disagrees with the state');
    if (isOpen !== (state.kind === 'starting'))
      fault('starting is not followed by what became of it');
    if (state.kind === 'stopped' && position !== state.cursor)
      fault('the player is not at the cursor');
    if (state.kind === 'playing' && state.play.end !== undefined && state.play.end <= position) {
      fault('it plays past its end');
    }
    if (hadTake && state.kind === 'paused' && before.kind === 'playing') fault('a take was paused');
  };

  const perform = (effect: PlayEffect, fault: (what: string) => void) => {
    switch (effect.do) {
      case 'start':
        isAudible = true;
        isReady = true;
        position = effect.from;
        return;
      case 'move':
        if (!isAudible) fault('a silent player was moved as if it played');
        position = effect.to;
        return;
      case 'setEnd':
        if (!isAudible) fault('a silent player was given an end');
        return;
      case 'pause':
        isAudible = false;
        return;
      case 'silence':
        isAudible = false;
        position = effect.at;
        return;
      case 'place':
        if (isAudible) fault('a player that is heard was placed');
        position = effect.at;
        return;
      case 'endTakes':
        isTakeRunning = false;
        return;
      case 'tell':
        if (effect.news.what === 'starting') isOpen = true;
        else if (effect.news.what !== 'seeked' && effect.news.what !== 'refused') isOpen = false;
    }
  };

  const steps: readonly (() => void)[] = [
    () => send({ type: 'play', from: random() < 0.5 ? undefined : pick(TIMES) }),
    () => send({ type: 'play', from: pick(TIMES), end: pick(TIMES) }),
    () => send({ type: 'toggle' }),
    () => {
      const id = pick(['a', 'b']);
      send({ type: 'playAnnotation', annotation: id, ...annotations[id] });
    },
    () => {
      if (state.kind !== 'starting') return;
      isReady = true;
      send({ type: 'prepared', request: state.request });
    },
    () => {
      const before = state;
      send({ type: 'prepared', request: state.request - 1 });
      send({ type: 'refused', request: state.request - 1, error: 'x' });
      if (state !== before) faults.push('a late answer was acted on, seed ' + seed);
    },
    () =>
      send({
        type: 'refused',
        error: 'x',
        ...(state.kind === 'starting' && { request: state.request }),
      }),
    () => send({ type: 'pause' }),
    () => send({ type: 'stop' }),
    () => send({ type: 'ended' }),
    () => {
      isAudible = false;
      send({ type: 'enginePaused' });
    },
    () => {
      isAudible = false;
      send({ type: 'engineStopped' });
    },
    () => {
      if (!isReady && random() < 0.7) return;
      isReady = true;
      isAudible = true;
      position = pick(TIMES);
      send({ type: 'enginePlayed', from: position });
    },
    () => send({ type: 'seek', to: pick(TIMES) }),
    () => {
      if (isTakeRunning) return;
      const [a, b] = [pick(TIMES), pick(TIMES)];
      selection = { start: Math.min(a, b), end: Math.max(a, b) };
      send({ type: 'select', ...selection });
    },
    () => {
      annotations = { ...annotations, a: { start: 2, end: pick([2.5, 4, 5]) } };
      send({ type: 'annotationsChanged' });
    },
    () => {
      isContinuous = !isContinuous;
      send({ type: 'continuousPlayChanged' });
    },
    () => send({ type: 'playerReplaced' }),
    () => {
      takeAt = null;
      send({
        type: pick(['playerGone', 'playerSwapped', 'audioChanged', 'playerFailed'] as const),
      });
    },
    () => {
      if (isTakeRunning) {
        isTakeRunning = false;
        send({ type: 'takesEnded' });
      } else if (state.kind === 'stopped' || state.kind === 'paused') {
        isTakeRunning = true;
        takeAt = state.cursor;
        send({ type: 'takeBegan' });
      }
    },
  ];

  for (let i = 0; i < STEPS && faults.length === 0; i++) {
    if (isAudible) {
      const end = state.kind === 'playing' ? (state.play.end ?? 99) : 99;
      position = Math.min(position + random(), end - 0.001);
    }
    // The audio context was suspended.
    if (random() < 0.1) isReady = false;
    pick(steps)();
  }
  return faults;
}

describe('the play state under random events', { timeout: 60_000 }, () => {
  it('agrees with a player that does what it is asked', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= RUNS; seed++) {
      expect(playAtRandom(seed, seen)).toEqual([]);
    }
    // Twenty-three events in four states, but a take begins only at rest.
    expect(seen.size).toBe(4 * 23 - 2);
  });
});
