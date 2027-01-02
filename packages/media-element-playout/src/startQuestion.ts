import { askToPlay, askToStart, isNewElementAllowed } from '@waveform-playlist/core';

/** Whether the element has found its source: its `loadstart` has come, or is on its way. */
function hasFoundSource({ networkState }: HTMLMediaElement): boolean {
  // `HTMLMediaElement.NETWORK_IDLE` and `NETWORK_LOADING`.
  return networkState === 1 || networkState === 2;
}

/** Whether the browser lets the context start (or cannot be asked about it). */
function mayStart(context: AudioContext): boolean {
  try {
    askToStart(context);
    return true;
  } catch {
    return false;
  }
}

/**
 * Asks the browser whether an element may play, and knows which `play` and
 * `pause` of the element are left over from that.
 *
 * A new element is asked first: where that may play, any may. It is one of the
 * element's own page, for the click that counts is one in that window (a popup's
 * element in a player of this page). Where it may not, the element itself is
 * asked (core's `askToPlay`), for it may play when a click has played it before
 * (WebKit). Only then does it send a `play` and a `pause`; a refused `play()`
 * sends nothing.
 *
 * A silent element (muted, or at volume 0) may play without a click, so the
 * context it waits for decides, which may start where no element with its sound
 * on may: one that has run before, or any while the page captures the
 * microphone (WebKit).
 *
 * The two come as tasks. An element's `play` and `pause` alternate, so the
 * first pair to come can stand for the question's: what is left is what would
 * have come without it. A pair must only be expected while it is on its way, or
 * a real one is dropped for it: a load removes what has not come yet, and says
 * so with `emptied`.
 */
export class StartQuestion {
  /** The pairs still to come, the first first. An early one comes before the next `loadstart`. */
  private _pairs: readonly { readonly isEarly: boolean }[] = [];
  /** The `play` of the first has come, and the element was playing then or not. */
  private _begun: { readonly isPlaying: boolean } | null = null;
  /** The `emptied` of a load of the track's own is on its way. */
  private _isEmptiedDue = false;

  constructor(private readonly _element: HTMLMediaElement) {}

  /**
   * For a paused element, whose start waits for this context. Rejects with what
   * its `play()` was refused with: the autoplay policy, or a source that has
   * failed (Firefox says that first).
   */
  async ask(context: AudioContext): Promise<void> {
    const element = this._element;
    if (isNewElementAllowed(element.ownerDocument)) return;
    if ((element.muted || element.volume === 0) && mayStart(context)) return;
    let refused: Promise<void> | undefined;
    const asked = askToPlay({
      get muted() {
        return element.muted;
      },
      set muted(muted) {
        element.muted = muted;
      },
      get volume() {
        return element.volume;
      },
      set volume(volume) {
        element.volume = volume;
      },
      play: () => {
        const started = element.play();
        if (element.paused) refused = started;
        else this._pairs = [...this._pairs, { isEarly: !hasFoundSource(element) }];
        return started;
      },
      pause: () => element.pause(),
    });
    await Promise.all([asked, refused]);
  }

  /** Whether this event, which has just come, is one of a question's. */
  takes(event: 'play' | 'pause'): boolean {
    // A second `play` with no `pause` between: a load of an element with no
    // source has removed that `pause`, which it says with no event (WebKit).
    if (this._begun && event === 'play') this._endFirst();
    if (this._pairs.length === 0 || (this._begun !== null) !== (event === 'pause')) return false;
    if (event === 'pause') this._endFirst();
    else this._begun = { isPlaying: !this._element.paused };
    return true;
  }

  private _endFirst(): void {
    this._pairs = this._pairs.slice(1);
    this._begun = null;
  }

  /** The track has loaded another source, in this task. */
  handleLoad(): void {
    this._forget();
    this._isEmptiedDue = true;
  }

  /** The element's `emptied`: a load has removed the events of before it. */
  handleEmptied(): void {
    // A question put since the track's own load has its pair still to come.
    if (!this._isEmptiedDue) this._forget();
    this._isEmptiedDue = false;
  }

  /**
   * The element's `loadstart`: an early pair that has not come by now never does.
   * Returns whether it took the `play` of an element that has played since: that
   * one was real, for a question leaves its element paused. Any other begun pair
   * keeps its place: its `pause` can still come, or the next `play` ends it.
   */
  handleLoadStart(): boolean {
    const isReal = this._begun !== null && this._begun.isPlaying && !this._element.paused;
    if (isReal) this._endFirst();
    this._pairs = this._pairs.filter(({ isEarly }, i) => !isEarly || (i === 0 && this._begun));
    return isReal;
  }

  private _forget(): void {
    this._pairs = [];
    this._begun = null;
  }
}
