/**
 * An `<audio>` element as a browser runs it, for unit tests: `play`, `pause`,
 * `seeking` and `seeked` arrive as tasks.
 */
export class FakeAudio extends EventTarget {
  /** The element made last. */
  static last: FakeAudio;
  /** Every `play()` is refused (autoplay blocked). */
  static isRefusing: boolean;
  /** How far the clock has run when `play` arrives, in seconds (Chromium: about 0.06). */
  static lag: number;
  /** What the element makes of a time it is given (Chromium: whole microseconds). */
  static rounded: (time: number) => number;
  /** `seeking` arrives this much later: after a `play` of the same task, as in Firefox and WebKit. */
  static seekingDelay: number;
  constructor(src?: string);
  src: string;
  duration: number;
  currentTime: number;
  paused: boolean;
  seeking: boolean;
  ended: boolean;
  playbackRate: number;
  volume: number;
  muted: boolean;
  preload: string;
  error: unknown;
  emit(name: string): void;
  play(): Promise<void>;
  pause(): void;
  load(): void;
  /** Plays to its end: the browser sends `pause` before `ended`. */
  end(): void;
}
