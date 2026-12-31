import { describe, expect, it } from 'vitest';
import { StartQuestion } from '../src/startQuestion';

const EMPTY = 0;
const IDLE = 1;
const LOADING = 2;
const NO_SOURCE = 3;

function setup(state: { networkState: number; readyState?: number; currentSrc?: string }) {
  const element = {
    readyState: 0,
    currentSrc: '',
    ...state,
    paused: true,
    muted: false,
    volume: 1,
    asked: 0,
    play() {
      element.asked++;
      element.paused = false;
      return Promise.resolve();
    },
    pause() {
      element.paused = true;
    },
  };
  const question = new StartQuestion(element as unknown as HTMLMediaElement);
  return { element, question, ask: () => void question.ask(() => true) };
}

describe('when an element is asked', () => {
  it.each([
    ['has loaded', { networkState: IDLE, readyState: 4 }, 1],
    ['loads already, when the player gets it', { networkState: LOADING, currentSrc: 'a' }, 1],
    ['is empty', { networkState: EMPTY }, 0],
    ['looks for its source', { networkState: NO_SOURCE }, 0],
  ])('that %s', (_name, state, asked) => {
    const { element, ask } = setup(state);
    ask();
    expect(element.asked).toBe(asked);
  });

  // The `emptied` of that load can still be on its way.
  it('that was given another source: not before the loadstart of that one', () => {
    const { element, question, ask } = setup({ networkState: LOADING, currentSrc: 'a' });
    element.currentSrc = 'b';
    ask();
    expect(element.asked).toBe(0);
    question.handleEmptied();
    question.handleLoadStart();
    expect(element.asked).toBe(1);
    ask();
    expect(element.asked).toBe(2);
  });

  it('that has loaded another source since, whose events a busy page has not heard', () => {
    const { element, ask } = setup({ networkState: LOADING, currentSrc: 'a' });
    Object.assign(element, { currentSrc: 'b', readyState: 1 });
    ask();
    expect(element.asked).toBe(1);
  });

  it('that looks for a newer source at the loadstart of an older: at the next', () => {
    const { element, question, ask } = setup({ networkState: NO_SOURCE });
    ask();
    question.handleLoadStart();
    expect(element.asked).toBe(0);
    element.networkState = LOADING;
    question.handleLoadStart();
    expect(element.asked).toBe(1);
  });

  it('once for each question', () => {
    const { element, question, ask } = setup({ networkState: NO_SOURCE });
    ask();
    element.networkState = LOADING;
    question.handleLoadStart();
    question.handleLoadStart();
    expect(element.asked).toBe(1);
  });

  it('and not for a question that a newer one has replaced', () => {
    const { element, question, ask } = setup({ networkState: NO_SOURCE });
    ask();
    Object.assign(element, { networkState: IDLE, readyState: 4 });
    ask();
    expect(element.asked).toBe(1);
    question.handleLoadStart();
    expect(element.asked).toBe(1);
  });
});

describe('the events it takes', () => {
  it('are a play and a pause for each question, in that order', () => {
    const { question, ask } = setup({ networkState: IDLE, readyState: 4 });
    ask();
    ask();
    const events = ['pause', 'play', 'play', 'pause', 'play', 'pause', 'play', 'pause'] as const;
    expect(events.map((event) => question.takes(event))).toEqual([
      false,
      true,
      false,
      true,
      true,
      true,
      false,
      false,
    ]);
  });

  it('are none of before a load, also with the play heard already', () => {
    const { question, ask } = setup({ networkState: IDLE, readyState: 4 });
    ask();
    expect(question.takes('play')).toBe(true);
    question.handleEmptied();
    expect(question.takes('pause')).toBe(false);
    ask();
    expect(question.takes('play')).toBe(true);
    expect(question.takes('pause')).toBe(true);
  });
});
