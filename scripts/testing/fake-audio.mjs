/**
 * An `<audio>` element as a browser runs it, for unit tests: `play`, `pause`,
 * `seeking` and `seeked` arrive as tasks.
 */
export class FakeAudio extends EventTarget {
  /** The element made last. */
  static last;
  static isRefusing = false;
  /** How far the clock has run when `play` arrives, in seconds (Chromium: about 0.06). */
  static lag = 0;
  /** What the element makes of a time it is given (Chromium: whole microseconds). */
  static rounded = (time) => time;
  /** `seeking` arrives this much later: after a `play` of the same task, as in Firefox and WebKit. */
  static seekingDelay = 0;
  duration = 120;
  seeking = false;
  _time = 0;
  paused = true;
  ended = false;
  playbackRate = 1;
  volume = 1;
  muted = false;
  preload = '';
  error = null;
  constructor(src = '') {
    super();
    this.src = src;
    FakeAudio.last = this;
  }
  get currentTime() {
    return this._time;
  }
  set currentTime(time) {
    this._time = FakeAudio.rounded(time);
    this.seeking = true;
    setTimeout(() => {
      this.emit('seeking');
      this.seeking = false;
      this.emit('seeked');
    }, FakeAudio.seekingDelay);
  }
  _later(name) {
    setTimeout(() => this.emit(name), 0);
  }
  emit(name) {
    this.dispatchEvent(new Event(name));
  }
  play() {
    if (FakeAudio.isRefusing) return Promise.reject(new DOMException('no', 'NotAllowedError'));
    if (this.paused) {
      setTimeout(() => {
        if (!this.paused && !this.seeking) this._time += FakeAudio.lag;
        this.emit('play');
      }, 0);
    }
    this.paused = false;
    this.ended = false;
    return Promise.resolve();
  }
  pause() {
    if (!this.paused) this._later('pause');
    this.paused = true;
  }
  /** Goes to 0 without a `seeking`. */
  load() {
    this._time = 0;
    this.playbackRate = 1;
  }
  /** The browser sends `pause` before `ended`. */
  end() {
    this.currentTime = this.duration;
    this.paused = true;
    this.ended = true;
    this.emit('pause');
    this.emit('ended');
  }
}
