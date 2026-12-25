import { createRowFocus } from '@waveform-playlist/core';

/**
 * The focus of the editor's controls column when a track leaves with it
 * (#1115): core's `createRowFocus` over the `.controls-row`s, as React's
 * `FocusAfterTrackRemoval`.
 *
 * It follows the focus as it enters a row, and does not look for it before a
 * redraw: a custom row's `<daw-track>` is taken out by the page, or by
 * `editor.removeTrack()`, before the editor draws again, and the focus is on
 * `<body>` by then.
 */
export class FocusAfterTrackRemoval {
  private _focus = createRowFocus();
  private _trackEl: Element | undefined;
  private _drawn: readonly string[] = [];

  /** A `focusin` in `row`; `trackEl` is the `<daw-track>` drawn in it, for a custom row. */
  enter(row: HTMLElement, trackEl: Element | undefined): void {
    const { trackId } = row.dataset;
    if (!trackId) return;
    this._trackEl = trackEl;
    this._focus.enter(trackId, row, trackEl);
  }

  /**
   * The editor left the page, or its place in it: the focus went with it, and
   * is no row's any more. After a `moveBefore()` the callback of a disconnect
   * runs too, with the editor in the page and the focus where it was: kept.
   */
  editorLeft(editor: Element): void {
    if (!editor.isConnected || !this._focus.isHeld()) this._forget();
  }

  private _forget(): void {
    this._focus = createRowFocus();
    this._trackEl = undefined;
  }

  /**
   * After each draw. `moveFocus` runs what moves the focus, when a track left
   * with it: arriving at another track's control is no use of it.
   */
  drawn(root: ShadowRoot, moveFocus: (move: () => void) => void): void {
    const rows = new Map(
      [...root.querySelectorAll<HTMLElement>('.controls-row')].map((row) => [
        row.dataset.trackId ?? '',
        row,
      ])
    );
    const before = this._drawn;
    this._drawn = [...rows.keys()];
    // The page moved the `<daw-track>` elsewhere, and maybe the focus with it (`moveBefore`).
    if (this._trackEl?.isConnected && this._trackEl.parentElement !== root.host) this._forget();
    if (before.every((id) => rows.has(id)) || !this._focus.isHeld()) return;
    moveFocus(() =>
      this._focus.move(
        before,
        this._drawn,
        (id) => rows.get(id),
        root.querySelector<HTMLElement>('.scroll-area')
      )
    );
  }
}
