/** An `<audio>` element as a browser runs it, for unit tests: `play` and `pause` arrive as tasks. */
export class FakeAudio extends EventTarget {
  /** The element made last. */
  static last;
  static isRefusing = false;
  duration = 120;
  currentTime = 0;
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
  _later(name) {
    setTimeout(() => this.emit(name), 0);
  }
  emit(name) {
    this.dispatchEvent(new Event(name));
  }
  play() {
    if (FakeAudio.isRefusing) return Promise.reject(new DOMException('no', 'NotAllowedError'));
    if (this.paused) this._later('play');
    this.paused = false;
    this.ended = false;
    return Promise.resolve();
  }
  pause() {
    if (!this.paused) this._later('pause');
    this.paused = true;
  }
  load() {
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
