import { holdFocus } from '@waveform-playlist/core';

/**
 * Focus across a redraw that reorders the controls rows (#1116). Lit's keyed
 * `repeat` moves a row by taking its element out of the DOM and putting it
 * back, which takes the focus out of it: a track moved with its own button, or
 * by an Undo, left the keyboard user on `<body>`. React's renderer puts the
 * focus back by itself. What the page slots into a custom row keeps its focus
 * without this: only the slot moves (run in Chromium, Firefox and WebKit).
 *
 * Call it before the redraw. The function it returns, called right after,
 * puts the focus back on the same control (core's `holdFocus`). `null` when
 * no control of a row of `root` has the focus.
 */
export function holdControlsFocus(root: ShadowRoot): (() => void) | null {
  return holdFocus(
    root.ownerDocument,
    (el) => el.classList.contains('controls-row') && el.getRootNode() === root
  );
}
