import { askToPlay } from '@waveform-playlist/core';

/** Whether the element has found its source: it loads it, or has done so. */
function hasFoundSource({ networkState }: HTMLMediaElement): boolean {
  // `HTMLMediaElement.NETWORK_IDLE` and `NETWORK_LOADING`.
  return networkState === 1 || networkState === 2;
}

/**
 * Asks the browser whether an element may play (core's `askToPlay`), and knows
 * which `play` and `pause` of the element are left over from that.
 *
 * The two events come as tasks. An element's `play` and `pause` alternate, so
 * the first pair to come can stand for the question's: what is left is what
 * would have come without it. A pair must only be expected while it is on its
 * way, or a real one is dropped for it:
 *
 * - A refused `play()` sends nothing.
 * - A load removes what has not come yet, and says so with `emptied`.
 * - Until an element has found its source, Firefox removes it without a word:
 *   when there is none to be found, or with the first one an empty element is
 *   given. So an element is asked only after the `loadstart` of its source.
 *   The `emptied` of that load has come by then: any later one is of another.
 */
export class StartQuestion {
  /** The pairs still to come. */
  private _pairs = 0;
  /** The `play` of the first has come. */
  private _isBegun = false;
  /** The source whose `loadstart` has come. */
  private _startedSrc: string | null;
  /** Asks an element that has not started to load yet. */
  private _askLater: (() => void) | null = null;

  constructor(private readonly _element: HTMLMediaElement) {
    this._startedSrc = hasFoundSource(_element) ? _element.currentSrc : null;
  }

  /**
   * For a paused element. Rejects when the browser refuses. An element that has
   * not started to load is asked when it does, if `isWanted` says so then.
   */
  ask(isWanted: () => boolean): Promise<void> {
    this._askLater = null;
    if (this._isStarted()) return this._askNow();
    return new Promise((resolve) => {
      this._askLater = () => resolve(isWanted() ? this._askNow() : undefined);
    });
  }

  /** Whether this event, which has just come, is one of a question's. */
  takes(event: 'play' | 'pause'): boolean {
    if (this._pairs === 0 || this._isBegun !== (event === 'pause')) return false;
    this._isBegun = event === 'play';
    if (event === 'pause') this._pairs--;
    return true;
  }

  /** The element's `loadstart`. */
  handleLoadStart(): void {
    // It looks again when it has been given another source since.
    if (!hasFoundSource(this._element)) return;
    this._startedSrc = this._element.currentSrc;
    const ask = this._askLater;
    this._askLater = null;
    ask?.();
  }

  /** The element's `emptied`: a load has removed the events of before it. */
  handleEmptied(): void {
    this._pairs = 0;
    this._isBegun = false;
  }

  private _isStarted(): boolean {
    const element = this._element;
    if (!hasFoundSource(element)) return false;
    return element.readyState > 0 || element.currentSrc === this._startedSrc;
  }

  private _askNow(): Promise<void> {
    const element = this._element;
    return askToPlay({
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
        const asked = element.play();
        // Not when it was refused. The answer can be too late to say so:
        // Firefox sends events of before first.
        if (!element.paused) this._pairs++;
        return asked;
      },
      pause: () => element.pause(),
    });
  }
}
