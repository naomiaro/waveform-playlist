/**
 * An `<audio>` element as a browser runs it, for unit tests: `play`, `pause`,
 * `seeking`, `seeked`, `ratechange`, `volumechange` and `emptied` arrive as tasks.
 */
export class FakeAudio extends EventTarget {
  /** The element made last for a source. (The player asks the browser with one that has none.) */
  static last;
  /** No click: every `play()` is refused, but of an element that `isUnlocked`. */
  static isRefusing = false;
  /** Audio that has failed is refused as such first, and the autoplay policy after it (Firefox). */
  static isFailureFirst = false;
  /** How far the clock has run when `play` arrives, in seconds (Chromium: about 0.06). */
  static lag = 0;
  /** What the element makes of a time it is given (Chromium: whole microseconds). */
  static rounded = (time) => time;
  /** `seeking` arrives this much later: after a `play` of the same task, as in Firefox and WebKit. */
  static seekingDelay = 0;
  /** The clock runs while it plays, by `Date.now()` (a fake timer's too). Without it a test moves it. */
  static isRunning = false;
  /**
   * After a pause the clock settles this much back, with no event (WebKit: up to
   * 0.2 s). Not past where it ran from: there WebKit was off by a few ms at most.
   */
  static settling = 0;
  /** A load answers the plays of audio that had loaded only after its `emptied` (WebKit). */
  static isAnsweringLate = false;
  /** Plays made while an answer is on its way share it: before their own `play` (Chromium). */
  static isAnsweringTogether = false;
  /**
   * An element that finds no source is empty at once, and the events that are
   * still to come are lost with no `emptied` (Firefox): as it looks when its
   * source was taken away, or with the source it is given next. Elsewhere it is
   * empty once they have come.
   */
  static isEmptyAtOnce = false;
  duration = 120;
  /** 0: nothing loaded. A load takes a task; an element that is made has loaded. */
  readyState = 4;
  /** 0: empty, 1: idle, 2: loads, 3: looks for a source, to the end of the task. */
  networkState = 1;
  seeking = false;
  /** Waits for data: the clock stands. */
  isStalled = false;
  _time = 0;
  /** Where the clock has run from: the last seek or `play()`. */
  _from = 0;
  _since = null;
  _tasks = 0;
  /** When the last `play` or `pause` arrives: the next one comes after it. */
  _busyUntil = 0;
  /** The `play` and `pause` events still to come. */
  _inQueue = [];
  /** Counted up by every source it is given or loses. */
  _sources = 0;
  /** The answers of `play()` that are still to come. */
  _asked = [];
  /** Those of the answer that is on its way. */
  _answering = null;
  paused = true;
  ended = false;
  _rate = 1;
  defaultPlaybackRate = 1;
  _volume = 1;
  _muted = false;
  preload = '';
  /** The page it belongs to, which makes others. */
  ownerDocument = { createElementNS: () => new FakeAudio() };
  /** Set by audio that cannot be loaded: a source whose name starts with `bad`. */
  error = null;
  /** A click has played it before, so it may play without one (WebKit). */
  isUnlocked = false;
  constructor(src = '') {
    super();
    this._src = src;
    if (src) FakeAudio.last = this;
    // Audio that can be loaded is there at once.
    if (!src.startsWith('bad')) return;
    this.readyState = 0;
    this._loadSource();
  }
  /** An element of a page that has not given it a source yet. */
  static withoutSource() {
    const element = new FakeAudio();
    element.readyState = 0;
    element.networkState = 0;
    return element;
  }
  /** The page takes the source away: only an element that still looks for it minds. */
  takeSource() {
    if (this.networkState !== 3) return;
    this._sources++;
    if (!FakeAudio.isEmptyAtOnce) return this._emptyLater();
    this.networkState = 0;
    this._dropTasks();
    this._later('emptied');
  }
  get src() {
    return this._src;
  }
  set src(src) {
    this._src = src;
    if (this.networkState === 0) this._fill();
    else this.load();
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
  get volume() {
    return this._volume;
  }
  set volume(volume) {
    if (volume === this._volume) return;
    this._volume = volume;
    this._later('volumechange');
  }
  get muted() {
    return this._muted;
  }
  set muted(muted) {
    if (muted === this._muted) return;
    this._muted = muted;
    this._later('volumechange');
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
    this._from = this._time;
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
  _later(name, before = () => {}, delay = 0, isWanted = () => true) {
    const load = this._tasks;
    setTimeout(() => {
      if (load !== this._tasks || !isWanted()) return;
      before();
      this.emit(name);
    }, delay);
  }
  /**
   * `play` and `pause` arrive in the order they were made, however late `play` is.
   * (A queue: a fake timer of 0 ms made in another timer comes after one made later
   * outside of it.)
   */
  _inOrder(name, before, delay = 0) {
    const now = Date.now();
    this._busyUntil = Math.max(now + Math.ceil(delay), this._busyUntil);
    this._inQueue = [...this._inQueue, { name, before }];
    const load = this._tasks;
    setTimeout(() => {
      if (load !== this._tasks) return;
      const [next, ...rest] = this._inQueue;
      this._inQueue = rest;
      next.before?.();
      this.emit(next.name);
    }, this._busyUntil - now);
  }
  /** What a load, or an empty element that is given a source, does to the events to come. */
  _dropTasks() {
    this._tasks++;
    this._busyUntil = 0;
    this._inQueue = [];
    this._answering = null;
  }
  /** Settles what was asked by now, once what was sent by now has arrived. */
  _answer(settle) {
    const asked = this._asked.filter((ask) => ask.settle === null);
    for (const ask of asked) ask.settle = settle;
    if (FakeAudio.isAnsweringTogether && this._answering) {
      this._answering.push(...asked);
      return;
    }
    this._answering = asked;
    const load = this._tasks;
    // A load settles them itself.
    setTimeout(() => {
      if (load !== this._tasks) return;
      if (this._answering === asked) this._answering = null;
      this._settleAll(asked);
    }, this._busyUntil - Date.now());
  }
  _settleAll(asked) {
    this._asked = this._asked.filter((ask) => !asked.includes(ask));
    for (const { resolve, reject, settle } of asked) {
      if (settle === 'resolve') resolve();
      else reject(new DOMException('interrupted', 'AbortError'));
    }
  }
  emit(name) {
    this.dispatchEvent(new Event(name));
  }
  /** The first source of an empty element: a play that was asked for goes on. */
  _fill() {
    this._dropTasks();
    this._loadSource();
  }
  _loadSource() {
    this.networkState = 3;
    this.error = null;
    const source = ++this._sources;
    const isLoading = () => source === this._sources;
    const isBad = this._src.startsWith('bad');
    const loaded = () => {
      if (isBad) return this._fail();
      this.readyState = 4;
      this.networkState = 1;
      if (this._time !== 0) this.currentTime = this._time;
      this._run();
      if (!this.paused) this._answer('resolve');
    };
    // At the end of the task: a `play` made in it comes before the `loadstart`.
    queueMicrotask(() => {
      if (!isLoading()) return;
      this.networkState = 2;
      this._later('loadstart', () => {}, 0, isLoading);
      this._later(isBad ? 'error' : 'loadedmetadata', loaded, 0, isLoading);
    });
  }
  /** Audio that cannot be loaded: a play that was asked for is refused, and it stays `paused` as it was. */
  _fail() {
    this.networkState = 3;
    this.error = { code: 4, message: 'cannot be loaded' };
    const asked = this._asked;
    this._asked = [];
    for (const { reject } of asked) reject(FakeAudio._failure());
  }
  static _failure() {
    return new DOMException('no supported source', 'NotSupportedError');
  }
  _lookForSource() {
    if (this.networkState !== 0 || FakeAudio.isEmptyAtOnce) return;
    this.networkState = 3;
    this._emptyLater();
  }
  _emptyLater() {
    const source = this._sources;
    this._later(
      '',
      () => (this.networkState = 0),
      1,
      () => source === this._sources
    );
  }
  play() {
    const isRefused = FakeAudio.isRefusing && !this.isUnlocked;
    if (this.error && (FakeAudio.isFailureFirst || !isRefused)) {
      return Promise.reject(FakeAudio._failure());
    }
    if (isRefused) return Promise.reject(new DOMException('no', 'NotAllowedError'));
    if (this.paused && this.currentTime >= this.duration) this.currentTime = 0;
    if (this.paused) {
      this._from = this.currentTime;
      // A running clock has gone on by then; one that a test moves jumps.
      const { isRunning, lag } = FakeAudio;
      const jump = () => {
        if (!isRunning && !this.paused && !this.seeking) this._time += lag;
      };
      const isClockOn = isRunning && !this.seeking && this.readyState > 0;
      this._inOrder('play', jump, isClockOn ? lag * 1000 : 0);
    }
    this._lookForSource();
    this.paused = false;
    this.ended = false;
    this._settle();
    const answer = new Promise((resolve, reject) => {
      this._asked = [...this._asked, { resolve, reject, settle: null }];
    });
    if (this.readyState > 0) this._answer('resolve');
    return answer;
  }
  pause() {
    if (this.paused) return;
    this._time = this.currentTime;
    this.paused = true;
    this._run();
    this._inOrder('pause');
    this._answer('reject');
    const at = this._time;
    if (FakeAudio.settling > 0) {
      setTimeout(() => {
        // Not past where it ran from (see `settling`).
        const from = Math.min(at, this._from);
        if (this.paused && this._time === at) this._time = Math.max(from, at - FakeAudio.settling);
      }, 20);
    }
  }
  /**
   * To 0 and silent, with `emptied` and neither a `seeking` nor a `pause`. A time
   * given while nothing was loaded is kept.
   */
  load() {
    this._dropTasks();
    const asked = this._asked;
    if (this.readyState > 0 && FakeAudio.isAnsweringLate) {
      setTimeout(() => this._settleAll(asked), 5);
    } else this._settleAll(asked);
    this.paused = true;
    this.ended = false;
    this.seeking = false;
    if (this.readyState > 0) this._time = 0;
    this.readyState = 0;
    this._run();
    this._later('emptied');
    this.playbackRate = this.defaultPlaybackRate;
    this._loadSource();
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
