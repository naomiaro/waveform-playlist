import { describe, expect, it } from 'vitest';
import { playTransition } from '../playback';
import type { PlayEvent, PlayFacts, PlayState } from '../playback';
import { cell, EVENTS, facts, STATES, table } from './playTable';
import { AT_REST, DURING_A_TAKE, NOT_READY } from './playTableExpected';

const state = (given: object): PlayState<string> =>
  ({ request: 5, cursor: 3, kind: 'stopped', ...given }) as PlayState<string>;

/** A play of the annotation `a`, which is from 2 to 5 and was from 2 to 4. */
const ofAnnotation = { origin: 2, end: 4, annotation: 'a', isSelection: false };
const withA = (given: Partial<PlayFacts<string>> = {}) =>
  facts({ annotation: (id) => (id === 'a' ? { start: 2, end: 5 } : undefined), ...given });
const run = (from: PlayState<string>, event: PlayEvent<string>, now = withA()) =>
  playTransition(from, event, now);

describe('the table: every event in every state', () => {
  it.each([
    ['ready, no take', {}, AT_REST],
    ['during a take', { isTakeRunning: true }, DURING_A_TAKE],
  ] as const)('%s', (_name, given, expected) => {
    expect(table(facts(given))).toEqual(expected);
    // Every pair has a cell of its own above.
    expect(Object.keys(expected)).toEqual(Object.keys(EVENTS));
    for (const row of Object.values(expected))
      expect(Object.keys(row)).toEqual(Object.keys(STATES));
  });

  it('a play that has to wait', () => {
    const rows = table(facts({ isReady: false }));
    for (const [name, row] of Object.entries(NOT_READY)) expect(rows[name]).toEqual(row);
  });

  it('before the first ready nothing plays and nothing waits', () => {
    const now = facts({ canPlay: false, isReady: false });
    for (const name of ['play', 'play from the cursor', 'playAnnotation']) {
      for (const from of Object.values(STATES)) expect(cell(from, EVENTS[name], now)).toBe('–');
    }
    expect(cell(STATES.stopped, EVENTS.toggle, now)).toBe('–');
  });
});

describe('a play that ends where it starts', () => {
  it.each([true, false])('moves the cursor and says nothing (ready: %s)', (isReady) => {
    const now = facts({ isReady });
    const [next, effects] = run(state({}), { type: 'play', from: 5, end: 5 }, now);
    expect(next).toMatchObject({ kind: 'stopped', cursor: 5 });
    expect(effects.filter((effect) => effect.do === 'tell' || effect.do === 'prepare')).toEqual([]);
  });
});

describe('what a play is', () => {
  const paused = state({ kind: 'paused', play: ofAnnotation });

  it('carries a paused play of an annotation on, to the end it has now', () => {
    const [next] = run(paused, { type: 'play' });
    expect(next).toMatchObject({ kind: 'playing', cursor: 3, play: { ...ofAnnotation, end: 5 } });
  });

  it('is plain with continuous play on, from elsewhere, with an end, or during a take', () => {
    const plain = { annotation: null };
    const cases: readonly [PlayEvent<string>, Partial<PlayFacts<string>>][] = [
      [{ type: 'play' }, { isContinuous: () => true }],
      [{ type: 'play', from: 3.5 }, {}],
      [{ type: 'play', end: 4.5 }, {}],
      [{ type: 'play' }, { isTakeRunning: true }],
    ];
    for (const [event, given] of cases) {
      expect(run(paused, event, withA(given))[0]).toMatchObject({ kind: 'playing', play: plain });
    }
  });

  it('is never a paused one carried on when an annotation is clicked', () => {
    const event = { type: 'playAnnotation', annotation: 'b', start: 3, end: 6 } as const;
    const [next] = run(paused, event, withA({ isContinuous: (id) => id === 'b' }));
    expect(next).toMatchObject({ play: { origin: 3, end: undefined, annotation: null } });
  });

  it('is the selection, and Stop returns to its start', () => {
    const now = facts({ selection: { start: 2, end: 6 } });
    expect(run(state({ cursor: 4 }), { type: 'toggle' }, now)[0]).toMatchObject({
      kind: 'playing',
      cursor: 4,
      play: { origin: 2, end: 6, isSelection: true },
    });
    // A take is a plain play from the cursor.
    const during = { ...now, isTakeRunning: true };
    expect(run(state({ cursor: 4 }), { type: 'play', end: 6 }, during)[0]).toMatchObject({
      play: { origin: 4, isSelection: false },
    });
  });

  it('is open-ended from the cursor when the loop is on', () => {
    const now = facts({ selection: { start: 2, end: 6 }, isLooping: true });
    expect(run(state({}), { type: 'toggle' }, now)[1][0]).toEqual({
      do: 'start',
      from: 3,
      end: undefined,
    });
  });
});

