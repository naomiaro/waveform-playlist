/**
 * An `<audio>` element as a browser runs it, for unit tests: `play`, `pause`,
 * `seeking` and `seeked` arrive as tasks.
 */
export class FakeAudio extends EventTarget {
  /** The element made last for a source. (The player asks the browser with one that has none.) */
  static last: FakeAudio;
  /** No click: every `play()` is refused, but of an element that `isUnlocked`. */
  static isRefusing: boolean;
  /** Audio that has failed is refused as such first, and the autoplay policy after it (Firefox). */
  static isFailureFirst: boolean;
  /** How far the clock has run when `play` arrives, in seconds (Chromium: about 0.06). */
  static lag: number;
  /** What the element makes of a time it is given (Chromium: whole microseconds). */
  static rounded: (time: number) => number;
  /** `seeking` arrives this much later: after a `play` of the same task, as in Firefox and WebKit. */
  static seekingDelay: number;
  /** The clock runs while it plays, by `Date.now()` (a fake timer's too). Without it a test moves it. */
  static isRunning: boolean;
  /** After a pause the clock settles this much back, not past where it ran from, with no event (WebKit: up to 0.2 s). */
  static settling: number;
  /** A load answers the plays of audio that had loaded only after its `emptied` (WebKit). */
  static isAnsweringLate: boolean;
  /** Plays made while an answer is on its way share it: before their own `play` (Chromium). */
  static isAnsweringTogether: boolean;
  /**
   * An element that finds no source is empty at once, and the events that are
   * still to come are lost with no `emptied` (Firefox): as it looks when its
   * source was taken away, or with the source it is given next. Elsewhere it is
   * empty once they have come.
   */
  static isEmptyAtOnce: boolean;
  /** An element of a page that has not given it a source yet. */
  static withoutSource(): FakeAudio;
  /** The page takes the source away: only an element that still looks for it minds. */
  takeSource(): void;
  constructor(src?: string);
  src: string;
  duration: number;
  currentTime: number;
  paused: boolean;
  seeking: boolean;
  ended: boolean;
  defaultPlaybackRate: number;
  playbackRate: number;
  volume: number;
  muted: boolean;
  preload: string;
  /** The page it belongs to, which makes others. */
  ownerDocument: { createElementNS(namespace: string, name: string): FakeAudio };
  /** Set by audio that cannot be loaded: a source whose name starts with `bad`. */
  error: unknown;
  /** A click has played it before, so it may play without one (WebKit). */
  isUnlocked: boolean;
  readyState: number;
  networkState: number;
  /** The clock, without a seek. */
  _time: number;
  /** The loads so far: each removes the events that are still to come. */
  _tasks: number;
  isStalled: boolean;
  /** Waits for data, or goes on: the clock stands meanwhile. */
  stall(isStalled: boolean): void;
  emit(name: string): void;
  /** Sends `play` or `pause`, after those made before it. */
  _inOrder(name: string, before?: () => void, delay?: number): void;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  /** Plays to its end: the browser sends `pause` before `ended`. */
  end(): void;
}
