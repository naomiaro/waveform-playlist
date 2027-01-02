import { expect, it, vi } from 'vitest';
import { isNewElementAllowed } from '../isNewElementAllowed';

/** A page whose new audio elements answer a `play()` with `play`. */
function pageOf(play: (element: { paused: boolean }) => unknown) {
  const done: string[] = [];
  const element = {
    paused: true,
    play() {
      done.push('play');
      return play(element);
    },
    pause() {
      done.push('pause');
      element.paused = true;
    },
  };
  const createElementNS = vi.fn(() => element);
  return { done, element, createElementNS, page: { createElementNS } as unknown as Document };
}

const plays = (element: { paused: boolean }) => {
  element.paused = false;
  return new Promise<void>(() => {});
};
const refuses = () => Promise.reject(new DOMException('no gesture', 'NotAllowedError'));

it('is true where a new element plays, and leaves that one paused', () => {
  const { page, done, element } = pageOf(plays);
  expect(isNewElementAllowed(page)).toBe(true);
  expect(done).toEqual(['play', 'pause']);
  expect(element.paused).toBe(true);
});

// The rejected promise is handled: vitest fails the run on one that is not.
it('is false where its play is refused', () => {
  expect(isNewElementAllowed(pageOf(refuses).page)).toBe(false);
});

it('makes an HTML audio element in any kind of page', () => {
  const { page, createElementNS } = pageOf(plays);
  isNewElementAllowed(page);
  // `createElement('audio')` of an SVG or XML page is no audio element.
  expect(createElementNS.mock.calls).toEqual([['http://www.w3.org/1999/xhtml', 'audio']]);
});

// jsdom: `play()` returns nothing and leaves the element paused.
it('is true in a document that plays nothing at all', () => {
  expect(isNewElementAllowed(pageOf(() => undefined).page)).toBe(true);
});
