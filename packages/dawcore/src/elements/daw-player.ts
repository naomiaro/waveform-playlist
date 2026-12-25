import { html, css, type PropertyValues } from 'lit';
import {
  DEFAULT_WAVE_HEIGHT,
  DEFAULT_BAR_WIDTH,
  DEFAULT_BAR_GAP,
  DEFAULT_SAMPLE_RATE,
  PLAYBACK_RATE_RULE,
  numberUnder,
  shownTrackName,
  shownValue,
} from '@waveform-playlist/core';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { AnimationController } from '../controllers/animation-controller';
import { AnnouncingElement, announcementStyles } from './announcing-element';
import type { DawPlayheadElement } from './daw-playhead';
import { loadWaveformDataFromUrl } from '../interactions/peaks-loader';
import { extractPeaks } from '../workers/waveformDataUtils';
import type { Peaks, PlayNews, PlayState, TrackId } from '@waveform-playlist/core';
import { ATTRIBUTE_TEXT, drawnNumber, waveformNumbers } from '../utils/html-numbers';
import type { DrawnNumberSpec } from '../utils/html-numbers';

// Side-effect imports register the child custom elements used in the template.
import './daw-waveform';
import './daw-playhead';
import './daw-ruler';
import { themeVar } from '../styles/theme';

const WAVEFORM = waveformNumbers('daw-player');
/** Any finite number is a rate, for the audio element to take or refuse; text that is none plays at 1. */
const PLAYBACK_RATE: DrawnNumberSpec = {
  element: 'daw-player',
  attribute: 'playback-rate',
  fallback: 1,
  rule: PLAYBACK_RATE_RULE,
};

/**
 * `<daw-player>` — lightweight single-track HTMLMediaElement player.
 * Wraps a MediaElementPlayout engine for playback and composes
 * <daw-ruler>/<daw-waveform>/<daw-playhead> for visuals. No EditorEngine,
 * no adapter, no AudioContext.
 */
