import type { WaveformDataObject, FadeConfig, TrackId } from '@waveform-playlist/core';
import {
  fadeProblem,
  needsResume,
  scheduleLiveClipFades,
  shownValue,
  createTrackId,
} from '@waveform-playlist/core';
import { StartQuestion } from './startQuestion';

/**
 * Package-internal (not exported by the package entry): one listener per
 * track, called each time a play()'s start runs, after any AudioContext
 * resume, with the element at the play's offset and asked to play.
 * MediaElementPlayout times a bounded play's stop from it.
 */
const startListeners = new WeakMap<MediaElementTrack, () => void>();

export function onTrackStart(track: MediaElementTrack, listener: () => void): void {
  startListeners.set(track, listener);
}

/** Package-internal: no start waits for the AudioContext any more. The element is left as it is. */
export function dropWaitingStart(track: MediaElementTrack): void {
  track['_nextGeneration']();
}

/**
 * Extended HTMLAudioElement with vendor-prefixed preservesPitch properties.
 * `preservesPitch` is standard; the `moz` and `webkit` prefixes are for older browsers.
 */
interface VendorPrefixedPitch {
  preservesPitch?: boolean;
  mozPreservesPitch?: boolean;
  webkitPreservesPitch?: boolean;
}

export interface MediaElementTrackOptions {
  /** The audio source - can be a URL, Blob URL, or HTMLAudioElement */
  source: string | HTMLAudioElement;
  /** Pre-computed waveform data for visualization. Optional — omit for
   *  scrubber-only / headless players that don't render a waveform. */
  peaks?: WaveformDataObject;
  /** Track ID */
  id?: TrackId;
  /** Track name for display */
  name?: string;
  /** Initial volume (0.0 to 1.0) */
  volume?: number;
  /** Initial playback rate (default 1); the audio element decides which rates it plays */
  playbackRate?: number;
  /** Whether to preserve pitch when changing playback rate (default: true) */
  preservesPitch?: boolean;
  /**
   * AudioContext for Web Audio routing.
   * When provided, audio is routed through Web Audio nodes for fades and effects:
   *   HTMLAudioElement → MediaElementSourceNode → fadeGain → volumeGain → destination
   *
   * Without this, playback uses HTMLAudioElement directly (no fades or effects).
   *
   * Note: createMediaElementSource() can only be called once per element.
   * Once routed, HTMLAudioElement.volume no longer works — volume is controlled
   * via the Web Audio GainNode instead.
   */
  audioContext?: AudioContext;
  /** Fade in configuration (requires audioContext); its duration is seconds of the media, at any playback rate */
  fadeIn?: FadeConfig;
  /** Fade out configuration (requires audioContext); its duration is seconds of the media, at any playback rate */
  fadeOut?: FadeConfig;
}

/**
 * Typed event map for MediaElementTrack's emitter. Mirrors the on()/off()
 * pattern used by @waveform-playlist/engine's EditorEngine so consumers and
 * the dawcore web-components layer can wire events uniformly across engines.
 */
export interface MediaElementTrackEvents {
  /** Fired when the element's metadata (duration, dimensions) has loaded. */
  loadedmetadata: () => void;
  /**
   * Fired when native playback starts/resumes. Not for the `play` and the
   * `pause` of the question before a start that waits for the AudioContext:
   * only listeners on the element itself get those.
   */
  play: () => void;
  /** Fired when native playback pauses (including at end-of-media). */
  pause: () => void;
  /** Fired on a media error; carries the element's MediaError (or null). */
  error: (err: MediaError | null) => void;
  /** Fired when playback reaches the end of the media. */
  ended: () => void;
  /** Fired on each native timeupdate; carries the current time in seconds. */
  timeupdate: (time: number) => void;
  /**
   * Fired when a play() could not start: the browser refused it (autoplay
   * policy: no user gesture), the source is not playable, or resuming the
   * AudioContext (or the start that follows it) failed. A play that has to
   * resume the AudioContext asks the browser first (core's `askToPlay`): with
   * no user gesture the resume() stays pending instead of failing. Not fired
   * for a play that was merely interrupted by a pause() or a newer play() (an
   * `AbortError`), and not fired for a play that was cancelled (pause, stop,
   * load, dispose, a newer play) before the browser answered.
   */
  playrejected: (err: unknown) => void;
}

