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

  it('is still one press after another key was tapped', () => {
    const otherKey = key === ' ' ? 'Enter' : ' ';
    page([{ key: 'Escape', action: () => unavailable(false) }]);
    unavailable(true);
    expect(down(button, key)).toBe(false);
    down(button, 'Escape');
    down(button, 'Shift');
    down(button, otherKey);
    expect(down(button, key, true)).toBe(false);
    // And one that began on the available button goes on.
    expect(down(button, key)).toBe(true);
    down(button, 'Shift');
    down(other, otherKey);
    expect(down(button, key, true)).toBe(true);
  });

  it('is judged as it began, also by a second shortcut list', () => {
    page([{ key, action: () => unavailable(false) }]);
    const first = off;
    page([]);
    const second = off;
    off = () => (first(), second());
    unavailable(true);
    expect(down(button, key)).toBe(false);
    expect(down(button, key, true)).toBe(false);
  });

  it('presses no element with role="button" either', () => {
    page([]);
    const own = document.createElement('div');
    own.setAttribute('role', 'button');
    document.body.append(own);
    down(document.body, key);
    expect(down(own, key, true)).toBe(false);
    expect(down(own, key)).toBe(true);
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

  const pointer = (
    type: string,
    on: EventTarget = button,
    { pointerId = 1, pointerType = 'touch' } = {}
  ) =>
    on.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true, composed: true }), { pointerId, pointerType })
    );
  /** A click a pointer made: `detail` counts the clicks. */
  const click = (detail = 1, pointerId = 1, pointerType = 'touch') =>
    button.dispatchEvent(
      Object.assign(new MouseEvent('click', { bubbles: true, detail }), { pointerId, pointerType })
    );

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

  it('a tap clicks nothing however late its click comes', async () => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    pointer('pointerup');
    await new Promise((resolve) => setTimeout(resolve, 20));
    click();
    expect(clicks).toHaveLength(0);
    click();
    expect(clicks).toHaveLength(1);
  });

  describe('a release that made no click stops no later one', () => {
    it('of a mouse, whose click comes with its release', async () => {
      const mouse = { pointerType: 'mouse' };
      unavailable(true);
      pointer('pointerdown', button, mouse);
      unavailable(false);
      pointer('pointerup', button, mouse);
      await new Promise((resolve) => setTimeout(resolve, 0));
      click();
      expect(clicks).toHaveLength(1);
    });

    it('of a finger, once a pointer is pressed anywhere', () => {
      unavailable(true);
      pointer('pointerdown');
      unavailable(false);
      pointer('pointerup');
      pointer('pointerdown', document.body, { pointerId: 2 });
      click();
      expect(clicks).toHaveLength(1);
    });

    it.each([
      ['no pointer id', -1, 'touch'],
      ["Firefox's of an assistive press", 0, ''],
    ])('that no pointer made: %s', (_whose, pointerId, pointerType) => {
      unavailable(true);
      pointer('pointerdown', button, { pointerId: 0 });
      unavailable(false);
      pointer('pointerup', button, { pointerId: 0 });
      click(1, pointerId, pointerType);
      expect(clicks).toHaveLength(1);
    });
  });

  it('a mouse press does not end the refusal of the next one', async () => {
    const mouse = { pointerType: 'mouse' };
    unavailable(true);
    pointer('pointerdown', button, mouse);
    pointer('pointerup', button, mouse);
    pointer('pointerdown', button, mouse);
    unavailable(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    pointer('pointerup', button, mouse);
    click();
    expect(clicks).toHaveLength(0);
  });

  it('a press whose release was never heard stops nothing of the next one', () => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    pointer('pointerdown', button, { pointerId: 2 });
    pointer('pointerup', button, { pointerId: 2 });
    click(1, 2);
    expect(clicks).toHaveLength(1);
  });

  it('content of the button that keeps the press to itself changes nothing', () => {
    const icon = button.appendChild(document.createElement('i'));
    for (const type of ['pointerdown', 'keydown']) {
      icon.addEventListener(type, (e) => e.stopPropagation());
    }
    unavailable(true);
    pointer('pointerdown', icon);
    expect(down(icon, ' ')).toBe(false);
    unavailable(false);
    pointer('pointerup', icon);
    click();
    expect(down(icon, ' ', true)).toBe(false);
    expect(clicks).toHaveLength(0);
  });

  it('a page that keeps the release to itself changes nothing', () => {
    const keep = (e: Event) => e.stopPropagation();
    document.body.addEventListener('pointerup', keep);
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    pointer('pointerup', document.body);
    click();
    document.body.removeEventListener('pointerup', keep);
    expect(clicks).toHaveLength(1);
  });

  it('given a custom element, it stops the press of its button before a listener of the element', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const end = stopUnavailablePresses(host); // before it has drawn its button
    const heard = vi.fn();
    host.addEventListener('click', heard, true);
    button = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('button'));
    unavailable(true);
    host.click();
    pointer('pointerdown');
    expect(down(button, ' ')).toBe(false);
    unavailable(false);
    pointer('pointerup');
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, detail: 1 }));
    expect(down(button, ' ', true)).toBe(false);
    expect(heard).not.toHaveBeenCalled();
    host.click();
    expect(heard).toHaveBeenCalledTimes(1);
    end();
  });

  it('the release of another finger does not end the press', () => {
    unavailable(true);
    pointer('pointerdown');
    unavailable(false);
    pointer('pointerup', document.body, { pointerId: 2 });
    pointer('pointercancel', document.body, { pointerId: 2 });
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
    const added = vi.spyOn(window, 'addEventListener');
    pointer('pointerdown');
    cleanup();
    const signals = added.mock.calls.map(
      ([, , options]) => (options as { signal: AbortSignal }).signal
    );
    expect(signals.map((signal) => signal.aborted)).toEqual([true, true]);
    pointer('pointerdown');
    expect(added).toHaveBeenCalledTimes(2);
    expect(down(button, ' ')).toBe(true);
    button.click();
    expect(clicks).toHaveLength(1);
  });
});
