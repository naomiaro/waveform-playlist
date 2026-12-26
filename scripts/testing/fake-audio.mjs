/**
 * An `<audio>` element as a browser runs it, for unit tests: `play`, `pause`,
 * `seeking`, `seeked`, `ratechange` and `emptied` arrive as tasks.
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
  /** The clock runs while it plays, by `Date.now()` (a fake timer's too). Without it a test moves it. */
  static isRunning = false;
  /** After a pause the clock settles this much back, with no event (WebKit: up to 0.2 s). */
  static settling = 0;
  duration = 120;
  /** 0: nothing loaded. A load takes a task; an element that is made has loaded. */
  readyState = 4;
  seeking = false;
  /** Waits for data: the clock stands. */
  isStalled = false;
  _time = 0;
  _since = null;
  _tasks = 0;
  paused = true;
  ended = false;
  _rate = 1;
  defaultPlaybackRate = 1;
  volume = 1;
  muted = false;
  preload = '';
  error = null;
  constructor(src = '') {
    super();
    this._src = src;
    FakeAudio.last = this;
  }
  get src() {
    return this._src;
  }
  set src(src) {
    this._src = src;
    this.load();
  }
  get playbackRate() {
    return this._rate;
  }
  set playbackRate(rate) {
    if (rate === this._rate) return;
    this._settle();
    this._rate = rate;
    this._later('ratechange');
  }
  get currentTime() {
    if (this._since === null) return this._time;
    return Math.min(this.duration, this._time + ((Date.now() - this._since) / 1000) * this._rate);
  }
  set currentTime(time) {
    this.ended = false;
    // With nothing loaded it takes any time, and seeks there once it has loaded.
    if (this.readyState === 0) {
      this._time = time;
      return;
    }
    this._time = FakeAudio.rounded(Math.max(0, Math.min(time, this.duration || Infinity)));
    this.seeking = true;
    this._run();
    const load = this._tasks;
    setTimeout(() => {
      if (load !== this._tasks) return;
      this.emit('seeking');
      this.seeking = false;
      this._run();
      this.emit('seeked');
    }, FakeAudio.seekingDelay);
  }
  /** The clock from here on: it stands during a seek. */
  _run() {
    this._since =
      FakeAudio.isRunning && this.readyState > 0 && !this.paused && !this.isStalled && !this.seeking
        ? Date.now()
        : null;
  }
  _settle() {
    this._time = this.currentTime;
    this._run();
  }
  stall(isStalled) {
    this._time = this.currentTime;
    this.isStalled = isStalled;
    this._run();
  }
  /** A task, which a load that comes before it removes. */
  _later(name, before = () => {}, delay = 0) {
    const load = this._tasks;
    setTimeout(() => {
      if (load !== this._tasks) return;
      before();
      this.emit(name);
    }, delay);
  }
  emit(name) {
    this.dispatchEvent(new Event(name));
  }
  play() {
    if (FakeAudio.isRefusing) return Promise.reject(new DOMException('no', 'NotAllowedError'));
    if (this.paused && this.currentTime >= this.duration) this.currentTime = 0;
    if (this.paused) {
      // A running clock has gone on by then; one that a test moves jumps.
      const { isRunning, lag } = FakeAudio;
      const jump = () => {
        if (!isRunning && !this.paused && !this.seeking) this._time += lag;
      };
      this._later('play', jump, isRunning && !this.seeking ? lag * 1000 : 0);
    }
    this.paused = false;
    this.ended = false;
    this._settle();
    return Promise.resolve();
  }
  pause() {
    if (this.paused) return;
    this._time = this.currentTime;
    this.paused = true;
    this._run();
    this._later('pause');
    const at = this._time;
    if (FakeAudio.settling > 0) {
      setTimeout(() => {
        if (this.paused && this._time === at) this._time = Math.max(0, at - FakeAudio.settling);
      }, 20);
    }
  }
  /**
   * To 0 and silent, with `emptied` and neither a `seeking` nor a `pause`. A time
   * given while nothing was loaded is kept.
   */
  load() {
    this._tasks++;
    this.paused = true;
    this.ended = false;
    this.seeking = false;
    this.error = null;
    if (this.readyState > 0) this._time = 0;
    this.readyState = 0;
    this._run();
    this._later('emptied');
    this.playbackRate = this.defaultPlaybackRate;
    this._later('loadedmetadata', () => {
      this.readyState = 4;
      if (this._time !== 0) this.currentTime = this._time;
      this._run();
    });
  }
  /** It is silent and at its end before it says so: `timeupdate`, `pause` and `ended`. */
  end() {
    this.paused = true;
    this._time = this.duration;
    this._run();
    this.ended = true;
    this.emit('timeupdate');
    this.emit('pause');
    this.emit('ended');
  }
}