/**
 * Single-track playback using HTMLAudioElement.
 *
 * Benefits over AudioBuffer/Tone.js:
 * - Pitch-preserving playback rate via browser's built-in algorithm (the element decides which rates it plays)
 * - No AudioBuffer decoding required (uses pre-computed peaks for visualization)
 * - Simpler, lighter-weight for single-track use cases
 *
 * When an AudioContext is provided:
 * - Audio routes through Web Audio graph for fades and effects
 * - Volume controlled via GainNode (HTMLAudioElement.volume is bypassed)
 * - Output node exposed for connecting external effects chains
 */
export class MediaElementTrack {
  private audioElement: HTMLAudioElement;
  private ownsElement: boolean; // Whether we created the element (need to clean up)
  private _peaks: WaveformDataObject | null;
  private _id: TrackId;
  private _name: string;
  private _playbackRate: number = 1;
  // Counts play/pause/stop/load/dispose calls. A start that is waiting for
  // the AudioContext to resume checks it and does nothing when another call
  // came in meanwhile: a Stop pressed while it waited must not be followed
  // by sound.
  private _startGeneration = 0;
  // The start that waits for it.
  private _waitingStart: (() => void) | null = null;
  // Whether the browser lets such a start play at all.
  private readonly _question: StartQuestion;
  private _volume: number;
  private onStopCallback?: () => void;
  private onTimeUpdateCallback?: (time: number) => void;
  private _listeners: Map<string, Set<MediaElementTrackEvents[keyof MediaElementTrackEvents]>> =
    new Map();

  // Web Audio nodes (only when audioContext is provided)
  private _audioContext: AudioContext | null = null;
  private _sourceNode: MediaElementAudioSourceNode | null = null;
  private _fadeGain: GainNode | null = null;
  private _volumeGain: GainNode | null = null;
  private _fadeIn: FadeConfig | undefined;
  private _fadeOut: FadeConfig | undefined;
  // Whether an envelope from a play is on the fade gain (from the play's
  // start until a pause, stop, load, end or dispose): a rate change then
  // schedules it again for the new rate.
  private _fadesScheduled = false;

