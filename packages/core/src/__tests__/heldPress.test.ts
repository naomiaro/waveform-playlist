// @vitest-environment happy-dom
// One press does one thing: which repeats of a held key are kept from the
// button that has the focus. What the browser does with them is in
// e2e/track-of-a-take.spec.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { handleKeyboardEvent, stopUnavailablePresses } from '../index';

let button: HTMLElement;
let other: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '<button id="a">A</button><button id="b">B</button><input>';
  button = document.getElementById('a')!;
  other = document.getElementById('b')!;
});
let off = () => {};
afterEach(() => off());

/** A page with a shortcut list, as the last listener of the key. */
function page(shortcuts: Parameters<typeof handleKeyboardEvent>[1], enabled = true) {
  const listen = (e: KeyboardEvent) => handleKeyboardEvent(e, shortcuts, enabled);
  window.addEventListener('keydown', listen);
  off = () => window.removeEventListener('keydown', listen);
}
/** Whether the browser is left to act on the key. */
const down = (on: Element, key: string, repeat = false) =>
  on.dispatchEvent(
    new KeyboardEvent('keydown', { key, repeat, bubbles: true, composed: true, cancelable: true })
  );
const unavailable = (is: boolean) =>
  is ? button.setAttribute('aria-disabled', 'true') : button.removeAttribute('aria-disabled');

describe.each([' ', 'Enter'])('a held "%s"', (key) => {
  it('that a shortcut took from an unavailable button never presses it', () => {
    const action = vi.fn(() => unavailable(false));
    page([{ key, action }]);
    unavailable(true);
    expect(down(button, key)).toBe(false);
    expect(down(button, key, true)).toBe(false);
    expect(down(button, key, true)).toBe(false);
    expect(action).toHaveBeenCalledTimes(1);
    // The next press is the button's.
    expect(down(button, key)).toBe(true);
    expect(down(button, key, true)).toBe(true);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it.each([true, false])('no shortcut took does not either (shortcuts enabled: %s)', (enabled) => {
    page([], enabled);
    unavailable(true);
    expect(down(button, key)).toBe(false);
    unavailable(false);
    expect(down(button, key, true)).toBe(false);
  });

  it('that began on another element does not press the one the focus moved to', () => {
    page([]);
    expect(down(other, key)).toBe(true);
    expect(down(button, key, true)).toBe(false);
    expect(down(document.body, key)).toBe(true);
    expect(down(button, key, true)).toBe(false);
    // Back on the button it began on.
    expect(down(button, key)).toBe(true);
    down(other, key, true);
    expect(down(button, key, true)).toBe(true);
  });

  it('a shortcut took on the page does not press the button the focus moved to', () => {
    page([{ key, action: () => {} }]);
    expect(down(document.body, key)).toBe(false);
    expect(down(button, key, true)).toBe(false);
  });

  it('leaves a text field its repeats', () => {
    page([{ key, action: () => {} }]);
    down(document.body, key);
    expect(down(document.querySelector('input')!, key, true)).toBe(true);
  });
});

it('a shortcut that keeps the default leaves the press to the button', () => {
  page([{ key: 'x', action: () => {}, preventDefault: false }]);
  expect(down(button, 'x')).toBe(true);
  expect(down(button, 'x', true)).toBe(true);
});

describe('stopUnavailablePresses, on a page with no shortcuts', () => {
  let clicks: MouseEvent[];
  let cleanup: () => void;
  beforeEach(() => {
    clicks = [];
    button.addEventListener('click', (e) => clicks.push(e));
    // Added after a listener of the button's own, it runs before it.
    cleanup = stopUnavailablePresses(button);
  });
  afterEach(() => cleanup());

  const pointer = (type: string, on: EventTarget = button, pointerId = 1) =>
    on.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true, composed: true }), { pointerId })
    );
  /** A click a pointer made: `detail` counts the clicks. */
  const click = (detail = 1, after = 0) => {
    const event = new MouseEvent('click', { bubbles: true, detail });
    if (after) Object.defineProperty(event, 'timeStamp', { value: event.timeStamp + after });
    button.dispatchEvent(event);
  };

  it.each([' ', 'Enter'])('a "%s" that began while the button was unavailable', (key) => {
    unavailable(true);
    expect(down(button, key)).toBe(false);
    unavailable(false);
    expect(down(button, key, true)).toBe(false);
    expect(down(button, key)).toBe(true);
    // Held on a button that acts again at each repeat (a zoom).
    expect(down(button, key, true)).toBe(true);
  });

  it('together with a shortcut list, for the same event', () => {
    page([{ key: ' ', action: () => unavailable(false) }]);
    unavailable(true);
    expect(down(button, ' ')).toBe(false);
    expect(down(button, ' ', true)).toBe(false);
    expect(down(button, ' ')).toBe(true);
    expect(down(button, ' ', true)).toBe(true);
  });

  it('a pointer press that began then clicks nothing, and the next one does', () => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    pointer('pointerup');
    click();
    expect(clicks).toHaveLength(0);
    // Its double click is another press.
    pointer('pointerdown');
    pointer('pointerup');
    click(2);
    expect(clicks).toHaveLength(1);
  });

  it('the click may come before the release is heard, and once only is it stopped', () => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    click();
    expect(clicks).toHaveLength(0);
    click();
    expect(clicks).toHaveLength(1);
  });

  it.each([
    ['cancelled', () => pointer('pointercancel')],
    ['released elsewhere', () => pointer('pointerup', document.body)],
  ])('a press that was %s leaves nothing behind', (_how, end) => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    end();
    click();
    expect(clicks).toHaveLength(1);
  });

  it('a release that made no click stops none that comes later', () => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    pointer('pointerup');
    click(1, 10_000);
    expect(clicks).toHaveLength(1);
  });

  it('the release of another finger does not end the press', () => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    pointer('pointerup', document.body, 2);
    click();
    expect(clicks).toHaveLength(0);
  });

  it('a click with no press before it counts as it comes', () => {
    unavailable(true);
    button.click();
    click(1);
    expect(clicks).toHaveLength(0);
    unavailable(false);
    button.click();
    click(1);
    expect(clicks).toHaveLength(2);
    // Also a script's, while such a press is held.
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    button.click();
    expect(clicks).toHaveLength(3);
  });

  it('stops nothing after its cleanup, and leaves no listener on the window', () => {
    unavailable(true);
    const removed = vi.spyOn(window, 'removeEventListener');
    pointer('pointerdown');
    cleanup();
    expect(removed.mock.calls.map(([type]) => type)).toEqual(['pointerup', 'pointercancel']);
    expect(down(button, ' ')).toBe(true);
    button.click();
    expect(clicks).toHaveLength(1);
  });
});
