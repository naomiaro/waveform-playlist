import { askToPlay } from '@waveform-playlist/core';

/** Whether the element has found its source: its `loadstart` has come, or is on its way. */
function hasFoundSource({ networkState }: HTMLMediaElement): boolean {
  // `HTMLMediaElement.NETWORK_IDLE` and `NETWORK_LOADING`.
  return networkState === 1 || networkState === 2;
}

/** Whether the browser lets a new audio element play now. Nobody hears its events. */
function isNewElementAllowed(): boolean {
  const element = new Audio();
  element.play().catch(() => {});
  // A `play()` that is refused leaves it paused.
  const isAllowed = !element.paused;
  element.pause();
  return isAllowed;
}

/**
 * Asks the browser whether an element may play, and knows which `play` and
 * `pause` of the element are left over from that.
 *
 * A new element is asked first: where that may play, any may. Where it may
 * not, the element itself is asked (core's `askToPlay`), for it may play when a
 * click has played it before (WebKit). Only then does it send a `play` and a
 * `pause`; a refused `play()` sends nothing.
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
  /** The `play` of the first has come. */
  private _isBegun = false;
  /** The `emptied` of a load of the track's own is on its way. */
  private _isEmptiedDue = false;

  constructor(private readonly _element: HTMLMediaElement) {}

  /**
   * For a paused element. Rejects with what its `play()` was refused with: the
   * autoplay policy, or a source that has failed (Firefox says that first).
   */
  async ask(): Promise<void> {
    if (isNewElementAllowed()) return;
    const element = this._element;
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
    if (this._pairs.length === 0 || this._isBegun !== (event === 'pause')) return false;
    this._isBegun = event === 'play';
    if (event === 'pause') this._pairs = this._pairs.slice(1);
    return true;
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
   * Returns whether it took a `play` whose `pause` has not come: the two come
   * together, so that one was not the question's.
   */
  handleLoadStart(): boolean {
    const hasTakenPlay = this._isBegun && this._pairs[0].isEarly;
    if (hasTakenPlay) this._isBegun = false;
    this._pairs = this._pairs.filter(({ isEarly }) => !isEarly);
    return hasTakenPlay;
  }

  private _forget(): void {
    this._pairs = [];
    this._isBegun = false;
  }
}