  constructor(options: MediaElementTrackOptions) {
    this._peaks = options.peaks ?? null;
    this._id = options.id ?? createTrackId();
    this._name = options.name ?? 'Track';
    const initialRate = options.playbackRate ?? 1;
    this._volume = options.volume ?? 1;
    this._fadeIn = this._playableFade(options.fadeIn, 'fadeIn');
    this._fadeOut = this._playableFade(options.fadeOut, 'fadeOut');

    // Create or use provided audio element
    if (typeof options.source === 'string') {
      this.audioElement = new Audio(options.source);
      this.ownsElement = true;
    } else {
      this.audioElement = options.source;
      this.ownsElement = false;
    }

    this._question = new StartQuestion(this.audioElement);

    // Configure audio element
    this.audioElement.preload = 'auto';
    this._playbackRate = this.audioElement.playbackRate;
    this.applyPlaybackRate(initialRate);
    this.followRate();

    // Set pitch preservation (default: true).
    // When false, the browser won't apply its own pitch correction — useful
    // when an external processor like SoundTouch handles pitch compensation.
    // Vendor-prefixed properties are non-standard; cast once for type safety.
    const shouldPreservePitch = options.preservesPitch ?? true;
    const audio = this.audioElement as unknown as VendorPrefixedPitch;
    if ('preservesPitch' in this.audioElement) {
      audio.preservesPitch = shouldPreservePitch;
    } else if ('mozPreservesPitch' in this.audioElement) {
      audio.mozPreservesPitch = shouldPreservePitch;
    } else if ('webkitPreservesPitch' in this.audioElement) {
      audio.webkitPreservesPitch = shouldPreservePitch;
    }

    // Set up Web Audio routing if AudioContext provided
    if (options.audioContext) {
      this._audioContext = options.audioContext;
      try {
        this._sourceNode = options.audioContext.createMediaElementSource(this.audioElement);
      } catch (err) {
        throw new Error(
          '[waveform-playlist] MediaElementTrack: createMediaElementSource() failed. ' +
            'This can happen if the audio element is already connected to another AudioContext. ' +
            'Each audio element can only have one MediaElementSourceNode. ' +
            'Original error: ' +
            String(err)
        );
      }
      this._fadeGain = options.audioContext.createGain();
      this._volumeGain = options.audioContext.createGain();
      this.applyGain();

      this._sourceNode.connect(this._fadeGain);
      this._fadeGain.connect(this._volumeGain);
      this._volumeGain.connect(options.audioContext.destination);

      // With Web Audio routing, HTMLAudioElement.volume is bypassed.
      // Set it to 1 so it doesn't attenuate the signal before the source node.
      this.audioElement.volume = 1;
    } else {
      // Without Web Audio, use HTMLAudioElement.volume directly
      this.audioElement.volume = this._volume;
    }

    // Set up event listeners
    this.audioElement.addEventListener('ended', this.handleEnded);
    this.audioElement.addEventListener('timeupdate', this.handleTimeUpdate);
    this.audioElement.addEventListener('loadedmetadata', this.handleLoadedMetadata);
    this.audioElement.addEventListener('play', this.handlePlay);
    this.audioElement.addEventListener('pause', this.handlePause);
    this.audioElement.addEventListener('error', this.handleError);
    this.audioElement.addEventListener('ratechange', this.handleRateChange);
    this.audioElement.addEventListener('emptied', this.handleEmptied);
    this.audioElement.addEventListener('loadstart', this.handleLoadStart);
    this.audioElement.addEventListener('volumechange', this.applyGain);
  }

  private handleEnded = () => {
    this._cancelFades();
    if (this.onStopCallback) {
      this.onStopCallback();
    }
    this._emit('ended');
  };

  private handleTimeUpdate = () => {
    if (this.onTimeUpdateCallback) {
      this.onTimeUpdateCallback(this.audioElement.currentTime);
    }
    this._emit('timeupdate', this.audioElement.currentTime);
  };

  private handleLoadedMetadata = () => {
    this._emit('loadedmetadata');
  };

  private handlePlay = () => {
    if (!this._question.takes('play')) this._tellPlay();
  };

  private _tellPlay(): void {
    // A play from outside (a media key, or the page): the pause before it took
    // the envelope off.
    if (!this.audioElement.paused && !this._fadesScheduled) {
      this._scheduleFades(this.audioElement.currentTime);
    }
    this._emit('play');
  }

  private handlePause = () => {
    if (this._question.takes('pause')) return;
    // A pause the page made on an element it gave the track: the media
    // stands still, so the envelope must too. (The event of a pause() that
    // a play() has already followed finds the element playing.)
    if (this.audioElement.paused) this._cancelFades();
    this._emit('pause');
  };

  private handleLoadStart = () => {
    if (this._question.handleLoadStart()) this._tellPlay();
    // The load may have removed the `volumechange` of a mute just before it.
    this.applyGain();
  };

  private handleEmptied = () => {
    this._question.handleEmptied();
    // A load stops the element with no `pause`. What was played since has its
    // `play` event after this one, which schedules the fades again.
    this._cancelFades();
    // Two loads in one task: the second drops the `ratechange` of the first.
    this.followRate();
  };

  private handleError = () => {
    this._emit('error', this.audioElement.error);
  };

