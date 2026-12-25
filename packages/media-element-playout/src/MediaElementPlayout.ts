import type { TrackId } from '@waveform-playlist/core';
import {
  DEFAULT_SAMPLE_RATE,
  isPositiveFinite,
  needsResume,
  shownValue,
} from '@waveform-playlist/core';
import {
  MediaElementTrack,
  onTrackStart,
  type MediaElementTrackOptions,
  type MediaElementTrackEvents,
} from './MediaElementTrack';

/** Times this close, in seconds, are one position: an element rounds what it is given. */
const SAME_POSITION_SECONDS = 0.001;
/** A longer `setTimeout` fires at once. */
const LONGEST_TIMER_MS = 2 ** 31 - 1;
/** What a default speed is multiplied by to tell a load by it: far too little to hear. */
const MARKED_RATE = 1 + 2 ** -30;

/** An element whose default speed is marked, and the default it had. */
interface LoadMark {
  readonly element: HTMLAudioElement;
  readonly defaultPlaybackRate: number;
  readonly marked: number;
  /** A load was found by it. */
  readonly isLoaded: boolean;
}

/**
 * `resting`: silent. `waiting`: a play that starts when the AudioContext has
 * been resumed, the element paused meanwhile. `running`: the element plays.
 */
type PlayoutState = 'resting' | 'waiting' | 'running';

export interface MediaElementPlayoutOptions {
  /** Initial master volume (0.0 to 1.0) */
  masterVolume?: number;
  /** Initial playback rate (default 1); the audio element decides which rates it plays */
  playbackRate?: number;
  /** Whether to preserve pitch when changing playback rate (default: true).
   *  Set to false when using an external pitch processor like SoundTouch. */
  preservesPitch?: boolean;
}

/**
 * Single-track playout engine using HTMLAudioElement.
 *
 * This is a lightweight alternative to TonePlayout for single-track use cases
 * that need pitch-preserving playback rate control.
 *
 * Key features:
 * - Pitch-preserving playback rate (the audio element decides which rates it plays)
 * - Uses pre-computed peaks (no AudioBuffer required)
 * - Simpler API for single-track playback
 *
 * Limitations:
 * - Single track only - will warn if multiple tracks added
 * - No multi-track mixing
 *
 * For multi-track editing, use TonePlayout from @waveform-playlist/playout instead.
 */
export class MediaElementPlayout {
  private track: MediaElementTrack | null = null;
  private _masterVolume: number;
  private _playbackRate: number;
  private _preservesPitch: boolean;
  // The state, the place and the end are written by `_be()`. What the element does by
  // itself reaches it through the element's events (`_following`), a pause or
  // a play from outside included (a media key, or the page on an element).
  private _state: PlayoutState = 'resting';
  // Where the element is while it is silent: as it was asked for (an element
  // rounds that), or as it was read when it paused. Only a seek or a load moves
  // a silent element, so nothing is read from it otherwise: WebKit's settles
  // up to 0.2 s off after a pause. While it runs, what a reader was told last.
  private _at = 0;
  // The end of a bounded play (play with a duration), in the media's seconds.
  // A pause leaves it, for a play from outside that carries the paused one on;
  // the next play(), a stop, the end and other audio drop it. Its timer runs
  // only while the element does.
  private _stopAt: number | null = null;
  private _stopTimer: ReturnType<typeof setTimeout> | undefined;
  // The play was asked for with nothing loaded, so a load whose `emptied` is
  // still to come was before it.
  private _isPlayOfLoad = false;
  // While it is one, or until the audio has loaded (`_watchLoads`).
  private _loadMark: LoadMark | null = null;
  // The element was made for a URL, so it takes other audio.
  private _isOwnElement = false;
  // The listeners of `play` are hearing of a play from outside: for them the
  // time is where it started, though the clock has run since.
  private _isTelling = false;
  private onPlaybackCompleteCallback?: () => void;
  /** Consumer event listeners, retained so they re-attach across track swaps. */
  private _eventListeners: Map<
    string,
    Set<MediaElementTrackEvents[keyof MediaElementTrackEvents]>
  > = new Map();

