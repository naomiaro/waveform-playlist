import { askToPlay } from '@waveform-playlist/core';

// `HTMLMediaElement.networkState`.
const NETWORK_EMPTY = 0;
const NETWORK_NO_SOURCE = 3;

/** Whether it has been given a source: without one there is nothing to play yet. */
function hasSource(element: HTMLMediaElement): boolean {
  if (element.networkState === NETWORK_EMPTY) return false;
  // It has just been given one, or has none.
  if (element.networkState !== NETWORK_NO_SOURCE) return true;
  return !!element.src || !!element.srcObject || element.querySelector('source') !== null;
}

/** The `play` and `pause` of one question, still to come. */
interface AskedPair {
  /** Its `play` has come. */
  isBegun: boolean;
  /** The browser has said whether it may play. */
  isAnswered: boolean;
  /** Something was loaded when it was asked. */
  readonly isLoaded: boolean;
}

/**
 * Asks the browser whether an element may play (core's `askToPlay`), and knows
 * which `play` and `pause` of the element are left over from that.
 *
 * The two events come as tasks. An element's `play` and `pause` alternate, so
 * the first pair to come can stand for the question's: what is left is what
 * would have come without it. A pair is only expected while it is on its way:
 * a refused `play()` sends nothing, and a load removes what has not come yet.
 */
export class StartQuestion {
  private _pairs: readonly AskedPair[] = [];

  constructor(private readonly _element: HTMLMediaElement) {}

  /**
   * For a paused element. Rejects when the browser refuses. An element with no
   * source is not asked: the source it gets later removes the events that are
   * still to come, and Firefox sends no `emptied` then.
   */
  ask(): Promise<void> {
    const element = this._element;
    if (!hasSource(element)) return Promise.resolve();
    const pair: AskedPair = {
      isBegun: false,
      isAnswered: false,
      isLoaded: element.readyState > 0,
    };
    const answer = askToPlay({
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
        if (!element.paused) this._pairs = [...this._pairs, pair];
        return asked;
      },
      pause: () => element.pause(),
    });
    const note = () => void (pair.isAnswered = true);
    answer.then(note, note);
    return answer;
  }

  /** Whether this event, which has just come, is one of a question's. */
  takes(event: 'play' | 'pause'): boolean {
    const pair = this._pairs[0];
    if (!pair || pair.isBegun !== (event === 'pause')) return false;
    if (event === 'play') pair.isBegun = true;
    else this._pairs = this._pairs.slice(1);
    return true;
  }

  /**
   * The element's `emptied`: a load has removed the events of before it, and
   * none of after it has come yet. So a pair of after it has not begun, has no
   * answer, and was asked for with nothing loaded. One of before it that was
   * asked for with nothing loaded has its answer: a load gives it at once.
   * (An answer alone says nothing: WebKit's can come later than this, and in
   * Chromium two questions share the one of the first.)
   */
  handleEmptied(): void {
    this._pairs = this._pairs.filter((pair) => !pair.isBegun && !pair.isLoaded && !pair.isAnswered);
  }
}