  /**
   * Schedule the fades on the fade GainNode, with core's clip envelope (the
   * one every player and export uses): the media is one clip of gain 1,
   * started `offset` seconds in. Called at the start of each play(), and
   * again from the media's position when the rate changes while they run.
   *
   * A fade's duration is media seconds: it covers the part of the media that
   * `<WaveformFades />` draws, at any rate (core's `rate` field). At a rate
   * of 0 or below the gain holds the envelope's value at the position.
   */
  private _scheduleFades(offset: number): void {
    if (this._fadesScheduled) this._renewFadeGain();
    if (!this._fadeGain || !this._audioContext) return;
    this._fadesScheduled = true;

    // A length that is not known (0 here: no metadata yet and no peaks) is,
    // like a stream's, no end to place a fade-out against: the fade-in plays.
    const length = this.duration || Infinity;
    scheduleLiveClipFades(
      this._fadeGain.gain,
      this._audioContext,
      {
        startTime: this._audioContext.currentTime,
        clipDuration: length,
        gain: 1,
        // Media that is at its end is played from the start again by the
        // browser (the HTML `play()` steps; run by hand on an `<audio>`
        // element in Chromium 158), so its envelope is that of a play from
        // the start; as a clip already over it would be silent throughout.
        elapsed: offset < length ? offset : 0,
        fadeIn: this._fadeIn,
        fadeOut: this._fadeOut,
        // The media's times are media seconds; core puts them on the
        // context's clock, and holds the gain where the media stands still
        // or goes backwards.
        rate: this._playbackRate,
      },
      'media element track "' + this._name + '"'
    );
  }

  /**
   * Cancel any scheduled fade automation.
   */
  private _cancelFades(): void {
    if (!this._fadesScheduled) return;
    this._fadesScheduled = false;
    this._renewFadeGain();
  }

  /**
   * A clean gain node in the place of the one with an envelope: Firefox has no
   * way to take a value curve that has begun off a param. It plays on through
   * `cancelScheduledValues()`, and the param refuses every other value until
   * its end (`NotSupportedError`; run in Firefox 159).
   */
  private _renewFadeGain(): void {
    if (!this._audioContext || !this._sourceNode || !this._fadeGain || !this._volumeGain) return;
    const next = this._audioContext.createGain();
    next.connect(this._volumeGain);
    this._sourceNode.connect(next);
    this._sourceNode.disconnect(this._fadeGain);
    this._fadeGain.disconnect();
    this._fadeGain = next;
  }

  /**
   * Start playback from a specific time.
   * Resumes the AudioContext first if suspended, then schedules fades
   * (fades depend on audioContext.currentTime being non-zero).
   */
  play(offset: number = 0): void {
    this._nextGeneration();
    const context = this._audioContext;
    const suspended = context && needsResume(context) ? context : null;
    if (suspended) {
      this.audioElement.pause();
      // Before it is moved: the question moves an element at its end to its start.
      this._endIfRefused(this._question.ask(suspended), 'play()');
    }
    this.audioElement.currentTime = offset;
    const startPlayback = (from: number) => {
      this._scheduleFades(from);
      this.audioElement.play().catch((err) => {
        // A pause() or a newer play() before this one started rejects it with
        // an AbortError. That is not a failure, and reporting it would end
        // the play that replaced it.
        // (The name alone: an element from another frame rejects with that
        // frame's DOMException, which is not an `instanceof Error` here.)
        if ((err as { name?: unknown } | null)?.name === 'AbortError') return;
        console.warn('[waveform-playlist] MediaElementTrack: play() failed: ' + String(err));
        this._emit('playrejected', err);
      });
      startListeners.get(this)?.();
    };

    // Resume AudioContext if suspended (browser autoplay policy).
    // Must await resume before scheduling fades — audioContext.currentTime
    // is 0 while suspended, which would schedule all fades in the past.
    if (suspended) {
      // The element stands where the play will start, and may be moved there.
      this._waitingStart = () => startPlayback(this.audioElement.currentTime);
      this._resumeContext(suspended);
    } else {
      startPlayback(offset);
    }
  }

  private _nextGeneration(): void {
    this._startGeneration++;
    this._waitingStart = null;
  }

  /** For the start that waits, or the element that plays: a refusal ends either. */
  private _resumeContext(context: AudioContext): void {
    const generation = this._startGeneration;
    const started = context.resume().then(() => {
      // Paused, stopped, reloaded, disposed or played again while waiting.
      if (generation !== this._startGeneration) return;
      const start = this._waitingStart;
      this._waitingStart = null;
      start?.();
    });
    this._endIfRefused(started, 'AudioContext.resume()');
  }