  constructor(options: MediaElementPlayoutOptions = {}) {
    this._masterVolume = options.masterVolume ?? 1;
    this._playbackRate = options.playbackRate ?? 1;
    this._preservesPitch = options.preservesPitch ?? true;
  }

  /**
   * Initialize the playout engine.
   * For MediaElementPlayout this is a no-op — HTMLAudioElement doesn't require
   * explicit initialization. When an AudioContext is provided for fades/effects,
   * it resumes automatically on first play via MediaElementTrack.
   */
  async init(): Promise<void> {
    // No initialization needed — audio element handles autoplay policy automatically
  }

  /**
   * Add a track to the playout.
   * Note: Only one track is supported. Adding a second track will dispose the first.
   */
  addTrack(options: MediaElementTrackOptions): MediaElementTrack {
    if (this.track) {
      console.warn(
        'MediaElementPlayout: Only one track is supported. ' +
          'Disposing previous track. For multi-track, use TonePlayout.'
      );
      this._releaseTrack();
    }

    const { audioContext } = options;
    this.track = new MediaElementTrack({
      ...options,
      volume: this._masterVolume * (options.volume ?? 1),
      playbackRate: this._playbackRate,
      preservesPitch: this._preservesPitch,
    });
    // The element may have refused the rate: report the one it plays at.
    this._playbackRate = this.track.playbackRate;

    this.track.setOnStopCallback(() => {
      this._be('resting', this._here(), null);
      this.onPlaybackCompleteCallback?.();
    });
    // A play the browser refused.
    this.track.on('playrejected', () => this._be('resting', this._at, null));
    onTrackStart(this.track, () => this._be('running'));
    // The element's events come as tasks after what it did, so what it does by
    // then is read from it: a late event of a call of ours agrees with
    // `_state` already, and one that does not was made from outside.
    this.track.on('play', () => this._followPlay(audioContext));
    this.track.on('pause', () => {
      const { track } = this;
      // At its end the element pauses itself: `ended` follows.
      if (this._state !== 'running' || !track?.element.paused || track.element.ended) return;
      this._be('resting', this._here());
    });
    for (const [name, follow] of this._following) {
      this.track.element.addEventListener(name, follow);
    }
    this._isOwnElement = typeof options.source === 'string';
    this._be('resting', this.track.currentTime, null);
    // An element that was given while it plays.
    this._followPlay(audioContext);

    // Re-attach any consumer listeners to the newly created track (covers the
    // first track and the addTrack-replace path).
    this._attachListenersToTrack();

    return this.track;
  }

  /**
   * Replace the playout's source (player-mode affordance). The documented
   * single-track replace path — does NOT warn like addTrack().
   *
   * For URL (string) sources with an existing track, swaps in place via
   * track.load(), reusing the element and preserving Web Audio routing. For a
   * provided HTMLAudioElement source, or when there is no track yet, (re)creates
   * the track. Returns the active track.
   */
  setSource(options: MediaElementTrackOptions): MediaElementTrack {
    if (this.track && typeof options.source === 'string') {
      this.track.load(options.source, { peaks: options.peaks, name: options.name });
      // An element of the page's refuses other audio, with a warning, and does
      // what it did.
      if (this._isOwnElement) {
        this._be('resting', 0, null);
      }
      return this.track;
    }
    // First source, or swapping to a provided element: (re)create the track.
    // Dispose silently — this is the documented single-track replace path, not
    // the multi-track misuse that addTrack() warns about.
    if (this.track) {
      this._releaseTrack();
    }
    return this.addTrack(options);
  }

  /**
   * Remove a track by ID.
   */
  removeTrack(trackId: TrackId): void {
    if (this.track && this.track.id === trackId) {
      this._releaseTrack();
    }
  }

  /**
   * Disposes the track and ends what it was playing: nothing plays once it
   * is gone, and a bounded play's stop must not act on the next track.
   */
  private _releaseTrack(): void {
    this._be('resting', 0, null);
    for (const [name, follow] of this._following) {
      this.track?.element.removeEventListener(name, follow);
    }
    this.track?.dispose();
    this.track = null;
  }