@customElement('daw-player')
export class DawPlayerElement extends AnnouncingElement {
  // Every set of `src` is a change, the same value too, `''` included:
  // setting an `<audio>`'s src always starts a new load (maintainer, #1124).
  // The default is not a set (the field below does not run the setter), so
  // a player given no src loads nothing. A removal (`null` / `undefined`)
  // reaches updated() too and changes nothing there. `src` does not
  // reflect, so this cannot loop through the attribute.
  @property({ type: String, noAccessor: true, hasChanged: () => true })
  get src(): string {
    return this._src;
  }
  set src(given: string) {
    const old = this._src;
    this._src = given;
    this._srcGiven = true;
    this._srcLoadPending = true;
    this.requestUpdate('src', old);
  }
  private _src = '';
  /**
   * A `src` set waits for its load. Every set reaches `updated()`, the same
   * value too (#1124), and `updated()` loads it; a reconnect after a set in
   * the same task loads it in `connectedCallback` (unless the source failed)
   * and clears this, so `updated()` does not load it again (#1276).
   */
  private _srcLoadPending = false;
  /**
   * The page has set `src` (the attribute or the property), ever. Lit's first
   * `changed` lists `src` without any set, so it alone cannot tell the
   * default `''` (a player given no src: nothing loads, also after a move)
   * from `<daw-player src="">` (loaded and reported, as `<audio src="">`).
   */
  private _srcGiven = false;
  @property({ type: String, attribute: 'peaks-src' }) peaksSrc = '';
  /** The name of the audio, for a screen reader; one that is empty or blank is none. */
  @property() name = '';
  // The numbers follow the native rule (#980): the text is read by HTML's
  // rules (integer for wave-height, float for the rest), and an invalid value
  // draws the default, with a warning; the attribute keeps the page's text.
  @property({ attribute: 'wave-height', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get waveHeight(): number {
    return this._waveHeight;
  }
  set waveHeight(given: number | string | null) {
    const old = this._waveHeight;
    this._waveHeight = drawnNumber(given, WAVEFORM.waveHeight);
    this.requestUpdate('waveHeight', old);
  }
  private _waveHeight = DEFAULT_WAVE_HEIGHT;
  @property({ type: Boolean }) timescale = false;
  @property({ type: Boolean }) mono = false;
  @property({ attribute: 'bar-width', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get barWidth(): number {
    return this._barWidth;
  }
  set barWidth(given: number | string | null) {
    const old = this._barWidth;
    this._barWidth = drawnNumber(given, WAVEFORM.barWidth);
    this.requestUpdate('barWidth', old);
  }
  private _barWidth = DEFAULT_BAR_WIDTH;
  @property({ attribute: 'bar-gap', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get barGap(): number {
    return this._barGap;
  }
  set barGap(given: number | string | null) {
    const old = this._barGap;
    this._barGap = drawnNumber(given, WAVEFORM.barGap);
    this.requestUpdate('barGap', old);
  }
  private _barGap = DEFAULT_BAR_GAP;
  @property({ type: Boolean, attribute: 'rounded-bars' }) roundedBars = false;

  /** Playback speed, 1 by default. Any finite number is handed to the audio
   *  element, which decides which rates it plays (`HTMLMediaElement.playbackRate`):
   *  a rate it refuses keeps the rate that plays, with a warning, and this
   *  property reads the rate that plays. Text that is not a number, `NaN` and
   *  the infinities play at 1, with a warning. */
  @property({ attribute: 'playback-rate', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get playbackRate(): number {
    return this._playbackRate;
  }
  set playbackRate(given: number | string | null) {
    const old = this._playbackRate;
    this._engine.setPlaybackRate(drawnNumber(given, PLAYBACK_RATE));
    this._playbackRate = this._engine.playbackRate;
    this.requestUpdate('playbackRate', old);
  }
  private _playbackRate = 1;

  private _engine: MediaElementPlayout = new MediaElementPlayout();
  /** Set by disconnectedCallback — a reconnect (DOM reparent, framework
   * re-render) must rebuild the engine + track or the player is dead. */
  private _engineDisposed = false;
  private _trackId: TrackId | null = null;
  /** The source handed to the engine last failed to load (`error`); a src set (in or out of the page) clears it, a removal and a move keep it. */
  private _sourceFailed = false;
  /**
   * The source the player has, as `<audio>`'s `currentSrc`: the last src set
   * that was not a removal, handed to the engine at once, or by the reconnect
   * when it was set out of the page. A removed src attribute keeps it, and a
   * move loads it again. null before any.
   */
  private _currentSrc: string | null = null;
  private _anim = new AnimationController(this);
  private _metadataLoaded = false;
  private _readyDispatched = false;
  /** True once peaks resolution is complete: succeeded, failed, or no peaks-src set. */
  private _peaksSettled = false;
  private _waveformData: import('waveform-data').default | null = null;
  @state() private _channelPeaks: Peaks[] = [];
  private _sampleRate = DEFAULT_SAMPLE_RATE;
  private _resizeObserver: ResizeObserver | null = null;

  static styles = [
    announcementStyles,
    css`
      /* The hidden attribute hides the element: :host sets display (modern-web-guidance custom-elements). */
      :host([hidden]) {
        display: none;
      }
      :host {
        display: block;
        position: relative;
        background: ${themeVar('--daw-background')};
      }
      .waveform-area {
        position: relative;
        width: 100%;
        overflow: hidden;
      }
    `,
  ];

  connectedCallback(): void {
    super.connectedCallback();
    let rebuilt = false;
    // What the new engine loads: the src, or after a removed src attribute
    // the source the player has (_currentSrc, also one set while out of the
    // page), as an `<audio>` keeps its source across a move (#1124). A source that failed to load is not loaded again, as
    // an `<audio>` sends no new load or error after a move (maintainer,
    // #1124); one whose error has not arrived (it went to the disposed
    // engine), an empty src included, is loaded once more and reported then,
    // as `<audio>` still fires it. A player never given a src loads nothing.
    const source = this.src ?? this._currentSrc;
    const reload = this._sourceFailed || !this._srcGiven ? null : source;
    if (this._engineDisposed) {
      // A removed player must not keep audio alive, so disconnect disposes
      // the engine — but reparenting (appendChild of a connected element)
      // disconnects and reconnects synchronously, and updated() only loads
      // on a src set. Rebuild here or the player never plays again.
      const volume = this._engine.masterVolume;
      this._engine = new MediaElementPlayout({ playbackRate: this._playbackRate });
      this._engine.setMasterVolume(volume);
      this._engineDisposed = false;
      this._trackId = null;
      rebuilt = true;
    }
    this._engine.on('loadedmetadata', this._onLoadedMetadata);
    this._engine.on('play', this._onPlay);
    this._engine.on('pause', this._onPause);
    this._engine.on('ended', this._onEnded);
    this._engine.on('error', this._onError);
    this._engine.on('playrejected', this._onPlayRejected);
    this._resizeObserver = new ResizeObserver(() => this._renderWaveform());
    // Observe after first render so .waveform-area exists.
    requestAnimationFrame(() => {
      const area = this.shadowRoot?.querySelector('.waveform-area');
      if (area) this._resizeObserver?.observe(area);
    });
    // Peaks that had not arrived when it was disconnected (the fetch was
    // aborted, #848): fetch them again.
    if (rebuilt && this.peaksSrc && !this._peaksSettled) void this._loadPeaks();
    if (rebuilt) {
      // _loadSource's guards decide: no src ever, or an emptied one, loads
      // nothing (the fresh engine holds no audio to empty).
      // The fresh engine is at 0, and _loadSource puts the playhead there.
      // NOTE: _loadSource re-arms daw-ready, so consumers see a second
      // daw-ready after a reparent (it IS a new load cycle; position/metadata
      // reset).
      this._loadSource(reload);
      // When a src set in this task asked for a load, this is that load
      // (#1276): updated() does not load it a second time. A null reload (a
      // failed source) leaves the set pending: updated() clears the failure
      // and loads it.
      if (reload != null) this._srcLoadPending = false;
    }
  }

  render() {
    const width = this._timelineWidth;
    const channels = this._channelPeaks.length;
    const channelHeight = channels > 0 ? this.waveHeight / channels : this.waveHeight;
    return html`
      ${this.timescale
        ? html`<daw-ruler
            .samplesPerPixel=${this._channelSpp(width)}
            .sampleRate=${this._sampleRate}
            .duration=${this._engine.duration}
            .totalWidth=${width}
          ></daw-ruler>`
        : null}
      <div
        class="waveform-area"
        style="height:${this.waveHeight}px"
        @pointerdown=${this._onPointerDown}
      >
        ${repeat(
          this._channelPeaks,
          (_p, i) => i,
          (peaks) =>
            html`<daw-waveform
              .peaks=${peaks}
              .length=${width}
              .waveHeight=${channelHeight}
              .barWidth=${this.barWidth}
              .barGap=${this.barGap}
              .roundedBars=${this.roundedBars}
            ></daw-waveform>`
        )}
        <daw-playhead></daw-playhead>
      </div>
      ${this._announcementRegions}
    `;
  }

  protected updated(changed: PropertyValues): void {
    if (changed.has('src') && this._srcGiven) {
      // A move after the set, in its task, already loaded it (connectedCallback, #1276).
      if (this._srcLoadPending) {
        // Cleared before the load: a set made during it (a daw-stop listener)
        // raises it again and is loaded by the next update.
        this._srcLoadPending = false;
        // A src set (the same value too, and also while out of the page) is a
        // new source, as on `<audio>`, where setting src starts a new load: an
        // earlier failure no longer holds. A removal (null or undefined) keeps
        // it (#1124).
        if (this.src != null) this._sourceFailed = false;
        this._loadSource();
      }
    }
    if (changed.has('peaksSrc')) this._loadPeaks();
    // Only `mono` changes the derived peaks; `wave-height` only affects display
    // height, which render() reads directly (recomputing peaks for it is wasteful
    // and, on first update, sets @state mid-cycle → a Lit change-in-update warning).
    if (changed.has('mono')) this._renderWaveform();
  }

  /** The peaks fetch in flight: a newer peaks-src or a disconnect aborts it (#848, D7). */
  private _peaksFetch: AbortController | null = null;

  private async _loadPeaks(): Promise<void> {
    this._peaksFetch?.abort();
    this._peaksFetch = null;
    this._waveformData = null;
    this._readyDispatched = false; // re-arm ready for the new source
    this._peaksSettled = false; // new load in progress; wait for outcome before firing daw-ready
    if (!this.peaksSrc) {
      // No peaks-src — peaks are settled immediately (scrubber-only is a valid ready state).
      this._peaksSettled = true;
      this._renderWaveform();
      this._maybeDispatchReady();
      return;
    }
    const requested = this.peaksSrc;
    const fetching = new AbortController();
    this._peaksFetch = fetching;
    try {
      const wd = await loadWaveformDataFromUrl(requested, fetching.signal);
      if (this._peaksFetch === fetching) this._peaksFetch = null;
      if (this.peaksSrc !== requested) return; // stale — a newer peaks-src won (don't settle)
      this._waveformData = wd;
      this._sampleRate = wd.sample_rate;
      this._peaksSettled = true;
      this._renderWaveform();
      this._maybeDispatchReady();
    } catch (err) {
      // Aborted (a newer peaks-src, a disconnect): that one settles nothing.
      if (fetching.signal.aborted) return;
      // Same stale guard as the success path: a superseded load's late
      // rejection must not settle readiness (daw-ready would fire while the
      // NEWER peaks-src is still in flight) or clobber its waveform.
      if (this.peaksSrc !== requested) return;
      console.warn('[dawcore] <daw-player> failed to load peaks-src: ' + String(err));
      // A failed waveform must not permanently block daw-ready — the player IS ready to play.
      this._peaksSettled = true;
      this._renderWaveform(); // scrubber-only fallback
      this._maybeDispatchReady();
    }
  }

  /** Recompute fit-to-width peaks from the loaded WaveformData. No-op without data. */
  private _renderWaveform(): void {
    const wd = this._waveformData;
    const width = this._timelineWidth;
    if (!wd || width <= 0) {
      // Avoid churning @state with a fresh empty array when already empty —
      // a redundant reassignment during updated() schedules a wasted re-render.
      if (this._channelPeaks.length > 0) this._channelPeaks = [];
      return;
    }
    // Resample so the peak count ≈ the host width (fit-to-width).
    const totalSamples = wd.length * wd.scale;
    const samplesPerPixel = Math.max(wd.scale, Math.ceil(totalSamples / width));
    const peakData = extractPeaks(wd, samplesPerPixel, this.mono);
    this._channelPeaks = peakData.data;
  }

  /**
   * Samples-per-pixel used by the ruler so its time labels span the full width.
   * This is intentionally a separate time-based SPP (duration × sampleRate / width)
   * for the ruler labels — equivalent to the waveform SPP when the WaveformData spans
   * the full audio duration; may differ for pre-trimmed peaks.
   */
  private _channelSpp(width: number): number {
    const d = this._engine.duration;
    if (d <= 0 || width <= 0) return 1;
    return Math.max(1, Math.ceil((d * this._sampleRate) / width));
  }

  /** Hands `source` (the src by default) to the engine, unless a guard says there is nothing to do. */
  private _loadSource(source: string | null | undefined = this.src): void {
    // A removed src attribute (null; `src = null` or `undefined` from script
    // looks the same) changes nothing, as on `<audio>`: the audio plays on
    // until a new src is set (maintainer, #1124).
    if (source == null) return;
    // Out of the page the engine is disposed: the src is the player's now,
    // and the reconnect builds a new engine and loads it, also after a later
    // removal, as an `<audio>` keeps its current source (#1124).
    if (this._engineDisposed) {
      this._currentSrc = source;
      return;
    }
    // An emptied src (`src = ''`, #1124) goes to the engine like any other:
    // it ends the play, and the audio element fails to load it
    // (MEDIA_ERR_SRC_NOT_SUPPORTED), reported as any failed src (`daw-error`).
    // React's MediaElementProvider and `<audio src="">` do the same.
    // Re-arm the daw-ready gate so a new audio source fires a fresh event.
    // _peaksSettled is intentionally NOT touched here — for a src-only swap the
    // existing peaks remain valid; _loadPeaks resets it when peaks-src changes.
    this._metadataLoaded = false;
    this._readyDispatched = false;
    // New audio ends a play that was running or paused, as any other stop:
    // one `daw-stop`, and neither playing nor paused after it (#726). The
    // first src (no play yet) and a reload after a reconnect (the disconnect
    // ended the play) send nothing.
    const wasActive = this._playedSinceStop;
    // Not said to a screen reader; a pause or a stop from just before still is.
    this._announcements.keepPlayback();
    this._playedSinceStop = false;
    const track = this._engine.setSource({ source });
    this._currentSrc = source;
    this._trackId = track.id;
    // The new track was built at the engine's rate; its element may have
    // refused it (#1185): read the rate that plays.
    this._playbackRate = this._engine.playbackRate;
    // The new audio starts at 0. Not _updatePlayhead(): the new duration is
    // not known until its metadata arrives.
    this._playhead?.setPosition(0);
    if (wasActive) {
      this._anim.stop();
      this._dispatch('daw-stop');
    }
  }

  // --- Transport methods ---
  play(): void {
    if (this._sourceFailed && this._trackId === null) {
      // A move after a failed load built an engine with no source: refused
      // as the audio element refuses a play of a failed source
      // (NotSupportedError), and reported as any refused play.
      const error = new DOMException('The source failed to load.', 'NotSupportedError');
      console.warn('[dawcore] <daw-player> play() failed: ' + String(error));
      this._reportRefusedPlay(error);
      return;
    }
    // resume() keeps the current position (pause→play, paused seek→play);
    // play() with no offset would reset to 0. After stop() the element's
    // currentTime is already 0, so play-after-stop still starts at the top.
    this._engine.resume();
  }
  pause(): void {
    const wasPlaying = this._engine.isPlaying;
    this._engine.pause();
    // Here and not at the element's `pause` event, a task later: a new src may have come by then.
    if (wasPlaying) this._sayPlayback({ what: 'paused' });
  }
  stop(): void {
    const wasActive = this._playedSinceStop;
    this._playedSinceStop = false;
    this._engine.stop();
    this._anim.stop();
    this._updatePlayhead();
    if (wasActive) this._sayPlayback({ what: 'stopped' });
    this._dispatch('daw-stop');
  }
  seekTo(time: number): void {
    this._engine.seekTo(time);
    if (!this._engine.isPlaying) {
      // The rAF loop only runs while playing — without this, the playhead
      // and daw-timeupdate consumers (<daw-time-display>) stay stale until
      // the next play.
      this._updatePlayhead();
      this._dispatch('daw-timeupdate', { time: this._engine.getCurrentTime() });
    }
  }
  /** Sets the speed, as React's `usePlaybackRate().setPlaybackRate` does: any
   *  finite number (text by HTML's float rules) goes to the audio element;
   *  what is not a number keeps the speed, with a warning, as the element
   *  keeps its rate when it refuses one. (The attribute and the property
   *  play such a value at 1, as an invalid number attribute draws its
   *  default.) */
  setPlaybackRate(given: number | string): void {
    const rate = numberUnder(given, PLAYBACK_RATE_RULE);
    if (rate === null) {
      console.warn(
        '[dawcore] <daw-player> setPlaybackRate(' +
          shownValue(given) +
          '): not a finite number — the speed stays at ' +
          this._playbackRate
      );
      return;
    }
    this.playbackRate = rate; // the setter hands it to the engine and reads back the rate that plays
  }
  setVolume(volume: number): void {
    this._engine.setMasterVolume(volume);
  }

  // --- Properties ---
  get isPlaying(): boolean {
    return this._engine.isPlaying;
  }
  /**
   * Read-only: a play was paused and not stopped since (#726). `false` while
   * playing, after `stop()`, at the end of the audio and before any play.
   * `<daw-stop-button>` starts from it.
   */
  get isPaused(): boolean {
    return this._playedSinceStop && !this._engine.isPlaying;
  }
  get duration(): number {
    return this._engine.duration;
  }
  get currentTime(): number {
    return this._engine.getCurrentTime();
  }
  set currentTime(time: number) {
    // Route through seekTo so paused assignments update the playhead and
    // dispatch daw-timeupdate — the property API must not be staler than
    // the method API.
    this.seekTo(time);
  }
  get volume(): number {
    return this._engine.masterVolume;
  }
  set volume(value: number) {
    this._engine.setMasterVolume(value);
  }
  get audioElement(): HTMLAudioElement | null {
    return this._trackId ? (this._engine.getTrack(this._trackId)?.element ?? null) : null;
  }

  private _onPointerDown = (e: PointerEvent): void => {
    const area = e.currentTarget as HTMLElement;
    const width = area.clientWidth;
    const d = this._engine.duration;
    // _engine.duration coerces NaN→0 upstream (MediaElementTrack.duration is
    // `audioElement.duration || _peaks?.duration || 0`), so `d <= 0` also
    // covers the pre-metadata/NaN case — no separate NaN check needed.
    if (width <= 0 || d <= 0) return;
    const ratio = Math.max(0, Math.min(1, e.offsetX / width));
    this.seekTo(ratio * d); // seekTo updates the playhead when paused; rAF covers playing
  };

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._anim.stop();
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._engine.off('loadedmetadata', this._onLoadedMetadata);
    this._engine.off('play', this._onPlay);
    this._engine.off('pause', this._onPause);
    this._engine.off('ended', this._onEnded);
    this._engine.off('error', this._onError);
    this._engine.off('playrejected', this._onPlayRejected);
    // A player that was playing or paused stops with its engine, as any
    // other stop: `daw-stop`, as `<daw-editor>` sends when it is removed or
    // moved (#726). Its own listeners and the transport controls, which
    // listen on it, hear it; a reconnect starts stopped, at 0. A disposed
    // engine reports not playing, so the listeners read the player stopped.
    const wasActive = this._playedSinceStop;
    this._playedSinceStop = false;
    this._engine.dispose();
    this._engineDisposed = true;
    // The peaks fetch in flight is aborted; a reconnect fetches again.
    this._peaksFetch?.abort();
    this._peaksFetch = null;
    if (wasActive) {
      // Heard after a move; a player that is gone has no live regions.
      this._sayPlayback({ what: 'stopped' });
      this._dispatch('daw-stop');
    }
  }

  // --- Private event handlers (arrow fields for stable identity) ---

  private _dispatch<T>(name: string, detail?: T): void {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true, detail }));
  }

  /** The audio that was last said to have loaded; the same one loaded again is not news. */
  private _announcedSrc: string | null = null;

  private _spokenName(): string {
    return shownTrackName(this.name, this._announcements.untitledTrack());
  }

  private _sayPlayback(news: PlayNews): void {
    this._announcements.playback(news, this._playState);
  }

  /** Read when a message is said, a moment after what it is about. */
  private _playState = (): PlayState<never> => {
    const state = { request: 0, cursor: this._engine.getCurrentTime() };
    if (!this._playedSinceStop) return { ...state, kind: 'stopped' };
    const play = { origin: 0, end: undefined, annotation: null, isSelection: false };
    return { ...state, kind: this._engine.isPlaying ? 'playing' : 'paused', play };
  };

  private _onLoadedMetadata = (): void => {
    this._metadataLoaded = true;
    if (this._announcedSrc !== this._currentSrc) {
      this._announcedSrc = this._currentSrc;
      this._announcements.say('tracksLoaded', () => ({
        tracks: [this._spokenName()],
      }));
    }
    // duration (and the ruler SPP derived from it) is a render input read
    // straight off the engine — without this, a render that happened before
    // metadata (peaks usually resolve first) leaves the ruler frozen at 0:00.
    this.requestUpdate();
    this._maybeDispatchReady();
  };

  /**
   * A play began and neither `stop()` nor the end of the audio came since.
   * Not cleared by the media element's `pause` event: that event arrives as a
   * task, after a `stop()` it belongs to.
   */
  private _playedSinceStop = false;

  private _onPlay = (): void => {
    this._playedSinceStop = true;
    this._dispatch('daw-play');
    this._anim.start(this._frame);
  };

  private _onPause = (): void => {
    this._anim.stop();
    this._updatePlayhead();
    // The element's `pause` event of a stop (or of a new src) arrives after
    // it, as a task: the stop has sent `daw-stop`, and nothing is paused.
    if (this._playedSinceStop) this._dispatch('daw-pause');
  };

  /**
   * The browser refused a play (no source, autoplay blocked): no audio
   * plays. A paused play it was to resume ends, as React's provider rests
   * the cursor where it is, and the refusal is reported as `daw-error` with
   * `operation: 'play'`, as React reports it to `onPlayRefused`.
   */
  private _onPlayRejected = (error: unknown): void => {
    const wasActive = this._playedSinceStop;
    this._playedSinceStop = false;
    this._anim.stop();
    if (wasActive) this._dispatch('daw-stop');
    this._reportRefusedPlay(error);
  };

  /** The page is told; a screen reader is not, nor of a pause that has not been said yet. */
  private _reportRefusedPlay(error: unknown): void {
    this._sayPlayback({ what: 'refused', error, during: 'play' });
    this._dispatch('daw-error', { operation: 'play', error });
  }

  private _onEnded = (): void => {
    this._playedSinceStop = false;
    this._anim.stop();
    this._updatePlayhead(); // snap playhead to end rather than leaving it ≤1 frame short
    this._sayPlayback({ what: 'stopped', atEnd: true });
    this._dispatch('daw-ended');
  };

  private _onError = (err: MediaError | null): void => {
    this._sourceFailed = true;
    console.warn('[dawcore] <daw-player> failed to load src: ' + (err?.message ?? 'unknown'));
    this._announcedSrc = null;
    this._announcements.say('loadFailed', () => ({
      names: [this._spokenName()],
    }));
    // The failed load has no length: the ruler draws it again from the
    // engine's duration (0), not the old audio's.
    this.requestUpdate();
    this._dispatch('daw-error', { operation: 'load', error: err });
  };

  /** rAF tick while playing: positions the playhead and emits daw-timeupdate. */
  private _frame = (): void => {
    this._updatePlayhead();
    this._dispatch('daw-timeupdate', { time: this._engine.getCurrentTime() });
  };

  private _maybeDispatchReady(): void {
    if (this._readyDispatched) return;
    if (this._metadataLoaded && this._peaksSettled) {
      this._readyDispatched = true;
      this._dispatch('daw-ready');
    }
  }

  private get _playhead(): DawPlayheadElement | null {
    return this.shadowRoot?.querySelector('daw-playhead') ?? null;
  }

  private _updatePlayhead(): void {
    const d = this._engine.duration;
    if (d <= 0) return;
    const px = (this._engine.getCurrentTime() / d) * this._timelineWidth;
    this._playhead?.setPosition(px);
  }

  private get _timelineWidth(): number {
    return this.shadowRoot?.querySelector<HTMLElement>('.waveform-area')?.clientWidth ?? 0;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-player': DawPlayerElement;
  }
}