  /** Ends the play of now when `asked` rejects, unless another call has come in since. */
  private _endIfRefused(asked: Promise<void>, call: string): void {
    const generation = this._startGeneration;
    asked.catch((err) => {
      if (generation !== this._startGeneration) return;
      console.warn('[waveform-playlist] MediaElementTrack: ' + call + ' failed: ' + String(err));
      this.pause();
      this._emit('playrejected', err);
    });
  }

  /**
   * Resume playback from the current position without resetting currentTime.
   * Reuses play()'s fade re-scheduling and AudioContext-resume machinery —
   * passing the current position as the offset is a no-op seek that leaves
   * playback where it was.
   */
  resume(): void {
    this.play(this.currentTime);
  }

  /**
   * Swap the audio source in place, reusing the existing <audio> element.
   * Because the MediaElementAudioSourceNode is once-per-element, reusing the
   * element preserves any Web Audio routing/effects across the swap.
   *
   * Only supported when this track owns its element (constructed from a URL
   * string). A borrowed element (constructed from an HTMLAudioElement) warns
   * and no-ops — swapping a consumer-owned element's src is out of contract.
   *
   * Peaks are coupled to the specific audio, so they are replaced (defaulting
   * to null when omitted). Name is a label, so it updates only when provided.
   */
  load(source: string, opts: { peaks?: WaveformDataObject; name?: string } = {}): void {
    if (!this.ownsElement) {
      console.warn(
        '[waveform-playlist] MediaElementTrack: load() is only supported for tracks that ' +
          'own their audio element (constructed from a URL string). A track constructed from ' +
          'an existing HTMLAudioElement cannot swap its source in place.'
      );
      return;
    }
    this._nextGeneration();
    this._cancelFades();
    this.audioElement.pause();
    this.audioElement.src = source;
    this.audioElement.load();
    this._question.handleLoad();
    this.audioElement.currentTime = 0;
    this._peaks = opts.peaks ?? null;
    if (opts.name !== undefined) {
      this._name = opts.name;
    }
    // The HTML load algorithm resets playbackRate to defaultPlaybackRate (1.0);
    // re-apply the configured rate so it survives the source swap.
    this.audioElement.playbackRate = this._playbackRate;
  }

  /**
   * Pause playback
   */
  pause(): void {
    this._nextGeneration();
    this._cancelFades();
    this.audioElement.pause();
  }

  /**
   * Stop playback and reset to beginning
   */
  stop(): void {
    this._nextGeneration();
    this._cancelFades();
    this.audioElement.pause();
    this.audioElement.currentTime = 0;
  }

  /**
   * Seek to a specific time, held to the length once that is known; the
   * element keeps a time set before it. During a play the fades are those of
   * the new place, and an AudioContext that was suspended meanwhile is asked
   * for again, as by a press of Play: also for a play that waits for it.
   */
  seekTo(time: number): void {
    const at = Math.max(0, Math.min(time, this.duration || Infinity));
    this.audioElement.currentTime = at;
    if (this._fadesScheduled) this._scheduleFades(at);
    const context = this._audioContext;
    const isPlay = this._waitingStart !== null || !this.audioElement.paused;
    if (isPlay && context && needsResume(context)) this._resumeContext(context);
  }

  /**
   * Set volume (0.0 to 1.0)
   */
  setVolume(volume: number): void {
    this._volume = Math.max(0, Math.min(1, volume));
    if (this._volumeGain) this.applyGain();
    else this.audioElement.volume = this._volume;
  }

  /**
   * The volume, or 0 while the element is muted: WebKit goes on sending the
   * sound of a muted element to the AudioContext for seconds. The element is
   * the one owner of `muted`, so a page that mutes its own is followed. A
   * question to the browser puts it back before its `volumechange` events come.
   */
  private applyGain = () => {
    if (!this._volumeGain) return;
    this._volumeGain.gain.value = this.audioElement.muted ? 0 : this._volume;
  };