  /**
   * Get a track by ID.
   */
  getTrack(trackId: TrackId): MediaElementTrack | undefined {
    if (this.track && this.track.id === trackId) {
      return this.track;
    }
    return undefined;
  }

  /**
   * Start playback.
   * @param _when - Ignored (HTMLAudioElement doesn't support scheduled start)
   * @param offset - Start position in seconds
   * @param duration - Duration to play in seconds (optional)
   */
  play(_when?: number, offset?: number, duration?: number): void {
    if (!this.track) {
      console.warn('MediaElementPlayout: No track to play');
      return;
    }

    const from = Math.max(0, offset ?? 0);
    this._endWatch();
    this._isPlayOfLoad = this.track.element.readyState === 0;
    this._be('waiting', from, duration === undefined ? null : from + duration);
    this.track.play(from);
    if (this._isPlayOfLoad) this._watchLoads(this.track.element);
  }

  /**
   * Tells a load made after a play that was asked for with nothing loaded.
   * The element shows one trace of it, whether the play waits or runs, and
   * when the page has played it again too: a load sets the speed to the
   * default one. That is made a hair different meanwhile. A speed the page
   * sets after the load hides it: any other speed is no sign of a load.
   */
  private _watchLoads(element: HTMLAudioElement): void {
    const { defaultPlaybackRate } = element;
    const marked = defaultPlaybackRate * MARKED_RATE;
    this._loadMark = { element, defaultPlaybackRate, marked, isLoaded: false };
    element.defaultPlaybackRate = marked;
  }

  /** Puts the default speed back, and says whether there was a load. */
  private _endWatch(): boolean {
    const mark = this._loadMark;
    if (!mark) return false;
    this._loadMark = null;
    const { element, defaultPlaybackRate } = mark;
    const isMarked = element.playbackRate === mark.marked;
    element.defaultPlaybackRate = defaultPlaybackRate;
    if (isMarked) element.playbackRate = defaultPlaybackRate;
    return isMarked || mark.isLoaded;
  }

  /**
   * The one writer of what the playout does: its state, where a silent element
   * is, and the end of a bounded play. The timer of that end follows from them.
   */
  private _be(state: PlayoutState, at = this._at, stopAt = this._stopAt): void {
    this._state = state;
    this._at = at;
    this._stopAt = stopAt;
    if (state === 'resting') this._endWatch();
    clearTimeout(this._stopTimer);
    // At a rate of 0 (paused in place) or below (backwards, where an element
    // takes it) the end is never reached: the next rate times it again.
    if (state !== 'running' || stopAt === null || !isPositiveFinite(this._playbackRate)) return;
    const { element } = this.track!;
    const left = () => stopAt - element.currentTime;
    this._stopTimer = setTimeout(
      () => {
        // Its `pause` or `ended` is on its way.
        if (element.paused) return;
        // It has not loaded yet, or waited for data, or the end is weeks away.
        if (left() > 0) return this._be('running');
        this._be('resting', this._here(), null);
        this.track!.pause();
        this.onPlaybackCompleteCallback?.();
      },
      Math.min(LONGEST_TIMER_MS, Math.max(0, Math.ceil((left() / this._playbackRate) * 1000)))
    );
  }

  /** Where the element says it is, or the place it was given (`_at`) if it is there. */
  private _here(): number {
    const read = this.track?.currentTime ?? 0;
    return Math.abs(read - this._at) <= SAME_POSITION_SECONDS ? this._at : read;
  }

  /** Where a silent element is, also when it was moved in this task: `seeking` comes later. */
  private _rest(): number {
    const element = this.track?.element;
    // With nothing loaded it takes a time and says nothing of it.
    return element?.seeking || element?.readyState === 0 ? this._here() : this._at;
  }

