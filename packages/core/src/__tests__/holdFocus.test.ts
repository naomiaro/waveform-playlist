// @vitest-environment happy-dom
/**
 * `holdFocus()` (#1116, #1256). Its use is tested in dawcore
 * (`focus-across-reorder.test.ts`), ui-components
 * (`useFocusKeptThroughDrag.test.tsx`) and in e2e.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdFocus } from '../index';
import { deepActiveElement } from '../holdFocus';

afterEach(() => document.body.replaceChildren());

const isClip = (el: Element) => el.id === 'clip';

/** A clip with a header, and a button outside it. */
function page() {
  document.body.innerHTML =
    '<div id="clip" tabindex="0"><button id="header"></button></div><button id="play"></button>';
  const get = (id: string) => document.getElementById(id)!;
  return { clip: get('clip'), header: get('header'), play: get('play') };
}

/** Takes the element out and puts it back, which loses the focus in it. */
function move(element: HTMLElement): void {
  (document.activeElement as HTMLElement).blur();
  document.body.append(element);
  expect(document.activeElement).toBe(document.body);
}

describe('holdFocus', () => {
  it('gives the focus back to an element inside the moved one, with no scrolling', () => {
    const { clip, header } = page();
    header.focus();
    const giveBack = holdFocus(document, isClip)!;
    move(clip);
    const focus = vi.spyOn(header, 'focus');
    giveBack();
    expect(document.activeElement).toBe(header);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  });

  it('holds nothing when the focus is outside the moved element', () => {
    page().play.focus();
    expect(holdFocus(document, isClip)).toBeNull();
  });

  it('leaves a focus that is somewhere else by then, and an element that is gone', () => {
    const { clip, play } = page();
    clip.focus();
    const giveBack = holdFocus(document, isClip)!;
    const focus = vi.spyOn(clip, 'focus');
    play.focus();
    giveBack();
    play.blur();
    clip.remove();
    giveBack();
    expect(focus).not.toHaveBeenCalled();
  });

  it('reads through shadow roots, down to the focus and up to the moved element', () => {
    const { clip } = page();
    const host = clip.appendChild(document.createElement('div'));
    const root = host.attachShadow({ mode: 'open' });
    const button = root.appendChild(document.createElement('button'));
    button.focus();
    const giveBack = holdFocus(document, isClip)!;
    button.blur();
    giveBack();
    expect(root.activeElement).toBe(button);
  });
});

describe('deepActiveElement', () => {
  it('sees a focus outside the shadow tree it is asked from, in a closed root around it', () => {
    // An editor and a field in one closed shadow root, made by hand: happy-dom's
    // `activeElement` throws in a closed root.
    const doc = { activeElement: { id: 'host of the closed root' } };
    const field = { id: 'field' };
    const closed = { activeElement: field, host: { getRootNode: () => doc } };
    const ofEditor = { activeElement: null, host: { getRootNode: () => closed } };
    const inEditor = { getRootNode: () => ofEditor, ownerDocument: doc } as unknown as Node;
    expect(deepActiveElement(inEditor)).toBe(field);
  });

  it('asked from an element out of the page, sees the focus of the document', () => {
    const { play } = page();
    play.focus();
    expect(deepActiveElement(document.createElement('div'))).toBe(play);
  });
});