  /**
   * Set the playback rate. The audio element decides which rates it plays
   * (`HTMLMediaElement.playbackRate`; pitch is preserved unless
   * `preservesPitch` is false): a rate it refuses keeps the rate it plays at,
   * with a warning. While playing, the fades are scheduled again from the
   * media's position, so they stay on the part of the media they cover.
   */
  setPlaybackRate(rate: number): void {
    this.applyPlaybackRate(rate);
    this.followRate();
  }

  /**
   * Takes the rate the element plays at, and while the fades run schedules
   * them again from the media's position when it changed. Called by
   * setPlaybackRate() and on the element's `ratechange` (a page that sets
   * the rate of an element it gave the track).
   */
  private followRate(): void {
    const rate = this.audioElement.playbackRate;
    if (rate === this._playbackRate) return;
    this._playbackRate = rate;
    if (this._fadesScheduled) this._scheduleFades(this.audioElement.currentTime);
  }

  private handleRateChange = () => {
    this.followRate();
  };

  /**
   * Hands a rate to the element (which converts what it is given: text
   * from plain JavaScript becomes a number; followRate() then keeps the
   * rate it reads back); on a refusal, the element keeps its rate, with a
   * warning.
   */
  private applyPlaybackRate(rate: number): void {
    try {
      this.audioElement.playbackRate = rate;
    } catch (error) {
      // An error from another realm (an element of an iframe) is not
      // `instanceof Error` here: read its message by shape.
      const message = (error as { message?: unknown } | null)?.message;
      const reason = typeof message === 'string' ? message : shownValue(error);
      console.warn(
        '[waveform-playlist] The audio element refuses playbackRate ' +
          shownValue(rate) +
          ' (' +
          reason +
          ') — it stays at ' +
          this._playbackRate
      );
    }
  }

  /**
   * Set muted state. The volume keeps its value, and is heard again after.
   */
  setMuted(muted: boolean): void {
    this.audioElement.muted = muted;
    this.applyGain();
  }

  /**
   * Set fade in configuration
   */
  setFadeIn(fadeIn: FadeConfig | undefined): void {
    this._fadeIn = this._playableFade(fadeIn, 'fadeIn');
  }

  /**
   * Set fade out configuration
   */
  setFadeOut(fadeOut: FadeConfig | undefined): void {
    this._fadeOut = this._playableFade(fadeOut, 'fadeOut');
  }

  /**
   * The fade as it is played (#489): one core's `fadeProblem` refuses (a
   * `duration` that is not a finite number of 0 or more, a `type` that is
   * not one of `FADE_TYPES`) is not played, with a warning each time; the
   * arrangement refuses such a fade too. A duration of 0 is no fade.
   */
  private _playableFade(
    fade: FadeConfig | undefined,
    side: 'fadeIn' | 'fadeOut'
  ): FadeConfig | undefined {
    const problem = fadeProblem(fade, side);
    if (!problem) return fade;
    console.warn(
      '[waveform-playlist] media element track "' +
        this._name +
        '": ' +
        problem +
        ' — the fade is not played'
    );
    return undefined;
  }

  /**
   * Set callback for when playback ends
   */
  setOnStopCallback(callback: () => void): void {
    this.onStopCallback = callback;
  }

  /**
   * Set callback for time updates
   */
  setOnTimeUpdateCallback(callback: (time: number) => void): void {
    this.onTimeUpdateCallback = callback;
  }

  /**
   * Connect the output to a different destination (for effects chains).
   * Disconnects from the current destination first.
   *
   * @param destination - The AudioNode to connect to
   */
  connectOutput(destination: AudioNode): void {
    if (!this._volumeGain) {
      console.warn(
        '[waveform-playlist] MediaElementTrack: connectOutput() requires audioContext. ' +
          'Pass audioContext in constructor options.'
      );
      return;
    }
    try {
      this._volumeGain.disconnect();
    } catch (err) {
      console.warn(
        '[waveform-playlist] MediaElementTrack: disconnect before connectOutput failed: ' +
          String(err)
      );
    }
    this._volumeGain.connect(destination);
  }

  /**
   * Disconnect the output and reconnect to the default AudioContext destination.
   */
  disconnectOutput(): void {
    if (!this._volumeGain || !this._audioContext) return;
    try {
      this._volumeGain.disconnect();
    } catch (err) {
      console.warn(
        '[waveform-playlist] MediaElementTrack: disconnect before disconnectOutput failed: ' +
          String(err)
      );
    }
    this._volumeGain.connect(this._audioContext.destination);
  }