  private _followPlay(context: AudioContext | undefined): void {
    const { track } = this;
    if (!track || track.element.paused) return;
    if (this._state === 'running') return;
    const from = this._rest();
    // Moved past the end of the bounded play it would carry on.
    const stopAt = this._stopAt !== null && from < this._stopAt ? this._stopAt : null;
    if (context && needsResume(context)) {
      // It would run on unheard: it waits as a play of ours does, and is
      // refused when the context is. Asked for again at every press: the
      // first may have been no user gesture.
      this._be('waiting', from, stopAt);
      track.play(from);
      return;
    }
    this._be('running', from, stopAt);
    this._isTelling = true;
    // After the listeners of `on('play')`, which all run in this callback.
    queueMicrotask(() => (this._isTelling = false));
  }

  /** What the element does by itself, or the page with it. The track hears `ratechange` first. */
  private readonly _following: [string, () => void][] = [
    [
      'ratechange',
      () => {
        this._playbackRate = this.track!.playbackRate;
        this._be(this._state);
      },
    ],
    // During a play it times the end again; one past the end stops it.
    ['seeking', () => this._be(this._state, this._here())],
    [
      'loadedmetadata',
      () => {
        this._isPlayOfLoad = false;
        this._endWatch();
      },
    ],
    // A load, of ours or the page's (`load()`, another `src`). It ends what
    // played or waited, and the browser sends no `pause` for it.
    [
      'emptied',
      () => {
        const track = this.track!;
        // A load silences an element that runs, whatever the speed is.
        const isSilenced = this._state === 'running' && track.element.paused;
        const isLoadedSince = this._endWatch() || isSilenced;
        const isPlayOfLoad = this._isPlayOfLoad && !isLoadedSince;
        this._isPlayOfLoad = false;
        if (isPlayOfLoad) return;
        // Read as it is: the place before the load says nothing of this one.
        this._be('resting', track.currentTime, null);
        // A start that waits for the AudioContext is dropped too. One that the
        // page has made since the load goes on: its `play` follows.
        if (track.element.paused) track.pause();
      },
    ],
  ];

  /**
   * Resume playback from the current position (player-mode affordance).
   * Unlike play() with no offset (which resets to 0), this keeps currentTime.
   * Delegates to play() with the current position as the offset, so all of
   * play()'s machinery (AudioContext resume, fades) is reused.
   */
  resume(): void {
    this.play(undefined, this.getCurrentTime());
  }

  /**
   * Pause playback.
   */
  pause(): void {
    const at = this.getCurrentTime();
    this._be('resting', at);
    this.track?.pause();
  }

  /**
   * Stop playback and reset to start.
   */
  stop(): void {
    this._be('resting', 0, null);
    this.track?.stop();
  }

  /**
   * Seek to a specific time.
   */
  seekTo(time: number): void {
    if (!this.track) return;
    this.track.seekTo(time);
    // Where the element was held to its length, its `seeking` says.
    this._be(this._state, Math.max(0, time));
  }

  /**
   * Get current playback time: the element's, where it is silent or starts as
   * it was asked for (an element may round that). In a listener of `on('play')`
   * it is where the play started, also for one made on the element itself.
   */
  getCurrentTime(): number {
    // The one write outside `_be()`: a pause in the same task rests at the
    // time a reader has.
    if (this._state === 'running' && !this._isTelling) this._at = this._here();
    return this._state === 'running' ? this._at : this._rest();
  }

  /**
   * Set master volume.
   */
  setMasterVolume(volume: number): void {
    this._masterVolume = Math.max(0, Math.min(1, volume));
    if (this.track) {
      this.track.setVolume(this._masterVolume);
    }
  }

  /**
   * Set the playback rate. The track's audio element decides which rates it
   * plays: a rate it refuses keeps the current one, with a warning. Before a
   * track exists, a finite rate is kept for the next track (which may still
   * refuse it); one that is not finite is ignored with a warning.
   */
  setPlaybackRate(rate: number): void {
    if (this.track) {
      const mark = this._loadMark;
      if (mark && this.track.element.playbackRate === mark.marked) {
        this._loadMark = { ...mark, isLoaded: true };
      }
      this.track.setPlaybackRate(rate);
      this._playbackRate = this.track.playbackRate;
      return;
    }
    if (!Number.isFinite(rate)) {
      console.warn(
        '[waveform-playlist] MediaElementPlayout: playbackRate ' +
          shownValue(rate) +
          ' is not a finite number — it stays at ' +
          this._playbackRate
      );
      return;
    }
    this._playbackRate = rate;
  }