describe('the end of a play', () => {
  const playing = state({ kind: 'playing', play: ofAnnotation });
  const starting = state({ kind: 'starting', shows: 'stopped', play: ofAnnotation });

  it('is the one the annotation has when the play starts', () => {
    const [next, effects] = run(starting, { type: 'prepared', request: 5 });
    expect(next).toMatchObject({ play: { end: 5 } });
    expect(effects[0]).toEqual({ do: 'start', from: 3, end: 5 });
  });

  it('is gone when continuous play was switched on while it waited', () => {
    const now = withA({ isContinuous: () => true });
    const [next] = run(starting, { type: 'prepared', request: 5 }, now);
    expect(next).toMatchObject({ play: { end: undefined, annotation: null } });
  });

  it('stays with continuous play on when the selection is what plays', () => {
    const play = { ...ofAnnotation, isSelection: true };
    const waiting = state({ kind: 'starting', shows: 'stopped', play });
    const now = withA({ isContinuous: () => true });
    expect(run(waiting, { type: 'prepared', request: 5 }, now)[1][0]).toMatchObject({ end: 5 });
  });

  it('follows the annotation, and ends the play when it is passed', () => {
    const moved = run(playing, { type: 'annotationsChanged' }, withA({ position: 4.5 }));
    expect(moved[1]).toEqual([{ do: 'setEnd', end: 5 }]);
    const passed = run(playing, { type: 'annotationsChanged' }, withA({ position: 5 }));
    expect(passed[0]).toMatchObject({ kind: 'stopped', cursor: 2 });
    expect(passed[1]).toContainEqual({ do: 'tell', news: { what: 'stopped', atEnd: true } });
  });

  it('is kept when the annotation is gone', () => {
    const now = facts({ position: 3 });
    expect(run(playing, { type: 'annotationsChanged' }, now)).toEqual([playing, []]);
  });

  it('follows a rename, also while paused or waiting', () => {
    const now = facts({
      position: 3,
      annotation: (id) => (id === 'z' ? { start: 2, end: 4 } : undefined),
    });
    for (const kind of ['playing', 'starting', 'paused']) {
      const from = state({ kind, shows: 'stopped', play: ofAnnotation });
      const [next, effects] = run(from, { type: 'annotationsRenamed', renamed: () => 'z' }, now);
      expect(next).toMatchObject({ kind, play: { annotation: 'z', end: 4 } });
      expect(effects).toEqual([]);
    }
  });

  it('stays on its beat when the tempo changes at a pause, as the cursor does', () => {
    const paused = state({ kind: 'paused', play: ofAnnotation });
    const half = run(paused, { type: 'tempoChanged', moved: (seconds) => seconds * 2 });
    expect(half).toMatchObject([
      { cursor: 6, play: { origin: 4, end: 2 * ofAnnotation.end! } },
      [{ do: 'place', at: 6 }],
    ]);
    // The player has gone there already.
    const event = { type: 'tempoChanged', moved: (seconds: number) => seconds * 2 } as const;
    expect(run(paused, event, facts({ position: 6 }))).toEqual([half[0], []]);
    // Its clock went on by 5 ms while it was being paused.
    expect(run(paused, event, facts({ position: 6.01 }))).toEqual([half[0], []]);
    // A tempo that lies after all of them.
    expect(run(paused, { type: 'tempoChanged', moved: (seconds) => seconds })[0]).toBe(paused);
    // One that lies between them.
    const after = run(paused, { type: 'tempoChanged', moved: (s) => (s > 3 ? s + 1 : s) });
    expect(after[0]).toMatchObject({ cursor: 3, play: { end: ofAnnotation.end! + 1 } });
  });

  it('goes when continuous play is switched on, but not for the selection', () => {
    const now = withA({ isContinuous: () => true });
    const event = { type: 'continuousPlayChanged' } as const;
    expect(run(playing, event, now)[1]).toEqual([{ do: 'setEnd', end: undefined }]);
    expect(run(starting, event, now)).toMatchObject([{ play: { end: undefined } }, []]);
    const selection = state({ kind: 'playing', play: { ...ofAnnotation, isSelection: true } });
    expect(run(selection, event, now)).toEqual([selection, []]);
  });

  it('at or before the start plays nothing, and is told only when something was active', () => {
    const event = { type: 'play', from: 6, end: 6 } as const;
    expect(cell(state({}), event, facts())).toBe('stopped 6: place 6');
    expect(cell(STATES.playing, event, facts())).toBe('stopped 6: silence 6, tell stopped');
  });
});

describe('a play made on the player, to the end of the selection', () => {
  const paused = { kind: 'paused', cursor: 3 };
  const plain = { origin: 2, end: undefined, annotation: null, isSelection: false };
  it.each<[string, object, Partial<PlayFacts<string>> & { readonly end?: number }]>([
    ['a plain play', plain, {}],
    ["the selection's play", { ...plain, end: 6, isSelection: true }, {}],
    ["an annotation's play", ofAnnotation, {}],
    ["an annotation's play, its range the selection's", ofAnnotation, { end: 5 }],
    ["an annotation's play, continuous play on", ofAnnotation, { isContinuous: () => true }],
  ])('carries %s on as the Play button does', (_name, play, { end = 6, ...given }) => {
    const now = withA({ selection: { start: 2, end }, ...given });
    const from = state({ ...paused, play });
    const [pressed] = run(from, { type: 'toggle' }, now);
    expect(run(from, { type: 'enginePlayed', from: 3, end }, now)[0]).toEqual(pressed);
    expect(pressed).toMatchObject({ play: { origin: 2, end, isSelection: true } });
  });
});

describe('times', () => {
  it('that are not finite change nothing', () => {
    const events: readonly PlayEvent<string>[] = [
      { type: 'play', from: NaN },
      { type: 'play', from: Infinity },
      { type: 'play', from: 1, end: NaN },
      { type: 'playAnnotation', annotation: 'a', start: NaN, end: 2 },
      { type: 'seek', to: NaN },
      { type: 'select', start: 1, end: Infinity },
      { type: 'seek', to: '3' as unknown as number },
    ];
    for (const event of events) {
      for (const from of Object.values(STATES)) {
        const [next, effects] = run(from, event);
        expect(next).toBe(from);
        expect(effects).toEqual([]);
      }
    }
  });

  it('may have an infinite end, and are held at 0', () => {
    expect(run(state({}), { type: 'play', end: Infinity })[0].kind).toBe('playing');
    expect(run(state({}), { type: 'play', from: -2 })[0].cursor).toBe(0);
    expect(run(state({}), { type: 'seek', to: -2 })[0].cursor).toBe(0);
  });
});
