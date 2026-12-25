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
const isSamePosition = (a: number, b: number) => Math.abs(a - b) <= SAME_POSITION_SECONDS;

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
  // What the element does, a pause or a play from outside included (a media
  // key, or the page on an element): settled before `play` and `pause` reach
  // a listener.
  private _isPlaying: boolean = false;
  // The current play's start has run: a start can wait for the AudioContext to
  // resume, with the element still paused, or elsewhere.
  private _started = false;
  // A bounded play (play with a duration): the media position it stops at,
  // and the timer that stops it there, always timed from the media's
  // position at the current rate. Only after the play's start (`_started`)
  // do the element's `play` event and a rate change time it again, and a
  // pause the page makes on the element leaves no timer running. Every
  // play() replaces the bound (a resume too: it is a play without a
  // duration). pause() leaves it, for a play from outside that carries the
  // paused one on; stop(), the end, a track that is replaced or removed, and
  // dispose() clear it.
  private _stopAt: number | undefined;
  private _stopTimer: ReturnType<typeof setTimeout> | undefined;
  // Where a start that waits for the AudioContext will begin.
  private _startAt = 0;
  // Where the element is (`time`): as it was asked for, or as it was read when
  // it paused, with what the element says of that place (`read`). At rest only
  // a seek moves it, so this is where a play from outside starts: by the time
  // its `play` event arrives, the clock has run.
  private _position = { time: 0, read: 0 };
  // The element whose `ratechange`, `seeking` and `seeked` this playout
  // follows (the track's).
  private _rateElement: HTMLAudioElement | null = null;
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

    // Set up stop callback
    this.track.setOnStopCallback(() => {
      this._isPlaying = false;
      this._clearStop();
      if (this.onPlaybackCompleteCallback) {
        this.onPlaybackCompleteCallback();
      }
    });

    // A play the browser refused is not playing.
    this.track.on('playrejected', () => {
      this._isPlaying = false;
    });

    // A bounded play is timed from the moment its start runs.
    onTrackStart(this.track, () => {
      this._started = true;
      this._setPosition(this._startAt);
      this._retimeStop();
    });
    // The element's events come as tasks after what it did, so what it does by
    // then is read from it: a late event of a call of ours agrees with
    // `_isPlaying` already, and one that does not was made from outside. After
    // its start, a bounded play is timed again when the element plays again.
    this.track.on('play', () => {
      const track = this.track;
      if (!track || track.element.paused) return;
      if (!this._isPlaying) {
        // The page moved it in the same task: `seeking` may come later.
        if (track.element.seeking) this._readPosition();
        const from = this._position.time;
        this._setPosition(from);
        this._startAt = from;
        this._isPlaying = true;
        this._started = true;
        // Moved past the end of the bounded play it carries on.
        if (this._stopAt !== undefined && from >= this._stopAt) this._stopAt = undefined;
        this._holdUntilHeard(track, audioContext);
      } else if (!this._started) {
        this._holdUntilHeard(track, audioContext);
      }
      if (this._started) this._retimeStop();
    });
    this.track.on('pause', () => {
      const element = this.track?.element;
      if (!element?.paused) return;
      clearTimeout(this._stopTimer);
      this._stopTimer = undefined;
      // At its end the element pauses itself: `ended` follows. A play whose
      // start still waits has an element that is paused, and is not.
      if (this._started && !element.ended) this._isPlaying = false;
    });

    // A rate the page sets on the element (one it gave the track) reaches
    // the playout as well as the track, which listens first.
    this._rateElement = this.track.element;
    this._rateElement.addEventListener('ratechange', this._followTrackRate);
    // A seek during a bounded play (seekTo(), or the page on its element)
    // times the stop from the new position; one past the end stops it.
    this._rateElement.addEventListener('seeked', this._followSeek);
    // A seek the page makes at rest.
    this._rateElement.addEventListener('seeking', this._followMove);
    this._setPosition(this.track.currentTime);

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
    // A source swap stops current playback (in-place load() pauses; recreate disposes).
    this._isPlaying = false;
    if (this.track && typeof options.source === 'string') {
      this._clearStop();
      this.track.load(options.source, { peaks: options.peaks, name: options.name });
      this._setPosition(0);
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
    this._clearStop();
    this._isPlaying = false;
    this._rateElement?.removeEventListener('ratechange', this._followTrackRate);
    this._rateElement?.removeEventListener('seeked', this._followSeek);
    this._rateElement?.removeEventListener('seeking', this._followMove);
    this._rateElement = null;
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

    const startPosition = offset ?? 0;
    this._startAt = startPosition;
    this._clearStop();
    this._isPlaying = true;
    // Set before the track's start, which can run inside track.play().
    if (duration !== undefined) this._stopAt = startPosition + duration;

    this.track.play(startPosition);
  }

  /**
   * A play made on the element while the context has to be resumed would run on
   * unheard: it waits for the context where it starts, as a play of ours does,
   * and is refused when the context is. Asked for again at every press: the
   * first may have been no user gesture.
   */
  private _holdUntilHeard(track: MediaElementTrack, context: AudioContext | undefined): void {
    if (!context || !needsResume(context)) return;
    this._started = false;
    track.pause();
    this._setPosition(this._startAt);
    track.play(this._startAt);
  }

  /** The element is at `time`, whatever it makes of that. */
  private _setPosition(time: number): void {
    this._position = { time, read: this.track?.currentTime ?? 0 };
  }

  /** Where the element is: `_position`, unless it is elsewhere by now. */
  private _readPosition(): number {
    const read = this.track?.currentTime ?? 0;
    const { time, read: before } = this._position;
    if (isSamePosition(read, time) || isSamePosition(read, before)) return time;
    this._position = { time: read, read };
    return read;
  }

  /** Times a bounded play's stop again from the media's position. */
  private _retimeStop(): void {
    if (this._stopAt === undefined || !this.track) return;
    this._armStop(this._stopAt - this.track.currentTime);
  }

  /**
   * Times the stop of a bounded play, `mediaSecondsLeft` of the media from
   * now at the current rate. At a rate of 0 (paused in place) or below
   * (backwards, where an element takes it) the end is never reached going
   * forward: no timer runs until the rate changes again.
   */
  private _armStop(mediaSecondsLeft: number): void {
    clearTimeout(this._stopTimer);
    this._stopTimer = undefined;
    if (!isPositiveFinite(this._playbackRate)) return;
    const seconds = Math.max(0, mediaSecondsLeft) / this._playbackRate;
    this._stopTimer = setTimeout(() => {
      this._stopTimer = undefined;
      this._stopAt = undefined;
      if (this._isPlaying) {
        this.pause();
        if (this.onPlaybackCompleteCallback) {
          this.onPlaybackCompleteCallback();
        }
      }
    }, seconds * 1000);
  }

  private _clearStop(): void {
    clearTimeout(this._stopTimer);
    this._stopTimer = undefined;
    this._stopAt = undefined;
    this._started = false;
  }

  /**
   * Takes the track's rate, and a bounded play that is timed already is
   * timed again to stop at the same media position.
   */
  private _followTrackRate = (): void => {
    if (!this.track) return;
    const before = this._playbackRate;
    this._playbackRate = this.track.playbackRate;
    if (this._started && !this.track.element.paused && this._playbackRate !== before) {
      this._retimeStop();
    }
  };

  private _followMove = (): void => {
    if (!this._isPlaying) this._readPosition();
  };

  private _followSeek = (): void => {
    if (this._started && this.track && !this.track.element.paused) this._retimeStop();
  };

  /**
   * Resume playback from the current position (player-mode affordance).
   * Unlike play() with no offset (which resets to 0), this keeps currentTime.
   * Delegates to play() with the current position as the offset, so all of
   * play()'s machinery (AudioContext resume, fades, _isPlaying) is reused.
   */
  resume(): void {
    this.play(undefined, this.getCurrentTime());
  }

  /**
   * Pause playback.
   */
  pause(): void {
    if (this.track) {
      // Read first, so that a reader of the same moment has the same time.
      const at = this.getCurrentTime();
      this.track.pause();
      this._setPosition(at);
    }
    this._isPlaying = false;
  }

  /**
   * Stop playback and reset to start.
   */
  stop(): void {
    if (this.track) {
      this.track.stop();
      this._setPosition(0);
    }
    this._clearStop();
    this._isPlaying = false;
  }

  /**
   * Seek to a specific time.
   */
  seekTo(time: number): void {
    if (this.track) {
      this.track.seekTo(time);
      const read = this.track.currentTime;
      // Held to the length, or not taken yet, it is where the element says.
      this._setPosition(isSamePosition(read, time) ? time : read);
    }
  }

  /**
   * Get current playback time: the element's, where it rests or starts as it
   * was asked for (an element may round that). In a `play` listener it is where
   * the play started, also for one made on the element itself.
   */
  getCurrentTime(): number {
    if (!this.track) return 0;
    const { element } = this.track;
    // Played from outside, and `play` is yet to say so: the clock is not
    // where that play started.
    if (!this._isPlaying && !element.paused && !element.seeking) return element.currentTime;
    return this._readPosition();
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
      this.track.setPlaybackRate(rate);
      this._followTrackRate();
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
    return this._isPlaying;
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