  /**
   * Set mute state for a track.
   */
  setMute(trackId: TrackId, muted: boolean): void {
    const track = this.getTrack(trackId);
    if (track) {
      track.setMuted(muted);
    }
  }

  /**
   * Set solo state for a track.
   * Note: With single track, solo is effectively the same as unmute.
   */
  setSolo(_trackId: TrackId, _soloed: boolean): void {
    // No-op for single track - solo doesn't make sense
    console.warn('MediaElementPlayout: Solo is not applicable for single-track playback');
  }

  /**
   * Set callback for when playback completes.
   */
  setOnPlaybackComplete(callback: () => void): void {
    this.onPlaybackCompleteCallback = callback;
  }

  /**
   * Subscribe to a lifecycle event (loadedmetadata / play / pause / error /
   * ended / timeupdate / playrejected) without reaching into track.element. Listeners are
   * retained and re-attached automatically when the source is swapped.
   */
  on<K extends keyof MediaElementTrackEvents>(
    event: K,
    listener: MediaElementTrackEvents[K]
  ): void {
    if (!this._eventListeners.has(event)) {
      this._eventListeners.set(event, new Set());
    }
    this._eventListeners.get(event)!.add(listener);
    this.track?.on(event, listener);
  }

  /**
   * Unsubscribe a previously registered lifecycle listener.
   */
  off<K extends keyof MediaElementTrackEvents>(
    event: K,
    listener: MediaElementTrackEvents[K]
  ): void {
    this._eventListeners.get(event)?.delete(listener);
    this.track?.off(event, listener);
  }

  /**
   * Attach every registered listener to the current track. Called after a new
   * track is created so subscriptions survive source swaps. The cast is safe:
   * the event→listener correlation was enforced by the typed on() that filled
   * the registry; TS cannot track it through this loop.
   */
  private _attachListenersToTrack(): void {
    const track = this.track;
    if (!track) return;
    for (const [event, listeners] of this._eventListeners) {
      for (const listener of listeners) {
        track.on(
          event as keyof MediaElementTrackEvents,
          listener as MediaElementTrackEvents[keyof MediaElementTrackEvents]
        );
      }
    }
  }

  /**
   * Clean up resources.
   */
  dispose(): void {
    // Nothing plays once the track is gone: a reader of a disposed playout
    // (a listener of the stop it belongs to) must not see it playing.
    this._releaseTrack();
    this._eventListeners.clear();
  }

  // Getters
  /**
   * Whether it plays. A pause or a play made on the audio element itself (a
   * media key, or the page) counts, and is in it when `on('pause')` and
   * `on('play')` listeners run; at the end of the audio it is `true` in the
   * `pause` that the browser sends first, and `false` in `ended`.
   */
  get isPlaying(): boolean {
    return this._state !== 'resting';
  }

  get masterVolume(): number {
    return this._masterVolume;
  }

  get playbackRate(): number {
    return this._playbackRate;
  }

  get duration(): number {
    return this.track?.duration ?? 0;
  }

  get sampleRate(): number {
    // HTMLAudioElement doesn't expose sample rate directly
    // Core's default; peaks carry the actual sample rate
    return this.track?.peaks?.sample_rate ?? DEFAULT_SAMPLE_RATE;
  }

  /**
   * Get the volume GainNode output for connecting external effects chains.
   * Returns null if no AudioContext was provided to the track.
   *
   * Usage: disconnect from default destination, connect to effect input,
   * then connect effect output to audioContext.destination.
   */
  get outputNode(): GainNode | null {
    return this.track?.outputNode ?? null;
  }
}