  /**
   * Subscribe to a track lifecycle event. Multiple listeners per event are
   * supported. Mirrors EditorEngine's on()/off() emitter.
   */
  on<K extends keyof MediaElementTrackEvents>(
    event: K,
    listener: MediaElementTrackEvents[K]
  ): void {
    if (!this._listeners.has(event)) {
      this._listeners.set(event, new Set());
    }
    this._listeners.get(event)!.add(listener);
  }

  /**
   * Unsubscribe a previously registered listener.
   */
  off<K extends keyof MediaElementTrackEvents>(
    event: K,
    listener: MediaElementTrackEvents[K]
  ): void {
    this._listeners.get(event)?.delete(listener);
  }

  private _emit(event: string, ...args: unknown[]): void {
    const listeners = this._listeners.get(event);
    if (listeners) {
      for (const listener of listeners) {
        try {
          (listener as (...a: unknown[]) => void)(...args);
        } catch (error) {
          console.warn(
            '[waveform-playlist] MediaElementTrack: error in event listener: ' + String(error)
          );
        }
      }
    }
  }

  /**
   * Clean up resources
   */
  dispose(): void {
    this._nextGeneration();
    this.audioElement.removeEventListener('ended', this.handleEnded);
    this.audioElement.removeEventListener('timeupdate', this.handleTimeUpdate);
    this.audioElement.removeEventListener('loadedmetadata', this.handleLoadedMetadata);
    this.audioElement.removeEventListener('play', this.handlePlay);
    this.audioElement.removeEventListener('pause', this.handlePause);
    this.audioElement.removeEventListener('error', this.handleError);
    this.audioElement.removeEventListener('ratechange', this.handleRateChange);
    this.audioElement.removeEventListener('emptied', this.handleEmptied);
    this.audioElement.removeEventListener('loadstart', this.handleLoadStart);
    this.audioElement.removeEventListener('volumechange', this.applyGain);
    this._listeners.clear();
    this._cancelFades();
    this.audioElement.pause();

    if (this._sourceNode) {
      try {
        this._sourceNode.disconnect();
      } catch (err) {
        console.warn(
          '[waveform-playlist] MediaElementTrack: sourceNode disconnect failed: ' + String(err)
        );
      }
    }
    if (this._fadeGain) {
      try {
        this._fadeGain.disconnect();
      } catch (err) {
        console.warn(
          '[waveform-playlist] MediaElementTrack: fadeGain disconnect failed: ' + String(err)
        );
      }
    }
    if (this._volumeGain) {
      try {
        this._volumeGain.disconnect();
      } catch (err) {
        console.warn(
          '[waveform-playlist] MediaElementTrack: volumeGain disconnect failed: ' + String(err)
        );
      }
    }

    if (this.ownsElement) {
      this.audioElement.src = '';
      this.audioElement.load(); // Release resources
    }
  }

  // Getters
  get id(): TrackId {
    return this._id;
  }

  get name(): string {
    return this._name;
  }

  get peaks(): WaveformDataObject | null {
    return this._peaks;
  }

  get currentTime(): number {
    return this.audioElement.currentTime;
  }

  get duration(): number {
    return this.audioElement.duration || this._peaks?.duration || 0;
  }

  get isPlaying(): boolean {
    return !this.audioElement.paused && !this.audioElement.ended;
  }

  get volume(): number {
    return this._volume;
  }

  get playbackRate(): number {
    return this._playbackRate;
  }

  get muted(): boolean {
    return this.audioElement.muted;
  }

  /**
   * Get the underlying audio element (for advanced use cases)
   */
  get element(): HTMLAudioElement {
    return this.audioElement;
  }

  /**
   * Get the volume GainNode output (for connecting effects chains). Its gain is
   * the volume, or 0 while muted. Returns null if no AudioContext was provided.
   */
  get outputNode(): GainNode | null {
    return this._volumeGain;
  }
}
