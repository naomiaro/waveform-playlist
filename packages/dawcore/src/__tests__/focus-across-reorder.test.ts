import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdControlsFocus } from '../interactions/focus-across-reorder';

/** An editor's shadow root with one controls row, and the button in it. */
function editorWithRow() {
  const host = document.body.appendChild(document.createElement('div'));
  const root = host.attachShadow({ mode: 'open' });
  root.innerHTML = '<div class="controls-row"><button></button></div><button id="ruler"></button>';
  const row = root.querySelector<HTMLElement>('.controls-row')!;
  return { root, row, button: row.querySelector('button')! };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('holdControlsFocus', () => {
  it('puts the focus back on the control the redraw took it from, with no scrolling', () => {
    const { root, row, button } = editorWithRow();
    button.focus();
    const giveBack = holdControlsFocus(root)!;
    button.blur();
    root.append(row);
    const focus = vi.spyOn(button, 'focus');
    giveBack();
    expect(root.activeElement).toBe(button);
    expect(focus.mock.calls).toEqual([[expect.objectContaining({ preventScroll: true })]]);
  });

  it('leaves the focus where the page put it during the redraw', () => {
    const { root, button } = editorWithRow();
    const outside = document.body.appendChild(document.createElement('button'));
    button.focus();
    const giveBack = holdControlsFocus(root)!;
    outside.focus();
    giveBack();
    expect(document.activeElement).toBe(outside);
  });

  it('does nothing for a control that is gone', () => {
    const { root, row, button } = editorWithRow();
    button.focus();
    const giveBack = holdControlsFocus(root)!;
    button.blur();
    row.remove();
    const focus = vi.spyOn(button, 'focus');
    giveBack();
    expect(focus).not.toHaveBeenCalled();
  });

  it('holds nothing for a focus outside the rows, or in the rows of another editor', () => {
    const { root } = editorWithRow();
    const other = editorWithRow();
    expect(holdControlsFocus(root)).toBeNull();
    root.querySelector<HTMLElement>('#ruler')!.focus();
    expect(holdControlsFocus(root)).toBeNull();
    other.button.focus();
    expect(holdControlsFocus(root)).toBeNull();
    expect(holdControlsFocus(other.root)).not.toBeNull();
  });
});
