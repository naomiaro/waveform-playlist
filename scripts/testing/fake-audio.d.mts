/** An `<audio>` element as a browser runs it, for unit tests: `play` and `pause` arrive as tasks. */
export class FakeAudio extends EventTarget {
  /** The element made last. */
  static last: FakeAudio;
  /** Every `play()` is refused (autoplay blocked). */
  static isRefusing: boolean;
  constructor(src?: string);
  src: string;
  duration: number;
  currentTime: number;
  paused: boolean;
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
