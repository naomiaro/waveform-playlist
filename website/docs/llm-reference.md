---
sidebar_position: 6
title: LLM API Reference
description: Machine-readable API reference for LLMs and coding agents. All TypeScript interfaces from source.
---

# LLM API Reference

This page contains all TypeScript interfaces extracted from source code. Designed for LLMs and coding agents — no prose, just types.

**Source of truth:** `packages/react/src/contexts/providerContexts.ts` (context value types and hooks), `packages/react/src/WebAudioProvider.tsx`, `packages/react/src/MediaElementProvider.tsx`

**Requirements:** the React package, `@dawcore/react`, needs `react` / `react-dom` `^19.0.0`, `styled-components` `^6.0.0`, and `@dnd-kit/abstract`, `@dnd-kit/dom` and `@dnd-kit/react` `^0.5.0`.

**Upgrading from an earlier major:** see the [upgrade guide](./react/upgrading.md) — one Find / Replace-with entry per breaking change.

**One owner per name (#770, #807):** a name is exported by one entry point, and no package re-exports from another. `KeyBinding` is core's (`@dawcore/components` no longer exports a copy); `ExportOptions`, `MeterEntry` and `RecordingOptions` are each two different types in two packages. Import data types and helpers (`ClipTrack`, `AudioClip`, `Fade`, `AnnotationData`, `createTrack`, `KeyboardShortcut`, `handleKeyboardEvent`, the sample/pixel/second conversions, `SpectrogramCanvasRegistration`) from `@waveform-playlist/core`; `TimeFormat` and `TrackMenuItem` from `@dawcore/react/ui`; `SnapTo` (the snap value of both editors) from `@waveform-playlist/core`; `EffectsFunction` and `TrackEffectsFunction` from `@waveform-playlist/playout`; the annotation checkboxes and `DownloadAnnotationsButton` from `@dawcore/react/annotations`. The names two entry points share on purpose are `AutomaticScrollCheckbox`, `MasterVolumeControl`, `PlaybackRateSelect`, `SelectionTimeInputs` and `TimeFormatSelect`: the one in `@dawcore/react/ui` is driven by props, the other one (in the main entry, or in the entry of its provider) reads the provider and wraps it. (`Track` is two different things under one name: a type in `@waveform-playlist/core` and a component in `@dawcore/react/ui`.) `createEffectInstance` is the effect registry's, in `@waveform-playlist/core`; the Tone.js factory of `@dawcore/react/tone` is `createToneEffectInstance`.

---

## Entries

| Import from                    | What                                                                                                                                                                                                                                                                                                                              | Engine it loads                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| `@dawcore/react`               | what works under both providers: the "either provider" context hooks, the shared controls and view parts, `KeyboardShortcuts`, the annotation store hooks, snap and drag helpers, the peaks loaders                                                                                                                               | none                                                                           |
| `@dawcore/react/web-audio`     | `WebAudioProvider` and everything that works under it alone: the "WebAudioProvider only" hooks, the arrangement hooks, `Waveform`, `WaveformEditor`, `WaveformRoot`, the track controls, `ClipInteractionProvider`, `useClipDragHandlers`, `useClipSplitting`, `LoopButton`, zoom buttons, `MasterVolumeControl`, `CreateAdapter` | none: the app passes `createAdapter`                                           |
| `@dawcore/react/media-element` | `MediaElementProvider`, `MediaElementTrackConfig`, `MediaElementWaveform`, `MediaElementWaveformRoot`, `usePlaybackRate`, `useMediaElementTrack`, `PlaybackRateSelect`                                                                                                                                                            | `@waveform-playlist/media-element-playout`, by `import()` (or `createPlayout`) |
| `@dawcore/react/tone-adapter`  | `useToneAdapter`, `UseToneAdapterOptions`                                                                                                                                                                                                                                                                                         | `@waveform-playlist/playout` + `tone`, by `import()` when an engine is built   |
| `@dawcore/react/tone`          | effects hooks, WAM pieces, `useExportWav`, `ExportWavButton`, `useOutputMeter`, `useMasterAnalyser`                                                                                                                                                                                                                               | `tone`, `@waveform-playlist/playout` (static); `@dawcore/wam` by `import()`    |
| `@dawcore/react/ui`            | the components driven by props (`Track`, `Clip`, `Channel`, `WaveformFrame`, the controlled controls), the theme, the view's contexts, the virtual scrolling hooks, `BeatsAndBarsProvider`, `SegmentedVUMeter`, `useMeterLevels`, the time formats                                                                                | none                                                                           |
| `@dawcore/react/annotations`   | `AnnotationProvider`, `AnnotationBox`, `AnnotationBoxesWrapper`, `AnnotationText`, the three annotation checkboxes, `DownloadAnnotationsButton`, `parseAeneas`, `serializeAeneas`                                                                                                                                                 | none                                                                           |
| `@dawcore/react/recording`     | `useRecording`, `useIntegratedRecording`, `useMicrophoneAccess`, `useMicrophoneLevel`, `useRecordingProgress`                                                                                                                                                                                                                     | `@waveform-playlist/playout` (static), which needs `tone`                      |
| `@dawcore/react/spectrogram`   | `SpectrogramProvider`, `spectrogramMenuItems`, `SpectrogramSettingsModal`                                                                                                                                                                                                                                                         | none                                                                           |

## useToneAdapter (`@dawcore/react/tone-adapter`)

```typescript
interface UseToneAdapterOptions {
  /** Master effects chain (useDynamicEffects().masterEffects). A new function
   *  makes a new createAdapter, so the provider builds a new engine. */
  effects?: EffectsFunction;
  /** A track's effects function by track id (getTrackEffectsFunction from
   *  useTrackDynamicEffects()). Tracks carry no `effects` field. Called when a
   *  track's audio graph is built, the latest function; a new function builds nothing. */
  trackEffects?: (trackId: TrackId) => TrackEffectsFunction | undefined;
  /** SoundFont cache for MIDI. The adapter is made with it, and a new cache is
   *  given to the adapter made last (setSoundFontCache), without a new engine. */
  soundFontCache?: SoundFontCache;
  /** Requested AudioContext rate: playout's configureGlobalContext before the
   *  adapter is made (keeps an existing context's rate; Tone.js 15.1.22 ignores
   *  it, warning when the rates differ). Read when an adapter is made. */
  sampleRate?: number;
  /** Ticks per quarter note, a whole number from 1; 192 when not given, as in Tone.js. A given
   *  one is also the PPQ of Tone.getTransport(), so that "480i" in your own Tone.js parts is the
   *  beat at ppqn: 480. Tone.js does not convert parts it has: make them once the provider is
   *  ready. With some on its Transport already its PPQ stays, with a warning. The song is in
   *  beats and does not depend on it. Read when an adapter is made. */
  ppqn?: number | undefined;
  /** Output latency in seconds, when you know it better than the browser: the playhead waits
   *  for it, and a take skips it when roundTripLatency is not given. A change reaches the
   *  running adapter: no new engine, playback goes on. undefined: what the browser reports. */
  outputLatency?: number | undefined;
  /** Round trip in seconds, output and input together, as you measured it, without Tone's
   *  look-ahead (it is added): takes and their preview skip it in the place of the output
   *  latency. A take keeps the value its playback began with. */
  roundTripLatency?: number | undefined;
}
/** WebAudioProvider's createAdapter for Tone.js. Imports @waveform-playlist/playout
 *  (and tone) only when called, i.e. when the provider builds an engine; a missing
 *  peer rejects with the install command (reported through onError). A new
 *  function only when `effects` changes. One provider per call of the hook. */
function useToneAdapter(options?: UseToneAdapterOptions): CreateAdapter;

// const createAdapter = useToneAdapter({ effects: masterEffects, trackEffects: getTrackEffectsFunction, soundFontCache });
// <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
```

## Provider Props (WebAudioProvider)

Import the provider and its props type from its own entry: `import { WebAudioProvider, type WebAudioProviderProps } from '@dawcore/react/web-audio'`. The Tone.js engine is `useToneAdapter` from `@dawcore/react/tone-adapter` (see "Entries" and "useToneAdapter" above). On a zoom change either provider keeps one point of the view in place, as far as the scroll range allows: the time under a mouse or pen hovering over the timeline (the tracks or the ruler); without one, a selected range that is on screen and does not fill the view (its centre, or the centre of its visible part); else the cursor, when it is on screen; else the centre of the view. A click on a zoom button puts the pointer on the button, so it uses the range, the cursor or the centre; the button pressed from the keyboard while the mouse rests over the timeline keeps the time under the mouse.

```typescript
interface WebAudioProviderProps {
  /** The owner of the tracks, the mix, the undo history and the loading (#812):
   *  `useCreateArrangement` (see "Arrangement Hooks"). The provider derives what
   *  it publishes and never writes back. A new object remounts everything below
   *  (a new engine; playback stops; zoom, selection, loop, master volume and
   *  scroll start again) and warns once in development. Track changes never
   *  build an engine: one is built on mount, when `createAdapter` changes
   *  identity and when `zoomLevels` changes content. */
  arrangement: Arrangement;
  children: ReactNode;
  /** Draw and analyse every track as one channel. A provider option, not a
   *  view option: the provider computes the peaks with it. */
  mono?: boolean; // Default: false
  /** Generate peaks from the audio of a clip that has `waveformData`: they replace peaks at another
   *  sample rate than the view's, and serve the zooms the others do not reach. Off: the clip is drawn
   *  only from its `waveformData`, and is blank at a zoom finer than that reaches. */
  regeneratePeaks?: boolean; // Default: false
  samplesPerPixel?: number; // Default: 1024. Initial value: zoomIn()/zoomOut() change it; a later prop change is not followed. Text is read by HTML's float rules ('512px' is 512). Not a number above 0: 1024 with one warning
  timelineAxis?: TimelineAxisKind; // Default: core's timeAxis. What is evenly spaced: time, or bars with core's beatsAxis (samplesPerPixel is then the zoom at 120 bpm, and audio tracks without a timebase stay on their beats at a tempo change). Followed. Anything else: even time, with a development warning
  zoomLevels?: number[];
  automaticScroll?: boolean; // Default: false. Initial value: setAutomaticScroll() changes it; a later prop change is not followed. While on, a drag during playback is one seek to the press, no range
  theme?: Partial<WaveformTheme>; // merged over defaultTheme: { ...defaultTheme, ...theme }; a key given as undefined or null keeps the default
  /** The owner of the annotations (#867): make it with `useCreateAnnotationStore`
   *  (see "Annotation Store") and change the annotations with its methods. The
   *  provider publishes what it holds and keeps no copy; it writes one thing,
   *  the seconds of beat-based annotations at the arrangement's tempo (#1099).
   *  Without it there are no annotations. The same prop on both providers. */
  annotationStore?: AnnotationStore;
  /** The three annotation options; the annotations are `annotationStore`'s. */
  annotationList?: AnnotationListProp;
  /** Once per mount for each arrangement played (#1203): when an engine is
   *  attached to it and it can play (its first ready, arrangement.canPlay: no
   *  source pending, a failed source counting as settled, and no
   *  holdFirstReady() open; an empty arrangement is ready when its engine is).
   *  Again after a change of the arrangement prop to one this mount has not
   *  announced, and on a mount on an arrangement that was ready already. Not
   *  again after a rebuild, a StrictMode remount or an <Activity> reveal. Read when called (QG): a new
   *  identity builds nothing. Throws are logged and passed to onError. */
  onReady?: () => void;
  /** Called when the engine or its adapter cannot be built (e.g. a missing optional
   *  peer, a throwing or rejecting `createAdapter`, or an invalid `zoomLevels`/`samplesPerPixel`),
   *  for a build that is still current, and when `onReady` throws. NOT for a source
   *  that fails to load (read useArrangementSources) and NOT for a track the
   *  arrangement refuses (that throws at the call). Read when called. */
  onError?: (err: Error) => void;
  /** Called when the engine refuses to start a play: a `play()` or an
   *  annotation click; a seek or a `setSelection` during playback;
   *  continuous play switched on during playback; or a play resumed on a
   *  rebuilt engine. Also for a Stop, a Pause, a seek or a selection the
   *  engine throws on, playing or not, and for a `play()` after a later
   *  engine could not be built. A take that runs then has ended and is
   *  saved. The cause is the audio context that cannot start
   *  (`init()` throws) or the adapter (its `play()`, `stop()`, `seek()` or
   *  `setPlayEnd()`). Receives the engine's error after the
   *  provider has ended the play in its own state: a `play()` from the
   *  callback starts a new play, and the `isPlaying` components read turns
   *  false with the next render. The cursor is where the play was to
   *  start or go on; when the engine throws on a Pause, or on continuous play
   *  switched on, it is where playback was. The playlist still works. `play()`
   *  itself resolves. Not called for a play that a newer request replaced. Read when called. */
  onPlayRefused?: (error: Error) => void;
  /** Called when the playout adapter throws on a change of the arrangement (an edit, the mix,
   *  an undo or redo, a recorded take and its mute) or on audio that arrives after its clip was
   *  added. The change stands; the sound may be out of step with it. Once for each change the
   *  adapter threw on, in order, before the call that made it returns. The library's own controls,
   *  drags, shortcuts and hooks then return normally; an `arrangement` method the app calls also
   *  throws the error. A change made from inside a listener of the arrangement: its call does not
   *  throw, and the report comes before the outer call returns. Not for a refused change (it throws and changes nothing); never onError. Logged
   *  by the provider. A throw from it is logged. Read when called. */
  onAdapterError?: (error: Error) => void;
  /** The rate the view uses until the first adapter exists (default: that of the audio
   *  the tracks hold, else 48000; core's assumedSampleRate):
   *  pre-computed peaks are drawn at once when it matches their rate, and
   *  placeholders are drawn at it; without it no placeholder is drawn until an
   *  adapter has been built. Afterwards the provider uses the rate of the
   *  adapter's AudioContext. It asks no engine for a rate: for Tone.js pass
   *  `sampleRate` to useToneAdapter. Read on mount; a later change is not followed until a new `arrangement` object remounts it. */
  sampleRate?: number;
  /** REQUIRED. Makes the playout adapter of each engine; the provider owns and
   *  disposes it. May return a promise. The provider loads no engine of its own:
   *  for Tone.js pass `useToneAdapter()` (`@dawcore/react/tone-adapter`).
   *  A NEW FUNCTION BUILDS A NEW ENGINE (a running play waits for it and goes on
   *  at its position): keep it stable (module level, or useCallback); a function
   *  new on 3 renders in a row warns once in development. Audio is decoded with
   *  the current adapter's AudioContext: an adapter whose dispose() closes its
   *  context can fail a load still in flight at a rebuild (arrangement.retry(src)
   *  starts it again). */
  createAdapter: CreateAdapter;
  /** The words announced to a screen reader when something happened that is not
   *  where the focus is: an edit, an undo, a pause, a finished export, a failure
   *  (see "Announcements"). A key left out is said in English; a function that
   *  returns '' silences its message. Read for each message. */
  announcementText?: Partial<AnnouncementText>;
}
type CreateAdapter = () => PlayoutAdapter | Promise<PlayoutAdapter>; // exported by /web-audio
// Removed (#892): effects, trackEffects, soundFontCache. They are useToneAdapter's options. A
// leftover one is ignored at runtime (TypeScript reports it). Without createAdapter the build
// throws a TypeError, reported through onError; the provider stays loading.
// Removed (#812): tracks, onTracksChange, deferEngineRebuild. A leftover one is ignored at
// runtime (TypeScript reports it). See upgrading.md.
// Removed (#867), from both providers: onAnnotationsChange, and the `annotations` field of
// annotationList. A leftover one is ignored at runtime: the provider shows no annotations. Without `arrangement` (or with a value that is
// not an object) the provider throws an Error while it renders, in every build:
// "[waveform-playlist] WebAudioProvider needs an `arrangement` prop: an arrangement made with
// `useCreateArrangement`, which owns the tracks. The `tracks` and `onTracksChange` props were removed.
// See https://naomiaro.github.io/waveform-playlist/docs/react/upgrading"
// Before the first ready, play() does nothing and queues nothing (one console.warn per mount
// in development). Edits, the mixer, seekTo and setSelection work before ready.
// useIsPlaying().canPlay is false until then; <PlayPauseButton /> is unavailable until then (#1203).
// It is the arrangement's own canPlay (arrangement.canPlay), which <daw-editor> and a recording read too;
// arrangement.holdFirstReady() keeps it back while the app fetches more tracks.
// A source that never settles keeps the playlist from ready (the default loader fails a request with
// no data for 30 s; a loadSource of your own is limited only by sourceTimeout): show useArrangementSources(arrangement).pendingCount / isLoading while > 0.
// Window event 'webaudio-provider:ready', with onReady (once per mount for each arrangement):
//   detail: { trackCount: number /* every track of the arrangement */, duration: number /* loaded audio, s */ }
// Not provider props (#689): waveHeight, barWidth, barGap, roundedBars, progressBarWidth.
// They are props of <WaveformViewOptions> (see "View options" below).
// Removed (#851): indefinitePlayback. The timeline has no end: playback runs until it is
// stopped or paused, past the end of the audio and on an empty timeline too; a play with a
// duration still stops at its end. A leftover prop is ignored at runtime.
```

---

## Provider Props (MediaElementProvider)

Import the provider and its props type from its own entry: `import { MediaElementProvider, type MediaElementProviderProps } from '@dawcore/react/media-element'`.

```typescript
// FadeConfig is from @waveform-playlist/core
interface FadeConfig {
  duration: number; // Duration of the fade in seconds
  type?: FadeType; // 'linear' | 'logarithmic' | 'exponential' | 'sCurve'; none is DEFAULT_FADE_TYPE (an arrangement refuses another value; MediaElementProvider does not play such a fade, with a warning)
}
// Also from @waveform-playlist/core: the list and its check
const FADE_TYPES: readonly FadeType[]; // 'linear', 'logarithmic', 'sCurve', 'exponential' (frozen)
// The curve of a fade with no type: every player, the export and the drawing read it.
const DEFAULT_FADE_TYPE: FadeType; // 'logarithmic'
// The gain of a clip's fade at a fraction of its length, as a fraction of the clip's gain (0 to 1
// in, 1 to 0 out), as the players schedule it; FadeOverlay draws with it. Only 'exponential'
// depends on gain (default 1): a ramp from 0.001 whatever the gain, a line at a gain <= 0.001.
function fadeGainAt(type: FadeType, fraction: number, fadeIn: boolean, gain?: number): number;
// The lengths (seconds) a clip's fades play and are drawn at: fades that together run longer than
// the clip are shortened in proportion; a clip of Infinity has no fade-out; a duration that is not a
// finite number above 0 (or no fade) is 0; a clipDuration not >= 0 gives no fades. scheduleClipFades
// and both editors' fade drawings use it.
function clipFadeLengths(
  clipDuration: number,
  fadeIn: Fade | null | undefined,
  fadeOut: Fade | null | undefined
): ClipFadeLengths; // { readonly fadeIn: number; readonly fadeOut: number }
// An edit of a track that plays, for a player with a source per clip: whether two audio clips are heard
// as one (audio, place, gain, fades), so that nothing of the clip is started again, and the context
// time a little ahead at which to stop() the old sources of the others and start() the new ones.
interface ClipSound {
  readonly audioBuffer?: AudioBuffer;
  readonly start: number;
  readonly offset: number;
  readonly duration: number;
  readonly gain: number;
  readonly fadeIn?: Fade;
  readonly fadeOut?: Fade;
}
function isSameClipSound(a: ClipSound, b: ClipSound): boolean;
function clipHandoverTime(context: {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly baseLatency?: number;
}): number;
// Give clipHandoverTime the audio context itself: edits that follow each other closely get one time.

// Whether an old source plays to the handover (else stop it at once: it has not begun), and when
// a new clip starts in one pass of the play. All in context times.
interface StartedSource {
  readonly startsAt: number;
  readonly stopsAt: number; // Infinity: it was not told to stop
  readonly elapsed: number; // how far into its clip it begins, in seconds
}
interface ClipJoin {
  readonly clipStartsAt: number; // when the clip's own start is heard in this pass
  readonly passBegins: number; // now, for the pass that is heard
  readonly passEnds?: number; // when a loop goes back
  readonly currentTime: number;
  readonly handover: number;
  readonly leaving: readonly StartedSource[]; // the sources that an edit has told to stop
}
function playsToHandover(
  source: StartedSource,
  trackSources: readonly StartedSource[], // only those that leave the track, now or by an edit just before; [] in an edit that only removes the clip
  currentTime: number
): boolean;
function clipJoinTime(join: ClipJoin): number;
// Where a clip's fades are drawn, in both editors: whole pixels, 0 for none. On even bars `xAt` is the
// pixel of a part (0 to 1) of the fade's time, for fadeCurvePaths.
interface DrawnFade {
  readonly width: number;
  readonly xAt?: (fraction: number) => number;
}
interface FadedClip {
  readonly start: number;
  readonly duration: number;
  readonly fadeIn?: Fade | null;
  readonly fadeOut?: Fade | null;
}
function drawnClipFades(
  clip: FadedClip,
  axis: TimelineAxis
): { readonly fadeIn: DrawnFade; readonly fadeOut: DrawnFade };
// The SVG path data of one fade's drawing in a width x height box, left to right as shown (no
// mirror for a fade-out), from fadeGainAt: `area` (closed, above the curve) and `curve` (open).
// 20 to 100 segments; xAt(fraction) places a point by the fade's time (even bars with a tempo
// change). Throws a RangeError for a width or height that is not a finite number above 0.
// React's FadeOverlay and <daw-editor fades> draw it.
function fadeCurvePaths(options: {
  width: number;
  height: number;
  type?: FadeType; // none is DEFAULT_FADE_TYPE
  side: 'fadeIn' | 'fadeOut';
  gain?: number; // the clip's gain, default 1
  xAt?: (fraction: number) => number;
}): { readonly area: string; readonly curve: string };
// Unit fade curves (points at i / (length - 1); one point is the fade's first value), each the curve
// that plays: fadeGainAt at its points. 'exponential' runs from 0.001 to 1 (the played ramp).
function generateCurve(type: FadeType, length: number, fadeIn: boolean): Float32Array;
// Also linearCurve, exponentialCurve, sCurveCurve (length, fadeIn) and logarithmicCurve(length, fadeIn, base = 10).
function isFadeType(value: unknown): value is FadeType;
// What is wrong with a clip fade, or null (undefined/null is no fade): an object with a finite
// duration >= 0 and a type of FADE_TYPES or none. The arrangement (so both editors) and MediaElementTrack use it.
function fadeProblem(fade: unknown, label: string): string | null;

interface MediaElementTrackConfig {
  source: string; // Audio source URL or Blob URL
  waveformData: WaveformDataObject; // Pre-computed waveform data (required)
  name?: string; // Track name for display
  fadeIn?: FadeConfig; // Fade in (requires audioContext); duration in seconds of the media, at any playbackRate
  fadeOut?: FadeConfig; // Fade out (requires audioContext); duration in seconds of the media, at any playbackRate
}

interface MediaElementProviderProps {
  track: MediaElementTrackConfig;
  children: ReactNode;
  audioContext?: AudioContext; // Enables Web Audio routing (fades, effects)
  musicalTime?: MusicalTime; // the tempos and time signatures of the audio, by beat ({ tempos, meters }), for the beats ruler, a musical snap and the beat-based annotations (with it they are edited in beats and their seconds follow; without it, or with an invalid one, such an edit is refused); changes nothing about how the audio plays. Default (and for an empty list): 120 bpm in 4/4. Followed, compared by content (an inline object is fine). One that cannot be a song's draws the default with a development warning
  timelineAxis?: TimelineAxisKind; // Default: core's timeAxis. What is evenly spaced: time, or bars with core's beatsAxis (samplesPerPixel is then the zoom at 120 bpm). Followed. Anything else: even time, with a development warning
  samplesPerPixel?: number; // Default: 1024. Followed: a new value redraws the waveform at it (no zoom control here); no finer than the waveform data's scale. Text is read by HTML's float rules ('512px' is 512). Not a number above 0: drawn as 1024 with one warning
  playbackRate?: number; // Default: 1 (also for undefined/null). Any finite number goes to the audio element, which decides which rates play (a refused one keeps the rate that plays, with a warning). Text is read by HTML's float rules ('1.5' is 1.5). Not a finite number: plays at 1 with one console warning
  preservesPitch?: boolean; // Default: true (set false for external pitch processor)
  automaticScroll?: boolean; // Default: false. Initial value: setAutomaticScroll() changes it; a later prop change is not followed. While on, a drag during playback is one seek to the press, no range
  theme?: Partial<WaveformTheme>; // merged over defaultTheme as on WebAudioProvider
  annotationStore?: AnnotationStore; // the same prop as on WebAudioProvider
  annotationList?: AnnotationListProp; // the same prop as on WebAudioProvider
  onReady?: () => void; // the media element has loaded its metadata; once per player. Pass a stable function
  onPlayRefused?: (error: Error) => void; // a play was refused (most often no user gesture) or the player threw, after the provider ended playback (a play() from it starts anew); not onError. Read when called
  onError?: (error: Error) => void; // player could not be created, the media failed (also mid-playback, which ends playback), or onReady threw (still ready); the provider adds no URL to the message. Pass a stable function
  announcementText?: Partial<AnnouncementText>; // what a screen reader is told; the same prop as on WebAudioProvider
  /** Supply a custom MediaElementPlayout — skips dynamic import of @waveform-playlist/media-element-playout.
   *  It must implement on() and emit 'loadedmetadata' (without it isReady never turns true).
   *  The provider also listens for 'timeupdate', 'error' and 'playrejected', and for 'play' and
   *  'pause', at which isPlaying says what a media key or the page did to the element. */
  createPlayout?: () => MediaElementPlayout;
}
// Not provider props (#689): waveHeight, barWidth, barGap, roundedBars, progressBarWidth.
// They are props of <WaveformViewOptions>. The default waveHeight is 100 under both providers
// (it was 100 under this one).
```

---

## Announcements

_From `@waveform-playlist/core`; the props are `announcementText` on both providers, the property `announcementText` on `<daw-editor>` and `<daw-player>`._ What both editors say to a screen reader. The guide: [Screen Reader Announcements](/docs/react/guides/screen-readers).

```typescript
/**
 * What one undo step changed.
 *
 * - `'trackChange'`: a field of a track (its name, how it is drawn).
 * - `'clipChange'`: a clip's fields other than its times (name, gain, fades).
 * - `'tempoChange'`: the song's tempos or time signatures.
 * - `'several'`: changes of more than one kind.
 */
type ArrangementEditKind =
  | 'trackAdd'
  | 'trackRemove'
  | 'trackMove'
  | 'trackChange'
  | 'clipAdd'
  | 'clipRemove'
  | 'clipMove'
  | 'clipTrim'
  | 'clipSplit'
  | 'clipChange'
  | 'volume'
  | 'mute'
  | 'solo'
  | 'pan'
  | 'panLaw'
  | 'tempoChange'
  | 'several';

/** A clip as it is after the edit (one that was removed: as it was). */
interface ClipAnnouncement {
  /** The clip's name; its track's for a clip without one. */
  readonly clip: string;
  readonly track: string;
  /** Where it starts and ends on the timeline, in seconds. */
  readonly start: number;
  readonly end: number;
  /** How many clips the edit changed; the other fields are the first one's. */
  readonly count: number;
}

/** A clip that could not be moved or trimmed any further. */
interface ClipLimitAnnouncement {
  readonly clip: string;
  readonly track: string;
  readonly edit: 'clipMove' | 'clipTrim';
}

interface TrackAnnouncement {
  readonly track: string;
  /** How many tracks the edit added or removed; `track` is the first one. */
  readonly count: number;
}

interface TrackMoveAnnouncement {
  readonly track: string;
  /** Its new place, counted from 1. */
  readonly position: number;
  /** How many tracks there are. */
  readonly trackCount: number;
}

/** The edit an undo took back, or a redo made again. */
interface UndoAnnouncement {
  readonly edit: ArrangementEditKind;
  /** The track, or the clip's track; `''` for `'several'` and `'tempoChange'`. */
  readonly track: string;
  /** The clip; `''` for an edit of tracks or of the mix. */
  readonly clip: string;
  /** How many tracks or clips the edit changed. */
  readonly count: number;
}

interface PositionAnnouncement {
  /** Where the cursor is, in seconds. */
  readonly position: number;
}

interface RecordingAnnouncement {
  readonly track: string;
  /** The length of the saved take, in seconds; `null` when none was saved. */
  readonly duration: number | null;
}

/**
 * Every message, as a function of what happened. One that returns `''`
 * silences its message; one that throws or returns something that is not a
 * string says the English default.
 */
interface AnnouncementText {
  /** Said for a track with an empty name. */
  readonly untitledTrack: string;
  readonly clipMoved: (clip: ClipAnnouncement) => string;
  readonly clipTrimmed: (clip: ClipAnnouncement) => string;
  /** `clip` is the first half: it ends where the clip was split. */
  readonly clipSplit: (clip: ClipAnnouncement) => string;
  readonly clipAdded: (clip: ClipAnnouncement) => string;
  readonly clipRemoved: (clip: ClipAnnouncement) => string;
  /** A key, a button or a typed time asked for more than the clip can move or be trimmed, and nothing changed. */
  readonly clipAtLimit: (clip: ClipLimitAnnouncement) => string;
  readonly trackAdded: (track: TrackAnnouncement) => string;
  readonly trackRemoved: (track: TrackAnnouncement) => string;
  readonly trackMoved: (track: TrackMoveAnnouncement) => string;
  readonly undone: (step: UndoAnnouncement) => string;
  readonly redone: (step: UndoAnnouncement) => string;
  /** Once, when nothing is loading any more. */
  readonly tracksLoaded: (loaded: { readonly tracks: readonly string[] }) => string;
  readonly paused: (at: PositionAnnouncement) => string;
  /** Stopped by the user or the app. */
  readonly stopped: (at: PositionAnnouncement) => string;
  /**
   * A play came to the end it had; the cursor is back at `position`. Not a
   * plain Play of a multitrack editor, which has no end and goes on until Stop
   * or Pause: one of a selection, of an annotation without continuous play, or
   * of an app that gave it an end. Under `MediaElementProvider` and in
   * `<daw-player>` also the end of the audio.
   */
  readonly playbackEnded: (at: PositionAnnouncement) => string;
  readonly exportFinished: () => string;
  /**
   * `''` by default: it would be spoken into the open microphone. A start that
   * fails is always said, so silence means that it records.
   */
  readonly recordingStarted: (take: { readonly track: string }) => string;
  /** After the microphone has stopped. */
  readonly recordingStopped: (take: RecordingAnnouncement) => string;
  /** The clips or tracks whose audio could not be loaded. Interrupts. */
  readonly loadFailed: (failed: { readonly names: readonly string[] }) => string;
  /** Interrupts. */
  readonly exportFailed: (failed: { readonly error: Error }) => string;
  /** A take that was asked for did not start, or was lost. Interrupts. */
  readonly recordingFailed: (failed: { readonly error: Error }) => string;
  /**
   * No microphone, with no take asked for: a refused permission, or one that was
   * unplugged. Interrupts. Said by React's `useIntegratedRecording`;
   * `<daw-editor>`, which is given a stream, says it for one that ends during a take.
   */
  readonly microphoneFailed: (failed: { readonly error: Error }) => string;
}

/** The messages: every key of the table but the word for an unnamed track. */
type AnnouncementName = Exclude<keyof AnnouncementText, 'untitledTrack'>;

const DEFAULT_ANNOUNCEMENT_TEXT: AnnouncementText; // the English messages (frozen)

// For the two editors: createAnnouncer(options?: AnnouncerOptions): Announcer. It keeps the messages an editor's two
// live regions draw (`regions: ValueSource<AnnouncementRegions>`), says one of the table (`say`), one of the app's
// (`announce`), what the play state told (`playback`; `keepPlayback` holds on to a pause or stop not said yet) and how an export ended (`followExport`), and is quiet while a
// take records (`hold`).
```

Not announced: the start of playback, mute / solo / volume / pan / a new name (the focused control says them; their undo is announced), a change that is no undo step, an undo that changes nothing, an edit of several kinds, a take that starts, the end of a play because another arrangement is played.

---

## Context Hooks: either provider

Rendered by both `WebAudioProvider` and `MediaElementProvider`; each hook reads the nearest one. Outside both: `<hook> must be used within WebAudioProvider or MediaElementProvider`. Interfaces copied from `packages/react/src/contexts/providerContexts.ts`. These hooks and their value types are exported from `@dawcore/react`, with `ClipPeaks`, `TrackClipPeaks` and `FrameData`; the value types of the provider-only hooks, `TrackDragPreview` and `TrackState`, from the provider's entry. Removed hooks and where their fields went: [upgrade guide](./react/upgrading.md#one-set-of-hooks-and-controls-for-both-providers).

### useIsPlaying()

```typescript
/**
 * Whether playback is running, and whether a play would start. Its own
 * context (#768): it changes on play, pause and stop, when a play starts to
 * wait, and once more at the first ready; a component that needs a ref or a frame callback
 * (`usePlaybackRefs`) must not re-render with it.
 */
interface IsPlayingContextValue {
  /**
   * There is sound, or there was when a play that waits took its place. False
   * while a play from rest or from a pause waits (`isStarting`).
   */
  isPlaying: boolean;
  /**
   * A play was asked for and waits: for the audio context, which starts with
   * the first one, for a new engine or for the media player (#1341). `pause()`
   * and `stop()` cancel it.
   */
  isStarting: boolean;
  /**
   * A press of Play would play (#1203). Under `WebAudioProvider`, false until
   * the first ready (an engine attached and no source pending, the first
   * time), when a play does nothing, and true from then on, also while a
   * later engine is being built (a play then waits for it). Under
   * `MediaElementProvider` always true: an early play waits for the player.
   * `<PlayPauseButton />` is unavailable (`aria-disabled`) while it is false.
   */
  canPlay: boolean;
}
```

### useCurrentTime()

```typescript
/**
 * Where the cursor rests, in seconds: the position playback starts from. It
 * changes on a play (to where it starts), a seek, a pause, a stop (including a play with an end reaching it) and
 * a selection whose start moves; it does NOT advance during playback (for that
 * read `visualTimeRef` to show it, `currentTimeRef` to act on it, or register a
 * frame callback). Apart from the other values so that a component reading
 * `isPlaying` or a ref is not re-rendered by every seek, nor by every pointer
 * move of a leftward selection drag (#740).
 */
interface CurrentTimeContextValue {
  currentTime: number;
}
```

### useSelection()

```typescript
/**
 * The selected time range, in seconds. Its own context because it changes on
 * every pointer move of a selection drag (#733). `selectionStart ===
 * selectionEnd` means nothing is selected.
 */
interface SelectionContextValue {
  selectionStart: number;
  selectionEnd: number;
}
```

### useActiveAnnotation()

```typescript
/**
 * The selected annotation and the playing one: two values, each with one
 * writer. Their own context because the playing one changes at every
 * annotation boundary during playback (#740).
 */
interface ActiveAnnotationContextValue {
  /**
   * The selection: the annotation the user chose (a click, a selection key)
   * or the app set (`setActiveAnnotationId`). Playback never changes it, and
   * neither does Stop. It names an annotation the store holds: `null` once
   * that annotation leaves the store. The same meaning as `activeAnnotationId`
   * of `<daw-annotation-track>`.
   */
  activeAnnotationId: string | null;
  /**
   * The annotation the playhead is in while playing (`start <= time < end`),
   * `null` in a gap. On pause it follows the cursor, `null` once playback
   * stops. Read-only: the provider is its only writer.
   */
  playingAnnotationId: string | null;
}
```

- `activeAnnotationId` is written by a click on a box or a list row (`playAnnotation`), the keys of a focused box or list row (`<WaveformAnnotationBoxes>`, `<AnnotationList>`) and `setActiveAnnotationId`. Stop, the end of the audio (`MediaElementProvider`; the multitrack timeline has no end), a bounded play reaching its end, `seekTo` and `setSelection` leave it. Under `MediaElementProvider` new audio (another `source` or `waveformData`) sets both values to `null`. When the selected annotation leaves the store (removed, its id changed by `set` or `update`, another store), it becomes `null`; after the store's `rename(from, to)` (what the editable list's id edit calls) it is the new id. `setActiveAnnotationId(id)` is judged at the provider's next render: a call in the same batch as the change that adds the id is taken, and an id the store does not hold then is ignored, as if the call had not been made (a warning in development), as `<daw-annotation-track>` ignores one.
- `playingAnnotationId`: the annotation that holds the playhead (`start <= time < end`) while playing, or the cursor while paused; `null` when stopped. There is no setter.
- With continuous play off, a play ends at an annotation's end only when it is a play of that annotation: `playAnnotation(annotation)`, or Enter on a focused box or list row. A plain play (`play()`, `play(start)`, `play(start, duration)`) is never cut at an annotation's end, with or without a selected annotation. A play of an annotation that is paused and resumed from the cursor (`play()`, or `play(cursor)`, which the Play button and Space call when no range is highlighted) is still that play: it ends at the annotation's end, and the cursor returns to where the play of the annotation began. A play from another position or with a duration is plain. A Stop, a `seekTo` or a `setSelection`, during it or while it is paused, ends the play of the annotation, and continuous play switched on while it is running takes its end away for the rest of the play (not for an annotation that starts inside the highlighted selection and ends where it ends, which is played as the selection).
- The box and the list row's `gridcell` of the playing annotation carry `aria-current="true"`. The selected look is the active colours; a playing box or row that is not selected has a lighter look (theme keys `annotationBoxPlayingBackground`, `annotationTextItemPlayingBackground`, both optional); one that is both shows the selected look.
- Coming from one value for both: [upgrade guide](./react/upgrading.md#the-annotation-selection-and-the-playing-annotation-are-two-values).

### useAnnotations()

```typescript
/**
 * The annotations. Changes on an annotation edit; an edge drag changes it
 * once, on release (its moves go through the preview source).
 */
interface AnnotationsContextValue {
  /** The annotation store's list: never write to it (frozen in development).
   *  `[]` when the provider has no `annotationStore`. */
  annotations: readonly AnnotationData[];
}
```

### useAnnotationOptions()

```typescript
/**
 * The three annotation options, under both providers (#686): whether
 * annotations can be edited, whether an edge takes the edge it touches along,
 * and whether playback runs on past the end of an annotation. They follow the
 * provider's `annotationList` prop (when a field's value changes, the option
 * takes it) and are set with `setAnnotationsEditable`, `setLinkEndpoints` and
 * `setContinuousPlay` of `usePlaybackControls()`.
 */
interface AnnotationOptionsContextValue {
  editable: boolean;
  linkEndpoints: boolean;
  continuousPlay: boolean;
  /** The `annotationList.shortcuts` remap of the lane's and the list's keys; `null` for the defaults. */
  shortcuts: AnnotationShortcutMap | null;
}

/**
 * The `annotationList` prop of both providers: the three annotation options,
 * and the keys of the annotation actions (`shortcuts`, read from the prop on
 * every render, compared by its content; it has no setter).
 * The annotations themselves are the `annotationStore` prop's (#867). The
 * provider holds the three options as state (`useAnnotationOptions()`, and
 * the three setters of `usePlaybackControls()`), and that state follows the
 * prop: when the value of a field changes, the option takes it. Between two
 * changes of the prop a setter (or one of the checkboxes) changes the option;
 * the prop is not told.
 */
interface AnnotationListProp {
  /** Whether annotations can be edited (text, ids, edges). Default: false. */
  editable?: boolean;
  /** Whether a dragged edge takes the edge it touches along. Default: false. */
  linkEndpoints?: boolean;
  /** Whether playback runs on past the end of an annotation. Default: false. */
  isContinuousPlay?: boolean;
  /**
   * Other keys for the annotation actions of the lane and the list, one
   * binding per action (`{ moveStartEarlier: { key: ',' } }`). A remapped
   * action has that binding in place of its default keys; the others keep
   * theirs. Read by both widgets (`useAnnotationOptions().shortcuts`).
   */
  shortcuts?: AnnotationShortcutMap | null;
}
```

### usePlaybackControls()

```typescript
/**
 * The actions both providers have (#688). The value changes only when the
 * provider's `annotationStore` prop does, so reading it does not re-render on
 * playback, edits or option changes.
 */
interface PlaybackControlsContextValue {
  /**
   * Starts playback at `startTime` (default: the cursor). With `playDuration`
   * it stops by itself after that many seconds of audio, and the cursor
   * returns to where the play began (the selection's start for the
   * selection), under both providers. Without it, playback
   * under WebAudioProvider runs until it is stopped or paused, past the end of
   * the audio too (the timeline has no end); under MediaElementProvider it
   * stops at the end of the audio. A start that is not a finite number, or a
   * `playDuration` that leaves the end NaN, plays nothing.
   * While a take runs (`useIntegratedRecording`) this is how an overdub's
   * playback starts: from the cursor or not at all, and a second one does
   * nothing.
   * The promise resolves when no play waits any more: it has started, was
   * cancelled or was refused, or the provider is unmounted or hidden. A play
   * that takes its place is waited for too. It never rejects: see
   * `onPlayRefused`.
   */
  play: (startTime?: number, playDuration?: number) => Promise<void>;
  /**
   * Pauses playback. A take cannot be paused: while one runs this ends and
   * saves it and stops playback, as `stop()` does.
   */
  pause: () => void;
  /**
   * Ends playback and returns the cursor to where playback started; after a
   * cursor move while paused (`seekTo`, a click), it leaves the cursor where
   * it was moved. A running take ends and is saved, one that is still starting
   * is cancelled, and the cursor returns to where the take began.
   */
  stop: () => void;
  /** Moves the cursor. Under WebAudioProvider the timeline has no end: any finite time
   *  from 0 on is kept, past the end of the audio included, and a time that is not a
   *  finite number (NaN, an infinity) changes nothing. Under MediaElementProvider it is
   *  held between 0 and the length of the audio (`Infinity` is its end), and NaN and
   *  `-Infinity` change nothing. During playback, playback goes on from there. While a take runs it does
   *  nothing. */
  seekTo: (time: number) => void;
  /** Sets the selected range and moves the cursor to its start. The two times may come in
   *  either order (the smaller is the start), and each is held at 0 or later; under
   *  MediaElementProvider also at the length of the audio. A call is ignored with a
   *  warning unless both times are finite numbers. During playback it is
   *  what plays from then on: a range is played start to end (open-ended under WebAudioProvider with
   *  looping on), a collapsed one carries on from there. While a take runs it does
   *  nothing. */
  setSelection: (start: number, end: number) => void;

  setTimeFormat: (format: TimeFormat) => void;

  setAutomaticScroll: (enabled: boolean) => void;
  /**
   * The scrolling element of every view under the provider, in the order they
   * registered (a view hidden in an `<Activity>` and shown again, or removed
   * and mounted again, goes last). One view: `getScrollContainers()[0]`. A
   * frozen array, the same one until a view joins or leaves. Stable identity.
   */
  getScrollContainers: () => readonly HTMLElement[];
  /**
   * Adds a view's scrolling element and returns the function that removes it;
   * `null` returns `undefined`. A React 19 ref callback: a view built from
   * parts passes it, or a callback that returns its result, as the scroll
   * element's ref (`WaveformFrame` of `@dawcore/react/ui` takes one as
   * `scrollContainerRef`). Every registered view follows playback and keeps
   * its zoom anchor on its own. A removal takes the element out of the list at
   * once and is settled a microtask later: an element registered again before
   * then (an inline callback's next render, StrictMode) keeps its place. Each
   * registration's removal acts once, and only while it is the element's
   * latest registration. The library's views register themselves. Stable
   * identity.
   */
  registerScrollContainer: (element: HTMLElement | null) => (() => void) | undefined;
  /**
   * The number the provider gave an element when it first registered (1, 2,
   * …; never reused, kept for the element's life), or `undefined` for `null`
   * and an element never registered here. A spectrogram canvas carries its
   * view's number (`SpectrogramChannel`'s `getViewNumber`). Stable identity.
   */
  getViewNumber: (element: HTMLElement | null) => number | undefined;
  // Removed (#803): setScrollContainer, scrollContainerRef.

  setContinuousPlay: (enabled: boolean) => void;
  setAnnotationsEditable: (enabled: boolean) => void;
  setLinkEndpoints: (enabled: boolean) => void;
  /**
   * Where an annotation edge drag shows its moves while it is in progress.
   * Pass it to `useAnnotationDragHandlers({ preview })`; read it in a custom
   * annotation renderer with `useAnnotationsWithPreview`. Stable identity.
   */
  annotationPreview: AnnotationPreviewHandle;
  /**
   * The provider's `annotationStore` prop, or `undefined` without one: the
   * owner of the annotations. Change them with its `set`, `update` and `rename`. Its
   * identity changes only when the prop does.
   */
  annotationStore: AnnotationStore | undefined;
  /** Select an annotation, or null. Judged when the provider renders: an id the store does not hold
   *  then is ignored, as if the call had not been made (a warning in development). */
  setActiveAnnotationId: (id: string | null) => void;
  /**
   * What a click on an annotation does (its box, or its row in the list): the
   * annotation becomes the selected one and is played from its start. Call it
   * from a box or a row of your own. With continuous play off, playback ends
   * where the annotation ends, also when the play is paused and resumed with
   * `play()`: this is the only play an annotation's end cuts. The end is the
   * one the annotation has then: moved during the play, playback ends at the
   * new end (an edge drag counts at its release), at once when that is at the
   * playhead or behind it. An annotation removed during its play leaves the
   * play its last end. Continuous play switched on lets the play run on. A
   * Stop, a seek or a cursor move ends the play of the annotation, and what
   * plays after it is not cut. The same under both providers. A start that
   * fails is logged as a warning.
   */
  playAnnotation: (annotation: AnnotationData) => void;
}
// Removed (#867): setAnnotations. Write through `annotationStore` (set / update).
// The value changes only when the provider is given another `annotationStore` (#867).
```

### usePlaybackRefs()

```typescript
interface FrameData {
  /** Raw engine time (for state/logic — NOT for visual positioning). */
  readonly time: number;
  /** Visually-aligned time for DOM positioning: engine.getAudibleTime() while
   *  playing (matches speaker output), raw time when resting. */
  readonly visualTime: number;
  /** Where that time is drawn: `axis.pixelAtSeconds(visualTime)`. */
  readonly axis: TimelineAxis;
}

/**
 * Refs and functions that keep their identity for the life of the provider
 * (#768). Reading this never causes a re-render: read a ref's `.current` in an
 * event handler, an effect or a frame callback, not during render.
 */
interface PlaybackRefsContextValue {
  /**
   * The playback position, in seconds: the one to give to `play()` and `seekTo()`.
   * Advances during playback. The Tone.js adapter schedules ahead, so there it is about
   * 0.1 s plus the output latency in front of the sound: show `visualTimeRef`.
   */
  currentTimeRef: React.RefObject<number>;
  /**
   * The position to show: a playhead, a time readout. Under the WebAudio provider it is the audible
   * position (the raw time less output latency and lookahead while playing);
   * under the MediaElement provider it is `currentTimeRef` itself, because a
   * media element reports the audible position.
   */
  visualTimeRef: React.RefObject<number>;
  /** Register a per-frame callback driven by the provider's one animation loop. */
  registerFrameCallback: (id: string, cb: (data: FrameData) => void) => void;
  /** Unregister a per-frame callback. */
  unregisterFrameCallback: (id: string) => void;
}
```

### useAudioSettings()

```typescript
/**
 * What the provider was configured with that a view also reads (#768, #689).
 * Changes on a prop change (and once when the real sample rate is known; until
 * then the assumed one follows the audio in the tracks),
 * never during an interaction.
 *
 * The options that only affect how a view draws (row height, bar style,
 * playhead width) are not here: they are
 * `<WaveformViewOptions>`, and what is drawn reads them from
 * `useWaveformViewInfo()` of `@dawcore/react/ui` inside a root.
 */
interface AudioSettingsContextValue {
  sampleRate: number;
  /**
   * Whether tracks are drawn and analysed as one channel. On the provider
   * because the provider computes the peaks with it. Always false under the
   * MediaElement provider.
   */
  mono: boolean;
}
// Removed (#689): waveHeight, barWidth, barGap, roundedBars, progressBarWidth.
// Removed (#851): indefinitePlayback (the timeline has no end). A leftover read is undefined.
```

### useDisplaySettings()

```typescript
/**
 * The two settings a user toggles (#768). Apart from the audio settings value because
 * every clip overlay and the visualization shell read that one: a toggle here
 * renders only the components that show the setting.
 */
interface DisplaySettingsContextValue {
  timeFormat: TimeFormat;
  isAutomaticScroll: boolean;
}
```

### useZoom()

```typescript
/**
 * The zoom level (#768). Changes on a zoom. Under the MediaElement provider
 * the level is its `samplesPerPixel` prop (followed, no finer than the
 * waveform data); `canZoomIn` and `canZoomOut` are always false.
 */
interface ZoomContextValue {
  samplesPerPixel: number; // with even bars, the zoom at 120 bpm
  canZoomIn: boolean;
  canZoomOut: boolean;
}
```

### useTimelineAxis()

```typescript
/**
 * Where times and beats are drawn, under either provider: even time, or even bars
 * with the provider's `timelineAxis={beatsAxis}`. Re-renders on a zoom, on a tempo
 * change and when the sample rate changes. Pass it whole as the `axis` of a part, a modifier or a hook.
 */
function useTimelineAxis(): TimelineAxis; // core's, under "The timeline axis"
```

### useAnnounce()

```typescript
/**
 * A function that says a message to a screen reader through the provider's
 * live regions. It keeps its identity; the hook never re-renders its component.
 */
function useAnnounce(): (message: string, options?: AnnounceOptions) => void;

interface AnnounceOptions {
  /** Interrupts what is being read. For failures only. */
  readonly assertive?: boolean;
}
```

---

## Context Hooks: WebAudioProvider only

Imported from `@dawcore/react/web-audio`. Each throws under `MediaElementProvider`, also when that provider is nested inside a `WebAudioProvider`: `<hook> needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it`.

### useArrangement()

```typescript
/**
 * The arrangement of the nearest WebAudioProvider: the owner of the
 * tracks, the mix, the undo history and the loading (#812). Change the tracks
 * through it; the provider and the engine follow. The value never changes,
 * so calling this never re-renders.
 */
function useArrangement(): Arrangement;
```

### useEditorControls()

```typescript
/**
 * The actions only the multitrack editor has (#688). The value changes only
 * when the values of the provider's `zoomLevels` prop do (`zoomIn` and
 * `zoomOut` step through them; leaving the prop out and passing the default
 * list count as different values).
 */
interface EditorControlsContextValue {
  // Track mixer, by track id (#687; by index until then). An id no track has
  // is ignored. They change the arrangement's mix, also while no engine is
  // attached (#812). Each call is an undo step of the arrangement (#843);
  // `options` (the engine's `MixerChangeOptions`) makes calls with one
  // `gesture` id one step, or a value with `undoable: false` no step. Inside
  // a track's control panel, `useTrack()` has the same actions already bound
  // to that track.
  setTrackMute: (trackId: TrackId, muted: boolean, options?: MixerChangeOptions) => void;
  setTrackSolo: (trackId: TrackId, soloed: boolean, options?: MixerChangeOptions) => void;
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setTrackVolume: (trackId: TrackId, volume: number, options?: MixerChangeOptions) => void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setTrackPan: (trackId: TrackId, pan: number, options?: MixerChangeOptions) => void;
  /** 'mono' or 'stereo'; any other value, 'auto' included, throws a TypeError. */
  setTrackPanLaw: (trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions) => void;

  /** Move a track to a new index in the vertical track order. Purely
   *  organizational — playback is not interrupted. An undo step of the
   *  arrangement (#812). `toIndex` is an integer: one outside the order is
   *  the first or the last place, anything else throws a `TypeError`. */
  reorderTrack: (trackId: TrackId, toIndex: number) => void;

  /** INTERNAL wiring: the reorder handle publishes the live track-reorder drag
   *  preview and clears it with the drop. Custom drag
   *  integrations may call it, but most consumers only ever READ trackDragPreview
   *  from useTrackReorderPreview(). */
  setTrackDragPreview: React.Dispatch<React.SetStateAction<TrackDragPreview | null>>;

  setSelectedTrackId: (trackId: TrackId | null) => void;
  /** Selects a clip, and its track with it; null selects none and leaves the track. A clip still
   *  loading can be selected; an id that no track holds is ignored, with a development warning. */
  setSelectedClipId: (clipId: ClipId | null) => void;

  // Zoom
  zoomIn: () => void;
  zoomOut: () => void;

  // Master volume
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setMasterVolume: (volume: number) => void;

  // Loop controls
  setLoopEnabled: (enabled: boolean) => void;
  setLoopRegion: (start: number, end: number) => void;
  setLoopRegionFromSelection: () => void;
  clearLoopRegion: () => void;

  // Undo/redo: the arrangement's history, engine or not (#812). Both do nothing
  // while a clip move, a clip trim or a track-reorder drag is in progress (#848).
  undo: () => void;
  redo: () => void;
}
```

### useEngineRefs()

```typescript
/**
 * Refs and functions of the multitrack engine (#688). Like
 * `usePlaybackRefs()`, the value never changes.
 */
interface EngineRefsContextValue {
  // Refs for direct time calculation in animated components (avoids timing drift)
  playbackStartTimeRef: React.RefObject<number>; // context.currentTime when playback started
  audioStartPositionRef: React.RefObject<number>; // Audio position when playback started
  /** Returns raw playback time from engine (auto-wraps at loop boundaries). */
  getPlaybackTime: () => number;
  /** Current time of the adapter's AudioContext, in seconds. */
  getAudioContextTime: () => number;
  /**
   * Returns the current adapter scheduler lookahead (Tone ~0.1s, native 0).
   * Use this for any audible-latency calculation that must match the playhead.
   */
  getLookAhead: () => number;
  /**
   * Returns the engine's output latency in seconds: the value you gave the
   * adapter, else what the browser reports (0 until shortly after the context
   * has started). Read it here: `adapter.audioContext.outputLatency` is
   * `undefined` with Tone.js. While playing, `visualTimeRef` has it taken off.
   */
  getOutputLatency: () => number;
  /**
   * The engine. `current` is null until the first build and during a rebuild.
   * The provider owns the selection, the loop, the zoom, the selected track
   * and the master volume and gives them to the engine: change them with the
   * setters of `usePlaybackControls()` and `useEditorControls()`. A call on
   * the engine for one of them is not followed by the view. Its own `play()`,
   * `pause()` and `stop()` are: the provider then plays, is paused or stopped.
   */
  playoutRef: React.RefObject<EditorEngine | null>;
}
```

### useTimeline()

```typescript
/**
 * What is on the timeline (#768). Changes on every clip operation (a trim
 * once, on release: its moves are a preview only the dragged clip follows,
 * #812) and on a zoom (the peaks are computed per zoom level), so call
 * `useTimeline()` only in a component
 * that draws tracks or needs the timeline length during render.
 */
interface TimelineContextValue {
  /**
   * The arrangement's tracks without the clips that are still loading
   * (#812): derived from the arrangement, never written back. Change them
   * through `useArrangement()`.
   */
  tracks: readonly ClipTrack[];
  /**
   * One row per track, in the order of `tracks`. A row also holds the
   * placeholder record (`isPlaceholder: true`) of each clip still loading,
   * which `tracks` does not have: find a record by `clipId`, never by position.
   */
  peaksDataArray: TrackClipPeaks[];
  /** The end, in seconds, of the loaded audio. */
  duration: number;
  /**
   * False until an engine is attached and the first sources have settled;
   * then false while a later engine is being built.
   */
  isReady: boolean;
}
```

### useMixer()

```typescript
/** Mixer state (#768). Changes on every mute, solo, volume or pan change. */
interface MixerContextValue {
  /** One entry per track of the arrangement, in the order of `tracks`:
   *  trackStates[i] belongs to tracks[i], and the length equals tracks.length.
   *  Every track has an entry from the moment it enters the arrangement, also
   *  while its audio loads (no `undefined` entries, #812). The values are the
   *  arrangement's mix (`arrangement.getMixer()`), by track id: a track keeps
   *  its state while its id is in the arrangement; an undo, a redo or an
   *  abort brings back the mix of the state it returns to (#843);
   *  an id with no mix yet starts from the track's own fields, which after
   *  that are only the values it entered with. The array keeps its identity
   *  while no entry changed. */
  trackStates: TrackState[];
  masterVolume: number;
}
```

### useTrackReorderPreview()

```typescript
/** The live track-reorder drag (#768). Changes with each new drop place. */
interface TrackReorderPreviewContextValue {
  /** Non-null while a track-reorder drag is live: the dragged track and the
   *  index it would drop at. Both playlist columns derive their display
   *  layout from it. A control panel does not need it. */
  trackDragPreview: TrackDragPreview | null;
}
```

### useLoop()

```typescript
/** Loop region in seconds (separate from selection). It stays on its beats:
 *  a tempo change on the engine moves loopStart and loopEnd, as it moves clips placed by beats. */
interface LoopContextValue {
  isLoopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
}
```

### useSelectedTrackId()

```typescript
/** The track selected for editing operations (#768). */
interface SelectedTrackIdContextValue {
  selectedTrackId: TrackId | null;
}
```

### useSelectedClipId()

```typescript
/** The selected clip, a clip of the selected track (#1113). */
interface SelectedClipIdContextValue {
  selectedClipId: ClipId | null;
}
```

### useUndoRedo()

```typescript
/** Whether undo() and redo() do something now (#768). Changes after an edit, and when playback or a take
 *  begins or ends while the next step brings back another tempo. */
interface UndoRedoContextValue {
  canUndo: boolean;
  canRedo: boolean;
}
```

---

## Context Hooks: MediaElementProvider only

Imported from `@dawcore/react/media-element`. Each throws under `WebAudioProvider`, also when that provider is nested inside a `MediaElementProvider`.

### usePlaybackRate()

```typescript
/** The playback speed and its setter (#688). Changes when the speed does. */
interface PlaybackRateContextValue {
  /** The speed that plays: the one `setPlaybackRate` set last, or the
   *  provider's `playbackRate` prop (one that is not a finite number plays at
   *  1), as the audio element took it. */
  playbackRate: number;
  /** Any finite number (text by HTML's float rules) goes to the audio element,
   *  which decides which rates it plays (`HTMLMediaElement.playbackRate`): a
   *  rate it refuses keeps the speed that plays, with a warning. What is not a
   *  number (NaN, the infinities, `undefined`) keeps the speed, with a
   *  warning. Stable identity. */
  setPlaybackRate: (rate: number) => void;
}
```

### useMediaElementTrack()

```typescript
/**
 * The one track of a MediaElement player (#688). Changes when the track or the
 * zoom level does, and when the player becomes ready.
 */
interface MediaElementTrackContextValue {
  /** The length of the track's audio, from its waveform data. Never 0 for a real track. */
  duration: number;
  /**
   * True once the media element has loaded its metadata, false again while a
   * replaced player loads. Use this, not `duration`, as "the player can be used".
   */
  isReady: boolean;
  /** One track with one clip (`[]` when the peak data could not be read). The clip carries the track's fadeIn / fadeOut. */
  peaksDataArray: TrackClipPeaks[];
  /** The player. `current` is null until it has been created. */
  playoutRef: React.RefObject<MediaElementPlayout | null>;
}
```

---

## Data Types

```typescript
// From @waveform-playlist/core
// Every field of a track, a clip and a loading clip is readonly, and so are their arrays (clips,
// midiNotes) and what they point to (Fade, MidiNoteData, SpectrogramConfig, a custom ColorMapValue):
// the arrangement shares them with its undo history. A change is a new object through the arrangement
// or the engine: arrangement.updateTrack(id, (t) => ({ ...t, name })), addClip, moveClip, trimClip, splitClip.
// Ids (#1313). Any string is a TrackId and a ClipId: your own ids need no cast. A ClipId where a
// TrackId belongs (or the other way) does not compile; an id held in a plain `string` is not checked,
// and neither is `trackId === clipId`.
type TrackId = string & { readonly __idOf?: 'track' };   // __idOf exists in the types only
type ClipId = string & { readonly __idOf?: 'clip' };
// createTrackId(): TrackId            'track_<UUIDv7>'
// createClipId(): ClipId              'clip_<UUIDv7>'
// createAnnotationId(): string        'annotation_<UUIDv7>'
// The generated ids of every package. They need crypto.getRandomValues() only, so they also work on a
// page served over plain HTTP, where crypto.randomUUID() does not exist.

type TrackKind = 'audio' | 'midi';
type Timebase = 'seconds' | 'beats'; // isTimebase(value); timebaseOf(track, audioDefault): what places the clips of a track

interface ClipTrack {
  readonly id: TrackId;
  readonly kind: TrackKind;        // Required. A track holds audio clips or MIDI clips (clips with midiNotes), never both
  readonly name: string;
  readonly clips: readonly TrackClip[];
  readonly muted: boolean;
  readonly soloed: boolean;
  readonly volume: number;         // 0.0 to 1.0+
  readonly pan: number;            // -1.0 to 1.0
  readonly panLaw?: PanLaw;        // The law the track ENTERS with (default 'auto'); the arrangement's mixer holds the live value
  readonly timebase?: Timebase;    // What places its clips at a tempo change: 'seconds' (they stay) or 'beats' (they stay on their beats).
                                   // Default: 'beats' for a MIDI track (which refuses 'seconds'), the engine's audioTimebase for an audio track
  readonly color?: string;
  readonly height?: number;
  readonly renderMode?: RenderMode;  // Audio tracks only. A MIDI track is always drawn as a piano roll
  readonly spectrogramConfig?: SpectrogramConfig;
  readonly spectrogramColorMap?: ColorMapValue;
}

// A clip's times are SECONDS. It holds no sample count and no sample rate, so it means the same on a
// 44.1 kHz and on a 48 kHz machine.
type TrackClip = AudioClip | MidiClip;   // Told apart by the notes: clip.midiNotes != null (isMidiClip) is a MIDI clip.
                                         // The fields of the other kind are typed `undefined` on each
type ClipOfKind<T extends TrackClip> = T extends MidiClip ? MidiClip : AudioClip;   // A new clip of the kind of T; TrackClip for either

interface AudioClip {                // Make one with createClipFromSeconds / createClipFromBeats
  readonly id: ClipId;
  readonly audioBuffer?: AudioBuffer;
  readonly start: number;            // Where it starts on the timeline (on a track placed by beats, worked out from startBeat)
  readonly startBeat?: number;       // The same in quarter notes from 0. Decides the place on a track placed by beats; else worked out from start
  readonly duration: number;         // How much of its audio plays
  readonly offset: number;           // Where in its audio playing starts
  readonly sourceDuration: number;   // Length of the whole source (the bound of a right trim): the buffer's duration when there is one
  readonly gain: number;
  readonly fadeIn?: Fade; readonly fadeOut?: Fade;
  readonly name?: string; readonly color?: string;
  readonly waveformData?: WaveformDataObject;   // Pre-computed peaks
  readonly src?: ClipSource;                    // The source the clip was loaded from
}

// A note is in quarter notes ("beats"), so how long it sounds follows from the song's tempos.
interface MidiNoteData {
  readonly midi: number;             // 0-127
  readonly name: string;             // 'C4'
  readonly startBeat: number;        // Quarter notes from where the clip's notes begin, 0 or more. 1 is one quarter note in every time signature
  readonly durationBeats: number;    // Quarter notes, above 0
  readonly velocity: number;         // 0-1
  readonly channel?: number;         // 0-indexed; 9 = GM percussion
}

// A MIDI clip's source is its notes. It has no gain and no fades: its loudness is the track's volume
// and each note's velocity. Its beats count, and its seconds are worked out from them at the song's tempos,
// again after a tempo change and after a move to another tempo.
interface MidiClip {                 // What an arrangement holds. Make one with createMidiClip
  readonly id: ClipId;
  readonly midiNotes: readonly MidiNoteData[];   // In beats from where the notes begin, not from the clip's window; may be empty
  readonly midiChannel?: number;     // 0-indexed; 9 = GM percussion
  readonly midiProgram?: number;     // 0-127
  readonly startBeat?: number; readonly durationBeats?: number; readonly offsetBeats?: number;   // Quarter notes. An arrangement gives every clip it takes all three
  readonly start: number; readonly duration: number; readonly offset: number;   // Seconds, worked out from the beats
  readonly sourceDuration: number;   // Seconds: to the end of the last note or of the clip's window, whichever is later
  readonly name?: string; readonly color?: string;
}

createClipFromSeconds(options: {
  start: number; duration?: number /* default: the rest of the source after offset, on the grid */; offset?: number /* default 0 */;
  audioBuffer?: AudioBuffer; waveformData?: WaveformDataObject; src?: ClipSource;
  sourceDuration?: number;  // Required (else it throws) when there is neither an audioBuffer nor waveformData; ignored beside an audioBuffer
  startBeat?: number; gain?: number; name?: string; color?: string; fadeIn?: Fade; fadeOut?: Fade; /* … */
}): AudioClip;
createClipFromBeats(options: /* CreateClipOptionsBeats: the same without start and startBeat, plus */ {
  startBeat: number;  // Quarter notes from 0
} & (
  | { musicalTime: Pick<MusicalTime, 'tempos'>; bpm?: undefined }  // An arrangement's: arrangement.musicalTime
  | { bpm: number; musicalTime?: undefined }  // A song of one tempo
)): AudioClip;  // start is worked out from startBeat; duration and offset are in seconds
// createClipFromBeats throws a TypeError without musicalTime and bpm, and a RangeError for a startBeat that is no
// place in a song or for tempos that are no list of a song's.
// Both throw a RangeError, beginning with their own name, for a start, an offset, an end or an end in
// the source at or past CLIP_TIME_LIMIT_SECONDS; with no duration, for an offset at or past the end
// of the source (no length left); and for a given duration whose end in the source (offset + duration)
// runs past the end of the source by more than a sample at 44100 Hz (#1093). Both throw a TypeError for
// midiNotes: use createMidiClip.

// A MIDI clip on its way into an arrangement: its times may be missing, since only the song knows its tempo.
type NewMidiClip = Omit<MidiClip, 'start' | 'duration' | 'offset' | 'sourceDuration'> &
  Partial<Pick<MidiClip, 'start' | 'duration' | 'offset'>>;
type NewTrack = Omit<ClipTrack, 'clips'> & { readonly clips: readonly (TrackClip | LoadingClip | NewMidiClip)[] };

createMidiClip(options: {
  midiNotes: readonly MidiNoteData[];   // Required; [] for a clip with no notes yet
  start?: number; startBeat?: number;         // Default 0. Each time in seconds or in beats; the beats count when both are given
  duration?: number; durationBeats?: number;  // Default: to the end of the last note, at least one quarter note
  offset?: number; offsetBeats?: number;      // Default 0: where in the notes the clip starts playing
  midiChannel?: number; midiProgram?: number; name?: string; color?: string;
}): NewMidiClip;
// The arrangement fills in what is missing when the clip enters (arrangement.addTrack / addClip / setTracks / updateTrack,
// createArrangement): read the clip back from getTracks() for its seconds.
// A TypeError with no midiNotes, or for an audioBuffer or a sourceDuration; a RangeError at the time limit and for
// beats that are no place in a song (a number of 0 or more, less than 2^32; more than 0 for durationBeats).
validMidiNotes(notes): MidiNoteData[];   // Without the notes that cannot be played (startBeat below 0, no length, midi not
                                         // a whole number 0-127, velocity outside 0-1): a console.warn for each.
                                         // Notes in seconds (time, no startBeat) are left out with one warning for all
isMidiClip(clip): clip is MidiClip;      // For a clip of a NewTrack: MidiClip | NewMidiClip

// Clip times are compared on one grid: whole units, 282,240,000 per second (every common sample rate
// divides it). Doubles in seconds cannot be compared exactly; units can. An edit computes in units and
// stores clipTimeSeconds(units), so clips that touch keep touching at every sample rate.
CLIP_TIME_UNITS_PER_SECOND: 282_240_000;
MIN_CLIP_DURATION_SECONDS: 0.1;         // The shortest a clip may become through a trim or a split
CLIP_TIME_LIMIT_SECONDS: 4_194_304;     // 2^22 (about 48 days): clip times are below it (a clip's end reads back as its exact grid unit)
CLIP_TIME_LIMIT_UNITS: number;          // CLIP_TIME_LIMIT_SECONDS * CLIP_TIME_UNITS_PER_SECOND
clipTimeOverLimit(clip): 'start' | 'offset' | 'end' | 'sourceEnd' | null;  // The first at or past the limit (end: start + duration; sourceEnd: offset + duration, as clipSourceEndUnits counts it; type ClipTimeOverLimit)
clipTimeLimitMessage(which, clip): string;  // The text of the RangeError for it
clipSourceDuration(clip): number | undefined;  // The source's length from its one owner: audioBuffer.duration, else sourceDuration, else waveformData.duration (null is not given); what the factories store; the arrangement stores it, else the clip's end in the source
clipRunsPastSource(clip, sourceDuration): boolean;  // clipSourceEndUnits(clip) past the end of the source by more than a sample at 44100 Hz
clipPastSourceMessage(clip, sourceDuration): string;  // The text of the RangeError for it
clipTimeUnits(seconds): number;         // Math.round(seconds * CLIP_TIME_UNITS_PER_SECOND)
clipTimeSeconds(units): number;
clipEndUnits(clip): number;             // The unit of start + duration
clipDurationUnits(clip): number;        // clipEndUnits(clip) - clipTimeUnits(clip.start)
clipSourceEndUnits(clip): number;       // The end in the source: clipTimeUnits(clip.offset) + clipDurationUnits(clip), as every edit counts it (not the unit of offset + duration)
// A clip's duration fitted to a source sourceSeconds long (the rule of audioTrack() and of an arriving loading clip):
// no duration: the rest after the offset; one past the end (counted as clipSourceEndUnits does): the rest, with
// overrunUnits, how far it ran past; otherwise as given. Null when the offset is at or past the end. A clip built
// with "the rest" ends in its source at the source's end to within one grid unit (at large starts, a unit past it or short of it).
interface ClipSourceFit { duration: number; overrunUnits: number }
fitClipToSource(clip: { start: number; offset: number; duration?: number }, sourceSeconds: number): ClipSourceFit | null;
// Sample counts are derived where one is needed, at the rate of the thing being indexed:
clipTimelineSamples(clip, rate): { startSample: number; durationSamples: number };  // On a timeline at a view's or an engine's rate
clipSourceSamples(clip, rate): { offsetSamples: number; durationSamples: number };  // In the clip's source, at the buffer's or the peaks' rate; clip is { start, offset, duration }, the end is clipSourceEndUnits
// Each end is rounded from its own time and the length is their difference: clips that touch in seconds touch in samples.

createTrack(options: { name: string; kind?: TrackKind /* default 'audio' */; timebase?: Timebase; clips?: readonly TrackClip[]; /* … */ }): ClipTrack;   // With NewMidiClips in clips (CreateNewTrackOptions): a NewTrack
clipKind(clip): TrackKind;              // 'midi' for a clip with midiNotes, or a loading clip with kind: 'midi'
trackKind(track): TrackKind;            // track.kind, or 'audio' when it is missing (plain JS)
assertTrackKind(track): void;           // Throws when a clip is not of the track's kind
assertTimebase(track): void;            // Throws a TypeError for a timebase that is none, and for 'seconds' on a MIDI track
splitTrackByKind(track, midiTrackId?): ClipTrack[];  // One track with its kind set, or two for a track holding both
                                                     // (audio keeps the id; MIDI gets id + '-midi' or midiTrackId)
```

```typescript
// From @waveform-playlist/core: loading a source by key (framework-free)
type SourceState<V> =
  | { status: 'pending' }
  | { status: 'loaded'; value: V }
  | { status: 'failed'; error: Error };

interface SourceLoader<K, V> {
  setWanted(keys: Iterable<K>): void;   // Declare the whole set of keys wanted now
  suspend(): void;                       // Abort every load in flight; wanted keys and loaded values are kept
  provide(key: K, value: V): void;       // Record a value the caller already holds as loaded
  retry(key: K): void;                   // Start a failed key again; a no-op for any other state
  subscribe(listener: (states: ReadonlyMap<K, SourceState<V>>) => void): () => void;
  getSnapshot(): ReadonlyMap<K, SourceState<V>>;   // A new Map object on every change
}

createSourceLoader<K, V>(options: {
  load: (key: K, signal: AbortSignal) => Promise<V>;
}): SourceLoader<K, V>;

// Clips that name their audio. An arrangement (createArrangement() of @waveform-playlist/engine, or
// useCreateArrangement) holds and loads them; EditorEngine's own setTracks/addTrack/updateTrack take ClipTrack[].
type ClipSource = string | Blob;        // A string is a URL; a Blob or File is keyed by identity

type LoadingClip = LoadingAudioClip | LoadingMidiClip; // Tell them apart with isLoadingMidiClip

interface LoadingAudioClip {                 // Times in seconds
  readonly id: ClipId;
  readonly src: ClipSource;
  readonly start?: number;                       // Default 0
  readonly duration?: number;                    // Default: the rest of the source after offset
  readonly offset?: number;                      // Default 0
  readonly name?: string;
  readonly gain?: number;
  readonly fadeIn?: Fade;
  readonly fadeOut?: Fade;
  readonly color?: string;
  readonly waveformData?: WaveformDataObject;    // Pre-computed peaks
}

// A MIDI clip whose notes come from a file. The arrangement needs the option loadMidiSource
interface LoadingMidiClip {
  readonly kind: 'midi';
  readonly id: ClipId;
  readonly src: ClipSource;
  readonly midiTrack?: number; // From 0: the tracks with notes, in loadMidiTracks()'s order. Default: the first, with a warning when there are several
  readonly start?: number; // Seconds. The beats below count when both are given
  readonly duration?: number; // Default: to the end of the last note, at least a quarter note
  readonly offset?: number;
  readonly startBeat?: number; // Quarter notes
  readonly durationBeats?: number;
  readonly offsetBeats?: number;
  readonly name?: string;
  readonly color?: string;
  readonly midiChannel?: number; // Default: that of the file's track
  readonly midiProgram?: number; // Default: that of the file's track
}

type ArrangementTrack = Omit<ClipTrack, 'clips'> & { readonly clips: readonly (TrackClip | LoadingClip)[] };

isLoadingClip(clip: TrackClip | LoadingClip | NewMidiClip): clip is LoadingClip;  // True for a clip that names a src and has neither audioBuffer nor midiNotes (also with waveformData)
isLoadingMidiClip(clip: TrackClip | LoadingClip | NewMidiClip): clip is LoadingMidiClip; // One whose notes are still to be loaded

// Where a loading clip lies on the timeline, in seconds (#859). Its length comes from `duration`, else
// from `waveformData` that can be used (the rest of the file after `offset`), the shorter of the two when
// both; end is null when neither gives one (or they leave no usable length, or an end on the timeline or in
// the source is at or past CLIP_TIME_LIMIT_SECONDS). Null for a start that is not usable or is at or past
// the limit.
interface LoadingClipSpan { start: number; end: number | null }
loadingClipSpan(clip: LoadingClip): LoadingClipSpan | null;
// The seconds pre-computed peaks cover: undefined without peaks, for a sample_rate or a scale that is not a
// finite number above 0, or a duration that is not a finite number of 0 or more.
waveformDataSeconds(data: WaveformDataObject | undefined): number | undefined;
// A clip's waveformData when it can be drawn from: undefined without it and where waveformDataSeconds is.
usableWaveformData(clip: Pick<AudioClip, 'waveformData'>): WaveformDataObject | undefined;
// Development only: a console warning for each loaded clip with no audio, no usable waveformData and no notes.
// Returns their ids; pass them back as `told` at the next call, and a clip is told of once while it has nothing.
// In production it looks at no clip and returns `told`.
warnClipsWithNothingToDraw(
  tracks: readonly Pick<ClipTrack, 'clips'>[],
  told?: ReadonlySet<ClipId>
): ReadonlySet<ClipId>;

// Punch-in replace over a track that can hold loading clips (rangeStart, rangeEnd in seconds).
// Keeps the order of the list. A loading clip's tail left with less than a grid unit of its peaks after its
// offset is not kept but returned in `dropped`, under its own id (a tail id when the head is kept, the
// clip's id otherwise): pass the ids to updateTrack's removedClips (#1067).
// A tail id is `<id>-carve-<range end in grid units>`, then `-2`, `-3`, … while a clip given or
// options.takenIds holds it. Clip ids are unique in the arrangement: pass every clip id it holds,
// and the id of the clip about to be added (#1119).
// Of a clip split in two, the head keeps the fadeIn and the tail the fadeOut; a trimmed clip keeps both.
interface CarveOptions { takenIds?: Iterable<ClipId> }   // null: none; a string alone or anything else
                                                         // that is not an iterable of strings: TypeError
interface CarvedTrackClips { clips: (TrackClip | LoadingClip)[]; dropped: LoadingClip[] }
carveTrackClipRange(clips, rangeStart, rangeEnd, options?: CarveOptions): CarvedTrackClips;
// The same over loaded clips only, returning the clip list.
carveClipRange<Clips extends readonly TrackClip[]>(clips: Clips, rangeStart, rangeEnd, options?: CarveOptions): ClipOfKind<Clips[number]>[];

// A take added to the track it was recorded onto, as both editors do it: the carve of [take.start,
// take.start + take.duration) with every clip id of `tracks` and the take's own as takenIds, the take
// appended last. Pass the arrangement's getTracks(); hand the result to
// arrangement.updateTrack(track.id, result.track, { removedClips: result.removedClips }).
interface TrackWithTake { track: ArrangementTrack; removedClips: ClipId[] }
withTake(track: ArrangementTrack, take: TrackClip, tracks: readonly ArrangementTrack[]): TrackWithTake;
// Clips on a track cannot overlap: the arrangement refuses a track whose clips do (findClipOverlap, engine).

// AudioClip.src?: ClipSource            // The source the clip was loaded from. createClipFromSeconds
//                                       // and createClipFromBeats take `src` and carry it onto the clip.

interface AudioTrackOptions {
  id?: TrackId; clipId?: ClipId; name?: string;   // id and clipId: '' counts as none; name defaults to the file name of src, else 'Untitled'; the clip gets the same name
  src?: ClipSource; audioBuffer?: AudioBuffer; waveformData?: WaveformDataObject;
  start?: number; duration?: number; offset?: number;   // Seconds
  fadeIn?: Fade; fadeOut?: Fade; gain?: number;
  color?: string;                       // On the track and on the clip
  muted?: boolean; soloed?: boolean; volume?: number; pan?: number;
  panLaw?: PanLaw;                      // The law the track enters with. Default: decided by its first decoded audio
  timebase?: Timebase;                  // As ClipTrack's
  renderMode?: RenderMode; spectrogramConfig?: SpectrogramConfig; spectrogramColorMap?: ColorMapValue;
}

audioTrack(options: AudioTrackOptions): ArrangementTrack;
// src without audioBuffer: one LoadingClip (it carries waveformData when given).
// audioBuffer (with or without src), or waveformData with no src: one AudioClip.
// None of the three: throws 'audioTrack: give src, audioBuffer or waveformData'.
// A negative or non-finite start or offset, or a duration that is not positive and finite, throws.
// With audioBuffer or waveformData, an offset at or past the end of the audio throws; a duration that runs past
// the end is cut to it; a console.warn when it runs more than one sample at 44100 Hz past the end.
// src: '' counts as not given.
```

A track whose clips do not match its kind is rejected: the arrangement's `setTracks/addTrack/updateTrack` (and `EditorEngine`'s) throw, before changing anything. A clip still loading is an audio clip unless it has `kind: 'midi'`. The same holds for two tracks with one id, two clips with one id (on a track, or on two tracks: clip ids are unique in the arrangement), or clips on a track that overlap (#859; clips that touch are accepted, a clip still loading counts at its span or, of unknown length, at its start; after a tempo change made clips overlap, `updateTrack` and `addClip` refuse only an overlap the edit adds). Under `WebAudioProvider` the throw reaches whoever called the arrangement (#812): from the `useCreateArrangement` initializer it is a render error, for the nearest error boundary ABOVE the component that calls the hook; from `arrangement.addTrack()` in a handler it is that handler's exception. The provider's `onError` is not called for it. `onError` is for an engine or adapter that cannot be built and for an `onReady` that throws (a console error and `onError`; the playlist is ready).

```typescript
interface TrackState {
  name: string;
  /** The track's own mute, or true while a take is recording onto it (#843). */
  muted: boolean;
  soloed: boolean;
  volume: number;
  pan: number;
  /** 'auto' until the track's first decoded audio decides it (#684). */
  panLaw: PanLaw;
}

interface ClipPeaks {
  clipId: ClipId;
  /** The clip's own name (TrackClip.name), as given. */
  clipName?: string;
  /** The name of the clip's track, as given. A clip header shows the clip's name, else
   *  this, else the untitled word (core's shownClipName). */
  trackName: string;
  peaks: PeakData;
  /** Where the clip starts on the timeline, in samples at the provider's rate
   *  (useAudioSettings().sampleRate). A whole number, but not on even bars, where a clip on
   *  a bar line is drawn on the line's pixel. The clip itself holds seconds (`start`). */
  startSample: number;
  /** How long the clip is on the timeline, in samples at the provider's rate. */
  durationSamples: number;
  fadeIn?: Fade;
  fadeOut?: Fade;
  /** MIDI note data — present for clips rendered as piano roll. */
  midiNotes?: readonly MidiNoteData[];
  /** Where the beats of a MIDI clip are drawn: the pixel, from the clip's left edge, of a beat counted
   *  from where its notes begin. Give it to SmartChannel with midiNotes. The same function until the
   *  clip, the zoom or the tempo changes. */
  pixelAtBeat?: PixelAtBeat;
  /** The rate of the clip's source: its AudioBuffer's, else its own pre-computed peaks',
   *  else the provider's. offsetSamples and sourceSamples are counted at it. */
  sampleRate?: number;
  /** Where in its source the clip starts playing, in samples at `sampleRate`. */
  offsetSamples?: number;
  /** How much of its source the clip plays, in samples at `sampleRate`. */
  sourceSamples?: number;
  /** The clip's linear gain — drawn into the waveform under `<WaveformTracks gainScaled>`. Its fades are
   *  drawn at it whether or not `gainScaled` is set (an exponential fade's shape depends on it). */
  gain?: number;
  /** True for the record of a clip whose audio or notes are still loading (WebAudioProvider, #812):
   *  its body drawn dimmed (theme placeholderClipOpacity, default 0.5; the header is not) without drag or trim handles,
   *  container carries data-clip-placeholder="true". There is NO clip for it in
   *  useTimeline().tracks: find a record by clipId, never by position. Required. */
  isPlaceholder: boolean;
}

type TrackClipPeaks = ClipPeaks[];

interface TrackDragPreview {
  trackId: TrackId;
  toIndex: number;
}
```

### Time formats

_`TimeFormat`, `formatTime` and `parseTime` from `@dawcore/react/ui`; `useTimeFormat` from `@dawcore/react`_

```typescript
type TimeFormat =
  | 'seconds'
  | 'thousandths'
  | 'hh:mm:ss'
  | 'hh:mm:ss.u'
  | 'hh:mm:ss.uu'
  | 'hh:mm:ss.uuu';

/** Negative, NaN or infinite → zero in the format. A rounding of the seconds that reaches 60 carries:
 *  59.9996 'hh:mm:ss.uuu' → '00:01:00.000'.
 *  Hours do not wrap at 24. */
function formatTime(seconds: number, format: TimeFormat): string;

/** null when the text is not a time: empty, letters, a negative number, a number followed by other
 *  text, a number too large to be finite, more than three ':' parts, minutes/seconds >= 60 after a larger part, decimals before the
 *  last part. Surrounding spaces ignored. 'seconds'/'thousandths': a plain number. Clock formats
 *  also read '1.5' (s) and '1:30' (m:s); the first part may be any size. */
function parseTime(timeStr: string, format: TimeFormat): number | null;

/** Its own format state (starts 'hh:mm:ss.uuu'), not the provider's timeFormat. */
function useTimeFormat(): {
  timeFormat: TimeFormat;
  setTimeFormat: (format: TimeFormat) => void;
  formatTime: (seconds: number) => string;
  parseTime: (timeString: string) => number | null;
};
```

```typescript
/** From @dawcore/react/ui. */
interface TimeInputProps {
  id: string;
  label: string;
  value: number; // seconds
  format: TimeFormat;
  className?: string;
  onChange?: (value: number) => void;
  readOnly?: boolean;
  notATime?: string; // the message; default 'Not a time. Write it like 00:01:23.500', in `format`
}
interface SelectionTimeInputsProps {
  selectionStart: number; // seconds
  selectionEnd: number; // seconds
  onSelectionChange?: (start: number, end: number) => void;
  format?: TimeFormat; // default 'hh:mm:ss.uuu'
  className?: string;
  notATime?: string;
}
// The bound SelectionTimeInputs of @dawcore/react: { className?: string; notATime?: string }
```

`TimeInput` / `SelectionTimeInputs` call `onChange` / `onSelectionChange` on Enter (the focus stays) and on blur, once per edit, and only for a time other than `value`; the shown text itself is no edit (a rounded `1` stays 1.4, a typed `1.0` sets 1). Escape puts the value back. Text that `parseTime` cannot read stays, with `aria-invalid` and the `notATime` message (`role="alert"`, tied by `aria-describedby`, under the input in a space that is always kept), until it is changed, or the value or the format is.

`parseClockTime(text: string): number | null` (`@waveform-playlist/core`) is the reader of `s`, `m:s` and `h:m:s` that `parseTime` uses.

---

## Arrangement Hooks

_From `@dawcore/react/web-audio`_

`WebAudioProvider` takes the arrangement as its `arrangement` prop. `Arrangement`, `LoadSource`, `LoadMidiSource`, `ArrangementSourcesValue` and `ArrangementSourceState` are from `@waveform-playlist/engine`; `ArrangementTrack`, `LoadingClip`, `ClipSource`, `audioTrack` and `isLoadingClip` are from `@waveform-playlist/core`. The arrangement's methods: see `Arrangement` under the engine below.

```typescript
function useCreateArrangement(
  init?: () => readonly NewTrack[],
  options?: UseCreateArrangementOptions
): Arrangement;

interface UseCreateArrangementOptions {
  musicalTime?: MusicalTime; // the first tempos and time signatures; later: arrangement.setMusicalTime(). Default: 120 bpm, 4/4
  loadSource?: LoadSource; // how a clip's source is fetched and decoded
  loadMidiSource?: LoadMidiSource; // how a MIDI file a clip names becomes notes: loadMidiSource of @dawcore/midi
  undoLimit?: number; // how many undo steps the arrangement keeps (default 100)
  sourceTimeout?: number; // ms; the total time one load may take. Default: no limit (Infinity)
  sourceStallTimeout?: number; // ms; how long a load may receive no data. Default 30000; Infinity: no limit
}

/** The arrangement of the nearest WebAudioProvider. Never changes for a mount: never re-renders.
 *  Throws outside a provider and under MediaElementProvider. */
function useArrangement(): Arrangement;

function useArrangementTracks(arrangement: Arrangement): readonly ArrangementTrack[];

// arrangement.musicalTime: every tempo and time signature of the song, with or without tracks.
// The same object until one of them changes; an edit of the tracks does not re-render
function useMusicalTime(arrangement: Arrangement): MusicalTime;

function useArrangementSources(arrangement: Arrangement): ArrangementSourcesValue;
// { sources: ReadonlyMap<ClipSource, { status: 'pending' | 'loaded' | 'failed'; error?: Error }>,
//   pendingCount, failedCount, isLoading }
```

`useCreateArrangement` makes one arrangement per component instance and returns it on every render. `init` and `options` are read on the first render only, and only `musicalTime`, `loadSource`, `loadMidiSource`, `undoLimit`, `sourceTimeout` and `sourceStallTimeout` are read from the options (a `musicalTime` that cannot be played throws out of the render, and so does a limit that is neither `undefined` nor `null` and is not a number above 0; a load that runs into one fails its source with an `Error` named `TimeoutError`, and `arrangement.retry(src)` starts it again); the initial tracks are not an undo step. An initializer that throws (a track whose clips are not of its kind, a duplicate track id, two clips with one id on a track, clips on a track that overlap) throws out of the render, to the nearest error boundary above the calling component, not to a provider's `onError`. Under StrictMode the initializer runs twice and one result is kept. Creating an arrangement fetches nothing: `WebAudioProvider` attaches its first adapter's `AudioContext` as the decode context (and detaches it on unmount or an `<Activity>` hide, which aborts loads in flight; they start again on reveal). `useArrangementTracks` returns `arrangement.getTracks()`, loading clips included, and re-renders when the tracks change, not on a mixer change. `useArrangementSources` returns the same object until a source's status changes or a source is added or dropped. All three take a REQUIRED argument, so they work above the provider.

```tsx
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

const createAdapter = useToneAdapter();
const arrangement = useCreateArrangement(() => [
  audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }), // a LoadingClip: drawn once loaded
  audioTrack({ src: '/audio/drums.mp3', name: 'Drums', duration: 30 }), // with a duration: a placeholder at once
]);
// A dropped file: arrangement.addTrack(audioTrack({ src: file }), { undoable: true }) (a user's edit: one undo step;
//   the files of one drop inside beginTransaction()/commitTransaction()). Without the option an add is no undo step
// A failed source: useArrangementSources(arrangement).sources.get(src)?.error; arrangement.retry(src)
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <Waveform />
</WebAudioProvider>;
```

Placeholders: a clip still loading that has a `duration` or `waveformData` is drawn as a placeholder record in `peaksDataArray` (`isPlaceholder: true`; from its peaks, else a box of the clip's extent in the colour the waveform's bars are drawn in (`waveFillColor`, `selectedWaveFillColor` on the selected track, `grey` when the theme gives no usable colour), `<ClipPlaceholderBody />` from `@dawcore/react/ui`, `data-clip-placeholder-body="true"`, with or without clip headers and on spectrogram tracks too; the played-portion tint and fade curves draw over it), dimmed, without handles; a clip that names only its `src` is drawn once loaded. No placeholder is drawn before the provider has a sample rate (from mount the `sampleRate` prop's, which is a request; the first adapter's context rate replaces it). A placeholder's geometry is at the provider's sample rate, also when its peaks file has another.

Rule for apps: change tracks from a handler, an effect or a `sources` listener, not from inside `arrangement.subscribe()` or an engine `statechange` listener: two or more track edits made inside one listener run make the engine send the adapter every track (`setTracks`), which can interrupt playback.

Removed (#812) from `@dawcore/react/tone`: `useAudioTracks`, `useDynamicTracks`, and the types `AudioTrackConfig`, `TrackSource`, `TrackLoadError`, `UseDynamicTracksReturn`. Replacement: `audioTrack({ src | audioBuffer | waveformData, name, start, duration, offset, … })` in the arrangement (`start`, not `startTime`); loading state from `useArrangementSources`.

## Annotation Store

_`createAnnotationStore`, `updateAnnotationsIfValid`, the list-rule functions, `updateAnnotationBoundaries`, `moveAnnotationEdge`, the edge-drag functions, `applyAnnotationBounds`, `createAnnotationLookup`, `resumesAnnotationPlay`, `annotationPlayEnd`, `isSelectionPlay`, `storedSelection`, `newSelectionPlayEnd`, `selectionOrCursorPlay`, `createPlayback`, `playTransition`, `shownPhase`, `isPlayingOrStarting`, `isClickRange`, `DRAG_THRESHOLD`, `isPastDragThreshold`, `drawnScaleY`, `trackDropIndex`, `trackDragAnchorOffset`, `applyTrackOrderPreview`, `computeTrackLayout`, `TOUCH_HOLD_DELAY`, `TOUCH_HOLD_TOLERANCE`, `TOUCH_HOLD_ACTION`, `leavesTouchHold`, `movesHeldItem`, `timelinePointerPosition`, `isMainButtonPress`, `isContextMenuClick` and the types from `@waveform-playlist/core`; the two hooks from `@dawcore/react` (the main entry)_

Both providers take the store as their `annotationStore` prop (#867). It is the one owner of the annotations: the provider, the boxes, the list, the keyboard shortcuts and the app read it, and every change is a call to `set` or `update`.

```typescript
interface AnnotationStore {
  /** The current annotations, in time order (by `startBeat` in a beat-based
   *  list, else by `start`; among annotations that start together, by end,
   *  so a zero-length one comes first; equal ones keep the order they were
   *  given in: `compareAnnotationOrder`). The same array until a change. Never write to it:
   *  outside production builds it is frozen. */
  getAnnotations(): readonly AnnotationData[];
  /** Be told after every change, with what it was (`renamed` is empty for `set` and `update`).
   *  A store of the app's own may call the listener with nothing: no rename. Returns the
   *  function that unsubscribes. */
  subscribe(listener: (change?: AnnotationStoreChange) => void): () => void;
  /** Replace the annotations. Stored in time order; a list that breaks a rule
   *  (below) throws a TypeError and changes nothing. */
  set(annotations: readonly AnnotationData[]): void;
  /** `fn` gets the current array and returns the next. Applied before `update`
   *  returns, so the next call's `current` already holds it. Returning
   *  `current` changes nothing. The list returned is stored in time order and
   *  checked as `set` checks it. */
  update(fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]): void;
  /** Give the annotation `from` the id `to` (place, times and text kept) and tell subscribers
   *  it was a rename, so the selection follows it. Nothing changes for an unknown `from`, an
   *  empty `to`, `to === from`, or a `to` another annotation has. Goes through `beforeChange`.
   *  Optional for a store of the app's own: the editable list then renames with `update`, and
   *  the selection is cleared. A rename made with `set` or `update` is a removal and an add. */
  rename?(from: string, to: string): void;
}

interface AnnotationStoreChange {
  /** Old id to new id, for each annotation `rename` gave a new id. What holds an id (the selection,
   *  focus, the Tab stop) follows a rename only when its id is gone after the change: an id still
   *  listed, as in a swap from a store of the app's own, keeps it (`annotationIdAfterChange`). */
  readonly renamed: ReadonlyMap<string, string>;
}

interface AnnotationStoreOptions {
  /** The app's rule for every change: gets the proposed list (in time order,
   *  checked) and the current one, returns the list to store (put in time
   *  order and checked too): `next` to accept, `current` to refuse
   *  (nobody is told), or another list to adjust. An adjusted list with the
   *  same content as `current` keeps the store's array and tells nobody: the
   *  same order, every own field `Object.is`-equal, `lines` by their text, any
   *  other object by identity (replace it, do not change it in place).
   *  Returning `next` itself is always a change. Not
   *  called for the initial list. A throw from it reaches the caller of `set` / `update`, and the
   *  store keeps its value. */
  beforeChange?: (
    next: readonly AnnotationData[],
    current: readonly AnnotationData[]
  ) => readonly AnnotationData[];
}

/** Throws a TypeError for an invalid initial list (see below). */
function createAnnotationStore(
  initial?: readonly AnnotationData[], // default []
  options?: AnnotationStoreOptions
): Required<AnnotationStore>; // rename included

interface AnnotationBoundsChange {
  id: string;
  start: number;
  end: number;
}
/** Writes `start`/`end` of each change onto the annotation with that id; every
 *  other field and annotation is kept (the same object); an id not in
 *  `current` is skipped. Returns `current` itself when nothing changes. */
function applyAnnotationBounds(
  current: readonly AnnotationData[],
  changes: readonly AnnotationBoundsChange[]
): readonly AnnotationData[];

/** The first rule an annotation breaks, with the annotation it breaks it against. */
type AnnotationProblem =
  | { rule: 'outOfRange'; annotation: AnnotationData; field: AnnotationTimeField }
  | { rule: 'endsBeforeStart'; annotation: AnnotationData }
  | { rule: 'mixed'; annotation: AnnotationData; other: AnnotationData }
  | { rule: 'overlap'; annotation: AnnotationData; other: AnnotationData };

/** Which time of an annotation is out of range. */
type AnnotationTimeField = 'start' | 'end' | 'startBeat' | 'endBeat';

/** One `update` of `store`, unless the list `fn` returns breaks a rule of a
 *  list (times in range, one kind, none ending before it starts, no overlap): then nothing
 *  changes and the rule broken is returned; else null. A list of the wrong
 *  shape (not an array, a time that is not a number, two annotations with one
 *  id) still throws, checked before the rules, as a throw from `beforeChange` does. The editors' own
 *  edits write through it and warn with the problem. */
function updateAnnotationsIfValid(
  store: Pick<AnnotationStore, 'update'>,
  fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]
): AnnotationProblem | null;

/** Beat-based iff both beats are set (`null` is unset): its beats count, and its seconds follow them. */
function isBeatBasedAnnotation(a: { startBeat?: number | null; endBeat?: number | null }): boolean;
/** The store's order: by start, then by end, in the unit the rules judge in
 *  (the beat grid when beat-based, the clip-time grid otherwise), so a zero-length
 *  annotation comes before one that starts with it. */
function compareAnnotationOrder(
  a: Pick<AnnotationData, 'start' | 'end' | 'startBeat' | 'endBeat'>,
  b: Pick<AnnotationData, 'start' | 'end' | 'startBeat' | 'endBeat'>
): number;
/** The rule `candidate` would break if added to `held` (a list that follows
 *  the rules), or null. A time out of range is reported first (a value that
 *  is not a finite number is left to the store's shape check), and mixed
 *  before an overlap. */
function annotationEntryProblem(
  held: readonly AnnotationData[],
  candidate: AnnotationData
): AnnotationProblem | null;
/** The sentence for a problem: which annotations, their times, and the rule
 *  (`annotations "a" (0–1.5) and "b" (1–2) overlap; annotations may touch but not overlap.`). */
function annotationProblemMessage(problem: AnnotationProblem): string;
/** True for a time an annotation may have: a finite number of seconds from 0
 *  to less than CLIP_TIME_LIMIT_SECONDS (2^22), judged on the clip-time grid
 *  as a clip's times are. */
function isAnnotationTime(seconds: unknown): boolean; // not a type guard: false for numbers out of range too
/** The time both annotation lists print, and the `formatTime` a custom row
 *  gets: `m:ss.mmm`, `h:mm:ss.mmm` from an hour with hours that keep counting
 *  (`formatRulerTime(seconds, 3)`). A negative, NaN or infinite time is
 *  `0:00.000`. */
function formatAnnotationTime(seconds: number): string;
/** The boundary math of an edge drag and of the boundary keys, in both
 *  editors, for a custom annotation UI. Returns a new array. A neighbour is
 *  a hard stop; with `linkEndpoints` a touching one (within `linkThreshold`)
 *  is carried and stops at its minimum duration. A start stops at the
 *  minimum before its end, then at 0; an end
 *  at `duration`, then at the minimum after the start, then at `endLimit`,
 *  and never below its start. */
function updateAnnotationBoundaries(
  params: AnnotationBoundaryUpdate,
  options?: AnnotationBoundaryOptions
): AnnotationData[];
interface AnnotationBoundaryUpdate {
  annotationIndex: number;
  newTime: number;
  isDraggingStart: boolean;
  annotations: readonly AnnotationData[];
  duration: number; // the latest an end may be; Infinity for none but endLimit
  linkEndpoints: boolean;
}
const LINK_THRESHOLD: number; // 0.01 s: edges this close are linked
const MIN_ANNOTATION_DURATION: number; // 0.1 s: the length a boundary edit keeps, where 0 and endLimit allow
/** Unit constants of a run; the defaults are seconds. */
interface AnnotationBoundaryOptions {
  linkThreshold?: number; // default LINK_THRESHOLD, 0.01 s
  minDuration?: number; // default MIN_ANNOTATION_DURATION, 0.1 s
  /** The latest an end may be in this unit. Default: the last time below
   *  2^22 s on the clip-time grid, the limit of an annotation's times
   *  (#1141). Pass `Infinity` in a unit with no limit of its own (beats: their
   *  seconds depend on the tempo, and the store judges those). */
  endLimit?: number;
}
type AnnotationEdge = 'start' | 'end';
/** One edge moved by an amount of time: what the boundary keys of both
 *  editors do, by the rules of updateAnnotationBoundaries. In a beat-based
 *  list the edge lands on the beat grid (`beatUnits`) and an annotation keeps a
 *  128th note. Returns `current` itself when nothing moved, null for a beat-based annotation
 *  without a tempo. */
function moveAnnotationEdge(
  current: readonly AnnotationData[],
  move: AnnotationEdgeMove
): readonly AnnotationData[] | null;
interface AnnotationEdgeMove {
  id: string;
  edge: AnnotationEdge;
  by: number; // seconds; negative for earlier
  tempo: SongTempo | null; // for a beat-based list; null when there is none
  linkEndpoints: boolean;
  duration?: number; // the latest an end may be, in seconds; default none
}
/** The record of one edge drag, a value the caller keeps while it lasts. */
interface AnnotationEdgeDrag {
  readonly id: string; // the dragged annotation
  readonly edge: AnnotationEdge;
  readonly from: { readonly seconds: number; readonly beat: number | null }; // the edge at the press; its beat in a beat-based list
  readonly before: ReadonlyMap<string, AnnotationData>; // each annotation without the drag's moves
  readonly touched: ReadonlyMap<string, AnnotationData>; // those the drag has moved, as it wants them
  readonly seen: ReadonlyMap<string, AnnotationData>; // those, as the list held them last
}
/** Null when `id` is not in `current`. */
function startAnnotationEdgeDrag(
  current: readonly AnnotationData[],
  id: string,
  edge: AnnotationEdge
): AnnotationEdgeDrag | null;
/** One move of the pointer over `held`, the list as it is stored now: the list
 *  with the edge there, and the next record. Null when the drag is over, and
 *  for a beat-based list without a tempo. */
function moveAnnotationEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[],
  move: AnnotationEdgeDragMove
): { list: readonly AnnotationData[]; drag: AnnotationEdgeDrag } | null;
interface AnnotationEdgeDragMove {
  by: { seconds: number; beats?: number }; // the pointer from its press; beats where the view is even in beats
  tempo: SongTempo | null;
  // `seconds` is asked in a list in seconds, and through the tempo in a beat-based
  // one without `beat`; `beat` in a beat-based one.
  snap?: { seconds?(at: number): number; beat?(at: number): number };
  linkEndpoints: boolean;
  duration?: number;
}
/** The record after its last move was stored; `held` is what the store has
 *  now (`beforeChange` may have changed the move). */
function storedAnnotationEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[]
): AnnotationEdgeDrag;
/** The record after annotations got new ids (`renamed`, old to new, all at
 *  once): the drag goes on with the same annotations. */
function renamedAnnotationEdgeDrag(
  drag: AnnotationEdgeDrag,
  renamed: ReadonlyMap<string, string>
): AnnotationEdgeDrag;
/** `held` with the drag's moves: what is drawn, and what a release writes.
 *  Null when the drag is over: the dragged annotation is gone, or something
 *  else has changed its times. */
function annotationsDuringEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[]
): readonly AnnotationData[] | null;
/** `held` without the drag's moves: what every end but a release writes. An
 *  edge the app moved since stays. Once the drag is over, `held` itself when an
 *  old place is taken now. */
function annotationsBeforeEdgeDrag(
  drag: AnnotationEdgeDrag,
  held: readonly AnnotationData[]
): readonly AnnotationData[];
/** The id of an annotation whose times (start, end, startBeat, endBeat)
 *  differ between the lists while it is beat-based in either, matched by id
 *  (an addition or removal is not a change), or null. The React annotation
 *  list refuses an action button that makes such a change without a tempo. */
function changedBeatBasedAnnotation(
  current: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string | null;
/** The id of a beat-based annotation whose seconds differ between the lists
 *  while its beats do not, or null. With a tempo the seconds follow the beats,
 *  so such a change would not last: an editor refuses it and names the beats. */
function changedDerivedSeconds(
  current: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string | null;
/** Makes the sweep of one list of annotations: a function that derives the
 *  seconds of every beat-based annotation from its beats and writes the ones
 *  that differ, in one change. Call it after every change of the annotations
 *  and of the tempo, and when there is a tempo for the first time. An
 *  annotation whose beats give a time it may not have (`isAnnotationTime`)
 *  keeps its seconds, with one warning. What the owner stores instead (its rule
 *  rounds or refuses) stands until the next call, which asks again; a rule that
 *  answers each write with another change is stopped after 10, with one
 *  warning. `WebAudioProvider` and `<daw-editor>`
 *  run it themselves. */
function createAnnotationSecondsSweep(options: AnnotationSecondsSweepOptions): () => void;
interface AnnotationSecondsSweepOptions {
  annotations: () => readonly AnnotationData[]; // as they are now; the same function for every sweep of one list, another for another list
  update: (fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]) => void; // one change
  tempo: () => ((beat: number) => number) | null; // a beat to seconds; null while there is no tempo
  warn: (message: string) => void;
}

/**
 * Per-frame annotation lookups for a playback loop: the annotation the
 * playhead is in (`start <= time < end`, the first one in list order) and an
 * annotation by id. One rule for both editors.
 *
 * Both lookups return exactly what the `Array.prototype.find` calls they replace
 * would return; they only avoid scanning the whole list on every frame.
 *
 * The list is treated as immutable: results are cached against the array's
 * identity, so a changed annotation must arrive in a new array (it does: an
 * annotation store replaces its list on every change).
 */
interface TimedAnnotation {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}

interface AnnotationLookup<T extends TimedAnnotation> {
  /** Same result as `annotations.find((a) => time >= a.start && time < a.end)`. */
  atTime(annotations: readonly T[], time: number): T | undefined;
  /** Same result as `annotations.find((a) => a.id === id)`. */
  byId(annotations: readonly T[], id: string): T | undefined;
}

function createAnnotationLookup<T extends TimedAnnotation>(): AnnotationLookup<T>;

/**
 * Whether a play carries on with a paused play of an annotation (#1080,
 * #1082). One rule for both editors.
 *
 * A play OF an annotation (a click or Enter on a box or a list row,
 * `playActive()`; with continuous play off) ends at the annotation's end. After
 * a Pause, the next play keeps that end when it is the same play going on:
 * open-ended, from the cursor, with continuous play still off, and the cursor
 * still inside the annotation as it is now
 * (`start <= cursor < end`). A Stop, a seek, a cursor move or a new selection
 * while paused ends the paused play: the editor forgets the annotation, and
 * passes `undefined` here; so does a play while a take runs (the
 * start of a recording's overdub) and a new play of an annotation. Any other play is plain.
 * Other bounded plays (a selection, a play with an end of its own) do not
 * keep their end across a pause.
 */
interface AnnotationPlayResume {
  /**
   * The annotation the paused play was a play of, as the list holds it now;
   * `undefined` when no play of an annotation is paused, or it is gone.
   */
  readonly pausedAnnotation: { readonly start: number; readonly end: number } | undefined;
  /** Where the new play starts, in seconds. */
  readonly start: number;
  /** The cursor, in seconds: where the paused play stopped. */
  readonly cursor: number;
  /** The new play has an end (or a length) of its own. */
  readonly hasEnd: boolean;
  /** Continuous play is on when the new play starts. */
  readonly continuousPlay: boolean;
}

function resumesAnnotationPlay(request: AnnotationPlayResume): boolean;

/**
 * Where a running play of an annotation ends. One rule for both
 * editors.
 *
 * A play OF an annotation (a click or Enter on a box or a list row,
 * `playActive()`; with continuous play off) ends at the end the annotation has
 * now, not at the one it had when the play started: an edge moved, a
 * neighbour with linked endpoints and an Undo all count. One
 * that is no longer in the list has no end to follow, and the play keeps the
 * last one it had. A play that has reached the end, because it was moved to
 * the playhead or behind it, is over.
 *
 * "Now" is the list as it is committed: an edge drag moves the end at its
 * release, not while it is drawn.
 */
interface AnnotationPlayEndRequest {
  /** The annotation being played, as the list holds it now; `undefined` when it is gone. */
  readonly annotation: { readonly end: number } | undefined;
  /** The end the play has, in seconds. */
  readonly heldEnd: number;
  /** Where the play is, in seconds. */
  readonly position: number;
}

interface AnnotationPlayEnd {
  /** Where the play ends from here on, in seconds. */
  readonly end: number;
  /** The play is at its end or past it: playback stops now. */
  readonly isOver: boolean;
}

function annotationPlayEnd(request: AnnotationPlayEndRequest): AnnotationPlayEnd;

/** Whether a play with an end is the highlighted selection being played: it starts
 *  in the selection and ends at its end. While it plays, continuous play has no
 *  effect, and a Stop, or the end, returns the cursor to the selection's start. */
interface SelectionPlayRequest {
  readonly start: number;
  readonly end: number | undefined;
  readonly selectionStart: number;
  /** Not above selectionStart: no range is highlighted. */
  readonly selectionEnd: number;
}
function isSelectionPlay(request: SelectionPlayRequest): boolean;

/** A selection as the editors keep it, in seconds: start <= end, both 0 or later. */
interface StoredSelection {
  readonly start: number;
  readonly end: number;
}
/** The selection two requested times give: in order, held at 0 or later. null (nothing
 *  changes) unless both are finite numbers. */
function storedSelection(start: number, end: number): StoredSelection | null;
/** The range of a pointer drag is too short (under 0.1 s) to be a selection: a click. */
function isClickRange(range: StoredSelection): boolean;
/** CSS pixels a press moves before it is a drag (a clip move or trim, an annotation's
 *  edge, a selection, a track's grip): past it, not at it. Both editors use it. */
const DRAG_THRESHOLD = 3;
/** True when a press that has moved `delta` CSS pixels, either way, is a drag. */
function isPastDragThreshold(delta: number): boolean;
/** Pixels of the viewport in a CSS pixel of the element, up and down (a `zoom` or a scale on it
 *  or around it); 1 for an element with no box. For a box that is not rotated. */
function drawnScaleY(element: HTMLElement): number;
/** The same, sideways. */
function drawnScaleX(element: HTMLElement): number;

/** The geometry of a track reorder drag. Both editors use it, but for `trackDragAnchorOffset`,
 *  which is `<daw-editor>`'s: its grip may be outside the row. */
/** The index a drop gives: the place of the furthest row whose middle the anchor has
 *  reached. `heights` and `fromIndex` are in the order before the drag; `anchorY` is from
 *  the top of the first row. */
function trackDropIndex(heights: readonly number[], fromIndex: number, anchorY: number): number;
/** How far the anchor is from the pointer: 0 for a press in the dragged row, else the way
 *  to the row's centre. */
function trackDragAnchorOffset(pressY: number, rowTop: number, rowHeight: number): number;
/** The scroll of one drag near an edge of what is shown (edgeScroll.ts), for a drag that goes to the
 * place under the pointer. `step()`, once a frame, scrolls the innermost scroller around `element`, itself
 * included, that the pointer is over, that has it in its zone and that is not at its end, else the page. A
 * scroller the pointer leaves goes on while it is being scrolled. Only the ways the pointer has moved. In a
 * corner the way that is being scrolled goes on: a scroller that would not go that way is passed over, until
 * nothing goes that way. It follows dnd-kit's `AutoScroller`, which the React editor drags with and gives these
 * numbers to. */
const EDGE_SCROLL_ZONE = 0.2; // the part of the width or height, at each end, in which a drag scrolls
const EDGE_SCROLL_STEP = 25; // pixels a frame at the very edge, from 0 where the zone starts; more past the edge
interface EdgeScrollPointer {
  readonly x: number; // clientX
  readonly y: number; // clientY
}
interface EdgeScroll {
  move(pointer: EdgeScrollPointer): void; // at each move of the pointer
  step(): boolean; // whether it scrolled
}
interface EdgeScrollBox {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}
interface EdgeScrollOptions {
  // Where `element` is on the screen, for one that scrolls and has parts of it beside it (row names, a ruler):
  // the box around them all, asked at each step. Default: its own box.
  readonly shownPart?: () => EdgeScrollBox;
  readonly axis?: 'x' | 'y'; // the one way it scrolls: sideways, or up and down. Default: both
}
function createEdgeScroll(
  element: Element,
  pointer: EdgeScrollPointer,
  options?: EdgeScrollOptions
): EdgeScroll;
/** The tracks with the previewed one at `toIndex`; the same array when nothing moves. */
function applyTrackOrderPreview<T extends { readonly id: string }>(
  tracks: readonly T[],
  preview: { readonly trackId: TrackId; readonly toIndex: number } | null
): readonly T[];
interface TrackLayout {
  topById: Map<string, number>;
  totalHeight: number;
}
/** The rows one below the other in the given order. */
function computeTrackLayout(
  orderedIds: readonly TrackId[],
  heightById: ReadonlyMap<string, number>
): TrackLayout;
/** Touch-optimized drags (`touchOptimized`, `<daw-editor touch-optimized>`): how long a
 *  finger holds a clip header, a trim handle, an annotation's edge or a grip before it
 *  drags it (ms), and how far it may move meanwhile (CSS px). */
const TOUCH_HOLD_DELAY = 250;
const TOUCH_HOLD_TOLERANCE = 5;
/** True when a finger that has moved by (dx, dy) during the hold is not holding: a scroll. */
function leavesTouchHold(dx: number, dy: number): boolean;
/** The `touch-action` of such a part: the browser scrolls until the hold is over. */
// Whether a finger that has held moves the item: past DRAG_THRESHOLD from its press and from
// where the hold ended. Ask until it is true once; then the item follows it from the press.
function movesHeldItem(fromPress: number, fromHold: number): boolean;
const TOUCH_HOLD_ACTION = 'manipulation';
/** Where a press or a drag on the timeline is: `snapped` (the pointer's own position when
 *  that is not a finite number), held to 0 and the end of the timeline drawn. Any unit. */
function timelinePointerPosition(pointer: number, snapped: number, end: number): number;
/** Whether a `mousedown` starts a press: the main button, with no other one held. */
function isMainButtonPress(event: { readonly button: number; readonly buttons: number }): boolean;
/** A click with Ctrl on a Mac, which opens the context menu (Safari and Firefox send it). */
function isContextMenuClick(event: { readonly ctrlKey: boolean }): boolean;
/** A key of an input method's composition (`isComposing`, the key 'Process' or keyCode 229):
 *  Enter confirms the text being composed and Escape cancels it. The shortcuts, the annotation
 *  keys and the text fields of both editors ignore such a key. In React pass `event.nativeEvent`. */
function isComposingKey(event: Pick<KeyboardEvent, 'isComposing' | 'key' | 'keyCode'>): boolean;
/** Where a play that is running, or waiting to start, ends once the selection is set (it
 *  goes on from the selection's start): a range at its end, open-ended while looping;
 *  a collapsed selection has no end (undefined). */
function newSelectionPlayEnd(selection: StoredSelection, isLooping: boolean): number | undefined;

/** The play state of a player. Both React providers and `<daw-editor>` run on it; an app
 *  needs it only for a player of its own. createPlayback() owns the state: send() changes it
 *  by playTransition, then the player (the port) does what is asked, then `tell` and the
 *  subscribers hear of it. */
function createPlayback<A>(port: PlaybackPort<A>, cursor?: number): Playback<A>;
/** What each event does in each state, and what the player is asked to do. Pure. */
function playTransition<A>(
  state: PlayState<A>,
  event: PlayEvent<A> | PlayFailedEvent,
  now: PlayFacts<A>
): readonly [PlayState<A>, readonly PlayEffect[]];
/** What isPlaying and isPaused read: a waiting play shows what was there before it. */
function shownPhase<A>(state: PlayState<A>): ShownPhase;
function isPlayingOrStarting<A>(state: PlayState<A>): boolean;

/** What a player does for the play state it runs on. */
interface PlaybackPort<A> {
  /** Read once for each event. */
  now(): Omit<PlayFacts<A>, 'position'>;
  /** Where the player is, in seconds; `null` without one. One that throws can still be stopped. */
  position(): number | null;
  /**
   * Resolves when a player that will still be there can start; for one that is
   * being replaced, that is the next. Rejects when the play cannot start.
   */
  prepare(): Promise<void>;
  start(from: number, end: number | undefined): void;
  /** The running play goes on from `to`: no new play, and no count-in. */
  move(to: number, end: number | undefined): void;
  setEnd(end: number | undefined): void;
  pause(): void;
  /** Stop the audio, and rest at `at`, as `place` does. */
  silence(at: number): void;
  /**
   * Move a player that is silent. Where the app can start the player itself
   * inside a call, leave one it has started where it plays.
   */
  place(at: number): void;
  /** End and save the takes that run (#1294). */
  endTakes(): void;
  /**
   * Last, with the state already changed: events, callbacks, the frame loop.
   * What it asks for is done at once and told after what is still to be told,
   * so that whoever follows the news ends where the state is.
   */
  tell(news: PlayNews): void;
}

/** The play state of one player: read it as a `ValueSource`, change it with `send()`. */
interface Playback<A> extends ValueSource<PlayState<A>> {
  send(event: PlayEvent<A>): void;
  /**
   * The player is at `position`, in seconds: a play that has reached its end
   * stops. For each frame. Returns whether it stopped.
   */
  reached(position: number): boolean;
  /**
   * Resolves when no play waits (any more): it has started, or will not. A
   * play that takes the place of the one that waits is waited for too. Never
   * rejects: `tell` says why a play did not start.
   */
  settled(): Promise<void>;
}

/**
 * What is played. `A` is how a player names an annotation: its id under the
 * React providers, the track with the id in `<daw-editor>`.
 */
interface Play<A> {
  /** Where a Stop, and the play's own end, return the cursor, in seconds. */
  readonly origin: number;
  /** Where it ends, in seconds; `undefined` for a play with no end. */
  readonly end: number | undefined;
  /** The annotation this is a play OF, whose end it follows; `null` for any other play. */
  readonly annotation: A | null;
  /** The highlighted selection is what plays: continuous play has no effect on it. */
  readonly isSelection: boolean;
}

/** What `isPlaying` and `isPaused` say. */
type ShownPhase = 'stopped' | 'playing' | 'paused';

interface PlayStateBase {
  /** Counts the preparations asked for: an answer to an older one is ignored. */
  readonly request: number;
  /**
   * Stopped or paused: where the cursor rests. Starting: where the play
   * starts. Playing: where it last started or was moved to. In seconds.
   */
  readonly cursor: number;
}

/** The one play state of a player. */
type PlayState<A> = PlayStateBase &
  (
    | { readonly kind: 'stopped' }
    | {
        /** Asked for, and waiting for an engine, a player or the audio context. */
        readonly kind: 'starting';
        readonly play: Play<A>;
        /** What was shown when it was asked for, and is until it starts. */
        readonly shows: ShownPhase;
      }
    | { readonly kind: 'playing'; readonly play: Play<A> }
    | { readonly kind: 'paused'; readonly play: Play<A> }
  );

/** What a player knows when an event is sent. */
interface PlayFacts<A> {
  /** The player's own position, in seconds; the cursor when there is no player. */
  readonly position: number;
  /** A start may follow at once: nothing has to be built, initialised or resumed. */
  readonly isReady: boolean;
  /** Whether a play does anything (#1203). */
  readonly canPlay: boolean;
  /** A take starts or records (#1294). */
  readonly isTakeRunning: boolean;
  readonly isLooping: boolean;
  /** The highlighted selection; an end not above the start is none. */
  readonly selection: StoredSelection;
  /** The annotation as it is now; `undefined` when it is gone. */
  annotation(id: A): { readonly start: number; readonly end: number } | undefined;
  /** Whether continuous play is on for this annotation. */
  isContinuous(id: A): boolean;
}

/** What happens to playback: asked for by the user or the app, or reported by the player. */
type PlayEvent<A> =
  /** From the cursor without a `from`; `end` in seconds of the timeline. */
  | { readonly type: 'play'; readonly from?: number; readonly end?: number }
  | {
      readonly type: 'playAnnotation';
      readonly annotation: A;
      readonly start: number;
      readonly end: number;
    }
  /** Space and the Play/Pause button. */
  | { readonly type: 'toggle' }
  | { readonly type: 'pause' }
  | { readonly type: 'stop' }
  | { readonly type: 'seek'; readonly to: number }
  /** A new selection, or a click (`start` and `end` the same), as it is stored. */
  | { readonly type: 'select'; readonly start: number; readonly end: number }
  /** The player is ready for the play `request`. */
  | { readonly type: 'prepared'; readonly request: number }
  /** The play `request` cannot start; without a `request`, the one that plays was refused late. */
  | { readonly type: 'refused'; readonly error: unknown; readonly request?: number }
  /** The play has reached its end, or the audio has. */
  | { readonly type: 'ended' }
  /** The app plays, pauses or stops the engine itself (#1297), or the engine ended the play. */
  | {
      readonly type: 'enginePlayed';
      readonly from: number;
      /** Where the play is to stop. Without one it has no end, or that of the paused annotation play it carries on. */
      readonly end?: number;
    }
  | { readonly type: 'enginePaused' }
  /** `atEnd`: it ended the play it was given an end for; nobody stopped it. */
  | { readonly type: 'engineStopped'; readonly atEnd?: true }
  /** The annotations are other ones now: the end of the one that plays may have moved. */
  | { readonly type: 'annotationsChanged' }
  /** `renamed` gives an annotation the name it has now. Sent before the change it came with. */
  | { readonly type: 'annotationsRenamed'; readonly renamed: (id: A) => A }
  | { readonly type: 'continuousPlayChanged' }
  /** Another player takes over: a running play goes on there. Sent before the old one goes. */
  | { readonly type: 'playerReplaced' }
  /** The player is gone and none follows. */
  | { readonly type: 'playerGone' }
  /** Another player for the same audio: a play that waits goes on there, a running one does not. */
  | { readonly type: 'playerSwapped' }
  | { readonly type: 'audioChanged' }
  /** No player: its build failed, or the media element did. Reported elsewhere. */
  | { readonly type: 'playerFailed' }
  /** The tempo changed at rest: `moved` gives a place in seconds the seconds of its beat now. */
  | { readonly type: 'tempoChanged'; readonly moved: (seconds: number) => number }
  | { readonly type: 'takeBegan' }
  | { readonly type: 'takesEnded' };

type PlayEventType = PlayEvent<unknown>['type'];

/** The player threw while it did what an event asked for. Sent by `createPlayback` alone. */
interface PlayFailedEvent {
  readonly type: 'failed';
  readonly error: unknown;
  /** What it was asked for. */
  readonly during: PlayEventType;
  /** Where a start or a move was to go, in seconds. */
  readonly at?: number;
  /** Something played, was paused or waited before that event. */
  readonly wasActive: boolean;
}

/** What a player is told once its audio has been dealt with. */
type PlayNews =
  | { readonly what: 'starting' | 'playing' | 'paused' }
  /** `atEnd`: the play came to the end it had, and was not stopped. A play without an end has none. */
  | { readonly what: 'stopped'; readonly atEnd?: true }
  /** The cursor, or what plays or waits, went to `at`, in seconds. */
  | { readonly what: 'seeked'; readonly at: number }
  | { readonly what: 'refused'; readonly error: unknown; readonly during: PlayEventType };

/** What a change of the state asks of the player, in order. */
type PlayEffect =
  | { readonly do: 'prepare'; readonly request: number }
  | { readonly do: 'start'; readonly from: number; readonly end: number | undefined }
  | { readonly do: 'move'; readonly to: number; readonly end: number | undefined }
  | { readonly do: 'setEnd'; readonly end: number | undefined }
  | { readonly do: 'pause' }
  | { readonly do: 'silence'; readonly at: number }
  | { readonly do: 'place'; readonly at: number }
  | { readonly do: 'endTakes' }
  | { readonly do: 'tell'; readonly news: PlayNews };

// What the Play button and Space play, in both editors: a highlighted range to its
// end (from the cursor when that is inside it) with looping off, else from the cursor.
interface SelectionOrCursorRequest {
  readonly selectionStart: number;
  readonly selectionEnd: number; // not above selectionStart: no range is highlighted
  readonly cursor: number;
  readonly isLooping: boolean;
}
function selectionOrCursorPlay(request: SelectionOrCursorRequest): {
  readonly start: number;
  readonly end: number | undefined; // undefined: no end
};

/** One store per component instance; the same store on every render. `init`
 *  is read once, on the first render (a throw goes to the nearest error
 *  boundary above the calling component). `options.beforeChange` is followed:
 *  the store calls the function passed on the most recent committed render. */
function useCreateAnnotationStore(
  init?: () => readonly AnnotationData[],
  options?: AnnotationStoreOptions
): Required<AnnotationStore>; // rename included

/** The store's list; re-renders on a change. REQUIRED argument: works above
 *  the provider too. Never write to what it returns. */
function useStoredAnnotations(store: AnnotationStore): readonly AnnotationData[];
```

- Validation, in every build: the initial list, `set`, `update`'s result and `beforeChange`'s result, each put in time order first. Every annotation needs finite numeric `start` and `end` (and finite beats, when given), each time from 0 to less than 2^22 s on the clip-time grid (`isAnnotationTime`) and each given beat 0 or more and less than 2^32; ids are unique; the list is all beat-based (both beats) or all seconds-based; no annotation ends before it starts (equal is allowed); no two overlap (touching is fine). A beat-based list is judged on the beat grid, a seconds-based one on the clip-time grid (an end of `0.1 + 0.2` touches a start of `0.3`). Otherwise a `TypeError` (`[waveform-playlist] Invalid annotations: ` and `annotation "<id>" needs numeric start and end (got <type> and <type>). …`, `two annotations have the id "<id>".`, `annotation "<id>" has a startBeat or endBeat that is not a number.`, or the sentence of `annotationProblemMessage`) and the store keeps its value.
- The library's own edits that would break a rule (Escape or a preview release after the app added an annotation where the drag's bounds go, a boundary key, an `AnnotationList` action button) change nothing and warn, every build, once per drag: `[waveform-playlist] <annotationProblemMessage> The change is refused.` A drag move is computed over the current list. A carried neighbour the app moves during a drag is left where the app put it. A beat-based list is edited in beats under `WebAudioProvider` and under `MediaElementProvider` with a `musicalTime`: the drag and the boundary keys move `startBeat`/`endBeat` at the tempos of the song, and an action button may change them. A musical `snap` value snaps to the beats of the list, any other by the seconds. An action that changes only the seconds of a beat-based annotation is refused with `[waveform-playlist] annotation "<id>" is beat-based: its start and end follow its startBeat and endBeat; change those. The change is refused.` Without a tempo (`MediaElementProvider` without a valid `musicalTime`) the drag, the keys and an action that changes its times are refused with `[waveform-playlist] annotation "<id>" is beat-based, and there is no tempo to move its beats by: that needs a WebAudioProvider, or a MediaElementProvider with a musicalTime. The change is refused.` (text and id edits, additions and removals are not). Seconds an app writes to the store without their beats are put back under `WebAudioProvider`, with one warning per annotation.
- In a development build (`process.env.NODE_ENV` is not `'production'`, unset included; with no `process` at all nothing is frozen) the list, each annotation and its `lines` are frozen, including the objects passed in: an array write (`annotations.sort()`) throws in any code, a field assignment throws in strict code (every module). Copy first: `[...list].sort(…)`.
- Subscribers are told synchronously after a change; one that throws is warned about and the others are still told.
- Two `update`s in one tick both land, in either order, whoever makes them (an app write, a drag release, a boundary key, a list edit).
- What the library writes: an edge drag keeps the bounds (`start` and `end`; in a beat-based list `startBeat` and `endBeat`, and the seconds follow) of every annotation it touched (also one moved back) and works out each move over the store's current list with them on top (a neighbour moved elsewhere stops the edge, or is carried by it, from where it is now). With the preview, the release writes the touched bounds, by id, onto the store's list as it is then (an annotation added during the drag stays, and so does any other edit made elsewhere, also a bound the app gave a neighbour the drag had moved; Escape writes nothing); without it every move writes them and Escape writes back the bounds each had before the drag moved it. The drag ends, clearing its preview, when the dragged annotation is removed (also "clear all"), when the app changes its times (those stay; a change to another annotation, and what `beforeChange` answers to a move, do not end it), when the provider is given another store, or on unmount. Without the preview what it had written goes back, in one more write just after; when an old place is covered now, the edges stay where the drag had them. During a drag with the preview, the boxes and the list show the store's current list with the drag's bounds on top. Boundary keys find the active annotation by id when the key is pressed; a key at a clamp changes nothing and tells nobody. List text, id and action edits find their row by id; a blur with unchanged text tells nobody.
- Beat-based annotations follow the tempo under `WebAudioProvider` (the arrangement's) and `MediaElementProvider` (its `musicalTime`), as in `<daw-editor>`: their `start`/`end` are derived from the beats by those tempos and written to the store in one `update`, when the provider mounts, when the tempo changes and when the store changes, with an engine or without. `beforeChange` is asked and subscribers are told, as for any change; `current` from it leaves the old seconds, until it is asked again at the next change of the store or the tempo. Beats that give a time the store refuses: the seconds stay, with one warning. A tempo change cancels an annotation edge drag in progress, and so does an engine that leaves (a new `createAdapter`, an unmount of the provider): the edges go back. `MediaElementProvider` without a `musicalTime` has no tempo and does none of this.
- `beforeChange` is not called when the proposed list is the current array, nor for a list that fails validation (validation runs first).
- Saving: `store.subscribe(() => save(store.getAnnotations()))`, or `useStoredAnnotations(store)` read in an effect.

```tsx
import { useCreateAnnotationStore } from '@dawcore/react';
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { AnnotationProvider, parseAeneas } from '@dawcore/react/annotations';

const createAdapter = useToneAdapter();
const annotationStore = useCreateAnnotationStore(() => fragments.map(parseAeneas), {
  beforeChange: (next, current) => (locked ? current : next), // `locked`: the app's state, read when called
});
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  annotationStore={annotationStore}
  annotationList={{ editable: true }}
>
  <AnnotationProvider>
    <Waveform />
  </AnnotationProvider>
</WebAudioProvider>;
// Below the provider: const { annotationStore } = usePlaybackControls();
// annotationStore?.update((current) => [...current, { id, start, end, lines: [''] }]);
```

`AnnotationText` (`@dawcore/react/annotations`), for a list outside the provider:

```typescript
interface AnnotationTextProps {
  /** What the list draws. */
  annotations: readonly AnnotationData[];
  /** The selected annotation. */
  activeAnnotationId?: string;
  /** The annotation the playhead is in while playing, or the cursor while paused. */
  playingAnnotationId?: string;
  /**
   * Whether the list scrolls a row into view: the selected row when the
   * selection changes, the playing row when playback moves to it.
   */
  shouldScrollToActive?: boolean;
  scrollActivePosition?: ScrollLogicalPosition; // default 'center'
  scrollActiveContainer?: 'nearest' | 'all'; // default 'nearest'
  editable?: boolean;
  controls?: AnnotationAction[];
  annotationListConfig?: AnnotationActionOptions;
  height?: number;
  onAnnotationClick?: (annotation: AnnotationData) => void;
  /** Where the edits are written (#867): text, id and control edits call
   *  `store.update`, find their annotation by id in the store's current list,
   *  and a field whose edit was not stored shows the stored value again.
   *  Without `store` the list is read-only: no field can be edited and no
   *  control is drawn, whatever `editable` says. */
  store?: AnnotationStore;
  renderAnnotationItem?: (props: RenderAnnotationItemProps) => React.ReactNode;
  /**
   * The list's grid attributes and key handler (#723): `role`, `aria-label`
   * and `onKeyDown`, which gets the keys pressed on a row (not in a row's
   * field). Without them the rows still take focus, and only F2 and Escape work.
   */
  gridProps?: {
    role: 'grid';
    'aria-label': string;
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
    onFocus?: (event: React.FocusEvent<HTMLElement>) => void; // every focus inside the list
  };
  /** The annotation whose row is the list's Tab stop. Default: the first. */
  tabStopId?: string | null;
  /** Asked before F2 enters a row: true leaves the key to a shortcut that goes first. */
  takesKeyFirst?: TakesKeyFirst;
  /**
   * Whether there is a tempo, asked when an action button is pressed. While
   * there is one, a button may change the beats of a beat-based annotation,
   * not its seconds alone. Without one, or without this function, it may not
   * change its times. `AnnotationList` passes it.
   */
  hasTempo?: () => boolean;
}
// Removed (#867): onAnnotationUpdate. The id field refuses an empty id and an id another
// annotation has (nothing written; the stored id is shown again).
// The list is a grid (#723): each annotation is a <div role="row"> holding one
// role="gridcell" element, the one that takes focus (tabIndex 0 on the Tab stop's, -1 on
// the others), with aria-selected, data-annotation-id, and aria-current="true" for the
// playing annotation: the default row's item itself, or the cell around what
// renderAnnotationItem returns. The fields and buttons of a row have tabIndex -1 until F2
// moves focus into the row (core's annotationRowKey); Escape inside it, or Enter in a text
// field, gives focus back to the cell (Escape cancels the field's edit: nothing is written). A focused cell has an outline (forced colours:
// FORCED_SYSTEM_COLORS.focusRing).
// The main entry types what it passes as AnnotationTextIntegrationProps (in
// AnnotationIntegration): the same fields, `store` and `playingAnnotationId` included; the
// box it passes is typed AnnotationBoxIntegrationProps, which has `isActive?: boolean` (the
// box is the selected annotation's) and `isPlaying?: boolean` (the playhead is in the box's
// annotation while playing, or the cursor while paused), as AnnotationBox's own props do.
// What makes the two widgets work (#723), which a custom integration must apply:
//   AnnotationBoxIntegrationProps: tabIndex?: 0 | -1 (0 on the lane's Tab stop) and
//     accessibleName?: string (the box's aria-label: label and time range), on the element
//     that takes focus, with role="option", aria-selected={isActive} and
//     data-annotation-id={annotationId}.
//   and touchOptimized?: boolean (a finger drags an edge only after a hold: give the edges
//     core's TOUCH_HOLD_ACTION as `touch-action`, and `none` without it).
//   AnnotationBoxesWrapperIntegrationProps: widgetProps?: { role: 'listbox';
//     'aria-orientation': 'horizontal'; 'aria-label': string; onKeyDown; onFocus }, spread onto
//     the element that holds the boxes.
//   AnnotationTextIntegrationProps: gridProps, tabStopId, takesKeyFirst and hasTempo, as AnnotationTextProps above.
// AnnotationBox (@dawcore/react/annotations) takes the same tabIndex (default -1),
// accessibleName and touchOptimized (default false); its edge handles are out of the Tab order and the accessibility tree
// (tabIndex -1, role="none", aria-hidden). AnnotationBoxesWrapper takes widgetProps. <AnnotationProvider> provides
// it; code of your own provides one with <AnnotationIntegrationContext value={…}>
// (`AnnotationIntegrationContext` and `useAnnotationIntegration` from @dawcore/react).
```

## Effects Hooks

_All effects hooks and factory/definition exports are from `@dawcore/react/tone`_

### useDynamicEffects

```typescript
function useDynamicEffects(fftSize?: number): UseDynamicEffectsReturn;

interface UseDynamicEffectsReturn {
  /**
   * The master chain, in order. Read it with `useActiveEffects(effects)` in
   * the component that draws the rack: this hook does not re-render when the
   * list changes, so a slider step re-renders that component only.
   */
  effects: ValueSource<ActiveEffect[]>;
  /**
   * The effects that can be added: the built-ins, then (in native-context
   * mode) every type registered with `registerEffect()`. Read when the calling
   * component renders, so register custom effects before it does.
   */
  availableEffects: EffectDefinition[];
  /**
   * Adds a built-in effect or a registered custom effect by id. A built-in is
   * in the chain before this returns. A registered type is added once its
   * `prepare` hook has run on the audio context, and requires native-context
   * mode (`configureGlobalContext({ nativeAudioContext: true })`).
   * Resolves with the new entry's instanceId; rejects for an unknown id.
   */
  addEffect: (effectId: string) => Promise<string>;
  /**
   * Hosts a WAM plugin from a module URL and appends it to the master chain.
   * Requires native-context mode — call configureGlobalContext({ nativeAudioContext: true })
   * from @waveform-playlist/playout before any audio initialization.
   * WAM entries render in offline WAV export (re-instantiated on the offline context).
   * Resolves with the new entry's instanceId.
   */
  addWamEffect: (url: string, initialState?: unknown) => Promise<string>;
  /** Live plugin handle for a hosted WAM entry (for GUI mounting via WamEffectGui). */
  getWamPlugin: (instanceId: string) => WamPluginInstance | undefined;
  removeEffect: (instanceId: string) => void;
  /** Set a parameter on the live effect. For a registered custom effect a
   *  value that is not a number is ignored. */
  updateParameter: (instanceId: string, paramName: string, value: EffectParameterValue) => void;
  toggleBypass: (instanceId: string) => void;
  reorderEffects: (fromIndex: number, toIndex: number) => void;
  /**
   * Remove and dispose every effect. An add that is still waiting (a
   * registered effect's `prepare`, a WAM plugin loading) is dropped too: its
   * promise rejects and nothing is appended after the clear.
   */
  clearAllEffects: () => void;
  masterEffects: EffectsFunction;
  /**
   * Returns the effects function for offline rendering (the same function on
   * every call). It rebuilds the chain as it is when the export starts:
   * built-in effects are re-created on the offline context, WAM entries
   * re-instantiated with the live instance's state, registered custom effects
   * prepared and created there; with no active effect it passes the audio
   * straight through. It is async and may reject — a WAV export never
   * silently renders without an effect the live chain has.
   */
  createOfflineEffectsFunction: () => OfflineEffectsFunction;
  analyserRef: RefObject<Analyser | null>;
}

type EffectParameterValue = number | string | boolean;

interface ActiveEffect {
  instanceId: string;
  effectId: string;
  /**
   * 'tone' = built-in Tone.js effect; 'wam' = hosted WAM plugin;
   * 'custom' = a type registered with `registerEffect()` from
   * `@waveform-playlist/core`.
   */
  kind: 'tone' | 'wam' | 'custom';
  /** Module URL for wam entries. */
  url?: string;
  definition: EffectDefinition;
  params: Record<string, EffectParameterValue>;
  bypassed: boolean;
  /**
   * The effect's wet/dry parameter, when it has one. Bypass sets it to 0 and
   * leaves the effect in the chain; an effect without one is bypassed by
   * disconnecting it.
   */
  wetParam?: string;
}
```

The hook does not re-render when the chain changes. Everything it returns keeps its identity for the life of the component (`masterEffects` follows `fftSize`; `availableEffects` is read from the registry each time the calling component renders, not subscribed: register custom effects before the component that shows the picker renders; adding by id does not depend on it). Call the hook once and pass its result down: a second call creates a second, empty chain.

The chains are state: they survive a StrictMode remount, Fast Refresh and a hidden `<Activity>` with their lists and live instances; the hooks run no cleanup on unmount. Add defaults on mount behind a ref guard (an unguarded mount effect adds twice under StrictMode in development). After a real unmount the instances are disposed when the chain is garbage-collected (`FinalizationRegistry`; best effort, not prompt, not guaranteed); call `clearAllEffects()` / `clearTrackEffects(trackId)` to dispose them at a known moment. A clear also drops an add still in flight: its promise rejects with "…aborted: the effects chain was cleared before …". An unmount does not abort an add. If a change cannot be wired (a node on another AudioContext), the previous chain is restored, the new instance is disposed, the list is not changed and the add rejects. A type re-registered while its `prepare` was running is added as the new definition.

### useTrackDynamicEffects

```typescript
function useTrackDynamicEffects(): UseTrackDynamicEffectsReturn;

interface UseTrackDynamicEffectsReturn {
  /**
   * One track's chain, in order. The same source is returned for the same
   * track id. Read it with `useActiveEffects(getTrackEffects(trackId))` in
   * the component that draws that track's effects: this hook does not
   * re-render when a chain changes.
   */
  getTrackEffects: (trackId: TrackId) => ValueSource<TrackActiveEffect[]>;
  /**
   * Adds a built-in effect or a registered custom effect to a track by id. A
   * built-in is in the chain before this returns. A registered type is added
   * once its `prepare` hook has run on the audio context, and requires
   * native-context mode. Resolves with the new entry's instanceId; rejects
   * for an unknown id.
   */
  addEffectToTrack: (trackId: TrackId, effectId: string) => Promise<string>;
  /**
   * Hosts a WAM plugin from a module URL and appends it to a track's chain.
   * Requires native-context mode — call configureGlobalContext({ nativeAudioContext: true })
   * from @waveform-playlist/playout before any audio initialization.
   * WAM entries render in offline WAV export (re-instantiated on the offline context).
   * Resolves with the new entry's instanceId.
   */
  addWamEffectToTrack: (trackId: TrackId, url: string, initialState?: unknown) => Promise<string>;
  /** Live plugin handle for a hosted WAM entry (for GUI mounting via WamEffectGui). */
  getTrackWamPlugin: (trackId: TrackId, instanceId: string) => WamPluginInstance | undefined;
  removeEffectFromTrack: (trackId: TrackId, instanceId: string) => void;
  updateTrackEffectParameter: (
    trackId: TrackId,
    instanceId: string,
    paramName: string,
    value: EffectParameterValue
  ) => void;
  toggleBypass: (trackId: TrackId, instanceId: string) => void;
  reorderTrackEffects: (trackId: TrackId, fromIndex: number, toIndex: number) => void;
  /** Remove and dispose every effect of one track. An add to that track that
   *  is still waiting is dropped too: its promise rejects. */
  clearTrackEffects: (trackId: TrackId) => void;
  /**
   * The effects function of a track. The same function is returned for the
   * same track id. Pass this function itself to `useToneAdapter`:
   * `useToneAdapter({ trackEffects: getTrackEffectsFunction })`.
   */
  getTrackEffectsFunction: (trackId: TrackId) => TrackEffectsFunction;
  /**
   * Returns a track's effects function for offline rendering (the same
   * function for the same track id). It rebuilds the chain as it is when the
   * export starts; with no active effect it passes the audio straight through.
   * It is async and may reject — a WAV export never silently renders without
   * an effect the live chain has.
   */
  createOfflineTrackEffectsFunction: (trackId: TrackId) => OfflineTrackEffectsFunction;
  /**
   * The effects that can be added: the built-ins, then (in native-context
   * mode) every type registered with `registerEffect()`. Read when the calling
   * component renders, so register custom effects before it does.
   */
  availableEffects: EffectDefinition[];
}

/** An entry of a track's chain. The same shape as a master-chain entry. */
type TrackActiveEffect = ActiveEffect;
```

### useActiveEffects

```typescript
/**
 * The effects of one chain, as React state: `effects` from
 * `useDynamicEffects()`, or `getTrackEffects(trackId)` from
 * `useTrackDynamicEffects()`. The calling component re-renders when that
 * chain changes (an effect added, removed, moved, bypassed, or a parameter
 * set), so call it in the component that draws the chain, not at the root of
 * the page.
 */
function useActiveEffects(effects: ValueSource<ActiveEffect[]>): ActiveEffect[];

// const activeEffects = useActiveEffects(effects);                    // master chain
// const trackEffects = useActiveEffects(getTrackEffects(trackId));    // one track
```

### Effect definitions and instances

```typescript
type ParameterType = 'number' | 'select' | 'boolean';

interface EffectParameter {
  name: string;
  label: string;
  type: ParameterType;
  min?: number;
  max?: number;
  step?: number;
  default: number | string | boolean;
  unit?: string;
  options?: { value: string | number; label: string }[];
}

/** The categories the built-in effects use. */
type BuiltInEffectCategory =
  | 'delay'
  | 'reverb'
  | 'modulation'
  | 'distortion'
  | 'filter'
  | 'dynamics'
  | 'spatial'
  | 'wam';

/** The known names, or any other string. */
type EffectCategory = BuiltInEffectCategory | (string & {});

interface EffectDefinition {
  id: string;
  name: string;
  /**
   * The built-in effects use the listed categories and WAM plugins use
   * `'wam'`; a registered custom effect may name any category of its own.
   */
  category: EffectCategory;
  description: string;
  parameters: EffectParameter[];
}

interface EffectInstance {
  /** Where the chain connects into the effect. */
  input: ToneAudioNode | AudioNode;
  /** Where the chain continues from. The same node as `input` for a Tone.js
   *  effect or a WAM plugin; a registered custom effect may have two. */
  output: ToneAudioNode | AudioNode;
  id: string;
  instanceId: string;
  dispose: () => void;
  setParameter: (name: string, value: number | string | boolean) => void;
  getParameter: (name: string) => number | string | boolean | undefined;
  connect: (destination: InputNode) => void;
  disconnect: () => void;
}

interface CustomEffectInstance extends EffectInstance {
  kind: 'custom';
  /** What the registered definition's `create` returned. */
  native: NativeEffectInstance; // from @waveform-playlist/core
}

/**
 * The effects that can be added right now: the built-in effects, followed by
 * every registered custom effect when the app is in native-context mode (a
 * registered effect cannot be added without it). Returns the same array until
 * that set changes, so it is safe to read during render. It is a read, not a
 * subscription: a type registered later appears the next time this is called.
 */
function getAvailableEffects(): EffectDefinition[];

/** Create a registered effect on `audioContext`. The type's `prepare` hook
 *  must already have run on that context (`ensureEffectPrepared` from core). */
function createCustomEffectInstance(
  type: string,
  audioContext: BaseAudioContext,
  params?: Record<string, number | string | boolean>
): CustomEffectInstance;
```

### Effect registry (`@waveform-playlist/core`)

_Shared by `<daw-editor>` and the React effects hooks: one `registerEffect()` call serves both. The registry state lives on `globalThis`, so two installed copies of core share it. `@dawcore/components` no longer exports `registerEffect`, `getEffectDefinitions`, `createEffectInstance` or the definition types (the other functions here are new); importing it still registers its `native-*` built-ins, each only if that name is not already registered. In React a registered type is added with `addEffect(id)` / `addEffectToTrack(trackId, id)` and requires native-context mode (`configureGlobalContext({ nativeAudioContext: true })`); `prepare` is awaited by `addEffect` on the live context and by WAV export on the offline context. With `<daw-editor>`, call `await editor.prepareEffect(type)` before the synchronous `addEffect()`._

```typescript
function registerEffect(type: string, definition: NativeEffectDefinition): void;
/** Remove a registered type. Returns whether it was registered. Effects
 *  already created from it keep working. */
function unregisterEffect(type: string): boolean;
/** A copy — mutating the returned map does not affect the registry. */
function getEffectDefinitions(): Map<string, NativeEffectDefinition>;
/** Run a type's `prepare` hook for one context, once. A failed run is retried
 *  by the next call. Resolves immediately without a hook or for unknown types. */
function prepareEffect(type: string, audioContext: BaseAudioContext): Promise<void>;
/** Whether `type` has a prepare hook that has not completed on this context
 *  for its current definition. */
function needsPrepare(type: string, audioContext: BaseAudioContext): boolean;
/** Await a type's preparation until it holds for the definition registered now. */
function ensureEffectPrepared(type: string, audioContext: BaseAudioContext): Promise<void>;
/** Throws for an unknown type. A `create` throw on a context where the type's
 *  `prepare` has not completed is rethrown with a hint (original in `cause`).
 *  An instance whose initial `applyParams` throws is disposed before the
 *  error is rethrown. */
function createEffectInstance(
  type: string,
  audioContext: BaseAudioContext,
  params?: Record<string, number>
): CreatedNativeEffect;

/** Range/display metadata for one effect parameter. */
interface EffectParamDef {
  min: number;
  max: number;
  step?: number;
  /** 's', 'ms', 'Hz', 'dB', '%' … */
  unit?: string;
  /** Display name for a parameter panel. Defaults to the parameter's key. */
  label?: string;
}

/**
 * A live, wired effect. `input`/`output` are the chain attachment points
 * (the same node for single-node effects). `applyParams` updates AudioParams
 * in place — the chain never rebuilds for parameter changes.
 *
 * The host owns every connection OUT of `output`: when it rewires the chain
 * it disconnects all of them. Do not connect `output` to anything inside the
 * effect (a feedback path, say); take such a tap from a node before it.
 */
interface NativeEffectInstance {
  input: AudioNode;
  output: AudioNode;
  applyParams: (params: Record<string, number>) => void;
  dispose?: () => void;
  /** Serializable snapshot of plugin-internal state (WAM getState). */
  getState?: () => Promise<unknown>;
  /** Builds the plugin's own GUI element (WAM createGui). */
  createGui?: () => Promise<HTMLElement>;
  /** Releases a GUI element previously built by `createGui` (WAM destroyGui). */
  destroyGui?: (gui: HTMLElement) => void;
  /** Parameter metadata for the generic fallback panel (WAM getParameterInfo). */
  getParameterInfo?: () => Promise<unknown>;
  /** Current parameter values for the same panel (WAM getParameterValues). */
  getParameterValues?: (normalized?: boolean) => Promise<unknown>;
}

/** A registered effect type. `create` must work on any BaseAudioContext so
 *  the same definitions serve offline rendering. */
interface NativeEffectDefinition {
  label: string;
  category: string;
  defaults: Record<string, number>;
  params: Record<string, EffectParamDef>;
  /** Name of the wet/dry param, when the effect has one. Bypass zeroes it
   *  (storing the original); effects without one are bypassed by disconnection. */
  wetParam?: string;
  /** Optional async setup that must finish before `create` can run on a given
   *  context — typically `audioContext.audioWorklet.addModule(url)`. Runs once
   *  per context, including the OfflineAudioContext of every export. Must be
   *  safe to run more than once on the same context. */
  prepare?: (audioContext: BaseAudioContext) => Promise<void>;
  create: (audioContext: BaseAudioContext, params: Record<string, number>) => NativeEffectInstance;
  /**
   * Set by a host library on the effects of its own catalogue (dawcore's
   * `native-*`), never by an app. A host lists its own catalogue plus what
   * the app registered: the React effect picker leaves these out. The effect
   * can still be added by id anywhere.
   */
  builtIn?: boolean;
}

/** Result of creating an effect via the registry. */
interface CreatedNativeEffect {
  instance: NativeEffectInstance;
  params: Record<string, number>;
  wetParam?: string;
}
```

---

## WAM Plugins (`@dawcore/wam` + native AudioContext mode)

_Native-context management is from `@waveform-playlist/playout`. `WamEffectGui`/`WamEffectInstance` are from `@dawcore/react/tone`. See the [WAM Plugins guide](/docs/wam-plugins)._

```typescript
interface AudioContextOptions {
  /** Create the global context around a native AudioContext (required for WAM 2.0
   *  hosting). Falls back to the default context on browsers missing AudioListener
   *  AudioParams (Firefox). */
  nativeAudioContext?: boolean;
  sampleRate?: number;
  latencyHint?: AudioContextLatencyCategory | number;
}

function configureGlobalContext(options: AudioContextOptions): number;

/** Whether this browser can run Tone.js on a raw native AudioContext (false on Firefox). */
function supportsNativeContextMode(): boolean;

/** True when the global context wraps a native AudioContext (WAM-capable). */
function isNativeGlobalContext(): boolean;

/** Effects wiring hooks consumed by dawcore's EffectsManager. All hooks require
 *  native-context mode. */
interface ToneEffectsTransport {
  /** Pre-fader track insert: clips → input … output → volume → pan → mute. */
  connectTrackEffects(trackId: TrackId, input: AudioNode, output: AudioNode): void;
  disconnectTrackEffects(trackId: TrackId): void;
  connectMasterOutput(node: AudioNode): void;
  disconnectMasterOutput(): void;
  readonly masterOutputNode: AudioNode;
}

// On ToneAdapter (createToneAdapter() return type):
//   readonly transport: ToneEffectsTransport;
//   setSoundFontCache(cache: SoundFontCache | undefined): void;
//   prepareMidiRender(track): MidiRender | null; // the MIDI of an export (engine's PlayoutAdapter)
//   outputLatency?: number | undefined; roundTripLatency?: number | undefined; // seconds, as the options; settable, undefined = not given
//   readonly contextOutputLatency?: number; // the browser's figure (audioContext.outputLatency is undefined on Tone's default context)

interface ToneAdapterOptions {
  outputLatency?: number | undefined; // with roundTripLatency: LatencyOptions (core, below)
  roundTripLatency?: number | undefined;
  effects?: EffectsFunction; // master chain
  trackEffects?: (trackId: TrackId) => TrackEffectsFunction | undefined; // asked per track build
  soundFontCache?: SoundFontCache; // MIDI through SoundFont samples
  /** Ticks per quarter note: a whole number from 1 to 2^53 - 1 (default 192,
   *  Tone.js native; null is read as not given). Any other value throws, with
   *  the rule and the error text of the native Transport constructor (core's ppqnProblem). It is
   *  the PPQ of Tone.getTransport(), for your own Tone.js parts: with 480, "480i" is a beat. The
   *  song is in beats and does not depend on it. Not given, Tone's PPQ is left as it is. */
  ppqn?: number;
}
function createToneAdapter(options?: ToneAdapterOptions): ToneAdapter;

/** From @waveform-playlist/core: the latencies an app gives an adapter, in seconds. */
interface LatencyOptions {
  outputLatency?: number | undefined; // the output alone: the playhead waits for it, and a take without a round trip skips it
  roundTripLatency?: number | undefined; // output and input together, without the look-ahead: takes and their preview only
}
/** From @dawcore/transport: new NativePlayoutAdapter(audioContext, options?). The adapter has both
 *  latencies as settable properties too. */
interface NativePlayoutAdapterOptions extends TransportOptions, LatencyOptions {}
/** From core: how both adapters hold what the app gave. Settable; undefined is not given; a value that
 *  is not a finite number of 0 or more (isLatency) counts as not given, with one warning per name. */
class GivenLatencies implements LatencyOptions {
  constructor(owner: string, given?: LatencyOptions | null); // owner: the adapter, as the warnings name it
  outputLatency: number | undefined;
  roundTripLatency: number | undefined;
}
function isLatency(value: unknown): value is number;
function latencySamples(seconds: number, sampleRate: number): number; // whole samples, rounded down; 0 for a latency or rate that is not above 0

/** The offline context of a WAV export (Tone's OfflineContext with a clock that a hidden tab does not
 *  slow down), for @dawcore/react's renderer. renderAudio(seconds) runs it. */
function createExportOfflineContext(
  channels: number,
  frames: number,
  sampleRate: number
): ExportOfflineContext;
```

```typescript
// From @dawcore/react/tone

interface WamEffectInstance extends EffectInstance {
  kind: 'wam';
  plugin: WamPluginInstance; // from @dawcore/wam
  url?: string;
}

interface WamEffectGuiProps {
  /** Live plugin handle from getWamPlugin/getTrackWamPlugin. */
  plugin: WamPluginInstance | undefined;
  className?: string;
}

function loadWamModule(): Promise<typeof import('@dawcore/wam')>;
```

```typescript
// From @dawcore/wam: a plugin library manifest and a plugin's descriptor.json
function fetchWamLibrary(
  manifestUrl: string,
  options?: FetchWamLibraryOptions
): Promise<WamLibraryResult>;
function fetchWamDescriptor(
  pluginUrl: string,
  options?: FetchWamDescriptorOptions
): Promise<WamDescriptorInfo | null>;

interface FetchWamLibraryOptions {
  fetchFn?: WamManifestFetch; // a fetch of the app's own; receives { signal } when a signal was given; not timed
  baseUrl?: string; // what relative plugin URLs resolve against (default: manifestUrl)
  signal?: AbortSignal; // rejects with its reason
  stallTimeout?: number; // the default fetch: ms without data (default 30000; Infinity: no limit); not above 0 throws
}
interface FetchWamDescriptorOptions {
  fetchFn?: WamManifestFetch;
  signal?: AbortSignal; // rejects with its reason (not null)
  stallTimeout?: number; // a descriptor that stalls gives null, as one that cannot be read
}
type WamManifestFetch = (
  url: string,
  init?: { signal?: AbortSignal }
) => Promise<WamManifestResponse>;
interface WamManifestResponse {
  ok: boolean;
  status: number;
  statusText: string;
  json(): Promise<unknown>;
}
// fetchWamLibrary passes a TimeoutError (a stalled manifest) and the abort's reason on as they are, not wrapped,
// also when the abort lands while a fetchFn's json() reads the body. Its messages name the manifest without
// its query string, fragment or credentials; a response that is not ok:
// "[waveform-playlist] fetchWamLibrary: Failed to fetch <url>: <status>".
// Loading a plugin's module (import() of its URL) has no time limit: the import is not timed and cannot be cancelled.
```

---

## Editing Hooks

### useAnnotationDragHandlers

```typescript
type AnnotationPreviewHandle = ValueSourceHandle<AnnotationData[] | null>; // from @waveform-playlist/core

function useAnnotationDragHandlers(options: {
  /** usePlaybackControls().annotationStore. Without a store the handlers do nothing. */
  store: AnnotationStore | undefined;
  axis: TimelineAxis; // where the annotations are drawn: useTimelineAxis()
  /** How far an end may be moved, in seconds; `Infinity` for no end but the
   *  last time below 2^22 s, the limit of an annotation's times (core's
   *  `updateAnnotationBoundaries`, #1141). The multitrack views pass `Infinity`
   *  (#851); `<MediaElementWaveform />` passes the audio's length. */
  duration: number;
  linkEndpoints: boolean;
  preview?: AnnotationPreviewHandle; // `annotationPreview` from usePlaybackControls() (either provider)
  // The edge snaps with the `snap` of the ClipInteractionOptions / ClipInteractionProvider above the caller.
}): {
  onDragStart: (event: DragStartEvent) => void;
  onDragMove: (event: DragMoveEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
};

// The annotations to draw: the previewed ones while an edge is dragged, else `annotations`.
function useAnnotationsWithPreview(
  annotations: readonly AnnotationData[],
  preview: AnnotationPreviewHandle
): readonly AnnotationData[];

/** The keys of an annotation widget (#723): a lane or a list of annotations that takes
 *  focus. Installs no listener: give `onKeyDown` to the widget's element, and tabIndex 0 to
 *  the item whose annotation id is `tabStopId` (-1 to the others), with the id in its
 *  `data-annotation-id`. A key moves the selection, and focus moves to the item it selects.
 *  `<WaveformAnnotationBoxes>` (a listbox) and `<AnnotationList>` (a grid) use it. */
function useAnnotationKeyboardControls(options: {
  /** usePlaybackControls().annotationStore. The keys read it; a boundary key changes the
   *  active annotation, found by id, in the store's list when the key is pressed.
   *  Without a store there is nothing to select or move. */
  store: AnnotationStore | undefined;
  activeAnnotationId: string | null;
  onActiveAnnotationChange?: (id: string | null) => void; // without it the selection keys are off
  /** How far an end may be moved, in seconds; `Infinity` for no end but the
   *  last time below 2^22 s, the limit of an annotation's times. The library's
   *  lane and list pass the edge drag's limit: the end of the audio under
   *  MediaElementProvider, Infinity under WebAudioProvider (the multitrack timeline
   *  has no end, #851). */
  duration: number;
  linkEndpoints: boolean;
  /** Whether the boundary keys ([ ] { }) move the selected annotation's edges. Default false. */
  editable?: boolean;
  /** Key combinations the app's own shortcuts use: an annotation key leaves a matching key
   *  press alone. The shortcuts of a <KeyboardShortcuts> mounted under the same provider (its
   *  additionalShortcuts, and Stop while playing or recording) go first without being listed here. */
  reservedBindings?: readonly KeyBinding[];
  /** Another key per annotation action; a remapped action loses its default keys. */
  shortcuts?: AnnotationShortcutMap | null;
  /** The views' scrolling elements: usePlaybackControls().getScrollContainers
   *  (the lane and the list pass it). A navigation key (arrows, Home, End), or
   *  a call of a returned select… function, centres the annotation it selects (as far as
   *  the scroll range allows) in each view where it is not fully in view; a call of the
   *  returned scrollToAnnotation(id) scrolls the same way. `null` entries are skipped. Read
   *  when it scrolls: the latest function is called, so an inline one rebuilds nothing.
   *  Nothing else scrolls: playback, a click, a boundary key, a store change, a zoom (#824). */
  getScrollContainers?: () => readonly (HTMLElement | null)[];
  /** Plays an annotation: Enter (the annotation at the Tab stop), and the returned
   *  playActiveAnnotation (the selected one). Pass usePlaybackControls().playAnnotation
   *  (either provider), which selects and plays it with the provider's continuous play.
   *  Without it, Enter selects the annotation. */
  onPlay?: (annotation: AnnotationData) => void;
  axis?: TimelineAxis; // default: the provider's (useTimelineAxis())
}): {
  /** The widget's key handler; one identity for the hook's life. */
  onKeyDown: (event: React.KeyboardEvent<HTMLElement> | KeyboardEvent) => void;
  /** For the same element: tells the hook it is the widget, so that when the focused annotation
   *  is removed focus moves to the next one (else the previous), the Tab stop while nothing is selected, and
   *  a renamed one keeps focus under its new id (an id still listed, as in a swap, keeps it).
   *  Without it focus is not moved. One identity. */
  onFocus: (event: React.FocusEvent<HTMLElement>) => void;
  /** The Tab stop: the selected annotation, else the one selected last (while it is in the
   *  list), else the first; null without annotations. */
  tabStopId: string | null;
  moveStartBoundary: (delta: number) => void;
  moveEndBoundary: (delta: number) => void;
  selectPrevious: () => void;
  selectNext: () => void;
  selectFirst: () => void;
  selectLast: () => void;
  clearSelection: () => void;
  scrollToAnnotation: (annotationId: string) => void;
  playActiveAnnotation: () => void;
  /** The annotation actions that apply to the selection now (selection keys with
   *  annotations; Escape and Enter with one selected; the boundary keys with one selected
   *  when `editable`), for a shortcut list of your own. Its Enter plays the selected
   *  annotation; the widgets' Enter plays the focused one. */
  shortcuts: KeyboardShortcut[];
};
// Removed (#723): the options `enabled` (the hook no longer listens on the window) and
// `continuousPlay` (onPlay gets the annotation; playAnnotation applies the provider's
// continuous play). `onPlay` was (startTime, duration?) => void.
// Removed (#867) from both hooks: the options `annotations` and `onAnnotationsChange`.
// Removed (#803) from useAnnotationKeyboardControls: the option `scrollContainerRef`
// (replaced by `getScrollContainers`).
```

Each move is worked out over the store's current list with the bounds (`start` and `end`; in a beat-based list `startBeat` and `endBeat`, and the seconds follow) of every annotation the drag has touched on top (kept also for one moved back to where it was). With `preview`, each move is published to it (the built-in annotation boxes and list follow it, so a change made elsewhere during the drag shows at once) and the store is written once, on release: the touched bounds, by id, onto the store's list as it is then. The preview ends at the release; `onDragEnd`, which stores it, may be called later with that event, until the next drag is released, not cancelled (a call for any other drag changes nothing), or not at all, and then the annotations stay as they were. Without it, every move writes all the touched bounds. A cancelled drag (Escape) writes nothing with `preview`; without it the touched annotations' drag-start bounds are written back by id. The drag ends, writing nothing more and clearing the preview, when the dragged annotation leaves the store or gets other times from the app, when `store` becomes another store, on unmount, or when a `useDragDropMonitor` handler of the app throws at the release, before `onDragEnd` is called. Another zoom, `editable` switched off, a release while the page hides the box, and under `WebAudioProvider` a tempo change and an engine that leaves cancel it. `WaveformAnnotationBoxes` calls this hook itself, with the preview, inside its own `DragDropProvider`: call it only for a row of boxes you draw yourself.

### useClipDragHandlers

```typescript
function useClipDragHandlers(options?: UseClipDragHandlersOptions): {
  onDragStart: (event: DragStartEvent) => void; // DragStartEvent, DragMoveEvent, DragEndEvent: @dnd-kit/abstract
  onDragMove: (event: DragMoveEvent) => void;
  onDragEnd: (event: DragEndEvent) => void;
};

interface UseClipDragHandlersOptions {
  /** Optional snap function for boundary trims — snaps a sample position to nearest grid line */
  snapSamplePosition?: (samplePos: number) => number;
}
```

Reads the provider's arrangement (`useArrangement()`) and axis (`useTimelineAxis()`): throws outside `WebAudioProvider` and under `MediaElementProvider` (#812 removed the options `tracks` and `engineRef`, #828 `samplesPerPixel`). A move is one `arrangement.moveClip()` on drop and a trim one `arrangement.trimClip()` on release: each is one undo step, and neither opens a transaction. A move, trim or split made while no engine is attached (before the first build, during a rebuild) is kept, and the next engine plays it. While a trim handle is dragged, each move is constrained by `arrangement.constrainTrimDelta` and drawn as a preview of the dragged clip only (the preview is internal: no exported hook or context reads it); the tracks do not change until the release. Escape (`event.canceled`) clears the preview and changes nothing. From the start of a clip's drag to its release (or the unmount of the component that holds the handlers) `useEditorControls().undo()` / `redo()` do nothing (#848). A setup that calls `onDragStart` must also call `onDragEnd`, which makes the change: without it the clip stays as it was, its preview goes and undo works again. It may be called later, after a dialog for example, with the event of the release: it then commits what was released, in seconds and once, whatever the zoom is by then. That holds until the next drag is released; one that is cancelled does not count. A call for any other drag changes nothing and leaves the drag under way alone (with a warning in development). A move or a trim commits the clip and track picked up at drag start, by their ids (also if the row moves or other clips change position during the drag); a move whose clip is no longer among the track's loaded clips at the drop is dropped with a console warning; `clipIndex` of the drag data is not read. The drag data carries `trackId`, the id of the clip's track, for every clip `<WaveformTracks>` draws: the hook, `ClipCollisionModifier` and the track selection of `ClipInteractionProvider` find the track by it, and by `trackIndex` only for data that has none. The draggable ids are `clip/<trackId>/<clipId>`, `clip-boundary-left/<trackId>/<clipId>` and `clip-boundary-right/<trackId>/<clipId>` (each part `encodeURIComponent`-encoded). A clip still loading has no handles. Collision detection is handled separately by `ClipCollisionModifier` (passed to DragDropProvider's `modifiers` prop; give it the arrangement, so a move stops where the drop does). The move of a MIDI clip is drawn through the same preview: it keeps its beats, so over another tempo it has another length (`<Clip drawsOwnMove>` leaves dnd-kit's own movement off). Pass `onDragMove` to DragDropProvider as it is, or hand on both of its arguments: without the second the preview is one pointer move behind (the drop is not). Within one provider mount (the arrangement and the provider's trim preview do not change then) `onDragStart` keeps its identity, `onDragMove` and `onDragEnd` change with the axis (a zoom, a tempo change, the sample rate).

### useDragSensors

```typescript
function useDragSensors(options?: DragSensorOptions): PluginDescriptor[];

interface DragSensorOptions {
  touchOptimized?: boolean; // default false — all pointers use distance activation (mouseDistance)
  touchDelay?: number; // default core's TOUCH_HOLD_DELAY (250ms; only when touchOptimized)
  touchTolerance?: number; // default core's TOUCH_HOLD_TOLERANCE (5px; only when touchOptimized)
  mouseDistance?: number; // px a drag starts past; default core's DRAG_THRESHOLD (3)
}
```

Returns configured PointerSensor descriptors for DragDropProvider's `sensors` prop. Default mode uses distance-based activation for all pointer types. Touch-optimized mode uses delay-based activation for touch and distance-based for mouse/pen: `onDragStart` comes at the end of the hold, and the first `onDragMove` once the finger has moved more than core's `DRAG_THRESHOLD` (3 px; not `mouseDistance`) from its press and from where the hold ended (`movesHeldItem`). The distance of a clip, a trim handle or an annotation edge (drag data with a `clipId` or an `annotationId`) is counted along the timeline only; any other draggable's (a track's grip) in every direction. While a trim handle or an annotation's edge is held, the view does not scroll: neither with playback nor at its border. Call the hook below the provider; dnd-kit's own `PointerSensor` does not do this.

### useProviderGatedDragRefs

```typescript
import { useProviderGatedDragRefs } from '@dawcore/react/ui';

function useProviderGatedDragRefs(): (
  ref: (element: Element | null) => void
) => (element: Element | null) => void;

// const { ref, handleRef } = useDraggable({ id });
// const gate = useProviderGatedDragRefs();
// <div ref={gate(ref)}><button ref={gate(handleRef)}>Grip</button></div>
```

Hands a draggable's elements to dnd-kit only once a `DragDropProvider` is above it. With none, `useDraggable` and `useSortable` register with @dnd-kit/react's module default manager, whose `Accessibility` plugin describes a keyboard drag, sets `aria-pressed` and `aria-grabbed` on a part nothing can drag. `gate(ref)` wraps a ref of `useDraggable` / `useSortable` (the same wrapper for the same ref); elements wait until the provider is confirmed, a microtask after the component's effects, and are then handed over in the order React attached them. The clip parts of `Clip` and the track reorder grip use it. It tells a provider by the renderer `DragDropProvider` gives its manager (@dnd-kit/react exports no context); a test that reads `manager.registry` right after rendering waits for the hand-over.

### ClipCollisionModifier

```typescript
class ClipCollisionModifier extends Modifier {
  static configure(options: {
    arrangement: Pick<Arrangement, 'getTracks' | 'musicalTime'>; // Required: useArrangement()
    axis: TimelineAxis; // Required: useTimelineAxis()
  }): PluginDescriptor;
}
```

Collision detection modifier for clip moves — constrains horizontal drag to prevent overlapping clips, with the engine's `constrainClipDrag`, as `moveClip` does on the drop. It reads the arrangement's tracks and tempo at every move: a clip still loading is a neighbour where its length is known and at its start where it is not, and a MIDI clip is judged in beats. Without an `arrangement` or an `axis` the drag is not constrained, with a console warning. Passed to DragDropProvider's `modifiers` array alongside `RestrictToHorizontalAxis`; the arrangement keeps its identity, so a memoised `modifiers` array is not rebuilt on every edit.

### SnapToGridModifier

```typescript
interface SnapToGridOptions {
  /**
   * Snaps an absolute timeline position, in samples of the view, to the grid
   * and returns the snapped position. `useSnapFunction(value)` returns the
   * library's snap for a snap value; an app can pass any function of that
   * shape (core's `snapSampleToStep` and `snapSampleToBeats` help compose one). The modifier reads it on every
   * move: an app that builds its own keeps the function's identity (`useMemo`
   * or `useCallback`), so the modifiers array it hands to the drag provider is
   * not rebuilt on every render.
   */
  snap: (samplePosition: number) => number;
  axis: TimelineAxis; // useTimelineAxis(); the samples of `snap` are at axis.sampleRate
}

class SnapToGridModifier extends Modifier {
  static configure(options: SnapToGridOptions): PluginDescriptor;
}
```

Snap-to-grid modifier for clip moves, by the `snap` function it is given: `useSnapFunction(value)` (next) for the built-in snap of a `SnapTo` value, or your own (see [Rulers, viewport and snaps](#rulers-viewport-and-snaps-waveform-playlistcore) for core's snaps to compose with). Snaps the clip's absolute timeline position to the grid (not the drag delta). The same function can be `useClipDragHandlers`' `snapSamplePosition`, so trims snap alike. Skips boundary trims (handled separately by `useClipDragHandlers`). Compose: snap first, then `ClipCollisionModifier` constrains the snapped position.

### useSnapFunction

```typescript
import { useSnapFunction } from '@dawcore/react';
import type { SnapTo } from '@waveform-playlist/core';

/**
 * The snap a drag uses for a snap value, as `ClipInteractionProvider` builds
 * it: give it to `SnapToGridModifier` and `useClipDragHandlers` in a drag
 * setup of your own. A `SnapTo` value is resolved from the zoom, the sample
 * rate, the ruler that is drawn (`'smart'` follows it) and the tempos and time
 * signatures of the song (the musical values); a function is returned as it is.
 * `undefined` is no snap: `'off'`, `null`, `undefined`, a value that is not a
 * `SnapTo` (with a development warning), and `'smart'` at a zoom where the
 * ruler draws no step. The function changes only when one of its inputs
 * does. Works under either provider; throws outside one.
 */
function useSnapFunction(value: SnapTo | SnapFunction | null | undefined): SnapFunction | undefined;
```

The function it returns rounds to a whole sample (not on even bars, where a beat need not be on one). It reads `useTimelineAxis()` and `useBeatsAndBars()`, so it works under `WebAudioProvider` and `MediaElementProvider` alike. A musical value goes to the beats of the song, through all its tempos and time signatures, in either `scaleMode`. The warning is given once per value for the page, whichever component reads it, in development builds only.

### useClipSplitting

```typescript
function useClipSplitting(): UseClipSplittingResult; // no options: tracks and engineRef removed (#812), samplesPerPixel (#828)

interface UseClipSplittingResult {
  splitClipAtPlayhead: () => boolean;
  splitClipAt: (clipId: ClipId, splitTime: number) => boolean; // the clip on whichever track holds it
}
```

Each split is one `arrangement.splitClip()` on the provider's arrangement (`useArrangement()`), at the exact time given or of the playhead, whatever the zoom: an undo step, kept with no engine attached. Throws outside `WebAudioProvider` and under `MediaElementProvider`. `splitClipAt` takes the clip's id (the clip on whichever track holds it) and returns `false`, changing nothing, for a clip id that is not in the arrangement, for a clip still loading, and for a split point outside the clip or too close to an edge (with a console warning); otherwise `true`, also with no engine, and also when the playout adapter threw on the split (the split stands; `onAdapterError`). In the rare case that the id generated for the new right half is already a clip's, the arrangement refuses the split: a console warning, and `false`.

---

## MIDI (`@dawcore/midi`)

Load and parse MIDI files into tracks with `midiNotes` (in quarter notes) and the file's tempos and time signatures, for piano roll visualization and SoundFont/PolySynth playback. `@dawcore/midi` is framework-agnostic: it has the parser and the plain functions `loadMidiTracks` and `addMidiTracks`, no React hook and no peer dependency. It replaces `@waveform-playlist/midi`, which is no longer published (upgrade guide: "`@waveform-playlist/midi` is replaced by `@dawcore/midi`"; `useMidiTracks` was removed: "`useMidiTracks` is removed: load with `loadMidiTracks`").

### loadMidiTracks

A function, not a hook: no React state, no loading flags.

```typescript
function loadMidiTracks(
  src: string | File | Blob, // a URL, or the file itself
  options?: LoadMidiTracksOptions
): Promise<LoadedMidi>;

interface LoadedMidi {
  readonly tracks: readonly NewTrack[]; // One per MIDI track that has notes, in file order
  readonly musicalTime: MusicalTime; // The file's tempos and time signatures, in quarter notes from its own beginning, whatever the start
  readonly durationBeats: number; // Where the last note of the file ends, in quarter notes from its beginning
  readonly name: string; // From the file's header, or ''
}

interface LoadMidiTracksOptions {
  flatten?: boolean; // Merge all MIDI tracks of the file into one (default false)
  start?: number; // Clip position in seconds, 0 or more (default 0; null is not given)
  duration?: number; // Clip duration in seconds, above 0 (default: to the end of the track's last note, at the song's tempo; null is not given)
  // A start or duration that is not a finite number rejects with a TypeError (a numeric
  // string included), one out of range with a RangeError, before anything is fetched or read
  name?: string; // Names the track and its clip when the file yields exactly one track; several tracks keep their own MIDI names
  signal?: AbortSignal; // An aborted signal rejects with the signal's reason
  stallTimeout?: number; // A URL: ms the fetch may go without receiving data (default 30000; Infinity: no limit). A File or Blob is not timed
}
```

Each track has `kind: 'midi'`, and every call makes new track and clip ids. To play them under `WebAudioProvider`, call `addMidiTracks(arrangement, loaded, { undoable: false })` for the page's own content (no Undo takes it out; leave the option out for a file the user drops or picks), and render the provider after that (its ready waits only for the files its clips name, not for your load). A URL that does not answer with an OK status rejects with `Failed to fetch <url>: <status>`, with the status text after the code when there is one (`Failed to fetch /missing.mid: 404 Not Found`) and the URL without its query string, fragment or credentials; a URL that receives no data (no response, or no new bytes) for `stallTimeout` rejects with an `Error` named `'TimeoutError'` (`No data arrived from /song.mid for 30 s`); data that is not a MIDI file rejects with `parseMidiFile: invalid or corrupt MIDI data (<n> bytes): …`.

### loadMidiSource

```typescript
// The createArrangement() / useCreateArrangement option that loads the MIDI files clips name
function loadMidiSource(
  src: string | Blob,
  context: LoadMidiSourceContext
): Promise<{
  readonly tracks: readonly Pick<ParsedMidiTrack, 'name' | 'notes' | 'channel' | 'programNumber'>[];
}>;

interface LoadMidiSourceContext {
  signal: AbortSignal;
  stallTimeout?: number; // A URL: ms the fetch may go without receiving data (default 30000)
}
```

A clip `{ kind: 'midi', id, src, midiTrack }` on a MIDI track plays one track of the file; the tempos of the file are not read.

### addMidiTracks / takeMidiTempos

```typescript
function addMidiTracks(
  arrangement: MidiArrangement, // createArrangement(), useCreateArrangement(), useArrangement()
  loaded: Pick<LoadedMidi, 'tracks' | 'musicalTime'>,
  options?: AddMidiTracksOptions
): void;

function takeMidiTempos(
  arrangement: Pick<MidiArrangement, 'getTracks' | 'musicalTime' | 'setMusicalTime'>,
  loaded: Pick<LoadedMidi, 'tracks' | 'musicalTime'>, // its clips say where the file is in the song
  options?: AddMidiTracksOptions
): boolean; // false when the song keeps its own; always true for 'replace'

interface AddMidiTracksOptions {
  undoable?: boolean; // Default: undo steps, one for the tracks and, before it, one for the tempos when the song takes them. false: none
  musicalTime?: MidiMusicalTimeChoice; // Default 'ifUnset'; left out, a console warning says so when the file sets a tempo where a song with tracks has another. Another value throws a RangeError
}

// 'ifUnset': a song with no tracks takes the tempos and the time signatures it has not set, each on their own; one with tracks keeps its own
// 'replace': any song takes both, in place of its own: 120 bpm or 4/4 where the file has none
// 'region': any song takes both only where the file plays, up to the end of the bar its last note ends in; then its own tempo and time signature come back.
//   The time signatures only when the file starts on a bar line of the song and the song's later ones stay on theirs (else one console warning)
// 'keep': no song does
type MidiMusicalTimeChoice = 'ifUnset' | 'replace' | 'region' | 'keep';

// What addMidiTracks uses of an arrangement
interface MidiArrangement {
  readonly musicalTime: MusicalTime;
  readonly inTransaction?: boolean;
  getTracks(): readonly { readonly id: string }[];
  addTrack(track: NewTrack, options?: { undoable?: boolean }): void;
  removeTrack(trackId: string, options?: { undoable?: boolean }): void;
  setMusicalTime(time: MusicalTime, options?: { undoable?: boolean }): void;
  beginTransaction(): void;
  commitTransaction(): void;
  abortTransaction(): void;
}
```

`addMidiTracks` adds the tracks, and gives the song the file's tempos and time signatures as `musicalTime` says. The notes follow the song's tempo either way. An undo takes back the tracks, which it can while the song plays, and the next one the tempos (at rest only). All or nothing: when a track or the tempos are refused (another tempo needs the song at rest), or the adapter throws, the arrangement is as before and the error is thrown. In a transaction the app has open, the call joins it. `takeMidiTempos` is the tempo half alone, for an app that adds the tracks itself.

### parseMidiFile / parseMidiUrl

From `@dawcore/midi`.

```typescript
function parseMidiFile(data: ArrayBuffer, options?: ParseMidiOptions): ParsedMidi;
function parseMidiUrl(url: string, options?: ParseMidiUrlOptions): Promise<ParsedMidi>;

interface ParseMidiOptions {
  flatten?: boolean; // Merge all tracks into one
}

// core's FetchArrayBufferOptions: { signal?: AbortSignal; stallTimeout?: number }
interface ParseMidiUrlOptions extends ParseMidiOptions, FetchArrayBufferOptions {}

interface ParsedMidi {
  tracks: ParsedMidiTrack[];
  durationBeats: number; // Where the last note of the file ends, in quarter notes (0 with no notes)
  name: string; // Song name from MIDI header ('' when not set)
  musicalTime: MusicalTime; // Every tempo and time signature of the file, in quarter notes, as
  // arrangement.setMusicalTime() takes them. An empty list: the file has none (120 bpm, 4/4). Time signatures that
  // are off the bar lines are left out, all of them, with a warning
}

interface ParsedMidiTrack {
  name: string; // Track name
  notes: MidiNoteData[]; // Notes in quarter notes
  durationBeats: number; // Where its last note ends, in quarter notes
  channel: number; // MIDI channel (9 = percussion)
  instrument: string; // GM instrument name
  programNumber: number; // GM program number (0-127)
}
```

Pure functions — no React, no DOM. `parseMidiFile` takes an `ArrayBuffer`, `parseMidiUrl` fetches with core's `fetchArrayBuffer` (its stall limit, abort and messages; see Utilities) then parses. A signal passed where the options go, `parseMidiUrl(url, signal)`, rejects with a `TypeError`; a third argument is ignored. Notes are in quarter notes: their seconds follow from the tempos of the song they are added to.

### editor.loadMidi (Web Components, from `@dawcore/components`)

Imperative MIDI loading on `<daw-editor>`. Requires the optional `@dawcore/midi` peer dep — dynamic-imported on first call.

```typescript
loadMidi(source: string | File, options?: MidiLoadOptions): Promise<MidiLoadResult>;

interface MidiLoadOptions {
  startTime?: number;                          // Timeline position in seconds applied to every created clip (default 0). Throws RangeError on NaN/negative.
  signal?: AbortSignal;                        // Cancels the fetch, the parse and the addTrack waits (a swap of editor.arrangement aborts too); rejects with its reason, the tracks added are taken out, no undo step
  stallTimeout?: number;                       // A URL: ms the fetch may go without receiving data (default 30000; Infinity: no limit); a stall rejects with an Error named 'TimeoutError' and adds no tracks. A File is not timed
  undoable?: boolean;                          // Left out: one undo step for all the call's tracks and, before it, one for the tempos when the song takes them (a user's load). false: no step, for content the page loads itself (no clearHistory() needed)
  musicalTime?: MidiMusicalTimeChoice;         // Whether the song takes the file's tempos and time signatures, as for addMidiTracks, the warning included (default 'ifUnset')
}

interface MidiLoadResult {
  readonly trackIds: readonly TrackId[];        // IDs of the tracks added (no <daw-track> element, #848), in MIDI track order
  readonly musicalTime: MusicalTime;           // The file's tempos and time signatures, whether the song took them or not
  readonly durationBeats: number;              // Where the last note of the file ends, in quarter notes; 0 for a file with none
  readonly name: string;                       // Song name; empty string when not set
}

// addTrack(config, options?), addClip(trackId, config, options?) and loadFiles(files, options?) take:
interface EditorCallOptions {
  signal?: AbortSignal;                        // Cancels the call: rejects with its reason; what it added is taken out, no undo step (a Redo list that an undoable call's step cleared stays cleared)
  undoable?: boolean;                          // addTrack/addClip: left out, no undo step (the page's content); true, one step (a user's "Add track" button; addClip: on a track that has entered).
                                               // loadFiles: left out, one step for all its files (a user's drop or pick); false, no step (content the page loads itself)
}
// addTrack adds to the arrangement played when it is called; a swap before the track enters rejects it (AbortError)
// A signal passed where the options go, addTrack(config, signal), rejects with a TypeError naming addTrack(config, { signal }) and adds nothing; addClip and loadFiles too.
// null options are options not given: addTrack(config, null) is addTrack(config)
```

Created tracks are MIDI tracks (`kind="midi"`), drawn as piano rolls, with no `<daw-track>` element (`addTrack` creates none since #848), and enter together as one undo step (after one for the tempos, when the song takes the file's), or none with `{ undoable: false }` (#994; `editor.addTrack()` alone is none unless `{ undoable: true }`). **Cleanup-on-failure:** any per-track rejection removes every track the call added (by id) and puts the tempos back; a track whose `addTrack` rejected never entered (the call waits for every `addTrack` with `Promise.allSettled`). Each removal is for good, with no undo step, and the call's one undo step then changes nothing and is dropped. If `@dawcore/midi` is not installed, rejects with a friendly install hint and `console.warn`s the original module-resolution error.

### MIDI files in markup (Web Components)

`<daw-midi-clip src midi-track>` in a `<daw-track kind="midi">` loads its notes from one track of a MIDI file, and so do `editor.addClip(trackId, { src, midiTrack })` and `editor.addTrack({ kind: 'midi', clips: [{ src, midiTrack }] })`. `<daw-midi-file>`, a child of `<daw-editor>`, adds every track of a file. Both need `@dawcore/midi`.

```typescript
class DawMidiFileElement extends LitElement {
  src: string; // attribute src
  start: number; // attribute start: where the file begins, in seconds (default 0)
  musicalTime: 'ifUnset' | 'replace' | 'region' | 'keep'; // attribute musical-time (default 'ifUnset')
  readonly trackIds: readonly TrackId[]; // in the order of the file; empty until it has loaded
  retry(): void; // after a failure
}
// Events of the element, bubbling: 'daw-midi-file-ready' (detail: MidiLoadResult), 'daw-midi-file-error' (detail: { error })
```

### SoundFontCache (from `@waveform-playlist/playout`)

```typescript
class SoundFontCache {
  constructor(context?: BaseAudioContext);
  // Fetch and parse an .sf2 in one step. context: where its buffers are made (an OfflineAudioContext by default)
  static fromUrl(
    url: string,
    options?: { context?: BaseAudioContext } & FetchArrayBufferOptions
  ): Promise<SoundFontCache>;
  // Fetch with core's fetchArrayBuffer (signal; stallTimeout, ms without data, default 30000, Infinity: no limit) and parse.
  // Rejects with an Error named 'TimeoutError' on a stall, `Failed to fetch <url>: <status>` for a response that is
  // not ok, an Error `Failed to fetch <url>` for a network failure (not fetch's TypeError), `Failed to parse
  // SoundFont <url>: …` for a file that does not parse, the signal's reason on an abort, and a TypeError for a
  // signal passed as the second argument (load(url, signal)). A failed load keeps the font loaded before.
  load(url: string, options?: FetchArrayBufferOptions): Promise<void>;
  loadFromBuffer(data: ArrayBuffer): void;
  readonly isLoaded: boolean;
}
```

---

## Engine (`@waveform-playlist/engine`)

Framework-agnostic timeline engine. Used internally by `WebAudioProvider` of `@dawcore/react`.

`setTracks(tracks)`, `addTrack(track)` and `updateTrack(id, track)` throw an `Error` when a track's clips are not all of its `kind` (see `ClipTrack` under Data Types), when a track id is a duplicate, when two clips of one track have the same id or a clip has an id another track holds (clip ids are unique in the arrangement), and when clips of one track overlap (a tempo change can make clips overlap; `updateTrack` and `addClip` then refuse only an overlap the edit adds). The arrangement's `addClip(trackId, clip)` checks the track with the clip added the same way. The check runs before any state changes: no undo step, no adapter call. A `LoadingClip` is an audio clip for this check unless it has `kind: 'midi'`. They, and `addClip`, also refuse numbers that cannot be played (#985): a track's `volume` (finite, 0 or more) or `pan` (finite, -1 to 1), and a loaded clip's `start`, `offset`, `sourceDuration`, `gain` or `startBeat` (finite, 0 or more; a `startBeat` also less than 2^32), `duration` (above 0, at least one unit of the clip-time grid on the timeline, and with `start`, `offset`, the clip's end and its end in the source (`offset + duration`) under 2^22 seconds, `CLIP_TIME_LIMIT_SECONDS`, about 48 days: else a `RangeError`), or a `fadeIn` or `fadeOut` that is not an object with a finite `duration` of 0 or more and a `type` that is one of `FADE_TYPES` or not given: a `TypeError` for a non-number, a non-finite value, a fade that is not an object or a fade `type` that is not a fade curve type, a `RangeError` for a number out of range. An optional field (`volume`, `pan`, `gain`, `sourceDuration`, `startBeat`, `fadeIn`, `fadeOut`) that is `undefined` or `null` was not given: the default applies, and a `null` fade is no fade. A missing or `null` `start`, `offset` or `duration` throws a `TypeError`; so does a clip in the older shape (sample counts and a `sampleRate`, no `start`), whose old fields are not read. A clip, loaded or loading, that gives a value for `startSample`, `durationSamples`, `offsetSamples` or `sourceDurationSamples` is refused with a `TypeError` too, also when it has its times in seconds beside them (`… startSample is no longer a clip field; give start, offset and duration in seconds`). A clip that names a `src` and has neither an `audioBuffer` nor `midiNotes` is a loading clip (`isLoadingClip`), also when it carries `waveformData`: it is loaded from its `src`, and its `start`, `offset` and `duration` are checked when the audio arrives (those of a loading MIDI clip at once). A loaded clip whose end in the source runs past its source by more than a sample at 44100 Hz is a `RangeError` (#1093), the source's length read with `clipSourceDuration` (the buffer, else `sourceDuration`, else the peaks; #1096); the arrangement stores that length as every loaded clip's `sourceDuration` (else `offset + duration`), and a loaded audio clip without `gain` gets a gain of 1. A MIDI clip has no `gain`, `fadeIn` or `fadeOut`: one given from plain JavaScript is not checked and not kept. A MIDI clip that carries an `audioBuffer` is a `TypeError` on a `kind: 'midi'` track and in `addClip` (on an audio track the kind check refuses it first). `addClip` checks a loaded clip's numbers also for a track id no track has.

The arrangement (`createArrangement()`) owns the tracks, the mix and the undo history; an `EditorEngine` plays it, and makes its own when the `arrangement` option is left out. Nothing either hands out is a copy: `getState().tracks` and `arrangement.getTracks()` are shared with the undo history and frozen outside production builds. The tracks an adapter receives are copies without the view fields (core's `TRACK_VIEW_FIELDS`, typed `PlayoutTrack`) that share these clips, frozen the same way.

An arrangement's tracks are `ArrangementTrack` (core): a clip is a `TrackClip` (an `AudioClip` or a `MidiClip`) or a `LoadingClip` (audio or notes not loaded yet; narrow with `isLoadingClip` before reading `audioBuffer` or relying on `start` / `duration` / `offset` being numbers). The arrangement loads every source its loading clips name, in the current tracks and in every undo and redo state, once a decode context is attached (an engine with an adapter attaches `adapter.audioContext`), and replaces each loading clip with an `AudioClip`, or a `MidiClip`, of the same id when its audio or notes arrive (its times stay in seconds as given, except that a clip cut where the next clip starts has its start and length written on the clip-time grid (the start moves by at most half a unit, under 2 ns); a duration that runs past the end of the audio is cut to it; not an undo step; one notification). `getState().tracks`, `getState().duration` and the tracks an adapter receives leave loading clips out. `EditorEngine`'s own `setTracks` / `addTrack` / `updateTrack` take `ClipTrack` (loaded clips only).

```typescript
import {
  EditorEngine,
  createArrangement,
  attachDecodeContext,
  defaultLoadSource,
  takeRefusal,
  trackRemovalRefusal,
  takeNotSaved,
  takePosition,
  takeSkip,
  callPastAdapter,
} from '@waveform-playlist/engine';
import type {
  AdapterFailure,
  EngineState,
  PlayoutAdapter,
  EngineEvents,
  EditorEngineOptions,
} from '@waveform-playlist/engine';
import type {
  Arrangement,
  ArrangementSourceState,
  ArrangementSourcesValue,
  ClipBounds,
  CreateArrangementOptions,
  LoadSource,
  MixerChangeOptions,
  AddTrackOptions,
  AddClipOptions,
  ArrangementUpdateTrackOptions,
  ArrangementRemovedClip,
  ArrangementRemovedClipCause,
  RemoveTrackOptions,
  RemoveClipOptions,
  EngineDisposeOptions,
  TrackMixerValues,
} from '@waveform-playlist/engine';

interface EditorEngineOptions {
  adapter?: PlayoutAdapter;
  arrangement?: Arrangement; // From createArrangement(). Outlives the engine; left out, the engine makes its own. One engine at a time
  sampleRate?: number; // Default: 48000 (use AudioContext.sampleRate for hardware rate). Throws unless a positive finite number; null takes the default
  samplesPerPixel?: number; // Default: 1024; must be one of zoomLevels
  zoomLevels?: number[]; // Default: [256, 512, 1024, 2048, 4096, 8192]
  undoLimit?: number; // Default: 100. Only when the engine makes its own arrangement
  attachDecodeContext?: boolean; // Default: true: an engine with an adapter gives its arrangement adapter.audioContext to decode with, and takes it away in dispose().
  // false: the host calls attachDecodeContext() itself. An engine without an adapter attaches nothing
  bpm?: number; // Set as setTempo(bpm) sets it: the clips a passed arrangement places by beats move to their beats at it; refused when
  // the timeline has several tempos. Default: the arrangement's tempo, else 120; the adapter is told it, never
  // asked for one (PlayoutAdapter.setMusicalTime).
  // Throws unless a number from 1 to 1000; null takes the default
  audioTimebase?: Timebase; // Default: 'seconds'. What places the clips of an audio track without a timebase at a tempo change; setAudioTimebase()
}

function createArrangement(options?: CreateArrangementOptions): Arrangement;

interface CreateArrangementOptions {
  tracks?: readonly NewTrack[]; // The first tracks. Not an undo step
  musicalTime?: MusicalTime; // The first tempos and time signatures. Default: none set (120 bpm, 4/4)
  undoLimit?: number; // Maximum number of undo steps (default 100)
  loadSource?: LoadSource; // How a clip's source becomes an AudioBuffer. Default: defaultLoadSource
  loadMidiSource?: LoadMidiSource; // How a MIDI file a clip names becomes notes: loadMidiSource of @dawcore/midi. Without it such a clip fails
  // The two limits on a load, in milliseconds. Infinity: no limit; undefined or null: the default; any other
  // value that is not a number above 0 throws. A load that runs into one fails its source (status 'failed',
  // an Error whose name is 'TimeoutError'); retry(src) starts it again. The wait for a decode context is not counted.
  sourceTimeout?: number; // Total time of one loadSource call, decoding included; enforced around any loadSource. Default: no limit
  sourceStallTimeout?: number; // No response yet, or no new bytes. Default 30000. Applied by defaultLoadSource to a fetch (a Blob and decoding are not timed); a loadSource of your own receives it as stallTimeout and is not timed by it
}

type LoadSource = (
  src: ClipSource,
  context: {
    signal: AbortSignal;
    audioContext: BaseAudioContext;
    stallTimeout?: number; // the arrangement's sourceStallTimeout (ms); defaultLoadSource applies it
  }
) => Promise<AudioBuffer>;

type LoadMidiSource = (
  src: ClipSource,
  context: { signal: AbortSignal; stallTimeout?: number }
) => Promise<MidiSource>;
interface MidiSource {
  readonly tracks: readonly MidiSourceTrack[]; // those with notes; a clip's midiTrack counts them from 0
}
interface MidiSourceTrack {
  readonly name: string;
  readonly notes: readonly MidiNoteData[];
  readonly channel: number;
  readonly programNumber: number;
}

// fetch for a string, arrayBuffer() for a Blob or File, then audioContext.decodeAudioData. The signal is checked before
// the work starts and after each await. Its own messages ('Failed to fetch <source>: <status> <statusText>',
// 'Failed to fetch <source>' when fetch threw a TypeError, 'No data arrived from <source> for <n> s' for a
// stalled download (name 'TimeoutError'), 'Decoded audio is empty: <source>',
// 'Failed to decode audio: <source>' for a decode rejection that is not an Error) name a URL without its query string,
// fragment and user name/password (a malformed URL the URL parser refuses loses only query and fragment), never echo a
// data: or blob: URL, and call a File by its name and a Blob 'Blob'. The TypeError is in `cause` only when <source> is the source unchanged;
// when anything was left out of it the error has no `cause` (the browser's message can quote the whole URL).
// A decode Error from the browser and an AbortError are rethrown as they are.
const defaultLoadSource: LoadSource;

// Give an arrangement the audio context its sources are decoded with. Nothing is fetched before; the sources are
// pending meanwhile. getContext is called for each load. Returns the function that takes the context away: loads in
// flight are aborted and stay pending, loaded sources are kept, and the next attach starts the aborted ones again.
// One context at a time: a second attach warns and replaces the first. Throws for anything that is not an arrangement.
function attachDecodeContext(
  arrangement: Arrangement,
  getContext: () => Promise<BaseAudioContext>
): () => void;

interface ArrangementSourceState {
  status: 'pending' | 'loaded' | 'failed';
  error?: Error; // There when it failed
}

interface ArrangementSourcesValue {
  // What arrangement.sources holds. A new object only when a source is added or dropped, a status changes or a failure's error changes
  sources: ReadonlyMap<ClipSource, ArrangementSourceState>; // Every source the arrangement's clips name. The order of the entries means nothing
  pendingCount: number;
  failedCount: number;
  isLoading: boolean; // True while a source is pending
  canPlay: boolean; // The first ready has happened (#1203): false until the first time an engine is
  // attached, no source is pending and no holdFirstReady() is held (checked in a microtask after each
  // change); true from then on, never false again
}

interface AddTrackOptions {
  index?: number; // Where the track enters: cut to a whole number, held between 0 and the number of tracks. Left out: the end. Not a finite number: throws a TypeError, nothing changes
  undoable?: boolean; // true: one undo step (a user's edit: a dropped file, a "new track" button). Left out: no step; the track is written into
  // every undo and redo state and an open transaction's base (no undo, redo or abort takes it out; redo is kept). In an older
  // state it goes after the nearest track before it that the state holds (first when none); a state holding another track of
  // its id loses that track first (also one renamed away from the id: an undo past the rename then has
  // neither the renamed track nor the old one; the new track stays), and a step that then changes nothing
  // is dropped. Each clip id of the track also leaves every other track in those states (#1034): do not reuse
  // the id of a removed clip
}

interface AddClipOptions {
  undoable?: boolean; // true: one undo step. Left out: no step; the clip is written into every undo and redo state that holds its track,
  // except one where it would overlap a clip of the track there; an older clip of its id, in the track or in another
  // (#1034), leaves the saved states first. So do not reuse the id of a removed clip: an undo of its removal would no
  // longer bring it back
}

interface ArrangementUpdateTrackOptions {
  removedClips?: readonly ClipId[]; // Ids of clips the update removed that the change lists in removedClips, with the track's id and
  // cause 'requested' (#1067): the `dropped` of carveTrackClipRange. Before anything changes, a list that is
  // not of strings throws a `TypeError` and an id listed twice an `Error`, in every form of the call;
  // an id that a track still holds (the new track or any other) throws an `Error` in every form, also
  // in a call that changes nothing.
}

interface RemoveTrackOptions {
  undoable?: boolean; // false: no undo step, and the track is taken out of every undo and redo state
}

interface RemoveClipOptions {
  undoable?: boolean; // false: no undo step, and the clip is taken out of every undo and redo state
}

/** How a mixer setter's change goes into the undo history. */
interface MixerChangeOptions {
  /** Changes with the same id, one after another, are one undo step. */
  gesture?: string;
  /** Not an undo step: the value is written into every saved state as well. */
  undoable?: false;
}
// No options: each call is an undo step. With both, undoable: false wins. Inside an open transaction an undoable
// mixer change is part of it (gesture ignored) and an abort takes it back; an undoable: false change is written into
// the transaction's base too, so an abort keeps it. A gesture step ends at another step, an undo, a redo,
// clearHistory, setTracks or a transaction (not at a take's mute, a call that changes nothing, or an undoable: false call
// that leaves the step); a gesture that ends where its step began leaves no step, and the history it found comes
// back (the redo states its first call cleared, and a step the undo limit evicted for it).

// The gesture ids of one slider: createMixerGesture() from @waveform-playlist/core (below).

interface TrackMixerValues {
  volume: number;
  muted: boolean;
  soloed: boolean;
  pan: number;
  /** 'auto' until the track's first decoded audio decides it; then the clips never change it. */
  panLaw: PanLaw;
}

interface ClipBounds {
  // Seconds
  offset: number;
  duration: number;
  start: number;
  sourceDuration: number;
}

interface Arrangement {
  // read
  getTracks(): readonly ArrangementTrack[]; // Loaded clips (TrackClip) and clips still loading (LoadingClip; isLoadingClip). The same array until the tracks change. A track's mixer fields are the values it entered with
  getMixer(): ReadonlyMap<TrackId, TrackMixerValues>; // Current volume, mute, solo, pan by track id (the stored mute: the take's track's is not forced). The same Map until a value changes, an entry is added or dropped, or an undo, a redo or an abort brings back another state's
  subscribe(listener: (change: ArrangementChangeInfo) => void): () => void; // Once per change (tracks, mix or history), in order, with the kind of change; returns the function that stops it
  // ArrangementChangeInfo = { readonly type: ArrangementChangeType; readonly removedClips?: readonly ArrangementRemovedClip[]; readonly removedTrackIds?: readonly TrackId[]; readonly edit?: ArrangementEdit }
  // ArrangementEdit = { readonly kind: ArrangementEditKind; readonly step: 'made' | 'undone' | 'redone'; readonly track?: ArrangementTrack; readonly clip?: TrackClip | LoadingClip; readonly trackIds?: readonly TrackId[]; readonly count: number }
  //   edit: the undo step this change made, took back or made again (kind, track and clip name the edit itself in all
  //   three; the first of `count`). trackIds: all of them, for 'trackAdd' and 'trackRemove'. Absent for a change that is no step, inside an open transaction (its commit has it)
  //   and for an abort; each change of a mixer gesture has one. ArrangementEditKind is core's (see "Announcements").
  // ArrangementRemovedClip = { readonly trackId: TrackId; readonly clipId: ClipId; readonly cause: ArrangementRemovedClipCause }
  // ArrangementRemovedClipCause = 'noAudioLeft' | 'requested'
  //   removedClips: cause 'noAudioLeft' (#859), the clips the change took out of the current tracks by itself because
  //   nothing of their audio was left after their offset (on a 'load', or on the add/update/set of a clip whose audio
  //   was loaded already), gone from every state; cause 'requested' (#1067), on an 'update', the clips its caller listed in
  //   updateTrack's removedClips option, part of that undo step; absent when none; a clip your code removes without
  //   listing it there never is. `<daw-editor>` reports the `'noAudioLeft'` entries as `daw-clip-error`; a take of its
  //   own reports the tails it dropped, with its own message; ids an app requests fire nothing.
  //   removedTrackIds: the ids this change took away (no track has them right after it): on a 'remove' the track's, on
  //   an 'update' that gave the track a new id the old one, on a 'restore' (undo, redo, abort), or a 'recompute' of one that also
  //   brought back another tempo, every track the state it brought back does not hold. Absent when none, and on every other type, also on a 'set' that left tracks out
  //   (compare getTracks()). When a subscriber told earlier answered with another change, getTracks() says whether a
  //   track of such an id is back.
  // ArrangementChangeType = 'set' | 'add' | 'remove' | 'update' | 'reorder' | 'restore' | 'restoreMix' | 'load' | 'mixer' | 'recording' | 'recompute' | 'history'
  readonly tracksVersion: number; // Counts changes to the tracks
  readonly mixerVersion: number; // Counts the changes of the current mix: the four mixer setters, an undo/redo/abort that brings back other values, the start or end of a take's mute on a current track (not entries added or dropped)

  // whole set
  setTracks(tracks: readonly NewTrack[]): void; // Replace every track. Clears the undo history. An id that is in the tracks being replaced keeps its mix; any other id is seeded from the new track's fields

  // tracks
  addTrack(track: NewTrack, options?: AddTrackOptions): void; // Not an undo step unless { undoable: true } (see AddTrackOptions)
  addClip(
    trackId: TrackId,
    clip: TrackClip | LoadingClip | NewMidiClip,
    options?: AddClipOptions
  ): void; // At the end of the track's clips. Not an undo step unless { undoable: true }.
  // Nothing for an id no track has; throws, changing nothing, for a clip of the other kind, a clip id any track holds or an overlap. Arrangement only
  removeTrack(trackId: TrackId, options?: RemoveTrackOptions): void;
  removeClip(clipId: ClipId, options?: RemoveClipOptions): void; // An undo step; nothing when the current tracks do not hold the clip
  updateTrack( // Changes nothing for an id no track has (the track object is still checked and may throw; a function is not called; removedClips is still checked and may throw). The mix stays; a track given a new id takes its mix with it.
    // In both forms a clip object the track already holds is kept as it is; every other clip is copied
    trackId: TrackId,
    next: NewTrack | ((track: ArrangementTrack) => NewTrack),
    options?: ArrangementUpdateTrackOptions // removedClips: clips the update removed, listed in the change (see above)
  ): void;
  reorderTrack(trackId: TrackId, toIndex: number): void;

  // clips. A clip that is still loading cannot be edited: moveClip/trimClip/splitClip warn and change nothing,
  // getClipBounds is null, constrainTrimDelta is 0; a move or trim of a loaded clip stops at it
  // (its span, or its start when its length is unknown; #859)
  // delta and at are seconds. A MIDI clip moves, is trimmed and is split on the beat grid, and keeps its beats
  // (its length in seconds changes where the tempo does)
  moveClip(clipId: ClipId, delta: number): number; // Returns the delta actually applied
  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number): void;
  splitClip(clipId: ClipId, at: number): void; // the left half keeps clipId, the right half gets a new id; throws, changing nothing, should a clip already have it
  getClipBounds(clipId: ClipId): ClipBounds | null;
  constrainTrimDelta(clipId: ClipId, boundary: 'left' | 'right', delta: number): number;

  // mixer (each call is an undo step, or a part of an open transaction; see
  // `MixerChangeOptions` for one step made of many calls, and for a value
  // that is no step. An undo, a redo or an abort brings back the mix of the
  // state it returns to. A value that does not change, or a track that is
  // not in the current tracks, changes nothing)
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setTrackVolume(trackId: TrackId, volume: number, options?: MixerChangeOptions): void;
  setTrackMute(trackId: TrackId, muted: boolean, options?: MixerChangeOptions): void;
  setTrackSolo(trackId: TrackId, soloed: boolean, options?: MixerChangeOptions): void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setTrackPan(trackId: TrackId, pan: number, options?: MixerChangeOptions): void;
  /** 'mono' or 'stereo'; any other value, 'auto' included, throws a TypeError. Nothing for a MIDI track. */
  setTrackPanLaw(trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions): void;

  // the running takes
  /**
   * The takes that are being started or recorded. One that is
   * `'stopping'` is not in it any more. While there is one, the editors do
   * not move the playhead, and an engine's loop does not wrap (its setting
   * stays). The same array until one starts or ends; never write to it. A
   * change of a take's phase is announced to `subscribe` as `'recording'`.
   */
  readonly takes: readonly RecordingTake[];
  /**
   * Add a take that is starting or running. The capture that records it calls
   * this (`useIntegratedRecording` and `<daw-editor>` do), so that what pauses
   * or stops playback ends the take, and the end of the last take stops the
   * playback that runs with it. Throws while the arrangement plays: a take
   * starts at rest, and an overdub is played after it. Returns the function
   * that removes it: call it once the take is saved, or its start failed. Not
   * an undo step, and undo, redo, an abort, `setTracks` and `clearHistory`
   * change no take. A playout adapter that throws on the take's mute is
   * reported by its engine (`adaptererror`), not thrown here. Adding a take
   * twice throws.
   */
  addTake(take: RecordingTake): () => void;
  /**
   * The ids of the tracks a take is recording onto: those of the added takes
   * that have begun to capture, until they are removed. Such a track plays
   * muted: the engine's `getState().tracks` and its adapter have it muted,
   * while its mute in `getMixer()` stays as it is and comes back when the take
   * is over. The same Set until one is added or removed; never write to it.
   */
  readonly recordingTrackIds: ReadonlySet<TrackId>;
  /**
   * The ids of the tracks a take is on, from its start until it is removed
   * (one that is starting or being saved included). Such a track cannot be
   * taken out: `removeTrack()`, a `setTracks()` without it and an
   * `updateTrack()` that gives it another id throw, changing nothing. An undo,
   * a redo or an aborted transaction may. The same Set until it changes.
   */
  readonly takeTrackIds: ReadonlySet<TrackId>;

  // history
  readonly undoLimit: number; // The undoLimit it was made with (default 100); does not change
  readonly canUndo: boolean; // Whether undo() does something now. A step that brings back another tempo is made only at rest:
  // false while the song plays or records, and true again after (subscribe() tells of it)
  readonly canRedo: boolean; // The same for redo()
  undo(): void; // With a transaction open: aborts it first
  redo(): void; // With a transaction open: aborts it first
  clearHistory(): void;
  beginTransaction(): void; // Changes made until commitTransaction are one undo step
  commitTransaction(): void; // No step when the tracks and the mix are back where the transaction began
  abortTransaction(): void; // Put the tracks and the mix back as they were when the transaction began
  readonly inTransaction: boolean; // A transaction is open: code that groups its own changes joins it instead
  // of opening one, which would replace it (<daw-editor> and addMidiTracks do)

  // loading
  readonly sources: ValueSource<ArrangementSourcesValue>; // Where each source is. Read with getSnapshot() or subscribe(); published after the tracks notification,
  // so a subscribe() listener told of a loaded clip still reads its source as pending here.
  // 'failed' is a load that failed (no track changes) or a clip in the CURRENT tracks that could not be made from its audio
  // (it stays a LoadingClip; error.message is 'clip "<id>": <reason>'; other clips of the source are still loaded; a clip only an undo or redo state holds does not count)
  retry(src: ClipSource): void; // Start a source whose LOAD failed again. Does nothing for any other source, also one shown as failed because a clip could not be made
  /** Every tempo and time signature that was set. The arrangement owns them: engine.setTempo() and <daw-editor>'s
   *  bpm ask it, the adapter is told. Same object until it changes. Placed in beats:
   *  quarter notes from 0 in every time signature. */
  readonly musicalTime: MusicalTime;
  /** Replaces both lists; one passed as it was read stays: { ...arrangement.musicalTime, meters }. An empty list
   *  is 120 bpm or 4/4. Not an undo step unless { undoable: true }; announced as 'recompute'. The clips placed by beats, the loop, the selection,
   *  the cursor and the place Stop returns to move with their beats at once; the clips without an engine too.
   *  Throws and changes nothing: Error for other tempos while something plays or waits to, or a take is not saved yet
   *  (pause or stop first; other time signatures are accepted), and for a call from inside an adapter's own
   *  setMusicalTime(); RangeError for a list that cannot be played (a list starts at beat 0 and its beats increase, a time signature
   *  begins on a bar line) or a clip or the loop moved to 2^22 s or past it;
   *  what the adapter throws when it cannot. */
  setMusicalTime(time: MusicalTime, options?: SetMusicalTimeOptions): void; // { undoable?: boolean }: true, an undo step ('tempoChange').
  // In an open transaction it comes before the step of the tracks. A tempo set as no step takes the tempo steps out of the history (only the last one when it is the tempo that step replaced)
  readonly canPlay: boolean; // sources' canPlay (#1203): a press of Play would play; both editors read it, and a take waits for it
  holdFirstReady(): () => void; // Keep the first ready back until the returned function is called (tracks on their way:
  // a project being fetched). Holds add up; a second call of the function does nothing; after the first ready it does nothing
}

// Wanted sources: every src a LoadingClip names in the current tracks, an undo or redo state or an open transaction's base,
// plus the src of a loaded clip that carries BOTH src and audioBuffer (its buffer is used; nothing is fetched).
// A loaded clip with src and no audioBuffer is not fetched and not in `sources` (it never gets audio from the arrangement). A source no state names any more is dropped
// (its load aborted); named again, it is fetched again.
// The engine recognises an arrangement by a versioned Symbol.for key ('@waveform-playlist/engine/arrangement/time-base/v16'),
// not by instanceof, so an arrangement made by another installed copy of the package is accepted when both use the same
// key version (v1 until the mixer became undoable, v2 until addTrack took an index, v3 until addTrack became no undo step by default and addClip
// was added, v4 until clip times became seconds, v5 until the clip methods took a clip id and no track id, v6 until the
// arrangement held the running takes, v7 until a take's latency became one number, v8 until takeTrackIds,
// v9 until a take told when its capture began, v10 until a change said which tracks it took away, v14 until MIDI clips were held in ticks, v15 until the song was counted in beats:
// copies of different key versions refuse each other).

/** The MIDI of an export: PlayoutAdapter.prepareMidiRender?(track: PlayoutTrack): MidiRender | null, called once
 *  per MIDI track when the export starts, for the voices that play it then. null: the track has no notes. Optional:
 *  without it both editors' exports leave MIDI tracks out, with a warning. createToneAdapter()'s adapter has it. */
interface MidiRender {
  readonly endTime: number; // when the last note has faded out, seconds on the timeline
  render(window: MidiRenderWindow): Promise<AudioBuffer>; // before effects, volume, pan and mute; 1 or 2 channels, at sampleRate
}
interface MidiRenderWindow {
  readonly startTime: number; // seconds on the timeline
  readonly duration: number; // seconds
  readonly sampleRate: number;
}

interface EngineState {
  tracks: readonly ClipTrack[]; // Each track with its current mixer values (muted while a take records onto it) and without clips that are still loading. Shared, not a copy: never write to it. Frozen outside production builds
  tracksVersion: number; // Monotonic counter; increments on structural track changes only
  mixerVersion: number; // Monotonic counter; increments on every change of the current mix (the setters, an undo/redo/abort of the mix, the start or end of a take's mute on a current track)
  duration: number; // Of the loaded clips
  currentTime: number;
  isPlaying: boolean;
  samplesPerPixel: number;
  sampleRate: number;
  selectedTrackId: TrackId | null;
  zoomIndex: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  selectionStart: number; // Guaranteed: selectionStart <= selectionEnd
  selectionEnd: number;
  masterVolume: number; // linear gain, 0 or more (default 1.0)
  loopStart: number; // Seconds; setTempo() moves both, as clips placed by beats. Guaranteed: loopStart <= loopEnd
  loopEnd: number;
  isLoopEnabled: boolean;
  bpm: number; // The tempo at the start of the timeline; one set at a later beat does not change it
  canUndo: boolean;
  canRedo: boolean;
}

// A take, and how the playback controls end it. It cannot be paused. useIntegratedRecording and
// <daw-editor> make their own; code that captures audio itself makes one.
type TakePhase = 'starting' | 'recording' | 'stopping';
interface RecordingTake {
  readonly trackId: TrackId;
  readonly phase: ValueSource<TakePhase>; // core's; written by the capture only
  /** When its first sample was captured, on the clock of `context` (the one that records); null until that is known. */
  captureStart(): {
    readonly context: Pick<BaseAudioContext, 'currentTime'>;
    readonly time: number;
  } | null;
  stop(): Promise<void>; // end and save it; while 'starting', cancel the start; a second call returns the same promise
}

// Key methods on EditorEngine:
// Track management: setTracks(tracks: readonly ClipTrack[]), addTrack(track, options?: AddTrackOptions) (not an undo step unless { undoable: true }), removeTrack(), updateTrack(), reorderTrack(), selectTrack()
// Clip editing: moveClip(), trimClip(), splitClip(), getClipBounds(), constrainTrimDelta()
// Track mix (undo steps): setTrackVolume(trackId, volume, options?: MixerChangeOptions), setTrackMute(), setTrackSolo(), setTrackPan(), setTrackPanLaw(trackId, 'mono' | 'stereo', options?)
// The take's mute: recordingTrackIds (read-only, the arrangement's; a take enters through arrangement.addTake()). A loop does not wrap while a take runs
// History: undo(), redo(), clearHistory(), beginTransaction(), commitTransaction(), abortTransaction(), canUndo, canRedo
// Playback: play(startTime?, endTime?), pause(), stop(), seek(time), setPlayEnd(endTime?)
//   seek() during playback: the play goes on from there, with no end. setPlayEnd(): the end of the play that
//   runs, or none (undefined); at or before the position it ends the play; nothing while nothing plays. Neither
//   sends 'stop' or 'play' (a play that ends does), and neither plays a count-in (a seek during one starts it again).
//   PlayoutAdapter.setPlayEnd?(endTime?) is optional: without it the engine stops the adapter and plays it again.
// PlayoutAdapter.setRecording?(recording) is optional: the engine calls it with true before the play of a take and
//   with false once the last take has ended, for a count-in that is for recording only (NativePlayoutAdapter has it).
// Position: getCurrentTime() (raw: the one to give to play() and seek(); while nothing plays the engine's own,
//   where the next play() begins, wherever the adapter's transport is), getAudibleTime() (what is heard: while
//   playing, less the look-ahead and the output latency), outputLatency (readonly, seconds: the adapter's own
//   outputLatency, which the app gave, else what the browser reports, else 0)
// State: setSelection(), setLoopRegion(), setLoopEnabled(), setMasterVolume(), setAudioTimebase(timebase), setTempo() (throws a TypeError for a
//   bpm that is not a finite number and a RangeError for one not from 1 to 1000, core's tempoProblem; throws a RangeError,
//   before anything changes, when the tempo would move a clip placed by beats, or the loop, to CLIP_TIME_LIMIT_SECONDS or past it).
//   A request to the arrangement, which owns the tempos. setTempo(bpm, atBeat?): atBeat is in quarter notes from 0; without it a timeline
//   with several tempos ignores the call with a warning (arrangement.setMusicalTime() replaces them).
//   Another tempo throws an Error while something plays or waits to, and during a take: pause or stop first.
//   setTempo() moves the clips placed by beats, the loop region, the selection, the position at rest and where
//   stop() returns: all stay on their beats.
//   A play with an end does not loop, also when the loop is set or switched on during it.
// Zoom: zoomIn(), zoomOut(), setZoomLevel()
// Events: on(event, listener), off(event, listener)
//   'stop' listeners get (how?: { readonly atEnd: true }): atEnd when the play came to the end it was given
//   (play(start, endTime), setPlayEnd) and nobody called stop(). A play without an end goes on until stop() or pause().
// isArrangement(value): boolean — exported; true for an arrangement made by createArrangement()
// takeRefusal(arrangement: Arrangement, trackId: TrackId | null): Error | null — why a recorded take cannot
//   start on the track, or null (#812, #1203, #1294): no track (null: none selected), while the arrangement plays, before the first
//   ready (arrangement.canPlay), a track
//   the arrangement does not hold, a MIDI track, a track holding a clip whose audio is not loaded.
//   Both editors refuse a start with it; messages start "Cannot start recording: " and name a
//   nameless track "Untitled".
// trackRemovalRefusal(arrangement: Pick<Arrangement, 'getTracks' | 'takeTrackIds'>, trackId: TrackId): Error | null —
//   why a track cannot be removed (a take is on it), or null. removeTrack() throws it.
// takeNotSaved(trackName: string, refusal?: unknown): Error — for a take that is on no track:
//   'The recording on "Vocals" could not be saved: the track is gone.', or '… the track does not take it.'
//   with `refusal` as `cause`.
// takePosition(arrangement: Arrangement): number — where a take that begins to capture now lies, in
//   seconds: the playback position, or the cursor; 0 with no player. For code that captures audio itself.
// takeSkip(arrangement: Arrangement, of: RecordingTake | TrackId): number — how much of the take, in seconds, to skip
//   at its start (core's latencySamples(seconds, sampleRate) gives the samples): what was captured before the playback
//   began (from the take's captureStart(); a count-in is in it), plus how late the playback is heard: the adapter's
//   lookAhead plus its roundTripLatency, else the output latency (EditorEngine.outputLatency). Until the playback has
//   begun it is more than was captured. `of`: the take given to addTake(), or a track id (the newest take on it; what
//   plays now when there is none). 0 for a take without playback. Read it while the take runs, with each block of audio
//   (a context that has just started reports an output latency of 0), and before the take is removed. For code that
//   captures audio itself. A capture that begins after the playback counts against the lookAhead, all of it at most. Measured
//   from the last takePosition() before the phase became 'recording'. On two audio contexts accurate to one block.
// For the two editors: attachPlayback(arrangement, playback): () => void — says how the editor around the engine
//   plays, its view's rate and zoom included; returns the detach function.
//   playbackSampleRate(arrangement): number | null and playbackSamplesPerPixel(arrangement): number | null —
//   that rate and zoom, for the preview of a take; null with no editor.
//   endTakes(arrangement, takes?: readonly RecordingTake[]): void — ends and saves every running take, or those of
//   `takes` that still run.
//   announceArrangement(arrangement, announcer: Announcer): () => void — says the arrangement's edits, loads and
//   takes through core's createAnnouncer(); returns the function that ends it.
// For the two editors: createClipEditing(host: ClipEditingHost): ClipEditing — moves and trims a clip by a key, a
//   button or a typed time. ClipEditing = { heldClipId, keyDown(event, clipId, action), keyUp(event), release(),
//   cancel(), step(clipId, action), setStart(clipId, seconds), setDuration(clipId, seconds) }: a held key is drawn
//   and makes one edit when it is released. ClipEditingHost = { arrangement(), view(at): ClipStepView,
//   preview(edit: ClipEdit | null), follow?(edit: ClipEdit), commit(edit: ClipEdit, run), begin?(): () => void,
//   announcer?() }; follow: keep the clip in view (core's holdClipInView), called before what a held key did is drawn.
//   ClipStepView = { pixel: number; snap?: (seconds: number) => number }, in seconds.
//   ClipEdit = { trackId; clipId; part: 'move' | 'left' | 'right'; delta; start; duration; offset }, in seconds, and a MIDI
//   clip's startBeat?, durationBeats?, offsetBeats?.
//   clipRows(tracks): readonly ClipListRow[] and clipFacts(tracks, clipId, untitled): ClipFacts | null — the tracks as
//   core's clip list reads them, and one clip: { trackId; clipId; name; start; duration: number | null; editable }.
//   isClipInPlace(tracks: readonly ArrangementTrack[], held: { trackId; clipId; start; duration; offset }): boolean —
//   whether that track still holds the clip, loaded, with the same times: a change to the tracks that leaves it true
//   lets a drag or a held key go on, any other cancels it.
// announceFailure(arrangement, failure: ArrangementFailure): void — for a capture or a file loader: the editor that
//   plays the arrangement announces it; nothing without one. ArrangementFailure =
//   { what: 'recording'; error: Error; take?: RecordingTake } | { what: 'microphone'; error: Error } |
//   { what: 'file'; name: string }
// callPastAdapter(arrangement: Pick<Arrangement, 'tracksVersion' | 'mixerVersion'>, call: () => void):
//   AdapterFailure | null — runs one arrangement call. The arrangement throws a listener's error (the
//   engine's, when its playout adapter throws) after the change is made: then it returns
//   { error } (interface AdapterFailure { readonly error: unknown }) and the change stands. A throw
//   that moved neither tracksVersion nor mixerVersion is a refusal and is rethrown; no throw, null.
//   <daw-editor> reports such an error with daw-error (operation: 'adapter'), WebAudioProvider
//   with onAdapterError.
// Event 'adaptererror' (error: unknown): the adapter threw on a change of the arrangement, once for
//   each change: an edit (the call also throws, unless made from inside a listener), and audio that
//   arrived by itself (no caller; logged with console.error only when nothing listens).
// Lifecycle: dispose(options?: { keepAdapter?: boolean }) — keepAdapter: stop playback, let go of the
//   arrangement and onPlaybackEnded, empty the adapter (setTracks([])) and leave it undisposed for a
//   new engine on another arrangement

// Pure operations (also exported for use without EditorEngine):
import {
  constrainClipDrag,
  constrainBoundaryTrim,
  canSplitAt,
  splitClip,
  songTempoOf, // (arrangement: { musicalTime }) => SongTempo: how the song's beats convert
  midiClipAt, // (clip: NewMidiClip, tempo: SongTempo) => MidiClip: the times a new MIDI clip gets in that song
  timesAfterMove, // (clip: TrackClip, delta, tempo) => ClipTimes: where the clip is after a move constrainClipDrag allows
  timesAfterTrim, // (clip: TrackClip, boundary, delta, tempo) => ClipTimes: after a trim constrainBoundaryTrim allows
  playStateChanged, // (arrangement) => void: for who plays an arrangement itself; call it when a play begins or ends
} from '@waveform-playlist/engine';
// constrainClipDrag(clip, delta, sortedClips: readonly ClipSpan[], index, tempo) and
//   constrainBoundaryTrim(clip, delta, boundary, sortedClips, index, minDuration, tempo):
//   a bound only stops a change towards it; a delta of 0 always changes nothing (#859)
//   delta, at and minDuration are seconds (MIN_CLIP_DURATION_SECONDS from core is what the arrangement uses);
// tempo: SongTempo is the song's, songTempoOf(arrangement). A MIDI clip is judged on the beat grid and lands on it
// interface ClipTimes { start; duration; offset; startBeat?; durationBeats?; offsetBeats? } — the beat fields are a MIDI
//   clip's; its length in seconds can change with a move
// canSplitAt(clip, at, minDuration, tempo): boolean
// splitClip<T extends TrackClip>(clip: T, at: number, tempo): { left: ClipOfKind<T>; right: ClipOfKind<T> }
//   two new clips of the clip's kind; the left one keeps the clip's id
// trackClipSpans(clips: readonly (TrackClip | LoadingClip)[]): ClipSpan[] — what a move or a
//   trim collides with, sorted: loaded clips as themselves, loading clips as their loadingClipSpan
//   (one unit of the clip-time grid at the start when the length is unknown); interface ClipSpan { id; start; duration; startBeat?; durationBeats? }
// findClipOverlap(clips): { first: ClipId; second: ClipId } | null — the first two clips that overlap;
//   createArrangement / setTracks / addTrack throw for a track that has one
// findAddedClipOverlap(clips, before): { first; second } | null — the first overlap that `before`, the track's
//   clips until now, did not have; updateTrack / addClip throw for one (a tempo change can leave overlaps)
// assertNoOverlappingClips(track: ArrangementTrack): void, assertClipsOfTrackKind(track: ArrangementTrack): void
//   — throw the arrangement's own Error for one track (overlap, kind), before you offer it
import {
  trackClipSpans,
  findClipOverlap,
  findAddedClipOverlap,
  assertNoOverlappingClips,
  assertClipsOfTrackKind,
} from '@waveform-playlist/engine';
import {
  calculateDuration,
  clampSeekPosition,
  findClosestZoomIndex,
} from '@waveform-playlist/engine';
```

### Mixer gestures (`@waveform-playlist/core`)

```typescript
import { createMixerGesture } from '@waveform-playlist/core';
import type { MixerGesture } from '@waveform-playlist/core';
// The gesture ids of one control (one helper per slider). attach() ends the gesture on the input's `change`
// (the end of a pointer drag), except while an arrow, PageUp/PageDown, Home or End key is down: then on that
// key's `keyup` (a held key is one step). `blur` and the lift of the pointer that pressed it end it too. Ids are unique per helper, also across two
// installed copies of the package. Mute and solo buttons need no helper: each click is a step.
function createMixerGesture(): MixerGesture;

interface MixerGesture {
  /** The id to pass while a gesture is going on. */
  readonly id: string;
  /** The gesture is over: the next change starts a new one. */
  end(): void;
  /** Ends the gesture on the input's own events; returns the detach function. */
  attach(input: HTMLInputElement): () => void;
}

const gesture = createMixerGesture();
const detach = gesture.attach(slider);
slider.addEventListener('input', () =>
  engine.setTrackVolume(trackId, slider.valueAsNumber, { gesture: gesture.id })
);
```

### Track events and track controls of `<daw-editor>` (`@dawcore/components`)

```typescript
import type {
  DawTrackUpdateDetail,
  DawTrackControlStrings,
  UpdateTrackOptions,
} from '@dawcore/components';

// 'daw-track-update', fired by <daw-track> after a property changes.
interface DawTrackUpdateDetail {
  trackId: TrackId;
  /**
   * The `<daw-track>` properties this update changed, by property name
   * (`'volume'`, `'pan'`, `'panLaw'`, `'muted'`, `'soloed'`, `'src'`,
   * `'name'`, `'kind'`, `'renderMode'`, `'spectrogramConfig'`,
   * `'spectrogramColorMap'`). A
   * notification: all but `src` are changed by the element's setters, which
   * ask the editor directly, and the editor writes them to the arrangement
   * (#848). The editor takes only `src` from this event, when it is in this
   * list.
   */
  changed: readonly string[];
}

// editor.updateTrack(trackId, partial, options?): how the track control elements change the mix.
// There is no 'daw-track-control' event (removed with #485).
interface UpdateTrackOptions {
  /**
   * The mixer fields of the calls that share this id are one undo step (a
   * slider drag, #843; make one with core's `createMixerGesture()`). A
   * rename in the same call stays its own step. Changes nothing for a
   * track still waiting for the adapter (a pending change is no undo step).
   */
  gesture?: string;
}

// editor.announcementText: Partial<AnnouncementText> | undefined — the words announced to a screen reader (see
// "Announcements"). editor.announce(message, options?: AnnounceOptions): void — a message of your own.
// <daw-player> has both too; its `name` attribute (property `name: string`) is what the audio is called, untitledTrack without one.

// editor.selectedTrackId: TrackId | null — writable. An id editor.tracks lists
// selects it and fires 'daw-track-select'; the same id changes nothing; null
// clears it (no event); another id is refused with a warning.

// editor.selectedClipId: ClipId | null — writable. An id editor.tracks lists selects the clip and its track and
// fires 'daw-clip-select' ({ trackId, clipId }); null selects none (no event) and leaves the track; another id is
// ignored with a warning.
// editor.clipShortcuts: ClipShortcutMap | null — keys of a focused clip in place of core's DEFAULT_CLIP_SHORTCUTS.
// editor.clipLabel (clip-label): the spoken name of the list of clips, 'Clips'.
// editor.clipControlsText: Partial<ClipControlsText> | undefined — the words of a <daw-clip-controls>.
// <daw-clip-controls for="editor-id"> (DawClipControlsElement): the clip panel; without `for`, the editor around it. focus() goes to its first field.
// Parts: name, field, button, unavailable, problem. All of these act while interactive-clips is on.

// editor.trackControlStrings: Partial<DawTrackControlStrings> | undefined — English for each
// key left out. A new object redraws every control; a mutation in place does not.
// A function that throws or returns no string falls back to English (one warning); one that
// returns an empty or blank string falls back too, with no warning (as the React pieces do).
interface DawTrackControlStrings {
  volume: string; // 'Volume'
  pan: string; // 'Pan'
  mute: string; // 'M'
  solo: string; // 'S'
  // Spoken names (aria-label); default: `${word}, ${trackName}` (English word 'Mute', 'Solo', ...)
  muteLabel?: (trackName: string) => string;
  soloLabel?: (trackName: string) => string;
  volumeLabel?: (trackName: string) => string;
  panLabel?: (trackName: string) => string;
  formatVolume: (value: number) => string; // '100%'
  formatPan: (value: number) => string; // 'C' / 'L30' / 'R30'
  formatVolumeText: (value: number) => string; // '100%' (aria-valuetext); formatVolume when only it is given
  formatPanText: (value: number) => string; // 'Centre' / 'Left 30' / 'Right 30'; formatPan when only it is given
  untitledTrack: string; // 'Untitled': drawn and spoken for a track whose name is '' (an empty or whitespace word keeps it)
  removeTrack: (trackName: string) => string; // 'Remove track Kick'
  moveTrackUp: (trackName: string) => string; // 'Move track up Kick'
  moveTrackDown: (trackName: string) => string; // 'Move track down Kick'
  dragToReorder: (trackName: string) => string; // 'Drag to reorder track Kick'
}

// <daw-mute-button>, <daw-solo-button>, <daw-volume-slider>, <daw-pan-slider>
// (DawMuteButtonElement, DawSoloButtonElement, DawVolumeSliderElement, DawPanSliderElement),
// and (#484) <daw-track-name>, <daw-remove-track-button>, <daw-move-track-button>, <daw-track-grip>
// (DawTrackNameElement, DawRemoveTrackButtonElement, DawMoveTrackButtonElement, DawTrackGripElement).
// A summary of their properties, written as interfaces; the interface names (TrackControlElementProps,
// TrackSliderElementProps, DawMoveTrackButtonProps) are not exported.
// Linking, in order: `for`; `trackId` + `editor`; with no `for` and no `trackId` ('' and undefined
// are not set), the nearest <daw-track> ancestor, through shadow roots, stopping at a <daw-editor>.
// Inside a <daw-track>: `trackId` without `editor` is unlinked (one warning); `editor` without
// `trackId` links only when it is that track's editor (else unlinked, one warning).
interface TrackControlElementProps {
  for: string; // attribute too: a <daw-track>'s DOM id (wins over trackId)
  trackId: TrackId | null; // a track with no element, with `editor`
  editor: Element | null; // the <daw-editor> of trackId (upgraded or not)
  label: string; // attribute too: replaces the spoken name (not on <daw-track-name>)
}
interface TrackSliderElementProps extends TrackControlElementProps {
  formatValue?: (value: number) => string; // the readout; also spoken when formatValueText is unset
  formatValueText?: (value: number) => string; // aria-valuetext
}
// Mix controls: text content = the visible word. Parts: control (all), label and value (sliders).
// Custom states: :state(pressed) (mute, solo), :state(unlinked) (no track; all eight).
//
// <daw-track-name>: draws the track's name (untitledTrack for ''), part name; no focus; no `label`.
// <daw-remove-track-button>: click -> editor.removeTrack(trackId). Unavailable while a take is on the track.
// <daw-move-track-button>: click -> editor.reorderTrack(trackId, index -/+ 1).
interface DawMoveTrackButtonProps extends TrackControlElementProps {
  direction: 'up' | 'down'; // attribute too; default 'up'; another value is 'up' (one warning)
}
// <daw-track-grip>: a press that moves past 3 px up or down (a finger with touch-optimized: once it
// has held) -> the editor's reorder drag (the row follows the pointer's movement).
// The three buttons draw their content (default slot), else '×' / '▲' '▼' / '⠿'; spoken name and
// title: `label`, else removeTrack / moveTrackUp / moveTrackDown / dragToReorder(name); content
// never names them. Part control. Move buttons and grip unavailable while editor.trackReordering is
// false and for a track waiting to enter; move buttons at the ends; the grip while its editor is
// out of the page (an editor in the page with no layout leaves it enabled and refuses the press).
// Position and flag read again at the click. A grip removed, moved or relinked mid-drag ends it.
// No events: 'daw-track-remove', 'daw-track-reorder' and 'daw-track-reorder-grab' are removed
// (#484); use editor.removeTrack / editor.reorderTrack / <daw-track-grip>.
//
// The strip's parts reach the page as daw-editor::part(track-controls-<part>):
// name, remove-control, grip-control, move-up-control, move-down-control,
// volume-label, volume-value, volume-control, pan-label, pan-value, pan-control,
// mute-control, solo-control.
//
// <daw-track>: an open shadow root with one <slot name="controls">; its children stay light-DOM
// children. Its slot="controls" content replaces the track's strip in the editor's controls column
// while the track is live and the <daw-track> is a direct child of the editor (#484); any other
// content is not drawn. Each row of the column: daw-editor::part(controls-row). The <daw-track> in
// a custom row is the size container (@container rules on the content resolve against it).
```

---

## Recording (`@dawcore/react/recording`)

### Value sources (`@waveform-playlist/core`)

Meter levels and recording progress change about 60 times a second. The hooks
return them as a source, not as React state, so the component that calls the
hook does not re-render when they change.

```typescript
interface ValueSource<T> {
  /** Call listener with each new value. Returns the unsubscribe function. */
  subscribe(listener: (value: T) => void): () => void;
  /** The latest value. The same object is returned until the next change. */
  getSnapshot(): T;
}

interface MeterLevels {
  levels: number[]; // Per-channel smoothed peak levels (0-1)
  peakLevels: number[]; // Per-channel held peak levels since the last reset (0-1)
  rmsLevels: number[]; // Per-channel RMS levels (0-1)
}
type MeterSource = ValueSource<MeterLevels>;

interface RecordingProgress {
  duration: number; // Elapsed recording time in seconds
  peaks: (Int8Array | Int16Array)[]; // Per-channel min/max peak pairs for the live preview
  lineSamplesPerPixel?: number; // Set at the closest zooms: pairs of one sample each, this many per pixel, drawn as a line
}
type RecordingProgressSource = ValueSource<RecordingProgress>;
```

Ways to read a source:

```typescript
// 1. Hand it to a component that draws it: no re-render of your component.
<SegmentedVUMeter meter={meter} />
<WaveformRecordingPreview recordingState={{ isRecording: true, trackId, startSample, progress, bits: 16 }} /> // a child of <WaveformTracks>

// 2. Throttled React state (default 10 updates per second).
import { useMeterLevels, useThrottledValue } from '@dawcore/react/ui';
import { useRecordingProgress } from '@dawcore/react/recording';

function useThrottledValue<T>(source: ValueSource<T>, options?: { updateRate?: number }): T;
function useMeterLevels(meter: MeterSource, options?: { updateRate?: number }): MeterLevels;
function useRecordingProgress(
  progress: RecordingProgressSource,
  options?: { updateRate?: number }
): RecordingProgress;

// 3. Full-rate React state.
const { levels } = useSyncExternalStore(meter.subscribe, meter.getSnapshot);

// 4. Direct DOM or canvas drawing.
useEffect(() => meter.subscribe(({ levels }) => draw(levels)), [meter]);
```

### useIntegratedRecording

```typescript
function useIntegratedRecording(
  arrangement: Arrangement, // the owner of the tracks (#812; was tracks, setTracks)
  selectedTrackId: TrackId | null, // the track the next take is recorded onto
  options?: IntegratedRecordingOptions
): UseIntegratedRecordingReturn;
// Reads the arrangement when a take starts and ends; keeps no copy. The take lands at the
// playlist's cursor and replaces the clip content it overlaps. It is added with
// one arrangement.updateTrack() (take + punch-in carve, core's withTake): one undo step. A loading tail
// the carve dropped is listed in that change's removedClips, with cause 'requested' (#1067).

interface IntegratedRecordingOptions {
  audioConstraints?: MediaTrackConstraints;
  channelCount?: number; // Default: 1 (auto-detected from stream; fallback)
  samplesPerPixel?: number; // Zoom of the preview's peaks while no provider plays the arrangement; default: 1024
  // The latency a take skips is the adapter's: useToneAdapter({ roundTripLatency })
}

interface StartRecordingOptions {
  /** The take's name: its clip's name, and the preview's header when passed on as
   *  recordingState.clipName. Trimmed; none, empty or only whitespace: 'Recording' for the
   *  clip, 'Recording…' for the preview. Translate the defaults by passing a name with each take. */
  clipName?: string;
}

interface LostTake {
  readonly trackId: TrackId; // the track it was recorded onto
  readonly audioBuffer: AudioBuffer;
  readonly start: number; // seconds: where the take starts on the timeline
  readonly duration: number; // seconds: how much of audioBuffer is the take
  readonly offset: number; // seconds: where in audioBuffer it starts (the latency skipped)
}

interface UseIntegratedRecordingReturn {
  isRecording: boolean;
  /** The track the current take will be added to: the one selected when
   *  startRecording() was called. The target cannot be switched mid-take.
   *  null whenever isRecording is false, and once the hook is given another arrangement (the
   *  take is then being saved into its own). Use it for recordingState.trackId. */
  recordingTrackId: TrackId | null;
  /** The clipName the running take was started with (startRecording({ clipName })), as given;
   *  null when it was started without one and whenever isRecording is false. Use it for
   *  recordingState.clipName, so the preview's header shows the take's name, which the clip is
   *  saved with (no name: the header reads 'Recording…', the clip is 'Recording'). */
  recordingClipName: string | null;
  /** Where the running take begins, in samples at the provider's rate: the place its clip gets.
   *  null whenever isRecording is false, and once the hook is given another arrangement. Use it
   *  for recordingState.startSample. */
  recordingStartSample: number | null;
  /** Live microphone levels. Stable identity; the hook does not re-render as
   *  they change. Array length = metered channel count. */
  meter: MeterSource;
  /** Elapsed time and live-preview peaks of the take. Stable identity; the
   *  hook does not re-render as they change. Pass to <WaveformRecordingPreview recordingState>. */
  progress: RecordingProgressSource;
  error: Error | null;
  /** The last take that was recorded and is on no track, for the app to keep: set together with
   *  `error`, null otherwise and once the next take starts. An Undo, a Redo or an aborted transaction
   *  took its track away and it was not back at the end, or the arrangement refused the take. */
  lostTake: LostTake | null;
  stream: MediaStream | null;
  devices: MicrophoneDevice[];
  /** `devices` names the real microphones (false before a first grant, when the
   *  list is usually one entry with an empty deviceId). Chromium holding the
   *  permission named them before any stream (WebKit did not, in our runs):
   *  then offer the list and open the one chosen with changeDevice(id). */
  hasLabels: boolean;
  /** The open microphone: the id its stream reports (getSettings().deviceId),
   *  null while none is open or opening. Chromium reported 'default' for the
   *  default one. A picker shows it only when `devices` holds it. */
  selectedDevice: string | null;
  /** Resolves true when the capture pipeline actually started — check before
   *  starting synchronized playback (overdub). Resolves false and sets `error`
   *  ("Cannot start recording: …", or core's microphoneRefusal), recording nothing, when no
   *  track is selected, before the playlist's first ready (arrangement.canPlay,
   *  #1203), while the playlist plays (start the take, then play()), when the arrangement holds no track of the selected id,
   *  for a MIDI track, and for a track holding a clip whose audio is not loaded
   *  (still loading, failed, or a clip that cannot be made from it); then, when
   *  no microphone is open or the open one has ended.
   *  options.clipName names the take: the clip is saved with it, trimmed, else
   *  'Recording' (core's recordedClipName, as <daw-editor>). */
  startRecording: (options?: StartRecordingOptions) => Promise<boolean>;
  /** Ends the take, stops the playback that runs with it, and adds the take to the
   *  track it was started on: one undo step. Cancels one that is still starting.
   *  A track gone by then, or one the arrangement refuses the take on, sets
   *  `error` and hands the audio over in `lostTake`. A take that captured
   *  nothing sets `error` alone ("No audio data captured"). Never rejects.
   *  A take that ends by itself (microphone unplugged: `error` says so;
   *  component hidden or unmounted mid-take) is added the same way; one that is
   *  lost at an unmount is a console warning only. */
  stopRecording: () => Promise<void>;
  requestMicAccess: () => Promise<void>; // Refused while recording (would record silence)
  changeDevice: (deviceId: string) => Promise<void>; // Refused while recording
}
```

### useRecording

```typescript
function useRecording(stream: MediaStream | null, options?: RecordingOptions): UseRecordingReturn;

interface UseRecordingReturn {
  isRecording: boolean;
  /** Elapsed time and live-preview peaks, published once per animation frame
   *  while recording. After a stop, duration is the recorded buffer's length;
   *  the next start resets both. */
  progress: RecordingProgressSource;
  audioBuffer: AudioBuffer | null;
  startRecording: () => Promise<boolean>;
  stopRecording: () => Promise<AudioBuffer | null>;
  error: Error | null;
}
```

### useMicrophoneAccess

```typescript
function useMicrophoneAccess(): UseMicrophoneAccessReturn;

interface UseMicrophoneAccessReturn {
  /** The open microphone's stream; null after stopStream(), an unplug (its
   *  track ends: `error` says so), a hide or unmount, and while a request is
   *  opening one (a request stops the open stream first). A microphone is
   *  open when stream !== null. A request made before a hide opens nothing:
   *  its grant is stopped, its refusal sets no error. */
  stream: MediaStream | null;
  devices: MicrophoneDevice[]; // { deviceId, label, groupId }; follows devicechange
  /** `devices` names the real microphones: false before a first grant, and
   *  true on mount when Chromium already holds the permission (our runs).
   *  Changes only when the list is read again (mount, devicechange, a grant),
   *  not when a read fails. */
  hasLabels: boolean;
  isLoading: boolean;
  /** Opens a microphone: `deviceId` by exact id, else the one a `deviceId` in
   *  `audioConstraints` names, else the default. Recording
   *  defaults: echoCancellation, noiseSuppression and autoGainControl off,
   *  latency 0; `audioConstraints` overrides them. Opens nothing by itself. */
  requestAccess: (deviceId?: string, audioConstraints?: MediaTrackConstraints) => Promise<void>;
  stopStream: () => void;
  /** A refused or failed request, a microphone that went away, or a device
   *  list that could not be read (set only by the newest read made).
   *  requestAccess() clears it when it starts; a device list that is read
   *  after the failed one and succeeds clears that failure, and no other. */
  error: Error | null;
}
```

### RecordingOptions (`@dawcore/components`)

Options for `editor.startRecording(stream?, options?)` on `<daw-editor>`:

```typescript
interface RecordingOptions {
  trackId?: TrackId;
  bits?: 8 | 16;
  /** Fallback channel count when stream doesn't report one via getSettings(). Must be 1 or 2. */
  channelCount?: 1 | 2;
  /** Start playback during recording so user hears existing tracks. */
  overdub?: boolean;
  /** Display name for the take: shown in the live-preview clip header while
   *  recording and used as the finalized clip's name, trimmed. None, empty or
   *  only whitespace: "Recording…" in the header, "Recording" for the clip
   *  (core's recordingPreviewName / recordedClipName, as the React editor). */
  clipName?: string;
}
```

### useMicrophoneLevel

```typescript
function useMicrophoneLevel(
  stream: MediaStream | null,
  options?: {
    channelCount?: number; // Default: 1
    updateRate?: number; // Default: 60
  }
): UseMicrophoneLevelReturn;

interface UseMicrophoneLevelReturn {
  /** Live levels. Stable identity; the hook does not re-render as they change.
   *  Array length = detected mic channels (mono repeated up to channelCount). */
  meter: MeterSource;
  resetPeak: () => void; // Reset held peaks
  error: Error | null; // Meter setup error; cleared on successful re-setup
}
```

### microphoneRefusal (`@waveform-playlist/core`)

Why a take cannot record from a stream: there is none, or its track has ended. Both editors refuse a start with it:

```typescript
function microphoneRefusal(
  stream: MediaStream | null | undefined,
  isStarting?: boolean // default false; true: checked again as the capture is about to begin, other words
): Error | null; // null: it can record
```

### enumerateMicrophones (`@waveform-playlist/core`)

Framework-agnostic, permission-free microphone listing — usable without React (dawcore/vanilla consumers):

```typescript
function enumerateMicrophones(mediaDevices?: MediaDevices): Promise<MicrophoneEnumeration>;
function watchMicrophoneDevices(
  listener: (enumeration: MicrophoneEnumeration) => void,
  mediaDevices?: MediaDevices
): () => void; // returns unsubscribe; fires immediately + on every devicechange

interface MicrophoneEnumeration {
  supported: boolean; // false on SSR/insecure contexts (no navigator.mediaDevices)
  hasLabels: boolean; // false pre-permission — browsers redact labels (and often deviceIds)
  devices: MicrophoneDeviceInfo[]; // fallback labels generated when redacted
}

interface MicrophoneDeviceInfo {
  deviceId: string;
  label: string;
  groupId: string;
}
```

### useOutputMeter

_From `@dawcore/react/tone`_

```typescript
function useOutputMeter(options?: UseOutputMeterOptions): UseOutputMeterReturn;

interface UseOutputMeterOptions {
  channelCount?: number; // Default: 2
  updateRate?: number; // Default: 60
  isPlaying?: boolean; // Reset levels when false
}

interface UseOutputMeterReturn {
  /** Live output levels, one entry per channel. Stable identity; the hook
   *  does not re-render as they change. */
  meter: MeterSource;
  resetPeak: () => void; // Reset all peak hold indicators
  error: Error | null; // Meter setup error
}
```

### SegmentedVUMeter

```typescript
interface ColorStop {
  dB: number;
  color: string;
}

interface SegmentedVUMeterProps {
  /** A live meter (useOutputMeter().meter, useMicrophoneLevel().meter). The
   *  component draws each value straight to the DOM and does not re-render
   *  for it. Takes precedence over levels / peakLevels. */
  meter?: MeterSource;
  /** Per-channel levels (0-1) for a meter driven by props. */
  levels?: number[];
  peakLevels?: number[];
  channelLabels?: string[];
  orientation?: 'vertical' | 'horizontal';
  segmentCount?: number;
  dBRange?: [number, number];
  hideScale?: boolean;
  colorStops?: ColorStop[];
  segmentWidth?: number;
  segmentHeight?: number;
  segmentGap?: number;
  coloredInactive?: boolean;
  labelColor?: string; // default: the theme's textColorMuted, '#666' with no theme
  className?: string;
}
```

---

## Export

_From `@dawcore/react/tone`_

### useExportWav

```typescript
// Under a provider the end of an export is announced to a screen reader (exportFinished, exportFailed).
function useExportWav(): UseExportWavReturn;

interface UseExportWavReturn {
  /** Pass useTimeline().tracks (loaded clips only: an export during loading renders what has loaded).
   *  trackStates[i] is the mix of tracks[i]; a track with no entry is rendered with its own fields (the values
   *  it was created with). An export refused at once (no tracks or clips and no duration, unknown trackId) rejects and sets `error`
   *  without changing isExporting or progress. The mix leaves out every muted track, soloed or not.
   *  The file ends with the last clip or MIDI note, and with effects runs on until their tail is quiet,
   *  at most 60 s; one track's file is as long as the mix's. options.duration is the length instead.
   *  MIDI is rendered by the provider's adapter (PlayoutAdapter.prepareMidiRender), an engine being built waited
   *  for; with none (outside WebAudioProvider too) it is left out, with a warning per track. */
  exportWav: (
    tracks: readonly ClipTrack[],
    trackStates: readonly (TrackState | undefined)[],
    options?: ExportOptions
  ) => Promise<ExportResult>;
  /** True while any export started from this hook call is running */
  isExporting: boolean;
  /** Milestone (0-1) of the export started last from this hook call: 0 at the start, 0.1 before the offline
   *  render, 0.9 after it, 1 after WAV encoding. It does not move during the render. */
  progress: number;
  /** Message of the last export from this hook call that failed; cleared when an export starts */
  error: string | null;
}

/** Cleanup returned by an offline effects function (disposes offline instances / WAM clones). */
type OfflineEffectsCleanup = void | (() => void);

/** Master-chain effects function for offline rendering. May return a Promise —
 *  WAM entries are re-instantiated asynchronously on the offline context. Every
 *  live EffectsFunction is assignable to this type. */
type OfflineEffectsFunction = (
  masterVolume: Volume,
  destination: ToneAudioNode,
  isOffline: boolean
) => OfflineEffectsCleanup | Promise<OfflineEffectsCleanup>;

/** Per-track variant of OfflineEffectsFunction. Pre-fader: wire trackInput
 *  through the effects into faderInput (the track's volume stage). */
type OfflineTrackEffectsFunction = (
  trackInput: Gain,
  faderInput: ToneAudioNode,
  isOffline: boolean
) => OfflineEffectsCleanup | Promise<OfflineEffectsCleanup>;

interface ExportOptions {
  /** One track's file is named `<filename>_<track name>`; control characters and / \ : * ? " < > | in the name become _ */
  filename?: string;
  /** The one track to export, as it sounds alone (its mute and the others' solo
   *  ignored; the master chain applies when effectsFunction is given). Left out
   *  (undefined), the mix. Any other value that is not a track's id rejects. */
  trackId?: TrackId;
  /** Channels of the file, default 2; 1 is the mix of both sides, (left + right) / 2.
   *  null is not given; any other value rejects the export with a TypeError. */
  channels?: ExportChannels; // 1 | 2, from @waveform-playlist/core
  /** Length of the file in seconds, exactly; what it cuts off is not faded. null is not given; any other value
   *  that is not a finite number above 0 rejects with a TypeError. One file per track: export the mix, then
   *  each trackId with the mix's ExportResult.duration (equal lengths, and the mix is measured once). */
  duration?: number;
  autoDownload?: boolean;
  /** Fades are always rendered; each chain is rendered when its function is given. */
  effectsFunction?: OfflineEffectsFunction;
  createOfflineTrackEffects?: (trackId: TrackId) => OfflineTrackEffectsFunction | undefined;
  /** Called with 0.1 before the offline render, 0.9 after it and 1 after WAV encoding; not during the render. */
  onProgress?: (progress: number) => void;
  bitDepth?: 16 | 32;
}

interface ExportResult {
  audioBuffer: AudioBuffer;
  blob: Blob;
  duration: number; // seconds of audioBuffer, the tail included
}
```

---

## Keyboard Shortcuts

```typescript
function useKeyboardShortcuts(options: UseKeyboardShortcutsOptions): void;

interface UseKeyboardShortcutsOptions {
  shortcuts: KeyboardShortcut[];
  enabled?: boolean;
}

interface KeyboardShortcut {
  key: string;
  ctrlKey?: boolean; // true: must be held; unset or false: must NOT be held
  shiftKey?: boolean; // true: must be held; false: must not be; unset: either (Shift changes the key itself)
  metaKey?: boolean; // true: must be held; unset or false: must NOT be held
  altKey?: boolean; // true: must be held; unset or false: must NOT be held
  action: () => void;
  description?: string;
  preventDefault?: boolean;
}
// { key: 's' } is S alone: it does not run on Cmd+S. For Ctrl+K and Cmd+K, list two shortcuts.
// The first shortcut in a list that matches runs, and only that one.

// The built-in bindings, shared by React and <daw-keyboard-shortcuts> (from '@waveform-playlist/core'):
type KeyBinding = Pick<KeyboardShortcut, 'key' | 'ctrlKey' | 'shiftKey' | 'metaKey' | 'altKey'>;
type PlaybackShortcutAction = 'playPause' | 'stop' | 'rewindToStart';
type SplittingShortcutAction = 'splitAtPlayhead';
type UndoShortcutAction = 'undo' | 'redo';
type AnnotationShortcutAction =
  | 'selectPrevious'
  | 'selectNext'
  | 'selectFirst'
  | 'selectLast'
  | 'clearSelection'
  | 'moveStartEarlier'
  | 'moveStartLater'
  | 'moveEndEarlier'
  | 'moveEndLater'
  | 'playActive';
type ShortcutBindings<Action extends string> = Readonly<
  Record<Action, readonly Readonly<KeyBinding>[]>
>;
const DEFAULT_PLAYBACK_SHORTCUTS: ShortcutBindings<PlaybackShortcutAction>; // Space, Escape, 0. Frozen.
const DEFAULT_SPLITTING_SHORTCUTS: ShortcutBindings<SplittingShortcutAction>; // S. Frozen.
const DEFAULT_UNDO_SHORTCUTS: ShortcutBindings<UndoShortcutAction>; // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z. Frozen.
const DEFAULT_ANNOTATION_SHORTCUTS: ShortcutBindings<AnnotationShortcutAction>; // Frozen.
interface ShortcutHandler {
  action: () => void;
  description?: string;
}
// One KeyboardShortcut per binding of each action that has a handler: the binding's key and
// modifiers (keyBindingOf), the handler's action and description.
function bindShortcuts<Action extends string>(
  bindings: ShortcutBindings<Action>,
  handlers: Partial<Record<Action, ShortcutHandler>>
): KeyboardShortcut[];
// The key and the modifiers a binding names (null or not given: left out), nothing else it carries.
function keyBindingOf(binding: Readonly<KeyBinding>): KeyBinding;
// A remap: one binding per action. An action left out (or null) keeps its default bindings; a
// remapped action has the one binding in place of all of them. Taken by <KeyboardShortcuts>, the providers' annotationList.shortcuts,
// usePlaybackShortcuts, useAnnotationKeyboardControls, <daw-keyboard-shortcuts>, <daw-annotation-track>.
type PlaybackShortcutMap = Partial<Record<PlaybackShortcutAction, KeyBinding>>;
type SplittingShortcutMap = Partial<Record<SplittingShortcutAction, KeyBinding>>;
type UndoShortcutMap = Partial<Record<UndoShortcutAction, KeyBinding>>;
interface AnnotationShortcutMap {
  /* one optional KeyBinding per AnnotationShortcutAction */
}
function remapBindings<Action extends string>(
  defaults: ShortcutBindings<Action>,
  remap: Partial<Record<Action, KeyBinding | null>> | null | undefined
): ShortcutBindings<Action>; // no remap: the defaults themselves
// Undo and redo: a binding that names neither Ctrl nor Meta is the key with either, and with the
// action's own Shift (redo: held) when it names none; one that names either is taken as written.
function remapUndoBindings(
  remap: UndoShortcutMap | null | undefined
): ShortcutBindings<UndoShortcutAction>;

// The annotation widgets' keys (#723), shared by both editors (from '@waveform-playlist/core').
// The lane (a listbox) and the list (a grid) each handle their own key presses with these.
const DEFAULT_ANNOTATION_WIDGET_LABEL = 'Annotations'; // the default aria-label of the lane and the list
interface AnnotationWidgetState {
  count: number; // how many annotations the widget shows
  index: number; // the annotation the widget's Tab stop is on (-1: none)
  selected: boolean; // the annotation at `index` is the selected one
  editable: boolean; // the boundaries can be edited
}
// The action a key press in a widget means, or null: a held key (repeat), a key the focused
// field owns (keyBelongsToFocusedControl), a key of an input method's composition
// (isComposingKey), a key bound to nothing, or an action that does not
// apply (selection keys need annotations, clearSelection a selected annotation, the boundary
// keys a selected annotation and `editable`, playActive a Tab stop). First match in `bindings` order.
function annotationWidgetAction(
  event: KeyboardEvent,
  bindings: ShortcutBindings<AnnotationShortcutAction>,
  state: AnnotationWidgetState
): AnnotationShortcutAction | null;
// The index a navigation action moves to. From a selected annotation, next/previous move one and
// wrap; with nothing selected they select the annotation at the Tab stop (as a native listbox);
// from no Tab stop next goes to the first, previous to the last. Home/End: first/last.
// null with no annotations and for an action that does not navigate.
function annotationIndexAfter(
  action: AnnotationShortcutAction,
  count: number,
  index: number,
  selected: boolean
): number | null;
// A lane box's accessible name: its label and its time range ('Intro 0:01.000–0:03.500'),
// the range alone for a blank label.
function annotationBoxName(label: string, start: number, end: number): string;
// The list's row keys (the grid pattern, not remappable): F2 on a row → 'enter' (focus into its
// fields and buttons), Escape inside an entered row → 'leave'. Any modifier held, or a key of an
// input method's composition (isComposingKey): null.
function annotationRowKey(event: KeyboardEvent, entered: boolean): 'enter' | 'leave' | null;
// The id a holder of `id` has after a change, in both editors (the selection, the Tab stop memory,
// focus, <daw-annotation-list>'s row being edited): its own while `after` holds it, a swap included, else the id
// `renamed` gave it; undefined when it is gone and was not renamed.
function annotationIdAfterChange(
  id: string,
  after: readonly string[],
  renamed: ReadonlyMap<string, string>
): string | undefined;
// Where focus goes when the annotations change while focus is on focusedId, in both editors:
// an id still in `after` keeps focus (a swap included); one that is gone and was renamed
// (old id → new id, as a store reports it) keeps focus under the new id; a removed one
// passes it to the next annotation of `before` still in `after`, else the nearest before it.
// null when the annotation is still there or none is left.
interface AnnotationFocusTarget {
  id: string;
  removed: boolean;
} // removed: the target is the Tab stop while nothing is selected
function annotationFocusAfterChange(
  focusedId: string,
  before: readonly string[],
  after: readonly string[],
  renamed?: ReadonlyMap<string, string>
): AnnotationFocusTarget | null;
// Who takes a key press before the annotation keys: a mounted <KeyboardShortcuts> (its
// additionalShortcuts, and with playback Stop while playing or recording), usePlaybackShortcuts while
// enabled, and <daw-keyboard-shortcuts> register a check for their own editor, and an annotation
// widget asks the checks of its own editor only. `editor` is the <daw-editor> element, or in React
// the provider's usePlaybackRefs().currentTimeRef; null: nothing is registered, nothing goes first.
// The registry is on globalThis under a versioned key, so two copies of core share it.
type TakesKeyFirst = (event: KeyboardEvent) => boolean;
function registerShortcutsFirst(editor: object | null, takes: TakesKeyFirst): () => void; // returns the unregister function
function takenByShortcutsFirst(editor: object | null, event: KeyboardEvent): boolean;

interface UsePlaybackShortcutsOptions {
  enabled?: boolean; // Default: true
  additionalShortcuts?: KeyboardShortcut[]; // Matched before the defaults
  playbackShortcuts?: PlaybackShortcutMap | null; // Another key per default action
  shortcuts?: KeyboardShortcut[]; // Only these; the defaults, additionalShortcuts and playbackShortcuts are not used
}
function usePlaybackShortcuts(options?: UsePlaybackShortcutsOptions): UsePlaybackShortcutsReturn;
// Under either provider (WebAudioProvider or MediaElementProvider); the keys act on the whole window.
// Default shortcuts: Space (play/pause), Escape (stop), 0 (rewind: seekTo(0))
// Space starts playback exactly as <PlayPauseButton> does when not playing: the highlighted selection (looping off), else from the cursor.
// With the cursor inside the selection (e.g. paused there) both resume from the cursor to the selection's end.
// setSelection(start, end) during playback: a range plays start -> end; a collapsed selection continues open-ended.
// Pointer on the waveform during playback: nothing before the release. Automatic scroll off: a drag is previewed, then becomes the selection (played);
// a click seeks to the press. Automatic scroll on: press + release = one seek to the press, no range.
// A shortcut is skipped when the focused control uses the key itself, however it got focus:
//   - input (every type, incl. range and checkbox), textarea, select, contenteditable: every key
//   - Escape while a modal <dialog> or [aria-modal="true"] is open
//   - Space / Enter on a focused <button> or <summary>; Enter (not Space) on a focused <a href>
//     (not a <button aria-disabled="true">: it uses no keys, so after clicking Stop, Space plays; #726)
//   - while an input/select/textarea has focus NO shortcut fires (incl. undo, split)
//   - so after clicking Mute, Space toggles Mute again; Space is play/pause when focus is not on a control
//   - elements with only an ARIA role (<div role="button">) are NOT covered
// An Escape whose default something other than a shortcut list already prevented fires no shortcut (#848):
//   dnd-kit prevents it when it cancels a drag, so Escape during a drag only cancels the drag; an app's own
//   preventDefault() on Escape before the library's window listener also switches off Stop and the deselect.
//   Two shortcut lists that both bind Escape both run.
// Undo / redo (useEditorControls, <KeyboardShortcuts undo />) do nothing while a clip move, a clip trim or a track-reorder drag is in progress (#848).
```

---

## The View: Roots, Parts, Ready-Made Compositions

The view is composed. A part is drawn because it is rendered inside a root; there are no props that switch a part on. The parts that work under both providers are exported from `@dawcore/react`, the roots and the parts of one provider from its entry (`/web-audio`, `/media-element`; the [Entries](#entries) table). Guide: [Composing the View](./react/guides/composing-the-view.md). Coming from the props that used to switch the parts: [upgrade guide](./react/upgrading.md#the-view-is-composed-from-parts-the-show-and-render-props-and-the-providers-timescale-and-controls-are-removed).

```tsx
// What <Waveform /> renders (WebAudioProvider):
<WaveformRoot className={className}>
  <WaveformTimescale />
  <WaveformLoopRegion />
  <WaveformTrackControls />          {/* a 200 px column */}
  <WaveformTracks />
  <WaveformAnnotationBoxes />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList />                   {/* draws nothing while there are no annotations */}

// <WaveformEditor />: the same, with
<WaveformTracks>
  <WaveformClipHeaders />
  <WaveformFades />
</WaveformTracks>

// No ready-made composition draws the timeline grid. Compose the view with it:
<WaveformTracks>
  <WaveformClipHeaders />
  <WaveformFades />
  <WaveformGrid />                   {/* the timeline grid under the rows */}
</WaveformTracks>

// What <MediaElementWaveform /> renders (MediaElementProvider):
<MediaElementWaveformRoot className={className}>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformAnnotationBoxes />
  <WaveformSelection />
  <WaveformPlayhead />
</MediaElementWaveformRoot>
<AnnotationList />
```

```typescript
// The ready-made compositions. What a view draws is no prop: compose the parts for that.
interface WaveformProps {
  className?: string;
  /** The spoken name of the view, a role="group". Default: 'Audio editor'. */
  'aria-label'?: string;
  /** The id of the element that names the view; it wins over aria-label. */
  'aria-labelledby'?: string;
}
type WaveformEditorProps = WaveformProps;

interface MediaElementWaveformProps {
  className?: string;
}

// Roots. WaveformRoot: WebAudioProvider. MediaElementWaveformRoot: MediaElementProvider.
interface WaveformRootProps {
  className?: string;
  /** The spoken name of the view, a role="group" around the track controls and the timeline.
   *  Default: 'Audio editor' (core's DEFAULT_EDITOR_LABEL). WaveformFrame of @dawcore/react/ui takes
   *  the same two props, and is no group without them. */
  'aria-label'?: string;
  /** The id of the element that names the view; it wins over aria-label, which is used when the page has no such element. */
  'aria-labelledby'?: string;
  /** The parts, and anything else to draw over the tracks. */
  children?: ReactNode;
}
interface MediaElementWaveformRootProps {
  className?: string;
  /** The parts, and anything else to draw over the track. */
  children?: ReactNode;
}

// Parts.
interface WaveformTimescaleProps {
  /**
   * Custom tick label. `label` is already formatted for the scale mode. The
   * output is decorative: it is inside the timescale's `aria-hidden` wrapper,
   * hidden from assistive technology, so it must not be focusable or
   * interactive (no buttons, links or `tabIndex`).
   */
  renderTick?: (label: string, pixelPosition: number) => ReactNode;
  /**
   * Width of one label character in pixels, which spaces the labels so they do
   * not overlap. Set it when `renderTick` draws labels in another size than the
   * default ones. Default: 0.625 × the default labels' font size (0.75rem) at
   * the page's root font size.
   */
  labelCharWidth?: number;
  /**
   * Height in pixels of the timescale strip. The root reads it from the
   * element, as it reads the width of the controls part: the strip is the
   * root's own, above the scrolling area. Cut to whole pixels; one that is
   * then not from 1 to core's `MAX_PIXELS` draws the default, with a
   * development warning. Default: 30 (core's `DEFAULT_TIMESCALE_HEIGHT`)
   */
  height?: number;
}
// A height cut to whole pixels that is not from 1 to MAX_PIXELS (0.5, Infinity): 30 is drawn, one development warning. The first
// WaveformTimescale among the root's children decides; a strip with only a WaveformLoopRegion is 30.
// WaveformLoopRegion: no props. WebAudioProvider only.

interface WaveformTrackControlsProps {
  // WebAudioProvider only
  /** Width of the controls column in pixels. Default 200. The root reads it
   *  from the element, so it must be on the part itself. */
  width?: number;
  /** The control panel of a track, as a template: it is rendered once per
   *  track, inside that track's context, which `useTrack()` and the built-in
   *  pieces (`<TrackName />`, `<TrackMuteButton />`, …) read. Default:
   *  `<DefaultTrackControls />`. */
  children?: ReactNode;
}
// The word for a track with an empty name is <WaveformViewOptions untitledTrack>.
// Removed (#687): renderTrackControls, onRemoveTrack, trackReordering, SortableTrackControls.

// The control panel of a track. Everything below works ONLY among the children of
// <WaveformTrackControls>; elsewhere useTrack() (and so every piece) throws
// "useTrack must be used within <WaveformTrackControls>…".

/** What `useTrack()` returns: one track's identity, mixer state and bound actions. */
interface TrackContextValue {
  /** The track's id. */
  id: TrackId;
  /** `'audio'` or `'midi'`. */
  kind: TrackKind;
  /** The track's position in the list of tracks, from 0. Changes on a reorder. */
  index: number;

  /**
   * The track's name, or the untitled word (`<WaveformViewOptions untitledTrack>`,
   * default `Untitled`) when its name is empty or only whitespace. Shown and spoken by the
   * built-in pieces.
   */
  name: string;
  /** The track's own mute, or true while a take is recording onto it (`isRecording`). */
  muted: boolean;
  soloed: boolean;
  /** Linear gain, 0 or more (the built-in slider sets 0 to 1). */
  volume: number;
  /** -1 (left) to 1 (right). */
  pan: number;
  /** The pan law: 'auto' until the track's first decoded audio decides it. */
  panLaw: PanLaw;
  /** How the track is drawn. Always `'waveform'` for a MIDI track. */
  renderMode: RenderMode;

  /** Whether this is the selected track. */
  isSelected: boolean;
  isFirst: boolean;
  isLast: boolean;
  /** True for an audio track under a `<SpectrogramProvider>`: `setRenderMode`
   *  and `openSpectrogramSettings` then do something. */
  hasSpectrogram: boolean;
  /**
   * True while a take is being recorded onto this track (one of
   * `arrangement.takes`, past its start). The track plays muted for the take and `muted` is
   * true, while the track's own mute (`arrangement.getMixer()`) is not
   * changed by the take: a mute set meanwhile stays after it (#843). The
   * built-in `<TrackMuteButton />` is unavailable (`aria-disabled`) while this is true; an app's
   * own mute control can do the same, since toggling from `muted` here would
   * set the track's own mute from the take's mute.
   */
  isRecording: boolean;
  // Removed (#812): isLoading. The values above are the arrangement's mix also while
  // the track's audio loads, the actions work then, and the pieces are enabled.

  // Actions. Each keeps its identity while the track's slot is mounted and a
  // track menu neither becomes available nor stops being so. The four mixer
  // actions are undo steps (#843); `options` (the engine's
  // `MixerChangeOptions`) makes calls with one `gesture` id one step, or a
  // value with `undoable: false` no step.
  setMuted: (muted: boolean, options?: MixerChangeOptions) => void;
  setSoloed: (soloed: boolean, options?: MixerChangeOptions) => void;
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setVolume: (volume: number, options?: MixerChangeOptions) => void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setPan: (pan: number, options?: MixerChangeOptions) => void;
  /** 'mono' or 'stereo'; any other value throws a TypeError. Nothing happens for a MIDI track. */
  setPanLaw: (panLaw: DecidedPanLaw, options?: MixerChangeOptions) => void;
  /** Makes this the selected track. */
  select: () => void;
  /** Moves the track one position up. Nothing happens for the first track. */
  moveUp: () => void;
  /** Moves the track one position down. Nothing happens for the last track. */
  moveDown: () => void;
  /**
   * Sets the track's `renderMode` in the arrangement: an undo step. The mode
   * the track is already drawn with (an unset one is `'waveform'`) changes
   * nothing, and so does any mode for a MIDI track. Nothing happens without a
   * `<SpectrogramProvider>`.
   */
  setRenderMode: (mode: RenderMode) => void;
  /** Opens the spectrogram settings of this track. Nothing happens without a `<SpectrogramProvider>`. */
  openSpectrogramSettings: () => void;
}
function useTrack(): TrackContextValue;

/** The default panel: name, track menu, mute, solo, volume, pan. No remove
 *  button and no reorder grip. Pan is left out in a track under 98 px, Volume too under
 *  74 px (core's trackSliderMinHeights), unless the slider has
 *  the focus or is being dragged. */
interface DefaultTrackControlsProps {
  /** Drawn inside the panel, below the sliders. Takes its own height from the sliders' room. */
  children?: ReactNode;
}

// The pieces, each bound to the track whose panel it is rendered in. Every control is
// named with its track, after its word (`Mute, Vocals`; WCAG 2.4.6 and 2.5.3), and the
// sliders speak their value. English defaults: core's DEFAULT_TRACK_CONTROL_TEXT (the
// same texts as dawcore's track controls).
//   TrackName          the name on one line (useTrack().name: 'Untitled' for an empty
//                      name, see untitledTrack); attribute data-track-name; no props
//   TrackMuteButton    shows "Mute", named "Mute, <track>", aria-pressed; aria-disabled
//                      while a take is recorded onto the track
//   TrackSoloButton    shows "Solo", named "Solo, <track>", aria-pressed
//   TrackVolumeSlider  0 to 1, named "Volume, <track>", aria-valuetext "75%"
//   TrackPanSlider     -1 to 1, named "Pan, <track>", aria-valuetext "Left 30" / "Centre" /
//                      "Right 30"; the L and R beside it are aria-hidden
//   TrackMenuButton    render mode + spectrogram settings; draws nothing without a
//                      SpectrogramProvider and nothing for a MIDI track; no props
//   TrackReorderGrip   drag grip + move up/down buttons ("Drag to reorder track <track>",
//                      "Move track up <track>", "Move track down <track>"); buttons work with
//                      no setup, the drag needs a DragDropProvider above the view
//                      (ClipInteractionProvider or the app's own, with no handler); attribute
//                      data-track-reorder-grip
// An app's text function that throws or returns no string falls back to the English
// default (one development warning per piece and prop); one that returns an empty or
// blank string falls back too, with no warning. A visible word (children) that is not
// text (an icon, a translation component) is spoken as the English word: give `label`
// with it (one development warning without).

interface TrackToggleButtonProps {
  // TrackMuteButton, TrackSoloButton
  /** The visible word. Default 'Mute' / 'Solo'. Spoken before the track's name when it
   *  is text (`Stumm, Vocals`); content that is not text is spoken as the English word. */
  children?: ReactNode;
  /** The spoken name, from the track's name. Default: the word, ', ', the track's name. */
  label?: (trackName: string) => string;
}

interface TrackSliderProps {
  // TrackVolumeSlider, TrackPanSlider
  /** The spoken name. Default 'Volume, <track>' / 'Pan, <track>'. */
  label?: (trackName: string) => string;
  /** The spoken value (aria-valuetext). Default '75%' / 'Left 30', 'Centre', 'Right 30'. */
  formatValueText?: (value: number) => string;
}

// Unavailable (aria-disabled) while a take is on its track; ClearAllButton while any take is there.
interface TrackRemoveButtonProps {
  /** Called with the track's id. Removing the track from your `tracks` is yours to do. */
  onRemove: (trackId: TrackId) => void;
  /** The button's name and tooltip. Default 'Remove track <track>'. */
  label?: (trackName: string) => string;
}

interface TrackReorderGripProps {
  /** Default 'Move track up <track>'. */
  moveUpLabel?: (trackName: string) => string;
  /** Default 'Move track down <track>'. */
  moveDownLabel?: (trackName: string) => string;
  /** The grip's name and tooltip. Default 'Drag to reorder track <track>'. */
  dragLabel?: (trackName: string) => string;
}

/**
 * `useTrackReorderHandle()`: for a drag grip of your own. It carries the drag out under any
 * DragDropProvider: selects the track, previews the drop, reorders at the release (one undo
 * step). Undo and redo wait; another order of the tracks meanwhile cancels the drag.
 */
interface TrackReorderHandle {
  /** Attach to the element the track is dragged by (a grip). */
  handleRef: (element: Element | null) => void;
  /** True while this track is the one being dragged. */
  isDragSource: boolean;
}
function useTrackReorderHandle(): TrackReorderHandle;

// Placement and cost:
// - Each track has a slot in the column: as wide as the column, as tall as the track's
//   row, overflow hidden. A custom panel fills it with height: 100%. The element inside
//   the slot that holds the panel has data-track-controls="<track id>"; a reorder drag
//   moves the slot around it. No reorder remounts a slot, so state inside a panel survives.
// - The slot is a role="group" named with the track's shown name; the selected track's has
//   aria-current="true", and a mark over the slot and the row ([data-selected-track-mark]).
// - A click anywhere in a slot selects the track, and so does focus on a control in it, or a change
//   of its value: every control, unavailable ones, TrackRemoveButton and your own included.
//   stopPropagation() in a control's click handler does not prevent it. A choice in the open track menu selects too.
// - When a track goes with the focus in its slot (or in its open track menu), the focus moves to the
//   same control of the next track, else of the previous one, else to the timeline; no track is
//   selected by it. A focus elsewhere is left alone.
// - The track menu gives the focus back to its button when it closes on Escape or after a choice.
// - Children that are false, 0 or '' draw empty panels; only null and undefined mean
//   "the default panel".
// - TrackRemoveButton places itself at the slot's top left, TrackReorderGrip at its right
//   edge (the default panel makes room for the grip). DefaultTrackControls fills the
//   slot: an element rendered BESIDE it in the flow is outside the visible slot, so a
//   control of your own goes INSIDE, as a child of <DefaultTrackControls>.
// - The part keeps its previous children while the new ones are equal (element types,
//   keys, props by Object.is; `children` recursively; `style` one level deep). Inline
//   children cost nothing while their props are stable; an inline function or object as
//   a prop renders every panel on each render of the composing component.
//
//   <WaveformTrackControls width={180}>
//     <DefaultTrackControls />
//     <TrackRemoveButton onRemove={removeTrack} />   // removeTrack(trackId), stable
//     <TrackReorderGrip />
//   </WaveformTrackControls>

interface WaveformTracksProps {
  /** Draw each clip's waveform scaled by its gain (clamped). Default: false. */
  gainScaled?: boolean;
  /** `WaveformClipHeaders`, `WaveformFades`, `WaveformRecordingPreview`: markers that
   *  switch a per-clip part on; `WaveformGrid`: the timeline grid under the rows.
   *  Nothing else is rendered from here. */
  children?: ReactNode;
  /** The spoken name of the list of clips (a listbox, there while clips can be dragged). Default 'Clips'. */
  clipLabel?: string;
}

// '@dawcore/react/web-audio': the panel that moves, trims and removes the selected clip without a
// drag. <WaveformEditor> draws it below the tracks while clips can be dragged; place it yourself in a view of
// your own, under the same ClipInteractionProvider (its snap is the step of a button).
interface ClipControlsProps {
  text?: Partial<ClipControlsText>; // core's; English for each word left out or blank
}
// WaveformClipHeaders, WaveformFades, WaveformGrid: no props. Children of WaveformTracks only.
// WaveformGrid: the timeline grid under the rows (no ready-made composition has it; <daw-editor grid>
// is the same grid). A 1 px line at every tick of the ruler the view draws: the time ruler, or under a
// BeatsAndBarsProvider in beats mode the beats ruler, with a stripe on every other beat where a beat is
// 12 px or more and under 512 px. Nothing under MediaElementProvider (development warning).
// While drawn: rows transparent, clips solid (each keeps its row's colour without the grid), a selected
// row in theme.gridSelectedTrackBackground. As wide as the timeline, as tall as the rows (no track:
// emptyTracksHeight). Its box carries data-waveform-grid (the first child of the tracks area,
// data-waveform-tracks); lines and stripes are elements in it, for the visible part only. aria-hidden,
// no pointer events. Forced colours: GrayText lines, minor dashed, no stripes.
// A clip header shows the clip's name, else its track's name, else the untitled word
// (<WaveformViewOptions untitledTrack>, default 'Untitled'), as <daw-editor clip-headers> does.

interface WaveformRecordingPreviewProps {
  // child of WaveformTracks; WebAudioProvider only
  recordingState: WaveformRecordingState;
}
/** Live recording state for the real-time waveform preview. */
interface WaveformRecordingState {
  isRecording: boolean;
  /** Which track is being recorded into. */
  trackId: TrackId;
  /** Where on the timeline the take started, in samples at the provider's rate. */
  startSample: number;
  /** The take's elapsed time and per-channel preview peaks, from
   *  useRecording / useIntegratedRecording. Only the preview clip follows
   *  it frame by frame. */
  progress: RecordingProgressSource;
  /** Bit depth of the peak values. */
  bits: 8 | 16;
  /** The take's name, drawn in the preview's header: useIntegratedRecording's recordingClipName.
   *  Trimmed; none, null, empty or only whitespace: 'Recording…' (core's recordingPreviewName). */
  clipName?: string | null;
}

interface WaveformAnnotationBoxesProps {
  // either provider
  /**
   * The label of a box, from the annotation and its index. Default: the
   * annotation's id. Pass a function that keeps its identity (defined outside
   * the component, or memoized): a new one renders every box.
   */
  getLabel?: GetAnnotationBoxLabelFn;
  /**
   * Height of the row in pixels. Default: 32 (core's
   * `DEFAULT_ANNOTATION_LANE_HEIGHT`, as `<daw-annotation-track height>`).
   * It is cut to whole pixels; a value that is then not from 1 to
   * `MAX_PIXELS` (or is not finite) is replaced by 32, with a development
   * warning (once per value).
   */
  height?: number;
  /**
   * The name of the lane, a listbox of the annotations (#723). Default:
   * `'Annotations'` (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`).
   */
  'aria-label'?: string;
}
// The lane is a listbox (aria-orientation="horizontal"), one Tab stop; each box is an option
// (aria-selected, data-annotation-id, aria-label = core's annotationBoxName(label, start, end)).
// Its keys act only while a box has focus (see useAnnotationKeyboardControls): arrows/Home/End
// move the selection and focus, Enter plays the focused annotation (playAnnotation), Escape
// deselects, [ ] { } move the selected annotation's edges while `editable` is on. The remap is
// the provider's annotationList.shortcuts. A focused box has a ring in the theme's textColor,
// inside the box. The edge handles are out of the Tab order and the
// accessibility tree.
type GetAnnotationBoxLabelFn = (annotation: AnnotationData, index: number) => string;

// Not a part: the annotation text list, anywhere under either provider.
interface AnnotationListProps {
  /** Height of the list in pixels. Without it the list is at most 200 px high. */
  height?: number;
  /**
   * Buttons shown on each row while the provider's `editable` option is on
   * (delete, split, …). An action is called with the annotation, its index,
   * the annotations and `{ linkEndpoints, continuousPlay }` as the provider
   * has them. Pass an array that keeps its identity: a new one renders every
   * row.
   */
  actions?: AnnotationAction[];
  /**
   * Where a row is put when the list scrolls to it: the selected row when
   * the selection changes, the playing row when playback moves to it.
   * `'none'` for a list that does not follow either. Default: `'center'`.
   */
  scrollActivePosition?: ScrollLogicalPosition | 'none';
  /** Which containers scroll: only the list (`'nearest'`), or the page too (`'all'`). Default: `'nearest'`. */
  scrollActiveContainer?: 'nearest' | 'all';
  /**
   * Draws a row, in place of the default one: called with
   * `{ annotation, index, isActive, isPlaying, onClick, formatTime, fieldTabIndex }`.
   * Give `fieldTabIndex` to each button, field or link of the row: the row is one
   * stop of the list, and F2 moves focus into it. Define the
   * function outside the component (or memoize it): one written inline is a
   * new function on every render of your component and renders every row.
   */
  children?: (item: RenderAnnotationItemProps) => React.ReactNode;
  /**
   * The name of the list, a grid of the annotations (#723). Default:
   * `'Annotations'` (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`).
   */
  'aria-label'?: string;
}
// The list is a grid, one Tab stop: a row per annotation, holding one gridcell that takes focus
// (see AnnotationTextProps). The keys are the lane's, while a row has focus; F2 moves focus
// into the row's fields, buttons and links, Escape (or Enter in a text field of the default row)
// back to the row.

// From @waveform-playlist/core:
interface AnnotationActionOptions {
  /** Whether annotation endpoints are linked (moving one endpoint moves the other) */
  linkEndpoints?: boolean;
  /** Whether to continue playing after an annotation ends */
  continuousPlay?: boolean;
  /** Additional custom properties */
  [key: string]: unknown;
}
interface AnnotationAction {
  class?: string;
  text?: string;
  title: string;
  action: (
    annotation: AnnotationData,
    index: number,
    annotations: AnnotationData[],
    opts: AnnotationActionOptions
  ) => void;
  /** A held Enter runs the action again and again, for a step. Default false: one press runs it once. */
  repeats?: boolean;
}
// The list (AnnotationList, AnnotationText with a store) calls `action` with copies of the
// store's list as it is at the click: a new array and a copy of each annotation with its
// `lines`, so the action changes them in place. `index` is the position in that list. The
// result is written with store.update; annotations the action left unchanged keep their objects.
interface RenderAnnotationItemProps {
  annotation: AnnotationData;
  index: number;
  /** The annotation is the selected one. */
  isActive: boolean;
  /** The playhead is in the annotation while playing (on pause: the cursor is). */
  isPlaying: boolean;
  onClick: () => void;
  /** The list's own formatter, `formatAnnotationTime`: `m:ss.mmm`, `h:mm:ss.mmm` from an hour. */
  formatTime: (seconds: number) => string;
  /**
   * The `tabIndex` for the row's own fields and buttons: -1 while the row is
   * one stop of the list (the grid pattern), 0 once F2 has moved focus into
   * the row. Give it to every focusable element of a custom row.
   */
  fieldTabIndex: 0 | -1;
}
// Removed (#723) from core: the types AnnotationListOptions and AnnotationEventMap (nothing read them).
// WaveformSelection: no props. Either provider.
interface WaveformPlayheadProps {
  // either provider
  /** Custom playhead render function. Receives position (pixels) and color from theme. */
  renderPlayhead?: RenderPlayheadFunction;
}

// The view only draws a take. That one runs is on the arrangement
// (arrangement.takes): useIntegratedRecording adds it. StopButton, Space and
// Escape end and save it, and stop playback; PlayPauseButton is unavailable.
```

Rules:

- A part must be a child of its root (a fragment is fine). A part wrapped in your own component is not recognised: a wrapped `WaveformTimescale` / `WaveformTrackControls` is drawn among the tracks, a wrapped `WaveformClipHeaders` does nothing. Development builds warn once in the console (`[waveform-playlist] …`); nothing throws for this.
- `WaveformClipHeaders`, `WaveformFades`, `WaveformGrid`, `WaveformRecordingPreview` are children of `WaveformTracks` and draw nothing elsewhere. One `WaveformTracks` per root, as the root's own child.
- The timescale strip (30 px, or the `height` of the first `WaveformTimescale`) exists when the root has a `WaveformTimescale` or a `WaveformLoopRegion`; the controls column exists when it has a `WaveformTrackControls`.
- A child of a root that is not a part is drawn in the scrolling tracks area, in order.
- Under `MediaElementProvider`: `WaveformLoopRegion` throws, `WaveformTrackControls` draws nothing as a child of the root (wrapped in a component it throws), `WaveformClipHeaders` shows the track's `name` (the untitled word without one), `WaveformGrid` draws nothing (development warning), and nothing supports dragging the clip.
- `WaveformTimescale`, `WaveformLoopRegion`, `WaveformTrackControls`, `WaveformTracks` and `WaveformAnnotationBoxes` throw outside a root. `WaveformSelection` and `WaveformPlayhead` draw wherever they are rendered under a provider.
- Switch a part with `{flag ? <Part /> : null}`; a list of changing length remounts later parts unless they have keys.
- The time ruler and the controls column are not provider props and not in `useAudioSettings()`: they exist when their parts are rendered.

### View options

Row height, bar style, playhead width, the word for an untitled track and the height of an empty tracks area are set with `<WaveformViewOptions>` (`@dawcore/react`), for every root below it, under either provider. It may sit above the provider and above several providers. The roots, the parts, the ready-made compositions and the providers take none of these options. Upgrade entry: [view options](./react/upgrading.md#the-options-that-only-affect-how-a-view-draws-are-waveformviewoptions-they-leave-the-providers).

```typescript
// packages/react/src/components/WaveformViewOptions.tsx
interface WaveformViewOptionsProps {
  /** Height in pixels of one channel of a track. Default: 100 */
  waveHeight?: number;
  /** Width in pixels of a waveform bar. Default: 1 */
  barWidth?: number;
  /** Space in pixels between two bars. Default: 0 */
  barGap?: number;
  /** Draw bars with rounded caps (radius `barWidth / 2`). Default: false */
  roundedBars?: boolean;
  /** Width in pixels of the playhead line. Default: 1, whatever `barWidth` and `barGap` are */
  progressBarWidth?: number;
  /** The word shown and spoken for a track whose name is empty or only whitespace: in its
   *  track controls (`Mute, Untitled`) and in the header of a clip with no name of its own.
   *  Default: 'Untitled'. An empty or blank word keeps the default; one that is not a
   *  string keeps it with a development warning. */
  untitledTrack?: string;
  /** Height in pixels of the tracks area while there is no track, with or without
   *  `<WaveformGrid />`. 0 draws no area. Default: 200 (core's DEFAULT_EMPTY_TRACKS_HEIGHT) */
  emptyTracksHeight?: number;
  /** The spoken name of the view's scroll area, a role="region" (a landmark) that is a Tab
   *  stop while its content is wider than it, tabindex -1 otherwise (core's timelineTabIndex,
   *  given the width only: the area does not scroll vertically).
   *  Default: 'Timeline' (core's DEFAULT_TIMELINE_LABEL); an empty or blank text keeps it,
   *  one that is not a string keeps it with a development warning. Give each view on a page
   *  its own name. WaveformFrame of `@dawcore/react/ui` takes the same `timelineLabel` prop. */
  timelineLabel?: string;
  children?: ReactNode;
}
```

```tsx
<WaveformViewOptions waveHeight={100} barWidth={2} barGap={1}>
  <MediaElementProvider track={a}>
    <MediaElementWaveform />
  </MediaElementProvider>
  <MediaElementProvider track={b}>
    <MediaElementWaveform />
  </MediaElementProvider>
</WaveformViewOptions>
```

- A prop left out is inherited from the `<WaveformViewOptions>` above (`??`, so `0` and `false` are values), then from the defaults. A nested one cannot return an option to its default: write the value (`progressBarWidth={7}` outside and `barWidth={4}` inside leaves the playhead 7 px).
- It goes ABOVE a root. A root reads the options above itself, so one written among a root's children does nothing for that root, the parts inside it are not recognised, and a development build warns once.
- Corrected by the root with core's rules (the ones `<daw-editor>` draws with), one development warning per message: `waveHeight` is cut to whole pixels and becomes the default (100) when it is then not from 1 to `MAX_PIXELS` (`drawnPixels`); a `barWidth` that is not a finite number above 0 becomes 1 (`isValidBarWidth`); a `barGap` that is not a finite number of 0 or more becomes 0 (`isValidBarGap`); a `progressBarWidth` that is not a finite number above 0 becomes 1 (leave `<WaveformPlayhead>` out to draw no playhead); an `emptyTracksHeight` is cut to whole pixels and becomes 200 when it is then not from 0 to `MAX_PIXELS` (`WHOLE_PIXELS_OR_ZERO_RULE`). A `barWidth + barGap` under 1 is drawn with a step of 1 (core's `barStep`); the gap is not raised. `null` means not given. Text (from plain JavaScript) is read by HTML's rules, as `<daw-editor>` reads its attributes: `'40px'` is 40 (core's `numberUnder`; `<WaveformTimescale height>` and `<WaveformAnnotationBoxes height>` too).
- Inside a root, the resolved values are read with `useWaveformViewInfo()` from `@dawcore/react/ui`.
- The multitrack view (`<Waveform />`, `<WaveformEditor />`, `WaveformRoot`) always fills its scroll container and has no end: it is drawn one to two container widths past the further of the visible right edge and the playhead, in steps of one container width (core's `endlessTimelineEnd`), and to the end of the furthest annotation. The `<MediaElementWaveform />` timeline is as long as its audio.
- Two roots under one provider share zoom, selection and playback and may differ in view options. Each registers its scrolling element with the provider (`usePlaybackControls().getScrollContainers()` lists them): automatic scroll centres the playhead in every view, a zoom keeps each view anchored on its own (the pointer anchors only the view under it), and a spectrogram track draws in every view. Another zoom level: under `MediaElementProvider`, another provider (each is independent); under `WebAudioProvider` with the Tone.js engine (`useToneAdapter`), not available by adding a provider (one instance per page, shared Tone.js transport; issue #805).

```typescript
// packages/react/src/ui/contexts/WaveformViewInfo.tsx
type WaveformViewInfo = {
  /** Where times and beats are drawn: `timeAxis.create(…)` or `beatsAxis.create(…)` of core, for the tempos of
   *  the MusicalTimeContext above. Keep the object until the tempos, the zoom or the rate change. */
  axis: TimelineAxis;
  /** Height in pixels of one channel. Default: 100 */
  waveHeight: number;
  /** Height in pixels of the timescale strip; 0 when there is none. Default: 30 */
  timeScaleHeight: number;
  /** Width in pixels of waveform bars. Default: 1 */
  barWidth: number;
  /** Spacing in pixels between waveform bars. Default: 0 */
  barGap: number;
  /** Draw bars with pill-shaped rounded caps (radius barWidth/2). Default: false */
  roundedBars: boolean;
  /** Width in pixels of the playhead line. Default: 1. */
  progressBarWidth: number;
};
const useWaveformViewInfo: () => WaveformViewInfo; // use(WaveformViewInfoContext)
// DEFAULT_WAVE_HEIGHT, DEFAULT_BAR_WIDTH, DEFAULT_BAR_GAP and DEFAULT_TIMESCALE_HEIGHT are core's (drawnSizes.ts).
// Without a root above, WaveformViewInfoContext's default applies: an axis of even time at
// 48000 Hz and 1024 samples per pixel, waveHeight 100, timeScaleHeight 30, barWidth 1, barGap 0,
// roundedBars false, progressBarWidth 1.
// Removed (#689): controls, zoomLevels. A <WaveformViewInfoContext value={…}> of your own must give this shape.
// Theme key spectrogramBackgroundColor (optional, '#000' without it): the background of the area a
// spectrogram is drawn in; it shows until the spectrogram has been drawn and where a chunk is not mounted.
// Track (@dawcore/react/ui) takes selectedBackgroundColor?: string, the background of a selected row instead of
// theme.selectedTrackBackground; Clip takes backgroundColor?: string, a fill for the whole clip box. The library's views set
// both while <WaveformGrid /> is drawn (gridSelectedTrackBackground; the row's colour without the grid), and
// selectedBackgroundColor also without the grid, on a MIDI row (pianoRollSelectedBackgroundColor).
// Theme key placeholderClipOpacity (optional, 0.5 without it or with a value that is not a number from 0 to 1): the opacity of the body (the channels) of a Clip with isPlaceholder; the header keeps full opacity.
interface ClipPlaceholderBodyProps {
  isSelected?: boolean; // the selected bar colour (selectedWaveFillColor). Default false
}
// <ClipPlaceholderBody /> (#812): the body of a placeholder Clip with no peaks: a box over the clip's
// channel area (its width, the height below the header) in the colour of the waveform's bars
// (waveFillColor; selectedWaveFillColor with isSelected; 'grey' when the theme gives no usable colour).
// data-clip-placeholder-body="true". Sets no opacity: render it as a child of <Clip isPlaceholder>, which dims it.
const ClipPlaceholderBody: React.FC<ClipPlaceholderBodyProps>;
```

---

## Pre-built Components

```
Under either provider (from @dawcore/react):
         PlayPauseButton, StopButton, RewindButton, FastForwardButton,
         SkipBackwardButton, SkipForwardButton, ClearAllButton,
         AudioPosition, TimeFormatSelect, SelectionTimeInputs, AutomaticScrollCheckbox,
         AnnotationList (draws nothing without <AnnotationProvider>),
         KeyboardShortcuts (clipSplitting and undo act under WebAudioProvider only)
         AudioPosition: role="timer" (not live), props { className?, 'aria-label'? }
           (type AudioPositionProps; name default "Audio position")
Under either provider (from @dawcore/react/annotations; no <AnnotationProvider> needed,
a playlist provider is; NOT exported by the main entry since #770):
         ContinuousPlayCheckbox, LinkEndpointsCheckbox, EditableCheckbox
           props { className?, disabled?, children? }  (children = the label; type AnnotationCheckboxProps)
         DownloadAnnotationsButton
           props { filename?, disabled?, className?, children?, title? }  (children = the label,
           default "Download JSON"; filename default "annotations.json"; title = the tooltip,
           default one of two English sentences)
         Every string the four draw can be supplied: children on all four, title on the button.
         They read useAnnotationOptions() / usePlaybackControls() / useAnnotations() and have no
         controlled form: `checked`, `onChange` and `annotations` props are ignored.
MediaElementProvider only (from @dawcore/react/media-element):
         PlaybackRateSelect
WebAudioProvider only (from @dawcore/react/web-audio):
         LoopButton props { className?, children? } (a toggle: aria-pressed while looping is on; label
           children, default 'Loop', the same in both states),
         SetLoopRegionButton, ZoomInButton, ZoomOutButton, MasterVolumeControl
WebAudioProvider only (from @dawcore/react/tone):
         ExportWavButton
           props { label?, exportingLabel?, filename?, trackId?, channels?, bitDepth?, effectsFunction?,
           createOfflineTrackEffects?, className?, onExportStart?, onExportComplete?, onExportError? }
           (trackId = one track alone, else the mix; fades always, each effects chain when
           its function is given; onExportStart runs before each export, to clear the last outcome;
           without onExportError a failure goes to console.error
           (a throw from onExportStart or onExportComplete is not a failure: it is an unhandled
           rejection, and after one from onExportStart no export starts);
           while it exports it shows exportingLabel, default 'Exporting WAV…', and no percentage;
           its isExporting/progress are its own: call useExportWav() to show them elsewhere)
Playheads: Playhead, PlayheadWithMarker (from @dawcore/react/ui)
           both take PlayheadProps; see "Custom playhead" below
Error Handling: WaveformErrorBoundary (from @dawcore/react/ui)
Track control primitives (from @dawcore/react/ui; TrackRemoveButton and TrackReorderGrip
of @dawcore/react/web-audio draw them with the track's name):
         CloseButton props { onClick, 'aria-label'?, title?, 'aria-disabled'? }: an × button, type="button";
           'aria-label' defaults to title when given, else 'Remove track'; title defaults
           to the name
         ReorderRail props { onMoveUp, onMoveDown, upDisabled?, downDisabled?, gripRef?,
           onGripClick?, touchOptimized?, style?, moveUpLabel?, moveDownLabel?, gripLabel? }: the grip (named and
           titled gripLabel, default 'Drag to reorder track') between move-up and move-down
           buttons ('Move track up', 'Move track down'); a disabled one is aria-disabled;
           24 px wide and 72 px high (three 24 × 24 px targets);
           touchOptimized (default false): a swipe that starts on the grip scrolls, for a grip
           whose drag waits for a hold (the sensors of the DragDropProvider above)
```

### Custom playhead

```typescript
// from @dawcore/react/ui. The same seven props under
// WebAudioProvider and MediaElementProvider.
interface PlayheadProps {
  position: number; // px from the left edge; valid while not playing
  color?: string; // theme.playheadColor
  edgeColor?: string; // theme.playheadEdgeColor; unset or '': black or white, by color
  isPlaying: boolean;
  // Time to draw at, seconds; kept current per frame of playback and on a
  // seek, a pause, a stop and the end of playback. MediaElement: the same ref
  // as usePlaybackRefs().currentTimeRef.
  visualTimeRef: React.RefObject<number>;
  axis: TimelineAxis; // x = axis.pixelAtSeconds(time)
}
type RenderPlayheadFunction = (props: PlayheadProps) => React.ReactNode;
// <WaveformPlayhead renderPlayhead={PlayheadWithMarker} />   (under either provider's root)
// <WaveformPlayhead renderPlayhead={(props) => <PlayheadWithMarker {...props} />} />
```

Removed from `PlayheadProps`: `currentTimeRef` (draw from `visualTimeRef`; the raw position is `usePlaybackRefs().currentTimeRef`, under either provider), `getPlaybackTime`, `getAudioContextTime`, `playbackStartTimeRef`, `audioStartPositionRef` (call `useEngineRefs()` in the playhead, `WebAudioProvider` only) and `controlsOffset` (always 0). The props are a plain object: a removed name reads `undefined`. The playhead (default or custom) is always rendered, also while a range is highlighted and playback is stopped or paused, under either provider. `PlayheadWithMarker` rendered by your own code needs `visualTimeRef`.

```typescript
// @dawcore/react/media-element: reads usePlaybackRate(). MediaElementProvider only.
const PlaybackRateSelect: React.FC<{ rates?: readonly number[]; className?: string }>;

// @dawcore/react/ui: the base component, driven by props.
const DEFAULT_PLAYBACK_RATES: readonly number[]; // [0.5, 0.75, 1, 1.25, 1.5, 2]
interface PlaybackRateSelectProps {
  /** The current speed, where 1 is normal. */
  value: number;
  onChange: (rate: number) => void;
  /** The speeds to offer, in the order to list them. */
  rates?: readonly number[];
  disabled?: boolean;
  className?: string;
}
// A native <select> with aria-label="Playback speed". A current speed that is not
// among `rates` is listed as an extra option.

// @dawcore/react, either provider (#726: replaces PlayButton and PauseButton).
interface PlayPauseButtonProps {
  playLabel?: string; // the label while stopped or paused. Default 'Play'
  pauseLabel?: string; // the label while playing, while a play waits (isStarting) and while a take runs. Default 'Pause'
  className?: string;
}
// One button: a press while playing pauses, and one while a play waits (isStarting) cancels it; otherwise it plays the highlighted selection
// (looping off), else from the cursor. No aria-pressed: the label names the action.
// Unavailable (aria-disabled) while not playing and useIsPlaying().canPlay is false: under
// WebAudioProvider, before the first ready (#1203); and while a take runs, which StopButton ends.
// Under MediaElementProvider never.
const PlayPauseButton: React.FC<PlayPauseButtonProps>;

// Unavailable buttons have aria-disabled="true", never disabled (#726): they keep focus, ignore
// a press, stop their click from bubbling, and Space/Enter on them go to the keyboard shortcuts.
// Style with [aria-disabled='true']. StopButton: unavailable only while stopped (available
// while playing, while paused, while a play waits and while a take runs). SetLoopRegionButton: with no selection and no loop region.
// ZoomInButton / ZoomOutButton ({ className?, disabled? }): at their limit or with disabled.
// ExportWavButton: while exporting or with no tracks. DownloadAnnotationsButton: with disabled
// or no annotations. RewindButton / FastForwardButton /
// SkipBackwardButton / SkipForwardButton call seekTo only: seekTo(0), seekTo(the end of the
// audio: useTimeline().duration / useMediaElementTrack().duration),
// seekTo(currentTimeRef.current ± skipAmount) (skipAmount default 5).
// These four are unavailable only while a take runs.

// @dawcore/react/ui: core's stopUnavailablePresses as a callback ref. A click
// while aria-disabled="true" stops at the button (stopImmediatePropagation): neither onClick
// nor a page's listener on a parent runs. So does the click of a press that began then and ended
// once the button was available. A listener a parent added for the capture phase still sees the
// click (it runs before the button's own listener).
function stopUnavailableClicks(button: HTMLElement | null): (() => void) | undefined;
// <button aria-disabled={off || undefined} ref={stopUnavailableClicks}>
```

All button/control components connect to context automatically. No props required for basic usage. The transport, loop, zoom and export buttons accept `className` (no `style`); TrackMenuButton takes no props; TrackMuteButton and TrackSoloButton take only their words (TrackToggleButtonProps).

### ClipInteractionProvider

```typescript
import { ClipInteractionProvider } from '@dawcore/react/web-audio';

interface ClipInteractionProviderProps {
  snap?: SnapTo | SnapFunction | null; // Snapping of clip moves and trims, drawn selections, seek clicks and annotation edges (SnapTo from @waveform-playlist/core). Left out or null: inherited from a ClipInteractionOptions/ClipInteractionProvider above ('off' at the top)
  touchOptimized?: boolean; // 250ms delay activation for touch input AND wider (24px) clip trim handles on every clip below. Left out: inherited from a ClipInteractionOptions/ClipInteractionProvider above (false at the top)
  shortcuts?: ClipShortcutMap | null; // keys of a focused clip in place of core's DEFAULT_CLIP_SHORTCUTS, one binding per action; left out or null: inherited
  children: React.ReactNode;
}
```

Declarative wrapper that encapsulates all clip drag/move/trim/snap/collision setup. Replaces manual `DragDropProvider` + `useClipDragHandlers` + `useDragSensors` + modifier configuration. Every clip below it (drawn by `WaveformTracks`, so under `Waveform`, `WaveformEditor` or your own `WaveformRoot`) can be dragged and trimmed: the provider renders `ClipInteractionOptions` (next), which is the only source of that; `Waveform` has no `interactiveClips` or `touchOptimized` prop. `snap` is a value of core's `SnapTo`, or a function. `'off'`: no snap. `'smart'`: the smallest step the ruler on screen draws at the zoom (the time ruler's `minorMinor` of core's `timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)`, never under one sample; under a `BeatsAndBarsProvider` in beats mode, the beats ruler's `stepBeats` of `beatRulerSteps`); no snap at a zoom where the ruler draws no step. A musical value (`'bar'`, `'beat'`, `'1/2'` … `'1/128'`, `'1/2T'` … `'1/64T'`) snaps to the beats of the song, through all its tempos and time signatures, whichever ruler is drawn. A time value (`'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'`) snaps to that step whatever the ruler shows; `'sample'` rounds to the nearest whole sample. A value that is not a `SnapTo` (a leftover boolean from plain JavaScript) does not snap, with a development warning. A function is your own snap, for all of these: it receives an absolute timeline position in samples (of the view's sample rate) and returns the snapped position. Keep its identity stable (`useMemo`, `useCallback`): the drag modifiers are rebuilt when it changes. The provider builds its snap with `useSnapFunction(snap)`, which a drag setup of your own can call too.

```typescript
import type { SnapFunction } from '@dawcore/react';

/** A snap: an absolute timeline position in samples in, the snapped position out. */
type SnapFunction = (samplePosition: number) => number;
```

#### `ClipInteractionOptions`

```typescript
import { ClipInteractionOptions } from '@dawcore/react'; // both providers

interface ClipInteractionOptionsProps {
  enabled?: boolean; // Clips below can be dragged and trimmed (WebAudioProvider: a MediaElementProvider's track is not edited). Left out: inherited (false at the top)
  touchOptimized?: boolean; // 24px trim handles instead of 8px; annotation edges wait for a 250 ms hold; a swipe on a clip header, a trim handle, an annotation edge or a track grip may scroll. Clips and grips wait for the hold only with the sensors of the DragDropProvider above. Left out: inherited (false at the top)
  snap?: SnapTo | SnapFunction | null; // Snapping, as on ClipInteractionProvider; drawn selections, seek clicks and annotation edges read it without `enabled` too. Left out or null: inherited ('off' at the top)
  shortcuts?: ClipShortcutMap | null; // keys of a focused clip in place of core's DEFAULT_CLIP_SHORTCUTS, one binding per action; left out or null: inherited
  children: React.ReactNode;
}
```

The one source of the clip interaction options. Each clip reads `enabled` and `touchOptimized` from this context, annotation boxes read `touchOptimized` and `snap`, the track grip `touchOptimized`, the selection drag and the click that seeks `snap`, and a `ClipInteractionProvider` below reads `touchOptimized` and `snap` for the ones it is not given. Use it with your own `DragDropProvider` (`<ClipInteractionOptions enabled><WaveformEditor /></ClipInteractionOptions>`; without `enabled`, clips show no trim handles and their headers do not drag), or nested inside a `ClipInteractionProvider` to change one option for part of the tree (`<ClipInteractionOptions touchOptimized={false}>` keeps 8px handles under a touch-optimized provider). It configures no sensors for clips and track grips: with your own `DragDropProvider` pair `touchOptimized` with `useDragSensors({ touchOptimized: true })` (with other sensors a finger may drag a clip or a grip at once), and `snap` with the snap of your modifier and trim handler (else clips snap and selections do not).

#### `useClipInteractionEnabled()`

```typescript
import { useClipInteractionEnabled } from '@dawcore/react/web-audio';

function useClipInteractionEnabled(): boolean;
```

Returns `true` when clips at this point of the tree can be dragged and trimmed: inside a `ClipInteractionProvider`, or inside `<ClipInteractionOptions enabled>`, and not under a nearer `<ClipInteractionOptions enabled={false}>`.

### KeyboardShortcuts

```typescript
import { KeyboardShortcuts } from '@dawcore/react';

interface KeyboardShortcutsProps {
  playback?: boolean; // Default: false — Space (play/pause), Escape (stop), 0 (rewind)
  clipSplitting?: boolean; // Default: false — 's' key splits clip at playhead; WebAudioProvider only (nothing under MediaElementProvider)
  undo?: boolean; // Default: false — Cmd/Ctrl+Z (undo), Cmd/Ctrl+Shift+Z (redo); WebAudioProvider only (nothing under MediaElementProvider)
  additionalShortcuts?: KeyboardShortcut[]; // Matched BEFORE every built-in key (playback, split, undo), and before the keys of a focused annotation lane or list of the same provider: one on the same combination runs in its place
  // One list, one action per key press, first match: additionalShortcuts, playback, splitting, undo.
  // While mounted it registers in core's registerShortcutsFirst: its additionalShortcuts and, with
  // `playback`, Stop while playing or recording go before the annotation keys of a focused lane or list of this
  // provider (not of another one on the page). Escape:
  // playing, it stops and the selected annotation stays selected; then, stopped, with focus in the lane
  // or the list and an annotation selected, it deselects; elsewhere it is Stop's. The same as <daw-editor>.
  playbackShortcuts?: PlaybackShortcutMap | null; // Another key per action; a remapped action loses its default key
  splittingShortcuts?: SplittingShortcutMap | null;
  undoShortcuts?: UndoShortcutMap | null; // Neither Ctrl nor Cmd named: runs with either
}
// Removed (#723): `annotations` (the annotation keys belong to <WaveformAnnotationBoxes> and
// <AnnotationList> and act while one of them has focus) and `annotationShortcuts` (now the
// providers' annotationList.shortcuts).
```

Self-closing component that sets up keyboard shortcuts declaratively, under either provider: under `MediaElementProvider` the playback keys and `additionalShortcuts` work, and `clipSplitting` and `undo` do nothing. Reads all required data from context internally. Replaces manual `usePlaybackShortcuts` + `useClipSplitting` wiring.

### WaveformErrorBoundary

```typescript
import { WaveformErrorBoundary } from '@dawcore/react/ui';

interface WaveformErrorBoundaryProps {
  children: React.ReactNode;
  fallback?: React.ReactNode; // Custom fallback UI
}
```

Catches render errors in child components. Uses plain CSS (works without ThemeProvider). A track the arrangement refuses in the `useCreateArrangement` initializer is a render error of the component that calls the hook, so the boundary goes around THAT component (a boundary inside it, around the provider, does not catch it):

```tsx
function Editor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [audioTrack({ src: '/vocals.mp3' })]);
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <Waveform />
    </WebAudioProvider>
  );
}

<WaveformErrorBoundary fallback={<p>The playlist could not be created.</p>}>
  <Editor />
</WaveformErrorBoundary>;
```

---

## Beats & Bars (@dawcore/react/ui)

```typescript
type ScaleMode = 'beats' | 'temporal';

interface BeatsAndBarsProviderProps {
  /** Which timescale to render. Defaults to `'beats'`. `'temporal'` draws
   *  minutes:seconds, as without this provider. */
  scaleMode?: ScaleMode;
  children: React.ReactNode;
}

interface BeatsAndBarsContextValue {
  /** `'temporal'` without a BeatsAndBarsProvider. */
  scaleMode: ScaleMode;
  /** The song's, by beat (core's `MusicalTime`: `{ tempos, meters }`). An empty
   *  list is 120 bpm or 4/4. Read only. */
  musicalTime: MusicalTime;
}
function useBeatsAndBars(): BeatsAndBarsContextValue; // always an object

/** The song's tempos and time signatures, for the timescale, the grid and the snap below.
 *  WebAudioProvider gives its arrangement's, MediaElementProvider its `musicalTime` prop.
 *  A view with neither gives its own, and keeps the object while nothing changes.
 *  Without one, and for a value that core's `musicalTimeProblem` refuses (development
 *  warning): 120 bpm in 4/4. */
const MusicalTimeContext: React.Context<MusicalTime>;
```

`BeatsAndBarsProvider` says which timescale `SmartScale` and `SmartGrid` draw, and holds no tempo: change that with `arrangement.setMusicalTime()`. The snap value is `ClipInteractionProvider`'s `snap`; a musical value snaps to the beats of `musicalTime` in either `scaleMode`, also without a `BeatsAndBarsProvider`.

### Timescale (`SmartScale`, `TimeScale`)

`SmartScale` draws core's rulers (`computeTimeTicks`, `computeMusicalTicks`; see [Rulers, viewport and snaps](#rulers-viewport-and-snaps-waveform-playlistcore)) for the visible chunks only; `WaveformTimescale` renders it. `TimeScale` (`StyledTimeScale` with the theme injected) is the canvas part it draws with.

```typescript
interface SmartScaleProps {
  /**
   * Length of the timeline the scale covers, in milliseconds. A prop and not a
   * field of `WaveformViewInfoContext` (#768): the length changes on every pointer
   * move of a trim at the end of the audio, and every channel and track
   * reads that context.
   */
  readonly durationMs: number;
  /**
   * Draws a tick label in place of the default one: `label` is already
   * formatted for the scale mode, `pixelPosition` is the tick's pixel on the
   * timeline. Called for the labelled ticks of the visible chunks, on each
   * render of the scale. The output is decorative: it is inside the
   * timescale's `aria-hidden` wrapper, hidden from assistive technology, so it
   * must not be focusable or interactive (no buttons, links or `tabIndex`).
   */
  readonly renderTick?: (label: string, pixelPosition: number) => ReactNode;
  /**
   * Width of one label character in pixels, which spaces the labels so they do
   * not overlap. Set it when `renderTick` draws labels in another size than the
   * default ones. Default: 0.625 × the default labels' font size (0.75rem) at
   * the page's root font size.
   */
  readonly labelCharWidth?: number;
}

/** What the timescale draws of a tick: where it is and its tier. */
interface RulerTick {
  /** Pixel position on the timeline. */
  pixel: number;
  /** Major: full height. Minor: half. MinorMinor: a quarter. */
  type: TickType;
}

interface TimeScaleProps {
  readonly theme?: DefaultTheme;
  /** Width of the whole timescale in pixels. */
  readonly widthX: number;
  /**
   * The ticks of chunk `chunkIndex`, the pixels
   * `[chunkIndex * MAX_CANVAS_WIDTH, min(widthX, (chunkIndex + 1) * MAX_CANVAS_WIDTH))`.
   * Called for the visible chunks only. A new function redraws every chunk on
   * screen: keep its identity while the ticks are unchanged.
   */
  readonly chunkTicks: (chunkIndex: number) => ReadonlyArray<RulerTick>;
  /** The label elements of chunk `chunkIndex`, rendered for each visible chunk. */
  readonly renderChunkLabels: (chunkIndex: number) => ReactNode;
}

// Theme keys of the timescale (WaveformTheme, from @dawcore/react/ui)
interface WaveformTheme {
  // …
  /** Major ticks and major labels of the timescale. */
  timeColor: string;
  /** Minor and finest ticks of the timescale. Unset: `timeColor` at 60 % opacity. */
  timeMinorTickColor?: string;
  /** Minor labels of the timescale. Unset: `timeColor` at 75 % opacity. */
  timeMinorLabelColor?: string;
  timescaleBackgroundColor: string;
  // …
}
```

The timescale, labels included, is `aria-hidden`. Labels sit 2 px right of their tick, at the top, a major label bold.

### Timeline grid (`SmartGrid`)

`SmartGrid` draws the grid `<WaveformGrid />` puts under the rows, from the same ticks as `SmartScale` (one computation, so the lines are the ruler's ticks; the label width does not move a tick). It reads `WaveformViewInfoContext` and `useBeatsAndBars()` as `SmartScale` does.

```typescript
interface SmartGridProps {
  /** Length of the timeline in milliseconds: with the zoom it gives the ticks the
   *  same width `SmartScale` computes. */
  readonly durationMs: number;
  /** Width of the timeline in pixels: the grid is this wide, never wider. */
  readonly width: number;
  /** Height of the grid's box in pixels. */
  readonly height: number;
}

// Theme keys of the grid (WaveformTheme; optional, set in defaultTheme and darkTheme;
// a theme without one gets defaultTheme's value)
interface WaveformTheme {
  // …
  gridMajorLineColor?: string; // major ticks. Light 'rgba(0, 0, 0, 0.14)', dark 'rgba(0, 0, 0, 0.24)'
  gridMinorLineColor?: string; // the other ticks. Light 'rgba(0, 0, 0, 0.07)', dark 'rgba(0, 0, 0, 0.12)'
  gridHighlightColor?: string; // the beat stripes; 'transparent' for none. Light 'rgba(0, 0, 0, 0.03)', dark 'rgba(0, 0, 0, 0.05)'
  gridSelectedTrackBackground?: string; // a selected row over the grid; 'transparent' for none. Light 'rgba(0, 112, 224, 0.08)', dark 'rgba(255, 255, 255, 0.40)'
  // …
}
```

Each line is an element 1 CSS pixel wide (a 0-wide element with a 1 px left border) at its tick's pixel, as tall as the box; each stripe an element under the lines. Only the visible 1000 px chunks are rendered, and a chunk is rebuilt only when its ticks change (a scroll or a root font-size change rebuilds none). Stripes only in beats mode, every other beat, where a beat is 12 px or more and under 512 px (at the song's typical tempo; under 12 px where it is drawn has none either). In forced colours (a stylesheet rule; the box opts out of forcing): `FORCED_SYSTEM_COLORS.gridLine`, the major lines solid and the others dashed, no stripes. The box carries `data-waveform-grid`, is `aria-hidden` and `pointer-events: none`.

### The selected track and MIDI clips (theme keys)

```typescript
// WaveformTheme keys; the optional ones are set in defaultTheme and darkTheme, and a theme
// without one gets defaultTheme's (light) value: a custom dark theme sets both
interface WaveformTheme {
  // …
  selectedClipIndicatorColor?: string; // the mark of the selected clip, a line around it; left out: selectedTrackIndicatorColor
  selectedTrackIndicatorColor?: string; // the mark: a bar on the track's controls, a line above and below the track; 'transparent' for none (not in forced colours). Light '#00357a', dark '#c4530f'
  pianoRollNoteColor: string; // the notes, selected or not. Light '#276565', dark '#ffb15e'
  pianoRollBackgroundColor: string; // a MIDI clip and its row. Light '#f4f4f8', dark '#0d0d14'
  pianoRollSelectedBackgroundColor?: string; // the same on the selected track. Light '#c2dcff', dark '#2b1a08'
  // …
}
```

`PianoRollChannel` takes `noteColor`, `backgroundColor` and `selectedBackgroundColor` (with `isSelected`).

### Track buttons and trim handles (theme keys)

```typescript
// WaveformTheme keys, from @dawcore/react/ui; optional, set in defaultTheme and
// darkTheme; a theme without one gets defaultTheme's value (#818)
interface WaveformTheme {
  // …
  muteButtonColor?: string; // a pressed Mute's fill and border, kept under the pointer. Light '#dc3545', dark '#d08070'
  soloButtonColor?: string; // a pressed Solo's. Light '#128293', dark '#63c75f'
  pressedButtonTextColor?: string; // the word on those fills. Light '#ffffff', dark '#0a0a0f'
  removeButtonHoverColor?: string; // the remove glyph under the pointer (textColorMuted at rest). Light '#dc3545', dark '#d08070'
  clipBoundaryColor?: string; // a trim handle's line on the clip's edge, 2 px under the pointer, 4 px dragged (core's CLIP_BOUNDARY_*_WIDTH). Light '#000000', dark '#b44709'; a custom dark theme sets it
  // Not set in the built-in themes (#1267): the 1 px line along a fade curve (<WaveformFades />);
  // missing or empty, it is clipBoundaryColor. Pick it 3:1 against what a clip draws below the curve.
  fadeCurveColor?: string;
  // …
}
```

A trim handle is drawn over the clip header. The default line colours are at least 3:1 against what a clip draws under them in their theme (the waveform's two colours, selected or not, played or not, the clip header, the piano roll's backgrounds and notes); a spectrogram's colour map is not covered.

---

## Virtual Scrolling (@dawcore/react/ui)

Viewport-aware canvas rendering — only mounts canvas chunks visible in the scroll container plus a 1.5x overscan buffer.

```typescript
// ScrollViewport — viewport state
interface ScrollViewport {
  scrollLeft: number;
  containerWidth: number;
  visibleStart: number; // Left edge including overscan buffer
  visibleEnd: number; // Right edge including overscan buffer
}

// ScrollViewportProvider — wraps scrollable container (render it around the container, not inside it)
interface ScrollViewportProviderProps {
  containerRef: React.RefObject<HTMLElement | null>;
  children: React.ReactNode;
}
const ScrollViewportProvider: React.FC<ScrollViewportProviderProps>;

// useScrollViewport — full viewport state (re-renders on every scroll update)
function useScrollViewport(): ScrollViewport | null;

// useScrollViewportSelector — fine-grained subscription (re-renders only when selector result changes)
function useScrollViewportSelector<T>(selector: (viewport: ScrollViewport | null) => T): T;

// useVisibleChunkIndices — which canvas chunks are visible
// originX converts local chunk coords to global viewport space (for clips not at position 0)
function useVisibleChunkIndices(totalWidth: number, chunkWidth: number, originX?: number): number[];

// ClipViewportOriginProvider — provides clip's pixel offset to descendant Channel/SpectrogramChannel
interface ClipViewportOriginProviderProps {
  originX: number; // Clip's pixel-space left offset within the timeline
  children: React.ReactNode;
}
const ClipViewportOriginProvider: React.FC<ClipViewportOriginProviderProps>;

// useClipViewportOrigin — read clip's pixel offset (defaults to 0 outside provider)
function useClipViewportOrigin(): number;
```

Used internally by `Channel`, `SpectrogramChannel`, `PianoRollChannel` and `TimeScale`. `useScrollViewport()` returns `null` without a provider. `useVisibleChunkIndices` without a provider uses core's `initialVisibleRange()`, the first 2.5 window widths from pixel 0; a server render (and the hydrating render) uses the first 2.5 × 1024 px, whatever the window. It computes the chunks from the range with core's `getVisibleChunkIndices` (floor and ceil, no loop over the width); a width that is not a finite number above 0 has no visible chunk. The overscan (`VIEWPORT_OVERSCAN`, 1.5 container widths on each side) and the 100 px scroll threshold (`VIEWPORT_SCROLL_THRESHOLD`) are core's.

---

## Spectrogram (`@dawcore/react/spectrogram` + `@dawcore/spectrogram`)

The computation, Web Worker, and orchestrator are framework-agnostic and live in `@dawcore/spectrogram`. `@dawcore/react/spectrogram` is the React Provider + UI layer on top.

Spectrogram is an **optional** entry: an app that does not import it does not load it. Integrate via `SpectrogramProvider`:

```typescript
import { SpectrogramProvider } from '@dawcore/react/spectrogram';

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <SpectrogramProvider config={spectrogramConfig} colorMap="viridis">
    <Waveform />
  </SpectrogramProvider>
</WebAudioProvider>

interface SpectrogramProviderProps {
  config?: SpectrogramConfig;
  colorMap?: ColorMapValue;
  /** Number of Web Workers for parallel FFT computation. Default: 2 (one per stereo channel). */
  workerPoolSize?: number;
  children: ReactNode;
}
```

```typescript
// From @waveform-playlist/core
type FFTSize = 256 | 512 | 1024 | 2048 | 4096 | 8192;
type ColorMapEntry = readonly [number, number, number] | readonly [number, number, number, number];
type ColorMapName = 'viridis' | 'magma' | 'inferno' | 'grayscale' | 'igray' | 'roseus';
type ColorMapValue = ColorMapName | readonly ColorMapEntry[];
type RenderMode = 'waveform' | 'spectrogram' | 'both';

interface SpectrogramConfig {
  readonly fftSize?: FFTSize; // Default: 2048
  readonly hopSize?: number; // Default: fftSize / 4
  readonly windowFunction?:
    | 'hann'
    | 'hamming'
    | 'blackman'
    | 'rectangular'
    | 'bartlett'
    | 'blackman-harris';
  readonly alpha?: number; // Window function parameter (0-1)
  readonly frequencyScale?: 'linear' | 'logarithmic' | 'mel' | 'bark' | 'erb'; // Default: 'mel'
  readonly minFrequency?: number; // Default: 0
  readonly maxFrequency?: number; // Default: sampleRate / 2
  readonly gainDb?: number; // Default: 20
  readonly rangeDb?: number; // Default: 80
  readonly zeroPaddingFactor?: number; // Default: 2
  readonly labels?: boolean; // Default: false
  readonly labelsColor?: string;
  readonly labelsBackground?: string;
}

// The config a track is drawn with, in both editors: the fields it gives, the shared config for the rest
// (null and undefined are not given). With an fftSize and no hopSize of its own it does not take the shared hopSize.
function trackSpectrogramConfig(
  shared: SpectrogramConfig | null | undefined,
  own: SpectrogramConfig | null | undefined
): SpectrogramConfig;

// The inverse: what a track has to give to be drawn with `config` (the fields that differ from the shared one)
function ownSpectrogramConfig(
  shared: SpectrogramConfig | null | undefined,
  config: SpectrogramConfig
): SpectrogramConfig;

// Whether two configs give the same fields (null and undefined are not given)
function isSameSpectrogramConfig(
  a: SpectrogramConfig | null | undefined,
  b: SpectrogramConfig | null | undefined
): boolean;

// A track with a change of how it is drawn; the same object when it has that already, so that
// arrangement.updateTrack(id, (track) => changeTrackView(track, change)) makes no undo step of it.
// undefined keeps a field, null takes it away. A MIDI track's renderMode stays.
interface TrackViewChange {
  readonly renderMode?: RenderMode;
  readonly spectrogramConfig?: SpectrogramConfig | null;
  readonly spectrogramColorMap?: ColorMapValue | null;
}
type TrackView = Pick<
  ClipTrack,
  'kind' | 'renderMode' | 'spectrogramConfig' | 'spectrogramColorMap'
>;
// Whether two tracks say the same about how they are drawn, by the same rule
function isSameTrackView(a: Omit<TrackView, 'kind'>, b: Omit<TrackView, 'kind'>): boolean;
function changeTrackView<T extends TrackView>(track: T, change: TrackViewChange): T;

interface SpectrogramData {
  fftSize: number;
  windowSize: number;
  frequencyBinCount: number;
  sampleRate: number;
  hopSize: number;
  frameCount: number;
  data: Float32Array; // frameCount * frequencyBinCount (row-major)
  gainDb: number;
  rangeDb: number;
}

// From @dawcore/spectrogram
// What createSpectrogramWorker(worker) and createSpectrogramWorkerPool(createWorker, poolSize = 2) return.
// A pool computes the channels of a clip at the same time: poolSize workers at the start (32 at most), and
// one for each further channel of the audio.
interface SpectrogramWorkerApi {
  computeFFT(
    params: SpectrogramWorkerFFTParams,
    generation?: number
  ): Promise<{ cacheKey: string }>;
  renderChunks(params: SpectrogramWorkerRenderChunksParams, generation?: number): Promise<void>;
  abortGeneration(generation: number): void;
  registerCanvas(canvasId: string, canvas: OffscreenCanvas): void;
  unregisterCanvas(canvasId: string): void;
  // clipId here: any key for the audio (a clip id, or a key per AudioBuffer)
  registerAudioData(clipId: string, channelDataArrays: Float32Array[], sampleRate: number): void;
  unregisterAudioData(clipId: string): void;
  terminate(): void;
}

class SpectrogramAbortError extends Error {} // instanceof check for aborted FFT computations

// Key exports — note the split:
//   computation/worker/orchestrator → @dawcore/spectrogram (framework-agnostic, used by both layers)
//   React Provider + UI components  → @dawcore/react/spectrogram (draws with SpectrogramOrchestrator; no re-exports of @dawcore/spectrogram symbols)
export {
  computeSpectrogram,
  computeSpectrogramMono,
  getColorMap,
  getFrequencyScale,
} from '@dawcore/spectrogram';
export {
  createSpectrogramWorker,
  createSpectrogramWorkerPool,
  SpectrogramAbortError,
} from '@dawcore/spectrogram';
export { SpectrogramOrchestrator } from '@dawcore/spectrogram/orchestrator';

// What both editors draw with. Say what there is, again after each change: what is as it was draws nothing.
interface SpectrogramOrchestrator extends EventTarget {
  registerClip(clip: ClipRegistration): void; // again after a trim or with new audio
  unregisterClip(clipId: ClipId): void;
  registeredClipIds(): ClipId[];
  registerCanvas(canvas: CanvasRegistration): void;
  unregisterCanvas(canvasId: string): void;
  hasCanvas(canvasId: string): boolean;
  setViewport(state: ViewportState): void; // the range on screen and around it, and the zoom; again after a move
  setConfig(config: SpectrogramConfig): void;
  setColorMap(colorMap: ColorMapValue): void;
  // A track's own; what it leaves out comes from setConfig() and setColorMap(); null takes them away
  setTrackSettings(
    trackId: TrackId,
    settings: {
      readonly config?: SpectrogramConfig | null;
      readonly colorMap?: ColorMapValue | null;
    } | null
  ): void;
  setDevicePixelRatio(ratio: number): void;
  dispose(): void;
  // 'viewport-ready' { trackId, generation }: what is on screen of the track is drawn; again after
  //   setViewport() with another range or zoom, and when the look of this track changed
  // 'viewport-error' { trackId, generation, error }: once per track and pass
}
// In px on the timeline: what is on screen, and the range around it that is drawn next
interface ViewportBounds {
  readonly visibleStartPx: number;
  readonly visibleEndPx: number;
  readonly bufferStartPx: number;
  readonly bufferEndPx: number;
}
interface ViewportState extends ViewportBounds {
  readonly samplesPerPixel: number;
  readonly sampleRate?: number; // the rate samplesPerPixel counts samples at; omitted: that of each clip's audio
}
interface ClipRegistration {
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  // The same object for as long as the audio is the same (its AudioBuffer): clips share it in the workers,
  // and nothing is sent again. Omitted: each registration is new audio.
  readonly audio?: object;
  readonly channelData: ReadonlyArray<Float32Array>; // read only for new audio: can be a getter
  readonly sampleRate: number;
  readonly durationSamples: number;
  readonly offsetSamples: number;
}
interface CanvasRegistration {
  readonly canvasId: string;
  readonly canvas: OffscreenCanvas;
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  readonly channelIndex: number;
  readonly chunkIndex: number;
  readonly globalPixelOffset: number; // on the timeline; a getter for a clip that can move
  readonly widthPx: number;
  readonly heightPx: number;
  readonly mono?: boolean;
  // The part of the audio this canvas shows; omitted: the clip's
  readonly part?: { readonly offsetSamples: number; readonly durationSamples: number };
  // What its view shows, one function per view; omitted: the range of setViewport()
  readonly viewBounds?: () => ViewportBounds;
  readonly segments?: readonly ClipSegment[]; // in seconds from the clip's start; read at each draw
  readonly onDrawn?: () => void; // once, when the canvas is drawn for the first time
}

export {
  SpectrogramProvider,
  spectrogramMenuItems,
  SpectrogramSettingsModal,
} from '@dawcore/react/spectrogram';

interface SpectrogramSettingsModalProps {
  open: boolean;
  onClose: () => void;
  config: SpectrogramConfig;
  colorMap: ColorMapValue;
  /** On Apply: `config` with the fields the user changed on top, and the colour map
   *  (the one given unless a named one was picked). Not called when nothing changed. */
  onApply: (config: SpectrogramConfig, colorMap: ColorMapValue) => void;
  /** With no `maxFrequency` in `config`, the field shows half of it (the default top). */
  sampleRate?: number;
}

// Integration context (from @dawcore/react/web-audio)
export { useSpectrogramIntegration, SpectrogramIntegrationContext } from '@dawcore/react/web-audio'; // <SpectrogramIntegrationContext value>
export type { SpectrogramIntegration } from '@dawcore/react/web-audio';
// SpectrogramWorkerApi (above) is a type of @dawcore/spectrogram; @dawcore/react does not export it.
// SpectrogramCanvasRegistration (what a spectrogram canvas registers with) is declared once,
// in @waveform-playlist/core; no entry of @dawcore/react exports it:
//   { canvasId, canvas, clipId, channelIndex, chunkIndex, widthPx, heightPx,
//     offsetSamples?, durationSamples?, segments?, viewNumber?, getScrollContainer?, onDrawn? }
// offsetSamples / durationSamples: the range of the audio the canvas is drawn for, in samples of
// the clip's own buffer (ClipPeaks.offsetSamples / sourceSamples at ClipPeaks.sampleRate; the view
// draws a trim being dragged before the tracks have it); SpectrogramProvider draws a clip for
// the range its canvases registered with, and for the clip's own when they are omitted.
// segments: ClipSegment[], the stretches of a clip whose pixels are of different lengths, in samples
// from offsetSamples; omitted: pixels of one length.
// SpectrogramChannel (@dawcore/react/ui) takes them as optional props of the same names (SmartChannel:
// spectrogramOffsetSamples, spectrogramDurationSamples) and mounts new canvases when they change;
// the old ones stay under them, unregistered, until the new ones are drawn.
// onDrawn: () => void, called by SpectrogramProvider once the canvas is drawn for the first time. An
// integration that never calls it keeps the old picture for up to 1.5 seconds at each step of a trim.
// viewNumber / getScrollContainer: the provider's number for the canvas's view
// (usePlaybackControls().getViewNumber) and a getter for that view's scrolling element. The
// library's views pass both for every canvas, also with one view, so their canvas ids end
// `@${viewNumber}` (`@1` with one view) (core's buildSpectrogramCanvasId,
// which throws a TypeError for a viewNumber that is not a safe integer of 1 or more;
// parseSpectrogramCanvasId returns viewNumber when the id has one). SpectrogramProvider keeps
// the canvases per view, so a spectrogram track draws in every view, each view's on-screen
// chunks first; without a getter (or when it returns null) it measures against the provider's
// first view. SpectrogramChannel takes `getViewNumber?: () => number | undefined` and
// `getScrollContainer?: () => HTMLElement | null`, read when a canvas registers (SmartChannel:
// spectrogramGetViewNumber, spectrogramGetScrollContainer). A custom SpectrogramIntegration
// receives registrations with viewNumber and canvas ids ending `@N` from the library's views.
// In development SpectrogramProvider warns when one canvas id is registered by a second canvas
// while the first is registered (two views that give no view number).
// TrackMenuItem (what spectrogramMenuItems returns an array of) is from
// @dawcore/react/ui; the spectrogram entry does not export it.
```

---

## Rulers, viewport and snaps (@waveform-playlist/core)

The arithmetic both editors' rulers, grids and virtual scrolling use. The work of each function is bounded by the range it is given, never by the timeline's length.

```typescript
// Viewport (virtual scrolling)

/** How many container widths the visible range is widened by on each side. */
const VIEWPORT_OVERSCAN: number; // 1.5

/** Smallest scroll change, in pixels, that recomputes the visible range. */
const VIEWPORT_SCROLL_THRESHOLD: number; // 100

/**
 * The visible region with an overscan buffer on both sides, so chunks are
 * mounted slightly before they scroll into view.
 */
function calculateViewportBounds(
  scrollLeft: number,
  containerWidth: number,
  bufferRatio?: number // default VIEWPORT_OVERSCAN
): { visibleStart: number; visibleEnd: number };

/** Whether a scroll change is large enough to recompute the visible range. */
function shouldUpdateViewport(
  oldScrollLeft: number,
  newScrollLeft: number,
  threshold?: number // default VIEWPORT_SCROLL_THRESHOLD
): boolean;

/**
 * The container width assumed before the first measurement: `window.innerWidth`,
 * SERVER_WINDOW_WIDTH where there is no `window`.
 */
function initialViewportWidth(): number;
/** The window width where there is no `window` (a server render and the render that hydrates it). */
const SERVER_WINDOW_WIDTH = 1024;

/**
 * The visible range before the first scroll measurement: from 0 to the window
 * width plus the overscan. Without an argument the window is
 * {@link initialViewportWidth}'s (`window.innerWidth`, 1024 when there is no
 * `window`).
 */
function initialVisibleRange(windowWidth?: number): { visibleStart: number; visibleEnd: number };

// Root font size (rootFontSize.ts): what both editors' rulers space their labels by

/** The root font size now, in pixels: 16 without a `document`, or when it is not a size. */
function rootFontSizePx(): number;

/**
 * Calls `callback` with the root font size in pixels after it may have
 * changed: once when the observation starts, then on each change (compare
 * with the size you last used). One hidden element, appended to
 * `document.body` and observed by one `ResizeObserver`, serves every
 * callback on the page; each new callback puts it back if the page removed
 * it, and the last unsubscribe removes it. Without a `document` or a
 * `ResizeObserver` (a server render, an old environment) nothing is observed
 * and the unsubscribe does nothing.
 */
function observeRootFontSize(callback: (rootFontPx: number) => void): () => void;

// Forced colours (forcedColors.ts): the system colour each part of both editors
// takes while the page is shown in forced colours (a high-contrast theme). The
// canvases draw in it (a canvas keeps its own colours there); the playhead, the
// selection, React's loop region and a pressed Mute / Solo are elements that opt out of forcing
// (`forced-color-adjust: none`) and use it; React's fades are SVG, whose fill
// Chromium does not force, and a stylesheet rule colours them. The theme keys and CSS custom
// properties of those parts are not read in forced colours.

/** The media query that matches while the page is shown in forced colours. */
const FORCED_COLORS_QUERY: '(forced-colors: active)';

/** Frozen. */
const FORCED_SYSTEM_COLORS: {
  readonly waveform: 'CanvasText'; // the bars, solid; a selected track's too; the played part is not shaded
  readonly pianoRollNote: 'CanvasText'; // the notes, solid (no velocity)
  readonly rulerTick: 'CanvasText'; // every tier of the ruler's ticks, time or beats
  readonly gridLine: 'GrayText'; // the grid, both modes (<daw-grid>, SmartGrid): major lines solid, the others dashed, no stripes
  readonly fade: 'GrayText'; // a clip's fades (React's FadeOverlay, <daw-editor fades>): a see-through fill and a solid 1 px line along the curve
  readonly playhead: 'Highlight'; // the line, with no edge (and PlayheadWithMarker's marker)
  readonly selection: 'Highlight'; // a see-through fill with solid 2 px edges
  readonly loopRegion: 'Highlight'; // React's loop region: the same fill, dashed edges, solid triangles
  readonly sliderTrack: 'GrayText'; // a range input's track (the track controls' volume and pan, React's master volume)
  readonly sliderThumb: 'CanvasText'; // its thumb, ringed 2 px with Canvas (CanvasText against GrayText can be under 3:1)
  readonly focusRing: 'Highlight'; // the focus ring of both editors; 1 px outside a pressed toggle's fill (#493). CanvasText instead on a button at the edge of a track's controls
  readonly pressedFill: 'Highlight'; // a pressed Mute / Solo's fill and border (the button opts out of forcing)
  readonly pressedText: 'HighlightText'; // its word
  readonly clipBoundary: 'Highlight'; // a clip's trim handle under the pointer or dragged: its line (the handle opts out of forcing)
  readonly selectedTrack: 'Highlight'; // the mark of the selected track: its bar (FORCED_SELECTED_TRACK_BAR_WIDTH) and its lines
};
// The playhead line (playheadLook.ts), the same in both editors: 1 px of edge on each side, and
// drawn on whole device pixels. Theme key playheadEdgeColor (optional), CSS property
// --daw-playhead-edge-color: unset, black or white, whichever contrasts more with the line.
const PLAYHEAD_EDGE_WIDTH = 1;
/** Black or white by `color` (any CSS colour, var() included), as a CSS colour; keeps its alpha. */
function playheadEdgeColor(color: string): string;
/** The rules that draw the edge, to nest in the rule of a line of `color` (its ::before and ::after). */
function playheadEdgeCss(color: string, edgeColor?: string): string;
/** The nearest whole device pixel to `px`, in CSS px: for a drawing, not for a time. */
function snapToDevicePixel(px: number, devicePixelRatio: number): number;
/** `width` as a whole number of device pixels, 1 at least, in CSS px. */
function snapWidthToDevicePixel(width: number, devicePixelRatio: number): number;

// Automatic scroll (followPlayhead.ts): the playhead stands still in the middle of the view.
/** Call in every frame that follows playback. `pixelPosition`: the playhead's pixel on the timeline. */
function centrePlayhead(container: HTMLElement, pixelPosition: number): void;
/** Call when nothing follows any more: takes back the part of a pixel `centrePlayhead` added. */
function endCentring(container: HTMLElement): void;
/** On the container's first child, which holds the timeline (WaveformFrame's has it). Without it: scrolled only. */
const SCROLL_CONTENT_ATTRIBUTE = 'data-scroll-content';
/** On a `position: sticky` element inside that child: it stays in place. */
const SCROLL_PINNED_ATTRIBUTE = 'data-scroll-pinned';

/** The fill-opacity of a fade's FORCED_SYSTEM_COLORS.fade fill in forced colours, in both editors. */
const FORCED_FADE_FILL_OPACITY = 0.3;

// Track control texts (trackControlText.ts): the English texts of a track's
// controls, the same in both editors. React's pieces take them as defaults of
// their props; dawcore's editor.trackControlStrings starts from them.

interface TrackControlText {
  readonly untitledTrack: string; // 'Untitled'
  readonly mute: string; // 'Mute' (the spoken word; dawcore shows 'M')
  readonly solo: string; // 'Solo'
  readonly volume: string; // 'Volume'
  readonly pan: string; // 'Pan'
  readonly formatVolume: (value: number) => string; // '100%' (0 to 1)
  readonly formatPan: (pan: number) => string; // 'L30', 'C', 'R30' (-1 to 1)
  readonly formatVolumeText: (value: number) => string; // '100%'
  readonly formatPanText: (pan: number) => string; // 'Left 30', 'Centre', 'Right 30'
  readonly removeTrack: (trackName: string) => string; // 'Remove track Vocals'
  readonly moveTrackUp: (trackName: string) => string; // 'Move track up Vocals'
  readonly moveTrackDown: (trackName: string) => string; // 'Move track down Vocals'
  readonly dragToReorder: (trackName: string) => string; // 'Drag to reorder track Vocals'
}
/** Frozen. */
const DEFAULT_TRACK_CONTROL_TEXT: TrackControlText;
/** A mix control's spoken name: `${word}, ${trackName}`, or the word alone when trackName is ''. */
function trackControlName(word: string, trackName: string): string;
/** An app's text function's string, or undefined (after onProblem(detail)) when it throws
 *  or returns something that is not a string: 'threw (…)', 'returned number, not a string'. */
function callTextFunction<A>(
  fn: (arg: A) => unknown,
  arg: A,
  onProblem: (detail: string) => void
): string | undefined;
/** The text, trimmed, or undefined when it is empty or only whitespace (nothing to
 *  read), or for a value that is not a string: both editors then use their default. */
function readableText(text: unknown): string | undefined;
/** A track's shown and spoken name: its name, trimmed, or `untitled` for one that
 *  is empty, only whitespace, or not a string. */
function shownTrackName(name: unknown, untitled: string): string;
/** The name in a clip's header, in both editors: the clip's name, trimmed, else
 *  shownTrackName(trackName, untitled). A clip name that is empty, only whitespace or
 *  not a string is no name. */
function shownClipName(clipName: unknown, trackName: unknown, untitled: string): string;
/** A recorded take's clip name and its live preview's header, in both editors (#1179): the
 *  page's clipName, trimmed; else 'Recording' / 'Recording…'. Empty, only whitespace or not a
 *  string is no name. */
const DEFAULT_RECORDING_CLIP_NAME = 'Recording';
const DEFAULT_RECORDING_PREVIEW_NAME = 'Recording…';
function recordedClipName(clipName: unknown): string;
function recordingPreviewName(clipName: unknown): string;

// The name of a multitrack editor as a whole, a role="group" (editorLabel.ts, #481):
// <WaveformRoot aria-label> and <daw-editor aria-label>.
const DEFAULT_EDITOR_LABEL = 'Audio editor';

// The edge handles of an annotation box in both editors (annotationHandles.ts, #1111).
/** px: what a handle draws at the box's edge, and its width in a box of 16 to 40 px. */
const ANNOTATION_HANDLE_STRIP_WIDTH = 8;
/** The CSS width of the handle's pointer target: MIN_TARGET_SIZE in a box of 72 px or more, less
 *  in a shorter one (24 px stay between the two down to 40 px), never past its middle. `box` is the box's width as a CSS length ('100%'). */
function annotationHandleWidth(box?: string): string;

// The timeline's scroll area in both editors (timelineArea.ts, #1122): WaveformFrame of
// @dawcore/react/ui and <daw-editor>'s .scroll-area are a role="region" named by the page.
/** The name when the page gives none. */
const DEFAULT_TIMELINE_LABEL = 'Timeline';
/** The page's text, trimmed; else 'Timeline'. Empty, blank or not a string is no text. */
function timelineLabel(given: unknown): string;
interface ScrollAreaBox {
  readonly scrollWidth: number;
  readonly clientWidth: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
}
/** 0 (a Tab stop) while the content is wider or taller than the area; else -1 (still
 *  focusable, so an area that stops overflowing while focused keeps focus). */
function timelineTabIndex(area: ScrollAreaBox): 0 | -1;

// Peaks and the view's rate (peaksScale.ts). A view's samplesPerPixel counts
// samples at the view's rate (the AudioContext's); peaks count samples at the
// rate of the audio they were made from.

/** The nearest finer whole scale to cut peaks at, at least 1. Returns samplesPerPixel
 *  itself when the rates are equal or one is not a positive finite number. */
function peaksScaleAtZoom(samplesPerPixel: number, viewRate: number, peaksRate: number): number;
/** Fit a mixed-rate cut to the clip's width in whole pixels. Each pixel holds the
 *  extremes of the bins it overlaps, per channel. An empty slice stays empty. `fullLength` is
 *  how many bins, fractions included, the whole width stands for (a clip's length over the scale the
 *  peaks were cut at): peaks shorter than that fill only their part of the width. */
function fitPeaksToWidth(peaks: PeakData, width: number, fullLength?: number): PeakData;
/** Are these peaks fine enough to be drawn at this zoom of the view? */
function peaksReachZoom(
  peaks: { readonly scale: number; readonly sample_rate: number },
  samplesPerPixel: number,
  viewRate: number
): boolean;
/** What a choice between a clip's given peaks and those generated from its audio depends on. */
interface PeaksView {
  readonly samplesPerPixel: number;
  readonly viewRate: number;
  readonly regeneratePeaks?: boolean;
}
/** Are peaks generated from the audio wanted at this zoom: there are no given ones, or
 *  `regeneratePeaks` is on and they are at another rate or too coarse for it? */
function wantsGeneratedPeaks(
  given: { readonly scale: number; readonly sample_rate: number } | undefined,
  view: PeaksView
): boolean;
/** The peaks to draw now: the generated ones where they are wanted and there, else the
 *  given ones where they reach the zoom. Undefined, a blank clip, when there is neither. */
function peaksToDraw<T extends { readonly scale: number; readonly sample_rate: number }>(
  given: T | undefined,
  generated: T | undefined,
  view: PeaksView
): T | undefined;
// The closest zooms (sampleLine.ts): from 2 of the audio's samples per pixel on, a line through
// them in place of bars. Peaks for it have one sample per pair and PeakData.lineSamplesPerPixel.

/** How many of the peaks' own samples fill a pixel where the waveform is a line; undefined where
 *  it is bars (more than 2, or peaks coarser than one sample each). */
function sampleLineZoom(
  peaksScale: number,
  samplesPerPixel: number,
  viewRate?: number,
  peaksRate?: number
): number | undefined;
/** The scale to make peaks at for a zoom: 1 where the waveform is a line, else peaksScaleAtZoom. */
function generatedPeaksScale(samplesPerPixel: number, viewRate: number, peaksRate: number): number;
/** Peaks of one sample each, marked to be drawn as a line at `zoom`, `width` pixels wide at most.
 *  `played` is how many samples the clip plays: cut one more, and its line ends on the way to it. */
function sampleLinePeaks(
  peaks: PeakData,
  zoom: number,
  options?: { played?: number; width?: number }
): PeakData;
/** Adds what the line shows between two x positions to ctx's current path, with the samples beside
 *  them (parts drawn apart meet). The caller sets SAMPLE_LINE_STYLE, beginPath() and stroke(). */
function addSampleLineToPath(
  ctx: CanvasRenderingContext2D,
  line: SampleLine,
  from: number,
  to: number
): void;
const SAMPLE_LINE_STYLE: { lineWidth: 2; lineJoin: 'round'; lineCap: 'round' };
interface SampleLine {
  readonly data: Peaks; // min/max pairs of one sample each
  readonly bits: Bits;
  readonly x: number; // where sample `start` is
  readonly samplesPerPixel: number;
  readonly halfHeight: number;
  readonly gain?: number; // Default: 1
  readonly start?: number; // the samples drawn, `end` not included. Default: all
  readonly end?: number;
}

// A clip whose pixels are of different lengths (clipSegments.ts): <daw-editor> under a tempo that
// changes inside it. `segments` of <daw-waveform> (positions counted in its peaks, in min/max pairs),
// of <daw-spectrogram> (seconds from the clip's start), and of
// @dawcore/spectrogram's CanvasRegistration and PaddedFftRangeParams (seconds).

/** In order, each starting where the one before it ends. */
interface ClipSegment {
  readonly start: number; // position in the clip, in the unit of the property that takes it
  readonly end: number;
  readonly pixelStart: number; // of the clip; can be a fraction
  readonly pixelEnd: number;
}
/** The position a pixel starts at. Outside the segments the nearest end; at a segment of no pixels
 *  the start of the next one; 0 for an empty list. */
function segmentPosition(segments: readonly ClipSegment[]): (pixel: number) => number;
// The timeline axis (timelineAxis.ts, beatsAxis.ts): where times and beats are drawn, in both editors.

/** What to space evenly. An app that does not name `beatsAxis` has none of its code in the bundle. */
const timeAxis: TimelineAxisKind;
const beatsAxis: TimelineAxisKind;
interface TimelineAxisKind {
  readonly timebase: Timebase; // 'seconds' (timeAxis) or 'beats' (beatsAxis)
  readonly create: (view: TimelineAxisView) => TimelineAxis; // for a view of your own; a provider makes its own
}
interface TimelineAxisView {
  readonly tempos: readonly TempoChange[]; // musicalTime.tempos
  readonly sampleRate: number;
  readonly samplesPerPixel: number; // with beatsAxis, the zoom at 120 bpm
}
/** For one song at one zoom; it never changes. The four conversions do not round. */
interface TimelineAxis {
  readonly sampleRate: number;
  readonly samplesPerPixel: number;
  readonly timebase: Timebase;
  readonly pixelAtSeconds: (seconds: number) => number;
  readonly secondsAtPixel: (pixel: number) => number;
  readonly pixelAtBeat: (beat: number) => number;
  readonly beatAtPixel: (pixel: number) => number;
  /** The whole pixels a clip is drawn on. */
  readonly clipBox: (clip: { start: number; duration: number }) => {
    readonly left: number;
    readonly width: number;
  };
  /** The stretches of a clip whose pixels are of different lengths, on even bars with several tempos; else undefined. */
  readonly clipSegments: (
    clip: { start: number; duration: number },
    positionAt?: (seconds: number) => number,
    length?: number
  ) => ClipSegment[] | undefined;
}
/** How far `pixels` take something at `from`, in seconds. */
function secondsMoved(axis: TimelineAxis, from: number, pixels: number): number;
/** The samples of a pixel: on even bars, where the song has its first tempo. */
function firstTempoZoom(axis: TimelineAxis, tempos: readonly TempoChange[]): number;
function isSameZoom(a: TimelineAxis, b: TimelineAxis): boolean;
/** Whether a clip is drawn elsewhere on `now` than on `before`. */
function isMovedOnAxis(
  clip: { start: number; duration: number },
  before: TimelineAxis,
  now: TimelineAxis
): boolean;

// The waveform of a clip whose pixels are of different lengths (segmentPeaks.ts), for a view of your own.

/** PeakData of such a clip has `segments?: readonly ClipSegment[]`: which pairs each stretch of pixels is
 *  drawn from. Without it every pixel (or, with `lineSamplesPerPixel`, every sample) has one pair. */
interface SegmentPeaksSource {
  readonly peaks: GeneratedAudioPeaks & { readonly sample_rate: number };
  readonly audio?: AudioBuffer; // only with peaks generated from it
  readonly extract: (offsetSamples: number, durationSamples: number) => PeakData; // for peaks without `audio`
}
/** What to draw of the clip, as wide as its box. `samplesPerPixel`: `firstTempoZoom(axis, tempos)`. */
function cutSegmentPeaks(
  clip: Pick<AudioClip, 'start' | 'offset' | 'duration'>,
  axis: TimelineAxis,
  source: SegmentPeaksSource,
  options: { readonly samplesPerPixel: number; readonly mono: boolean }
): PeakData;
interface RunningTake {
  readonly start: number; // seconds on the timeline
  readonly samples: number; // taken so far
  readonly lateSamples: number; // of them, the first ones its clip will leave out
  readonly rate: number;
  readonly scale: number; // samples per peak
  readonly skippedPeaks: number; // of the peaks, the first ones that are not drawn
}
/** The stretches a take being recorded is drawn in, as places in the peaks that are drawn. */
function takeSegments(axis: TimelineAxis, take: RunningTake): readonly ClipSegment[];
interface SegmentLine extends ClipSegment {
  readonly samplesPerPixel: number;
}
interface SegmentDrawing {
  readonly lines: (from: number, to: number) => SegmentLine[]; // drawn as a line, between two pixels
  readonly peaksUnder: (from: number, to: number) => { start: number; end: number } | undefined; // of a bar
}
function segmentDrawing(segments: readonly ClipSegment[], isSamples: boolean): SegmentDrawing;
function sameSegments(
  a: readonly ClipSegment[] | undefined,
  b: readonly ClipSegment[] | undefined
): boolean;

// Where the notes of a MIDI clip are drawn and heard (noteBoxes.ts, midiClipTime.ts), in both editors.

/** The pixel of the clip, from its left edge, for a beat counted from where its notes begin. */
type PixelAtBeat = (beat: number) => number;
/** What of a clip says where its notes are. */
type NotesPlace = Pick<MidiClip, 'start' | 'offset' | 'startBeat' | 'offsetBeats'>;
/** Where the beats of a clip are drawn, at the song's tempo (engine's songTempoOf(arrangement)). `clipLeft`: the pixel
 *  of the timeline the clip's box is drawn from. */
function beatPixels(
  clip: NotesPlace,
  axis: Pick<TimelineAxis, 'pixelAtBeat'>,
  tempo: SongTempo,
  clipLeft: number
): PixelAtBeat;
/** The notes on the pixels `from` to `to` of the clip. `x` counts from `from`; `width` is at least 2. */
function placeNotes(
  notes: readonly MidiNoteData[],
  view: { readonly pixelAtBeat: PixelAtBeat; readonly clipWidth: number }
): (
  from: number,
  to: number
) => { readonly note: MidiNoteData; readonly x: number; readonly width: number }[];
/** Every note with its seconds, counted from the start of the clip (below 0 for one that begins before it), not cut to the clip. */
function timedNotes(clip: MidiClip, tempo: SongTempo): readonly TimedNote[];
interface TimedNote {
  readonly note: MidiNoteData;
  readonly start: number;
  readonly duration: number;
}
/** The beats a clip and its notes begin on (the notes' can be below 0); read from its seconds while it has no beats. */
function clipAndNotesBeat(clip: NotesPlace, tempo: SongTempo): [number, number];
/** The seconds of a beat, on the clip-time grid. */
function secondsAtBeat(tempo: Pick<SongTempo, 'beatToSeconds'>, beat: number): number;
/** Where the last note ends, in quarter notes; at least 1. */
function midiNotesEndBeat(notes: readonly MidiNoteData[]): number;
/** Throws a RangeError for a field in beats that is no place in a song, and for a length of nothing; `caller` begins the message. */
function assertMidiClipBeats(
  clip: Pick<NewMidiClip, 'startBeat' | 'offsetBeats' | 'durationBeats'>,
  caller: string
): void;

// The peaks to draw of a clip's audio (audioPeaks.ts), in both editors. Generated once per
// AudioBuffer, a peak for each 128 samples; the cut reads the audio's own samples as well.

const GENERATED_PEAKS_SCALE: 128;
/** At a zoom, each bar from the lowest to the highest sample its pixel touches; at the closest
 *  zooms the samples, marked for the line. `mono` averages the channels' bars, and gives the true
 *  mix of their samples. */
function cutAudioPeaks(
  audio: AudioBuffer,
  generated: GeneratedAudioPeaks,
  view: AudioPeaksView
): PeakData;
/** The same bars for pixels of any width, such as those of a changing tempo. */
function audioBars(
  audio: AudioBuffer,
  generated: GeneratedAudioPeaks,
  pixels: AudioPixels
): PeakData;
/** A min/max pair for each sample of a part, and for the one after it. */
function audioSamples(
  audio: AudioBuffer,
  generated: GeneratedAudioPeaks,
  part: AudioPart
): PeakData;
interface GeneratedAudioPeaks {
  // waveform-data's WaveformData is one
  readonly scale: number;
  readonly bits: number;
  channel(index: number): {
    min_sample(index: number): number;
    max_sample(index: number): number;
  };
}
interface AudioPart {
  readonly offsetSamples?: number; // Default: 0
  readonly durationSamples?: number; // Default: all after the offset
  readonly mono: boolean;
}
interface AudioPeaksView extends AudioPart {
  readonly samplesPerPixel: number; // in samples at viewRate; can be a fraction
  readonly viewRate: number;
  readonly width?: number; // of the clip's box: the most pixels at a fraction or another rate
}
interface AudioPixels {
  readonly length: number;
  readonly sampleAt: (x: number) => number; // where pixel x starts, in the audio's samples
  readonly mono: boolean;
}

/** The peaks of a running take, one array per channel, cut at peaksScaleAtZoom and fitted to the
 *  pixels the take fills in the view; as given at equal rates. */
function fitTakePeaks<T extends Int8Array | Int16Array>(
  peaks: readonly T[],
  take: TakePeaksScale
): T[];
interface TakePeaksScale {
  readonly samples: number; // the peaks were made from, at peaksRate
  readonly bits: Bits;
  readonly samplesPerPixel: number; // the view's zoom, in samples at viewRate
  readonly viewRate: number;
  readonly peaksRate: number; // the rate the take is recorded at
}
/** A whole samplesPerPixel of the view that needs no finer peaks than these: a zoom floor. */
function finestZoomOfPeaks(peaksScale: number, viewRate: number, peaksRate: number): number;

/** How many channels a clip is drawn with, at every zoom and before its audio or peaks are
 *  there: 1 when the view, its audio or its own peaks are mono; else its audio's, else its peaks'. */
interface DrawnChannels {
  readonly mono: boolean;
  readonly audioChannels?: number;
  readonly peaksChannels?: number;
}
function drawnChannelCount(channels: DrawnChannels): number;
/** A clip's rows, exactly `count`: its peaks' channels, an empty row for each one they do not have. */
function drawnRows(count: number, peaks: readonly Peaks[] | undefined): Peaks[];

/** The mono mix of a clip's channel peaks, in a new array of `bits`: per pixel the mean of the
 *  channels' mins and of their maxes (the fraction dropped). What both editors draw for a clip
 *  drawn with one channel, the live preview of a take under `mono` included. */
function mixPeaksToMono(channelPeaks: readonly Peaks[], bits: Bits): Peaks;

/** The channels both editors export with (exportWav, <daw-editor>.exportAudio()): given when it is
 *  1 or 2, DEFAULT_EXPORT_CHANNELS for undefined or null; anything else throws a TypeError. */
type ExportChannels = 1 | 2;
const DEFAULT_EXPORT_CHANNELS: ExportChannels; // 2
function exportChannelCount(given: unknown): ExportChannels;

/** How long both editors' exports are (exportLength.ts): the content, and with effects on until the
 *  output stays within 2 ** -15 (about -90 dBFS) of 0 or of the level it ends on, at most 60 s.
 *  exportDuration: the caller's length instead; undefined for undefined and null, a TypeError for
 *  anything else that is not a finite number above 0. */
function exportDuration(given: unknown): number | undefined;
/** The tracks that can ring on after the content: they play something, through an effect of their own
 *  or of the master. None: no tail is rendered. */
function exportTracksWithTail<T extends { readonly plays: boolean; readonly hasEffect: boolean }>(
  tracks: readonly T[],
  masterHasEffect: boolean
): T[];
/** Frames to render: with a tail to be found, and when `frames` of them are kept. */
function exportRenderFrames(contentFrames: number, sampleRate: number): number;
function exportFramesPast(frames: number, sampleRate: number): number;
/** The frame the export ends at, read from the end backwards. */
function exportEndFrame(rendered: AudioBuffer, contentFrames: number): number;
/** The first endFrame frames as a new buffer (the same one when it is no longer), with a 10 ms fade
 *  when the output still sounds after them. */
function cutExport(rendered: AudioBuffer, endFrame: number): AudioBuffer;

// Waveform bars (peakBars.ts): the bar drawing of both editors, Channel of
// @dawcore/react/ui and dawcore's <daw-waveform>. Peaks are interleaved [min, max] pairs,
// one pair per pixel.

/** 'normal' paints the peak region; 'inverted' paints the regions without audio. */
type WaveformDrawMode = 'inverted' | 'normal';

/** A bar's peaks, normalized to [-1, 1], min <= max. */
interface AggregatedPeak {
  min: number;
  max: number;
}

/** A rectangle to fill (or add to a path) for a bar. */
interface BarRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The distance in peaks (pixels) from one bar to the next: barWidth + barGap
 * rounded up to a whole number, and at least 1 (also for NaN). With a gap of
 * 0 or more it is never below the bar, so bars never overlap. The bar keeps
 * its barWidth.
 */
function barStep(barWidth: number, barGap: number): number;

/**
 * Min-of-mins and max-of-maxes of the peaks [startIndex, endIndex), normalized
 * by 2^(bits-1). null when startIndex is past the data.
 */
function aggregatePeaks(
  data: Peaks,
  bits: Bits,
  startIndex: number,
  endIndex: number
): AggregatedPeak | null;

/**
 * The peak scaled by |gain| and clamped to [-1, 1] (display only). The same
 * object at a gain of 1 or a gain that is not finite.
 */
function scalePeakByGain(peak: AggregatedPeak, gain: number): AggregatedPeak;

/**
 * The rectangles of one bar over its peaks' real range: a bar whose peaks
 * share a sign stays on its side of the centre line (halfHeight). 'normal'
 * gives one rect (the peak region), 'inverted' two (above and below it).
 */
function calculateBarRects(
  x: number,
  barWidth: number,
  halfHeight: number,
  minPeak: number,
  maxPeak: number,
  drawMode: WaveformDrawMode
): BarRect[];

/**
 * Adds rect to ctx's current path with rounded corners (ctx.roundRect), or
 * square ones where the canvas has no roundRect. The caller calls beginPath()
 * and fill(). The piano rolls draw their notes with it too.
 */
function addBarToPath(ctx: CanvasRenderingContext2D, rect: BarRect, radius: number): void;

/** The first bar position on the step grid that reaches into a canvas chunk starting at canvasStartGlobal. */
function calculateFirstBarPosition(
  canvasStartGlobal: number,
  barWidth: number,
  step: number
): number;

// Drawn sizes (drawnSizes.ts): the defaults and the valid ranges both editors
// draw with. React's <WaveformViewOptions> and <WaveformAnnotationBoxes height>;
// dawcore's wave-height, bar-width, bar-gap and <daw-annotation-track height>.
// A value that cannot be drawn is replaced by its default, with a warning.

const DEFAULT_WAVE_HEIGHT = 100; // one channel of a track's waveform
const DEFAULT_CLIP_HEADER_HEIGHT = 24; // a clip's header, its 1 px line included (CLIP_HEADER_HEIGHT of @dawcore/react/ui, dawcore's clip-header-height default); a row with headers is this much higher
const DEFAULT_BAR_WIDTH = 1;
const DEFAULT_BAR_GAP = 0;
const DEFAULT_ANNOTATION_LANE_HEIGHT = 32;
const DEFAULT_TIMESCALE_HEIGHT = 30; // the timescale strip (dawcore's ruler)
const DEFAULT_EMPTY_TRACKS_HEIGHT = 200; // the tracks area with no track (<WaveformViewOptions emptyTracksHeight>, dawcore's scroll-area min-height)
const DEFAULT_PLAYHEAD_WIDTH = 1; // the playhead line (<WaveformViewOptions progressBarWidth>, <daw-playhead>); it does not follow the bars
// Track buttons (trackButtonLook.ts), the same in both editors:
const UNAVAILABLE_TRACK_BUTTON_SHARE = 30; // per cent of its colours an aria-disabled track button (or a track slider) keeps; content in it takes this / 100 as its opacity
const UNAVAILABLE_TRANSPORT_BUTTON_SHARE = 40; // the same for a transport button (BaseControlButton, dawcore's transport buttons)
const TOGGLE_FOCUS_RING_OFFSET = 2; // px: how far outside a control the focus ring is, except inside at the panel's edge and on dawcore's filled buttons, and 6 px off React's BaseSlider
const MIN_TARGET_SIZE = 24; // px: the smallest side of a track control's pointer target (WCAG 2.5.8)
const INSET_FOCUS_RING_OFFSET = -3; // px: a track control at the panel's edge (a slider, remove, the grip, React's move buttons and track menu button) draws the focus ring inside its box
// The focus ring (focusRing.ts), the same in both editors, in React's textColor and dawcore's --daw-controls-text
// (--daw-annotation-text-color on the annotations; the colour of its text on a transport button, the time format and the clip panel):
const FOCUS_RING_WIDTH = 3; // px
// CSS declarations for an element or pseudo-element over what has the focus: the ring in `color`, inside the box, with a
// 1 px black or white edge on each side (playheadEdgeColor). A clip, an annotation box and the scroll area use it.
function edgedFocusRingCss(color: string, inset?: number, forcedInset?: number): string; // px inside its parent: 0, and inset in forced colours
const FOCUSED_CLIP_NAME_SHIFT = 4; // px: a focused clip's name moves down this far, off the ring
interface TrackSliderMinHeights {
  readonly volume: number;
  readonly pan: number;
}
// The px a track needs for each slider in its controls, with otherRows the height of everything else in them and 2 px
// for lines: otherRows + 26 and otherRows + 50. Both editors leave out a slider that does not fit (pan first).
function trackSliderMinHeights(otherRows: number): TrackSliderMinHeights;
// Clip trim handles (clipBoundaryLook.ts), the same in both editors: a solid line of the handle
// colour (React's clipBoundaryColor, dawcore's --daw-clip-boundary-color) on the clip's edge,
// with nothing beside it:
const CLIP_BOUNDARY_LINE_WIDTH = 2; // px, under the pointer
const CLIP_BOUNDARY_DRAG_LINE_WIDTH = 4; // px, while dragged
const CLIP_BOUNDARY_HANDLE_WIDTH = 8; // px, a trim handle's hit area
const CLIP_BOUNDARY_TOUCH_HANDLE_WIDTH = 24; // px, with touchOptimized / touch-optimized
// The mark of the selected track (selectedTrackLook.ts), the same in both editors, in React's
// selectedTrackIndicatorColor and dawcore's --daw-selected-track-indicator-color:
const SELECTED_TRACK_BAR_WIDTH = 4; // px, the bar at the start of the track's controls
const FORCED_SELECTED_TRACK_BAR_WIDTH = 6; // px, the bar in forced colours
const SELECTED_TRACK_LINE_WIDTH = 2; // px, the lines along the top and the bottom of the track
/** Which track is still selected: null when the id had a track and has none now, else the id; an id
 * that had none is kept (selectedTrackAbsence.ts). After an absence in which the editor could not
 * hear its arrangement (a React provider in a hidden <Activity>, a <daw-editor> out of the page)
 * hadTrack is whether the id named a track when the absence began, or when it was chosen during it;
 * after a change of the arrangement, whether the change's removedTrackIds lists the id. */
function selectedTrackAfterAbsence(
  selected: TrackId | null,
  hadTrack: boolean,
  hasTrack: (trackId: TrackId) => boolean
): TrackId | null;
/** Whether an event's target is a checkbox or a radio button, whose click is also the change of
 * its value (toggleInput.ts). Both editors select a track after such a click. */
function isToggleInput(target: unknown): boolean;
// A finger on a horizontal range input (sliderTouch.ts): a scroll that starts on it leaves its value
// and gives its listeners no `input` event; a tap sets the value at the release, a horizontal drag from its first
// 10 px on. Call it at each `pointerdown`; it does nothing for a mouse or a pen. The library's own
// sliders do. `touch-action` for the input:
const SLIDER_TOUCH_ACTION = 'pan-y pinch-zoom';
function followSliderTouch(input: HTMLInputElement, press: PointerEvent): void;
/** Call it before elements are moved in the DOM (holdFocus.ts): the function it returns gives the
 * focus back to what had it in an element `isMoved` names, unless it is somewhere else by then. */
function holdFocus(doc: Document, isMoved: (element: Element) => boolean): (() => void) | null;
/** Scrolls an element into view in the nearest container that scrolls, up and down, and nothing around it
 * (scrollInNearestContainer.ts), also in a browser without `scrollIntoView({ container })`. `scroll-padding` and
 * `scroll-margin` count only in the scroll that `keepFocusInView` adds. An element in no such container scrolls the page. */
interface ScrollInNearestContainerOptions {
  block: ScrollLogicalPosition;
  behavior?: ScrollBehavior;
  keepFocusInView?: boolean; // keep an element that has or holds the focus in the window, also when that scrolls the page; at once, whatever `behavior`
}
function scrollInNearestContainer(element: Element, options: ScrollInNearestContainerOptions): void;
/** The ids that can take the focus when `focusedId` leaves a list (focusAfterRemoval.ts), the best first: the ones
 * after it that are still there, then the ones before it, nearest first. Empty while it is still there. */
function focusAfterRemoval(
  focusedId: string,
  before: readonly string[],
  after: readonly string[]
): readonly string[];
/** The focus of a list of rows of controls, one row per item. Both editors use it for the track controls. */
interface RowFocus {
  /** At each `focusin` of a row (a `group` with an `aria-label`); `content`: what leaves the page with the item, when not the row. */
  enter(id: string, row: Element, content?: Element): void;
  /** Whether the focus is still where `enter` saw it, or was lost with the row's content or to a drag of the row. */
  isHeld(): boolean;
  /** After the rows were drawn: the focus of a removed item goes to the same control of the next row (the nearest one
   * that row has), else to `fallback`; a key still down does nothing there. Nothing when the focus is elsewhere. */
  move(
    before: readonly string[],
    after: readonly string[],
    rowOf: (id: string) => Element | null | undefined,
    fallback: HTMLElement | null | undefined
  ): void;
}
/** `isDragged`: the row a drag is moving in the page now. The browser takes the focus out of it, and nobody has left it. */
function createRowFocus(isDragged?: (id: string) => boolean): RowFocus;
/** In the page and drawn: not removed, and not hidden by a style of its own or of an element around it. True in a DOM that cannot say. */
function isElementShown(element: Element): boolean;
/** For the `keydown` of a button whose repeat does harm (it adds, removes, exports, downloads, starts something or
 * flips a toggle), or of a container of such buttons (a DOM listener or React's `onKeyDown`): one held Enter is one click. It acts on `<button>`, `<input>` of type `button`, `submit`, `reset` or
 * `image`, and `role="button"`, also in an open shadow root; a repeat on anything else (a text field, a link) is left
 * alone. A container cannot see into a closed shadow root: put the handler on the button there. */
function ignoreHeldEnter(
  event: Pick<KeyboardEvent, 'key' | 'repeat' | 'target' | 'preventDefault'> &
    Partial<Pick<KeyboardEvent, 'composedPath'>> & {
      readonly nativeEvent?: Partial<Pick<KeyboardEvent, 'composedPath'>>; // React's event
    }
): void;
/** The rules of the list of clips and of the panel that edits the selected clip, for the two editors (clips/). */
type ClipStepAction =
  | 'moveEarlier'
  | 'moveLater'
  | 'trimStartEarlier'
  | 'trimStartLater' // [ and ]
  | 'trimEndEarlier'
  | 'trimEndLater'; // { and }
/** The same with Alt: ten steps. */
type ClipLargeStepAction =
  | 'moveFarEarlier'
  | 'moveFarLater'
  | 'trimStartFarEarlier'
  | 'trimStartFarLater'
  | 'trimEndFarEarlier'
  | 'trimEndFarLater';
type ClipNavigationAction =
  | 'previousClip'
  | 'nextClip'
  | 'previousTrack'
  | 'nextTrack'
  | 'firstClip'
  | 'lastClip';
type ClipShortcutAction =
  | ClipNavigationAction
  | ClipStepAction
  | ClipLargeStepAction
  | 'removeClip' // Delete, Backspace
  | 'cancelEdit'; // Escape, while a step key is held; other modifiers may be down too, also when it is remapped
type ClipShortcutMap = { [Action in ClipShortcutAction]?: KeyBinding };
const DEFAULT_CLIP_SHORTCUTS: ShortcutBindings<ClipShortcutAction>; // Frozen.

interface ClipStep {
  readonly part: 'move' | 'left' | 'right';
  readonly direction: -1 | 1;
  readonly count: number; // 1, or 10 for the larger step
}
/** The step an action takes; null for one that moves nothing. */
function clipStepOf(action: ClipShortcutAction): ClipStep | null;
/** Keeps a clip a held key moves in view: call it before the step is drawn, and what it returns after. Scrolls at
 * once, as far as it takes, to the whole clip; of one wider than the view to the edge that was in view; after a trim
 * to the edge that moved. */
function holdClipInView(
  container: HTMLElement,
  box: HTMLElement,
  part: ClipStep['part']
): () => void;
/** Where one step takes a position: the next place `snap` (any function to the nearest place) gives that way,
 * or without one a `pixel` further. Never below 0. A place less than half a pixel away is skipped. */
function nextSnapPosition(
  position: number,
  direction: -1 | 1,
  pixel: number,
  snap?: (position: number) => number
): number;

interface ClipListItem {
  readonly id: ClipId;
  readonly start: number; // seconds
  readonly end: number; // its start, while its length is not known
}
interface ClipListRow {
  readonly trackId: TrackId;
  readonly clips: readonly ClipListItem[]; // in the order of the timeline
}
interface ClipWidgetState {
  readonly editable: boolean; // its audio is there
  readonly editing: boolean; // a held key is moving or trimming it
}
/** The action a key press on a focused clip means, or null: it goes on to the shortcuts. */
function clipWidgetAction(
  event: KeyboardEvent,
  bindings: ShortcutBindings<ClipShortcutAction>,
  state: ClipWidgetState
): ClipShortcutAction | null;
/** The clip a navigation action goes to: next and previous wrap on the track, up and down go to the nearest clip of
 * the next track that has any. null for another action. */
function clipAfter(
  action: ClipShortcutAction,
  rows: readonly ClipListRow[],
  clipId: ClipId
): ClipId | null;
/** The list's one Tab stop: the selected clip, else the last selected, else the first. */
function clipTabStop(
  rows: readonly ClipListRow[],
  selectedId: ClipId | null,
  lastSelectedId: ClipId | null
): ClipId | null;
/** The clip that has the focus after a change: itself while it is there, else the next one of its track, else the
 * previous one, else the nearest of another track. */
function clipFocusAfterChange(
  clipId: ClipId,
  before: readonly ClipListRow[],
  after: readonly ClipListRow[]
): ClipId | null;
const DEFAULT_CLIP_LIST_LABEL = 'Clips';
/** 'Kick 0:04.000–0:12.000'; the start alone when `end` is null. */
function clipBoxName(name: string, start: number, end: number | null): string;

/** The words of the panel; every member is a string. */
interface ClipControlsText {
  readonly label: string; // 'Selected clip'
  readonly noClip: string; // 'No clip selected'
  readonly untitledTrack: string; // 'Untitled'
  readonly start: string; // 'Start'
  readonly length: string; // 'Length'
  readonly notATime: string; // 'Not a time. Write it like 1:23.500'
  readonly moveEarlier: string; // 'Move earlier'
  readonly moveLater: string;
  readonly trimStartEarlier: string; // 'Trim start earlier'
  readonly trimStartLater: string;
  readonly trimEndEarlier: string;
  readonly trimEndLater: string;
  readonly removeClip: string; // 'Remove clip'
}
const DEFAULT_CLIP_CONTROLS_TEXT: ClipControlsText; // Frozen.
/** The given words over the English ones; a blank one is English. */
function clipControlsText(given?: Partial<ClipControlsText> | null): ClipControlsText;

type TypedTime =
  | { readonly kind: 'same' } // the text the field shows, or the time it has
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'time'; readonly seconds: number };
/** What the text of a field that shows `current` seconds asks for. */
function readTypedTime(text: string, current: number): TypedTime;
/** The seconds of 's', 'm:s' or 'h:m:s'; null for other text. */
function parseClockTime(text: string): number | null;

/** Keeps a button that can be unavailable (`aria-disabled="true"`) from acting, as `disabled` would, while it keeps the
 * focus: a click stops at it while it is unavailable, and so does the click of a press (a pointer's, Space or Enter)
 * that began then and ends once it is available. `button` may also be a custom element that draws one in its open
 * shadow root. Prevents the default of the `keydown` of Space and Enter meanwhile. Returns the cleanup. In React pass
 * `stopUnavailableClicks` of `@dawcore/react/ui` as the button's `ref`. */
function stopUnavailablePresses(button: Element): () => void;
/** The largest whole number of pixels, as <canvas height> takes it. */
const MAX_PIXELS = 2147483647;

/** A finite number cut to whole pixels, or text read by HTML's integer rules ('40px' is 40),
 *  from 1 to MAX_PIXELS; null when it cannot be drawn. */
function drawnPixels(value: unknown): number | null;
/** A finite number above 0. */
function isValidBarWidth(value: number): boolean;
/** A finite number of 0 or more (a negative gap would overlap the bars). */
function isValidBarGap(value: number): boolean;

/** How a given number is read and which numbers are taken. */
interface NumberRule {
  readonly kind: 'integer' | 'float'; // HTML's integer or float rules; 'integer' cuts a number to whole
  readonly strict?: boolean; // text must be all a number (as <input type=range>); an 'integer' number must be whole
  readonly isValid: (value: number) => boolean;
}
const WHOLE_PIXELS_RULE: NumberRule; // integer, from 1 to MAX_PIXELS: a height
const WHOLE_PIXELS_OR_ZERO_RULE: NumberRule; // integer, from 0 to MAX_PIXELS: a height where 0 draws nothing (emptyTracksHeight)
const POSITIVE_RULE: NumberRule; // float, above 0: a zoom, a width
const PLAYBACK_RATE_RULE: NumberRule; // float, any finite number: a playback rate (the audio element decides which rates play)
const BAR_WIDTH_RULE: NumberRule; // float, isValidBarWidth
const BAR_GAP_RULE: NumberRule; // float, isValidBarGap
/** Text by the rule's parser, a finite number as it is (cut to whole for 'integer'); null for anything else
 *  or a number the rule does not take. Both editors read given sizes with it. -0 is 0. */
function numberUnder(given: unknown, rule: NumberRule): number | null;
/** HTML's rules, as native elements read their attributes: leading whitespace, a sign, the leading number. */
function parseHtmlInteger(text: string): number | null; // "40px" 40, "12.5" 12, "1e2" 1
function parseHtmlFloat(text: string): number | null; // "40px" 40, "1e2" 100, ".5" 0.5
/** Text that is all a number, as <input type=range value> takes it. */
function parseStrictInteger(text: string): number | null; // "480" 480, "480.5" null
function parseStrictFloat(text: string): number | null; // "-5" -5, "12o" null, " 5" null

/** A finite number above 0 (a type guard; a numeric string is not). */
function isPositiveFinite(value: unknown): value is number;

// The view both editors start with (engine, both providers, <daw-editor> and its inner
// elements, useRecording, WaveformViewInfoContext's fallback, webaudio-peaks).
const DEFAULT_SAMPLES_PER_PIXEL = 1024;
const DEFAULT_ZOOM_LEVELS: readonly number[]; // [256, 512, 1024, 2048, 4096, 8192], frozen
const DEFAULT_SAMPLE_RATE = 48000; // assumed until an audio context gives its own, without audio to go by
/**
 * The rate both editors assume while they have no adapter: that of the first loaded clip with an
 * audioBuffer, else DEFAULT_SAMPLE_RATE.
 */
function assumedSampleRate(tracks: readonly Pick<ArrangementTrack, 'clips'>[]): number;

/**
 * Inclusive indices of the chunks that intersect [visibleStart, visibleEnd).
 * Chunk i covers [originX + i * chunkWidth, originX + (i + 1) * chunkWidth),
 * and the last one ends at totalWidth. Computed with floor and ceil, no loop.
 * Returns null when nothing is visible, when an argument is not a finite
 * number, or when totalWidth or chunkWidth is not above 0.
 */
function visibleChunkRange(
  totalWidth: number,
  chunkWidth: number,
  visibleStart: number,
  visibleEnd: number,
  originX?: number // default 0
): { first: number; last: number } | null;

/**
 * The indices `first..last` of {@link visibleChunkRange}, or an empty array.
 * The array has one entry per visible chunk, so a huge finite visible range
 * allocates a large array; the range is the caller's. Past 2^53 the values
 * are unspecified, but the call ends.
 */
function getVisibleChunkIndices(
  totalWidth: number,
  chunkWidth: number,
  visibleStart: number,
  visibleEnd: number,
  originX?: number // default 0
): number[];

// Time ruler

/** A step of `num / den` seconds, a reduced fraction of positive integers. */
interface RulerStep {
  num: number;
  den: number;
}

/** The three tick steps of a zoom, and the decimals its labels print. */
interface TimeRulerSteps {
  major: RulerStep;
  minor: RulerStep;
  minorMinor: RulerStep;
  /** Decimals of the minor step, used by every label. */
  digits: number;
}

/** A tick of the time ruler. */
interface TimeTick {
  /** Pixel position on the timeline. */
  pixel: number;
  /** The tick's time in seconds. */
  seconds: number;
  type: TickType;
  /** Present when the label is drawn: major and minor ticks only. */
  label?: string;
}

/** Parameters for {@link computeTimeTicks}. */
interface TimeTickParams {
  samplesPerPixel: number;
  sampleRate: number;
  /** Width of the whole timeline in pixels. */
  width: number;
  /** First visible pixel (inclusive). */
  startPixel: number;
  /** End of the visible range (exclusive). */
  endPixel: number;
  /** Width of one label character in pixels. Default 7; a value that is not a finite number above 0 means 7. */
  labelCharWidth?: number;
}

/**
 * The tick steps for a zoom of `pixelsPerSecond` (`sampleRate / samplesPerPixel`)
 * at `sampleRate`. Every minorMinor step is 22 px or more long at the zoom and
 * one whole sample or more: zoomed in past the row whose minorMinor is the last
 * of one sample or more, that row is kept, so every tick is a sample a clip can
 * start at (at 48000 Hz the finest step is 1/20000 s, 2.4 samples). Ticks are
 * drawn on whole samples, so two drawn ticks can be up to one sample closer
 * than the step: where that step is not a whole number of samples and one
 * sample is several pixels wide, a drawn gap can be under 22 px (at 192 kHz
 * the 10 µs step is 1.92 samples, and its ticks fall 1 or 2 samples apart). Null unless
 * `pixelsPerSecond` and `sampleRate` are finite numbers above 0.
 */
function timeRulerSteps(pixelsPerSecond: number, sampleRate: number): TimeRulerSteps | null;

/**
 * A ruler label: `m:ss` below an hour, `h:mm:ss` from an hour (hours keep counting
 * past a day), with `.` and `digits` decimals when `digits` is above 0. The time
 * is rounded to `digits` decimals first: `Math.round(seconds × 10^digits)` while
 * that product is a safe integer, and beyond it the double's exact value
 * rounded half up, so every digit printed is the double's own (`(1.5, 16)` is
 * `0:01.5000000000000000`). Returns `''` when `seconds` is not a finite number
 * of 0 or more, or `digits` is not a whole number from 0 to 20.
 */
function formatRulerTime(seconds: number, digits: number): string;

/**
 * The ticks in `[max(0, startPixel), min(width, endPixel))`, sorted by pixel.
 * Tick `k` of the minorMinor step `num / den` (one sample or more, see
 * {@link timeRulerSteps}) is at the pixel of its sample:
 * `Math.floor(startSample / samplesPerPixel)`, `startSample` the one
 * `clipTimelineSamples` gives a clip starting at the tick's time, so a clip at
 * that time, or snapped to the tick by `snapSampleToStep`, is drawn on it. Past
 * the clip-time limit the sample is `round(k * num * sampleRate / den)`.
 * `seconds` is the tick's exact time. Labels depend only on the tick and the
 * zoom, never on where the range starts, so per-chunk calls give the same
 * ticks as one call. Empty when the width, the zoom or the rate is not a
 * finite number above 0, or a bound is not a finite number.
 */
function computeTimeTicks(params: TimeTickParams): TimeTick[];
/** Where seconds are drawn when they are not evenly spaced (`timeGrid` gives it on even bars). In TimeTickParams it is
 *  optional: `samplesPerPixel` is then the typical zoom, which chooses the steps, and lines closer than 12 px are left out. */
interface SecondsAxis {
  readonly pixelAtSeconds: (seconds: number) => number;
  readonly secondsAtPixel: (pixel: number) => number;
}

// How both rulers draw a tick

/**
 * Height of a ruler tick of `type` on a ruler `height` pixels high, drawn up
 * from the bottom: a major tick as high as the ruler, a minor tick half, a
 * minorMinor tick a quarter.
 */
function rulerTickHeight(type: TickType, height: number): number;
/** Opacity of minor and minorMinor ticks when the app gives them no colour of their own. */
const RULER_MINOR_TICK_ALPHA = 0.6;

// Beats ruler

/** The tick tiers of one zoom in one meter. */
interface BeatRulerSteps {
  /** Spacing of consecutive ticks, in beats. */
  stepBeats: number;
  /** Steps between minor ticks, a whole number; 0 when there is no minor tier. */
  minorEvery: number;
  /** Steps between major ticks, a whole number. */
  majorEvery: number;
  /** Beat ticks carry `bar.beat` labels (48 px a beat or more). */
  labelBeats: boolean;
}

/**
 * The tick tiers for `pixelsPerBeat` (pixels per beat of the meter's
 * denominator) in a bar of `numerator` beats. The ticks of one segment are 12 px
 * or more apart. Null when `pixelsPerBeat` is not a finite number above 0, the
 * numerator is not a whole number of 1 or more, or a power of two would pass 2^1023.
 */
function beatRulerSteps(pixelsPerBeat: number, numerator: number): BeatRulerSteps | null;

/**
 * Three-tier tick hierarchy (the beats tiers are `beatRulerSteps`):
 *   major      — Bar lines (every bar, or every few bars when zoomed out). Labelled
 *                when the label fits, strongest grid lines.
 *   minor      — Beats or beat fractions. Beat ticks carry `bar.beat` labels at
 *                48 px a beat or more, when the label fits.
 *   minorMinor — The finest step. Never labelled.
 */
type TickType = 'major' | 'minor' | 'minorMinor';

/** A single musical tick with rendering metadata. */
interface MusicalTick {
  /** Pixel position of the tick in the timeline. */
  pixel: number;
  /** Three-tier type: major (bar), minor, minorMinor (finest step). */
  type: TickType;
  /** Present when the label is drawn. */
  label?: string;
  /** 0-based global bar index of the bar the tick is in. */
  barIndex: number;
  /** 0-based beat index within the tick's meter segment, present when the tick is on a beat. */
  beat?: number;
}

/** Result of computeMusicalTicks(). */
interface MusicalTickData {
  ticks: MusicalTick[];
  pixelsPerQuarterNote: number;
}

/** Parameters for computeMusicalTicks(). */
interface MusicalTickParams {
  meterEntries: readonly MeterEntry[];
  /** Ticks per pixel (zoom level — lower value = more zoomed in). With an `axis`, that of the song's typical tempo: it decides the steps drawn. */
  ticksPerPixel: number;
  /** Where the ticks are, when they are not evenly spaced in pixels (`songGrid` gives it). Lines closer than 12 px are left out. */
  axis?: TickAxis;
  /** First visible pixel (inclusive). */
  startPixel: number;
  /** End of the visible range (exclusive). */
  endPixel: number;
  /** Pulses per quarter note. Defaults to 960. */
  ppqn?: number;
  /**
   * The pixel a tick is drawn at. Default `(tick) => Math.round(tick / ticksPerPixel)`.
   * It must stay within one pixel of that place (of `axis.pixelAt(tick)` with an `axis`) and never decrease.
   */
  pixelOf?: (tick: number) => number;
  /** Width of one label character in pixels. Default 7; a value that is not a finite number above 0 means 7. */
  labelCharWidth?: number;
}

/**
 * The ticks of the beats ruler whose pixel is in `[startPixel, endPixel)`, sorted
 * by pixel, with the tiers of `beatRulerSteps` per meter segment. Bars restart at
 * each segment; labels depend only on the tick, the zoom and the meter entries,
 * never on the range, so per-chunk calls give the same ticks as one call. The
 * work is bounded by the range and the meter entries in it. Empty when
 * `ticksPerPixel` is not a finite number above 0, `ppqn` is one `isValidPpqn`
 * refuses, or a bound is not a finite number. Empty `meterEntries` mean 4/4 from tick 0.
 */
function computeMusicalTicks(params: MusicalTickParams): MusicalTickData;

/** How to interpolate tempo from the previous entry to this one.
 *  'step' = instant jump (default). 'linear' = linear ramp.
 *  { type: 'curve', slope } = Möbius-Ease curve (slope 0-1 exclusive). */
type TempoInterpolation = 'step' | 'linear' | { readonly type: 'curve'; readonly slope: number };

/** A tempo from `beat` on. */
interface TempoChange {
  /** Where it is reached, in quarter notes from 0. */
  readonly beat: number;
  /** Quarter notes per minute. */
  readonly bpm: number;
  /** How it is reached from the tempo before it. Default: `'step'`. */
  readonly interpolation?: TempoInterpolation;
}

/** A time signature from `beat` on. */
interface MeterChange {
  /** Where it begins, in quarter notes: a bar line of the time signature before it. */
  readonly beat: number;
  readonly numerator: number;
  readonly denominator: number;
}

/** Every tempo and time signature that was set, in order, each list from beat 0
 *  on. An empty list: nothing was set, which is 120 bpm and 4/4.
 *  The arrangement owns it (arrangement.musicalTime, setMusicalTime()); an engine
 *  tells it to its adapter (PlayoutAdapter.setMusicalTime). */
interface MusicalTime {
  readonly tempos: readonly TempoChange[];
  readonly meters: readonly MeterChange[];
}
/** Why a song cannot have these tempos and time signatures, or `null`. An empty list is allowed. */
function musicalTimeProblem(time: MusicalTime): string | null;
/** Why `changes` is not a list of a song's time signatures, or `null` when it is one: at least one, the
 *  first at beat 0, each later one on a bar line of the one before it. Nothing is sorted or moved. */
function meterChangesProblem(changes: unknown): string | null;

/** How a song converts between beats and seconds. */
interface SongTempo {
  /** Not rounded. The same beat gives the same number, so give it a place's own beat, not a sum. */
  beatToSeconds(beat: number): number;
  /** Not rounded: `beatUnits` puts it on the grid. */
  secondsToBeat(seconds: number): number;
  /** The tempo at a beat; where one jumps, the new one. */
  bpmAt(beat: number): number;
}
/** The tempo of a song. An empty list is 120 bpm. A `RangeError` for tempos that are no list of a song's. */
function tempoOf(musicalTime: Pick<MusicalTime, 'tempos'>): SongTempo;

/** A beat is a quarter note, counted from 0, in every time signature. Beats are compared in whole units of one
 *  grid, which holds the thirds, fifths, sevenths and ninths of a beat. Another place goes to the nearest unit. */
const BEAT_UNITS_PER_QUARTER: 322_560;
const BEAT_LIMIT: number; // 2 ** 32: a place in a song is less than this many quarter notes
function beatUnits(beat: number): number; // whole units; beats less than a unit apart are the same place
function beatOfUnits(units: number): number; // what an edit stores after computing in units
function tickOfBeatUnits(units: number, ppqn: number): number; // the whole tick, for an adapter that counts ticks
function beatProblem(beat: unknown): string | null; // why it is no place in a song, or null

/** The length of a note as Tone.js writes it, in quarter notes: '4n' is 1, '8n' 0.5, '8n.' 0.75, '8t' 1/3.
 *  A `RangeError` for anything else; '1n' is refused (Tone.js reads it as a bar): write 4. */
function notationToBeats(notation: string): number;
/** The beat of 'bars:quarters:sixteenths', each from 0: '2:1:0' is one quarter note into the third bar. Bars are
 *  counted through every time signature; the other two may be fractions and may run past the bar. A `RangeError`
 *  for text that is no such place. */
function positionToBeat(
  position: string,
  musicalTime: { readonly meters: readonly MeterChange[] } // arrangement.musicalTime
): number;

/** The time signatures of a list of beats, `beat` counted from 1 in each bar. `firstBeat`: where beats[0] is on the
 *  timeline, in quarter notes from 0. Always one at beat 0. */
function detectMeterChanges(
  beats: { time: number; beat: number }[],
  firstBeat: number
): MeterChange[];

/** One console warning per page and kind for a clip or an annotation that still has a time in ticks
 *  (startTick, endTick, durationTicks, offsetTicks): it is placed by its seconds. */
function warnOfOldTicks(item: object, kind: 'clip' | 'annotation'): void;

/** A time signature placed in ticks: what the ruler, grid and snap functions below take. */
interface MeterEntry {
  tick: number;
  numerator: number;
  denominator: number;
}

/** The tempos of a timeline in ticks, immutable: an edit returns a new map. What @dawcore/transport plays by. */
class TempoMap {
  constructor(ppqn?: number, bpm?: number); // defaults 960 and 120
  static fromTempos(ppqn: number, tempos: readonly TempoChange[]): TempoMap; // throws for a list that is not one
  readonly entries: readonly TempoEntry[]; // in tick order, frozen
  readonly entryCount: number;
  getTempo(atTick?: number): number;
  withTempo(bpm: number, atTick?: number, options?: SetTempoOptions): TempoMap;
  withoutTempo(atTick: number): TempoMap; // the one at tick 0 stays
  withoutTempos(): TempoMap; // only the one at tick 0
  ticksToSeconds(ticks: number): number;
  secondsToTicks(seconds: number): number; // a whole tick
  secondsToTicksExact(seconds: number): number;
  beatsToSeconds(beats: number): number;
  secondsToBeats(seconds: number): number;
}
interface TempoEntry {
  readonly tick: number;
  readonly bpm: number;
  readonly interpolation: TempoInterpolation;
  readonly secondsAtTick: number;
}
interface SetTempoOptions {
  interpolation?: TempoInterpolation;
}

/** One meter segment that reaches into a tick range, from {@link meterSegmentsInRange}. */
interface MeterSegmentInRange {
  /** The segment's entry; for an empty meter list a frozen 4/4 entry at tick 0, shared by every call. */
  meter: MeterEntry;
  /** The entry's index in the meter list. */
  index: number;
  /** The segment's first tick, the entry's `tick`. */
  start: number;
  /** Exclusive: the next entry's tick, or `Number.MAX_SAFE_INTEGER` for the last segment. */
  end: number;
  /** False for the last segment: no meter change follows it. */
  hasNext: boolean;
}

/**
 * The meter segments that reach into `[startTick, endTick)`, in order: the
 * segment of the last entry at or before `startTick` (the first entry's when
 * every entry is after it), then each entry before `endTick`. Found with a
 * binary search, then one step per segment in the range, so the work does not
 * depend on the entries before the range. Empty `meterEntries` mean 4/4 from
 * tick 0. Empty when either bound is `NaN`. The entries are sorted by `tick`,
 * as everywhere else.
 */
function meterSegmentsInRange(
  meterEntries: readonly MeterEntry[],
  startTick: number,
  endTick: number
): MeterSegmentInRange[];

// The timeline grid of both editors (<daw-editor grid>, React's <WaveformGrid />)

interface BeatStripeRangeParams {
  meterEntries: readonly MeterEntry[];
  /** The zoom; with an `axis`, the typical one. */
  ticksPerPixel: number;
  axis?: TickAxis;
  ppqn: number;
  /** First visible pixel (inclusive). */
  startPixel: number;
  /** End of the visible range (exclusive). */
  endPixel: number;
  /** The pixel a tick is drawn at. Default `(tick) => Math.round(tick / ticksPerPixel)`. */
  pixelOf?: (tick: number) => number;
}
/** A striped beat, `[start, end)` in pixels. */
interface BeatStripeRange {
  start: number;
  end: number;
}
/**
 * The grid's beat stripes in `[startPixel, endPixel)`: every other beat of each meter
 * segment, counted from the segment's first beat, sorted by start; a stripe that starts
 * before the range and reaches into it is included. Only segments whose beat is 12 px or
 * more and under 512 px and whose numerator is a whole number of 1 or more. Empty
 * `meterEntries` mean 4/4 from tick 0; empty when the zoom is not a finite number above
 * 0, `ppqn` is one `isValidPpqn` refuses, or a bound is not a finite number.
 */
function beatStripeRanges(params: BeatStripeRangeParams): BeatStripeRange[];

/** Where ticks are drawn when they are not evenly spaced. Neither ever decreases. */
interface TickAxis {
  pixelAt(tick: number): number; // not rounded
  tickAt(pixel: number): number; // not rounded
}
/** What computeMusicalTicks, beatStripeRanges and snapSample take for a song. Its ticks are
 *  units of the beat grid (BEAT_UNITS_PER_QUARTER to a quarter note). */
interface SongGrid {
  readonly meterEntries: readonly MeterEntry[];
  readonly ppqn: number;
  readonly ticksPerPixel: number; // at the typical tempo: the middle one by size, the faster of two
  readonly axis?: TickAxis; // for a song of several tempos on even time
  readonly pixelOf: (tick: number) => number; // that of a clip that starts there
  readonly tempo: SnapTempo;
}
/** The musical grid of a song on an axis made for its tempos. A RangeError for tempos
 *  that are no song's:
 *  computeMusicalTicks({ ...songGrid(musicalTime, axis), startPixel, endPixel }),
 *  snapSample(sample, snapTo, { ...songGrid(musicalTime, axis), ...timeGrid(musicalTime, axis), scaleMode }). */
function songGrid(musicalTime: MusicalTime, axis: TimelineAxis): SongGrid;
/** The grid of minutes and seconds, for computeTimeTicks and snapSample. */
interface TimeGrid {
  readonly sampleRate: number;
  readonly samplesPerPixel: number; // on even bars that at the typical tempo
  readonly secondsAxis?: SecondsAxis; // on even bars
}
function timeGrid(musicalTime: Pick<MusicalTime, 'tempos'>, axis: TimelineAxis): TimeGrid;
/** Time signatures by beat as the MeterEntry[] those functions take, in units of the beat grid. */
function meterUnits(meters: readonly MeterChange[]): readonly MeterEntry[];

// Snaps (both editors snap with these: the React editor's clip moves and trims,
// selections, seek clicks and annotation edges through useSnapFunction, every dawcore snap site through snapTickLine, snapTick and snapSample)

/**
 * The snap value of both editors: `'off'`; `'smart'`, the smallest step the
 * ruler on screen draws at the zoom; musical values (`'bar'` … `'1/64T'`), on
 * the musical grid of a tempo; time values (`'second'` … `'millisecond'`, and
 * `'sample'`, the nearest whole sample). `SNAP_TO_VALUES` lists them.
 */
type SnapTo =
  | 'off'
  | 'smart'
  | 'bar'
  | 'beat'
  | '1/2'
  | '1/4'
  | '1/8'
  | '1/16'
  | '1/32'
  | '1/64'
  | '1/128'
  | '1/2T'
  | '1/4T'
  | '1/8T'
  | '1/16T'
  | '1/32T'
  | '1/64T'
  | 'second'
  | 'decisecond'
  | 'centisecond'
  | 'millisecond'
  | 'sample';

/** Every `SnapTo` value, in the order a "Snap" menu lists them. Frozen. */
const SNAP_TO_VALUES: readonly SnapTo[]; // 'off', 'smart', 'bar', 'beat', '1/2' … '1/128', '1/2T' … '1/64T', 'second', 'decisecond', 'centisecond', 'millisecond', 'sample'

/** True when `value` is one of the `SnapTo` strings. */
function isSnapTo(value: unknown): value is SnapTo;

/** How a message names a value it refuses, in every package: a number as itself (`0`, `NaN`),
 *  a string as a string (`the string "0"`), null and undefined as themselves, an array by its
 *  first 10 parts, then `… N more` (`[4, the string "6"]`; a nested array, or one that cannot be
 *  read, by its type), anything else by its
 *  type (`a value of type object`). Never throws. */
function shownValue(value: unknown): string;

/** Whether an AudioContext has to be resumed before it sounds: it is not running and not
 *  closed. Not only `suspended`: WebKit says `interrupted`, before a click too. */
function needsResume(context: { readonly state: string }): boolean;

/** Asks the browser whether it lets this audio element play now: play() and pause() in one task,
 *  with the sound on (muted and volume 0 are put back before it returns). Rejects with the browser's
 *  NotAllowedError when it refuses (mostly no user gesture), resolves for anything else. For a start
 *  that waits for an AudioContext: without a gesture its resume() stays pending. Give it a paused
 *  element; it is paused afterwards and sends 'play' and 'pause' when it was allowed. */
function askToPlay(
  element: Pick<HTMLMediaElement, 'muted' | 'volume' | 'play' | 'pause'>
): Promise<void>;

/** Asks the browser whether this AudioContext may start now; throws an Error named
 *  NotAllowedError when it may not (mostly no user gesture), where resume() would stay pending and
 *  say nothing. Call it right before resume(), with nothing awaited before it: the `init()` of a
 *  PlayoutAdapter of your own is `askToStart(this.audioContext); await this.audioContext.resume();`.
 *  Returns for a context that runs, is closed, has run before (currentTime > 0), is offline, or (but
 *  for Firefox) is another window's, and in WebKit while the page captures the microphone. Takes the browser's own context, not a library's wrapper. */
function askToStart(context: Pick<BaseAudioContext, 'state' | 'currentTime'>): void;

/** Whether a new audio element of this page may play now, with its sound on. */
function isNewElementAllowed(page: Document): boolean;

/** True for a tempo a song can have: a number of quarter notes per minute from 1 to 1000. */
function isValidTempo(bpm: unknown): boolean;

/** Why `bpm` is not a tempo of a song (a number from 1 to 1000), or `null` when it is one. */
function tempoProblem(bpm: unknown): string | null;

/** True for a ppqn (ticks per quarter note): a whole number from 1 to 2^53 - 1.
 *  The one ppqn rule: of `@dawcore/transport`, the Tone.js adapter and the ruler, grid and snap functions. */
function isValidPpqn(ppqn: unknown): boolean;

/** Why `ppqn` is not a ppqn ("ppqn must be a whole number from 1 to 2^53 - 1, got …"),
 *  or `null` when it is one; a value that is not a number is named with its type.
 *  `meterProblem` checks it first, `meterEntriesProblem` once the list is a non-empty array. */
function ppqnProblem(ppqn: unknown): string | null;

/**
 * Why `numerator`/`denominator` is not a meter at `ppqn` ticks per quarter
 * note, or `null` when it is one: a whole numerator from 1 to 32 over a power
 * of 2 up to 32, whose beat (`ppqn * 4 / denominator`) is a whole number of
 * ticks. A `ppqn` that is not a whole number from 1 to 2^53 - 1 is a problem too.
 * The rule of both editors and of `@dawcore/transport`.
 */
function meterProblem(numerator: unknown, denominator: unknown, ppqn: number): string | null;

/**
 * Why `entries` is not a list of meter changes at `ppqn`, or `null` when it is
 * one: at least one entry, each a valid meter at a whole tick (0 to 2^53 - 1),
 * the first at tick 0, ticks strictly increasing, and each later entry on a
 * bar line of the entry before
 * it. Nothing is sorted or moved: a list that needs either is refused.
 */
function meterEntriesProblem(entries: unknown, ppqn: number): string | null;

/** True for a value of the time list: `'second'` … `'millisecond'`, `'sample'`. */
function isTimeSnap(value: SnapTo): boolean;

/** True for a musical value: `'bar'`, `'beat'` and the note values. */
function isMusicalSnap(value: SnapTo): boolean;

/**
 * True when `value` snaps on the musical grid, in ticks: a musical value in
 * either scale mode, or `'smart'` while the beats ruler is drawn.
 */
function snapsInTicks(value: SnapTo, scaleMode: 'temporal' | 'beats'): boolean;

/**
 * Returns the tick interval for the given SnapTo value.
 *
 * Straight subdivisions (1/2, 1/4, 1/8, 1/16, 1/32, 1/64, 1/128) are always expressed as
 * fractions of a quarter note (ppqn), independent of the time signature
 * denominator.  Triplet subdivisions use × 2/3 of the corresponding straight
 * value.  'bar' and 'beat' depend on the `timeSignature` argument (the
 * caller passes the meter entry active at the position).
 * A value that is not musical (`'off'`, `'smart'`, a time value) or not a
 * `SnapTo` at all returns 0, and so does a `ppqn` that `isValidPpqn` refuses.
 */
function snapToTicks(snapTo: SnapTo, timeSignature: [number, number], ppqn = 960): number;

/**
 * The sample of the ruler tick nearest to `samplePos`, for a ruler step given
 * as a reduced fraction of seconds (`timeRulerSteps(...).minorMinor`, for one).
 * Tick k is at the sample of `k * num / den` seconds, the sample a clip at
 * that time starts at and whose pixel the ruler draws the tick at (beyond the
 * clip-time range, `round(k * num * sampleRate / den)`), so a step that is not
 * a whole number of samples (1/200 s at 44100 Hz is 220.5) does not drift away
 * from the ticks as k grows.
 *
 * Returns `samplePos` unchanged when the step is under one sample (no grid to
 * snap to), or when `sampleRate`, `step.num` or `step.den` is not a finite
 * number above 0. A zero result is `+0`, never `-0`.
 */
function snapSampleToStep(samplePos: number, step: RulerStep, sampleRate: number): number;

/**
 * The sample of the grid line nearest to `samplePos`, on the musical grid of
 * `meterEntries` (the meter parameters `snapTickToGrid` takes: one entry
 * `[{ tick: 0, numerator, denominator }]` for a constant meter), at a constant
 * `bpm`: `snapSample` with `constantTempo`, rounded to a whole sample. The
 * position goes to ticks without rounding, so a position just under a
 * midpoint between two lines goes to the earlier one. `ppqn` defaults to `PPQN`
 * (192). A value that is not
 * musical returns `samplePos`, and so does a `bpm` that `isValidTempo` refuses,
 * a `sampleRate` that is not a finite number above 0, a `ppqn` that `isValidPpqn` refuses, or
 * `meterEntries` that is not an array. A zero result is `+0`, never `-0`.
 */
function snapSampleToBeats(
  samplePos: number,
  options: {
    snapTo: SnapTo;
    bpm: number;
    sampleRate: number;
    meterEntries: readonly MeterEntry[];
    ppqn?: number;
  }
): number;

/**
 * The tempo a musical snap value converts through: between seconds and ticks,
 * and the meters of the ticks. `songGrid` makes one for a song, `constantTempo`
 * one for a single bpm.
 */
interface SnapTempo {
  ppqn: number;
  meterEntries: readonly MeterEntry[];
  secondsToTicks(seconds: number): number;
  ticksToSeconds(ticks: number): number;
}

/** What `snapSample` needs to know about the view a position is in. */
interface SampleSnapGrid {
  /** The ruler drawn: decides what `'smart'` follows. */
  scaleMode: 'temporal' | 'beats';
  sampleRate: number;
  /** The time ruler's zoom, for `'smart'` in time mode. */
  samplesPerPixel: number;
  /** The beats ruler's zoom, for `'smart'` in beats mode. */
  ticksPerPixel?: number;
  /** Where the ticks are drawn when they are not evenly spaced (`songGrid`): the nearest line is the nearest there. */
  axis?: TickAxis;
  /** The same for seconds (`timeGrid`), for a time value and `'smart'` with the time ruler. */
  secondsAxis?: SecondsAxis;
  /** Present when a tempo exists; without it a musical value does not snap. */
  tempo?: SnapTempo;
}

/**
 * A constant tempo: `bpm` at `ppqn` (default `PPQN`, 192), one meter from tick
 * 0. Its conversions are not rounded.
 */
function constantTempo(
  bpm: number,
  timeSignature: [number, number],
  ppqn: number = PPQN
): SnapTempo;

/** The musical grid of a position in ticks: its meters, resolution and zoom. */
interface TickSnapGrid {
  meterEntries: readonly MeterEntry[];
  ppqn: number;
  /** The beats ruler's zoom, for `'smart'`. */
  ticksPerPixel: number;
  /** Where the ticks are drawn when they are not evenly spaced: the nearest line is the nearest there. */
  axis?: TickAxis;
}

/**
 * Snap a position in ticks: a musical value on the lines of its grid (those of
 * `snapTickToGrid`), to the nearest on `axis` when there is one, `'smart'` on the step the beats ruler draws at `grid.ticksPerPixel`. Any
 * other value (`'off'`, a time value, a value that is not a `SnapTo`), a zoom
 * at which the ruler draws no step or a tick no meter segment holds
 * (`'smart'`), a `ppqn` that `isValidPpqn` refuses, and a meter that gives no
 * grid (a denominator of 0) return `tick` unchanged, never `NaN`. The result
 * is not rounded to a whole tick; a line at zero is `+0`, and a tick left
 * unchanged comes back exactly as given.
 */
function snapTick(tick: number, snapTo: SnapTo, grid: TickSnapGrid): number;

/**
 * The line `snapTick` snaps a tick to, or `null` where there is no grid: a
 * value that does not snap in ticks (`'off'`, a time value, a value that is
 * not a `SnapTo`), a zoom at which the beats ruler draws no step or a tick no
 * meter segment holds (`'smart'`), a `ppqn` that `isValidPpqn` refuses, or a
 * meter that gives no grid (a denominator of 0). A line equal to `tick` is
 * a line, not `null`, so a caller that holds a time can keep it exactly where
 * there is no grid and still convert a line back. A line at zero is `+0`.
 */
function snapTickLine(tick: number, snapTo: SnapTo, grid: TickSnapGrid): number | null;

/**
 * Snap a position in samples with any `SnapTo` value. Time values go to their
 * step through the tick index (`snapSampleToStep`), `'sample'` to the nearest
 * whole sample, `'smart'` in time mode to the time ruler's smallest drawn step.
 * Musical values, and `'smart'` in beats mode, need `grid.tempo` (and
 * `grid.ticksPerPixel` for `'smart'`): the position goes to ticks through the
 * tempo, is snapped by `snapTick`, and comes back, none of it rounded.
 * `'off'`, a value that is not a `SnapTo`, a musical value with no tempo, a
 * tempo or meter that gives no grid (a bpm of 0, `NaN` or `Infinity`, a
 * `ppqn` that `isValidPpqn` refuses, a denominator of 0) and a zoom at which
 * the ruler draws no step return `sample` unchanged, never `NaN`. So does a
 * `sample` that is not finite.
 */
function snapSample(sample: number, snapTo: SnapTo, grid: SampleSnapGrid): number;
```

---

## Utilities

```typescript
// One fetch with a stall limit (from @waveform-playlist/core). Every fetch the library makes goes
// through it, except probeRangeSupport (a timer of its own): audio (the arrangement's
// defaultLoadSource), peaks, MIDI, SoundFonts, WAM manifests and descriptors. A WAM plugin's module
// import(), an AudioWorklet module's audioWorklet.addModule(url) (the worklets, <daw-editor>'s
// addWorkletModule) and an <audio> element's source are not fetched by the library.
const DEFAULT_STALL_TIMEOUT = 30_000;
interface FetchArrayBufferOptions {
  signal?: AbortSignal;   // aborts the fetch; rejects with its reason, as fetch() does
  stallTimeout?: number;  // ms without data (no response yet, or no new bytes). Default 30000; Infinity: no limit;
                          // not a number above 0 rejects (TypeError, RangeError for 0 or less); null takes the default
}
// Rejects with: an Error named 'TimeoutError' (`No data arrived from <url> for 30 s`); `Failed to fetch <url>: <status> <statusText>`
// (the status alone when the text is empty) for a response that is not ok; `Failed to fetch <url>` for a network failure;
// the signal's reason on an abort. A download that keeps arriving is never cut off. Messages name the URL without its
// query string, fragment, user name and password; data: and blob: URLs are not echoed.
fetchArrayBuffer(url: string, options?: FetchArrayBufferOptions): Promise<ArrayBuffer>;
type PeaksFileData = ArrayBuffer | { readonly [key: string]: unknown };
fetchPeaksFile(src: string, options?: FetchArrayBufferOptions): Promise<PeaksFileData>; // .dat bytes, or the JSON object
// At most two peaks files are fetched at once on the page (fetchPeaksFile, so loadWaveformData, <daw-audio-clip peaks-src>
// and <daw-player peaks-src> too): a call beyond that waits for one to end; its stall limit starts when its fetch does, and an abort while it waits rejects it.
// A call with no stall limit (Infinity, or more than a timer holds: about 24.8 days) does not wait and is not counted.
sourceLabel(src: string | Blob): string;                  // what a message calls a source (see above)
// A worker from the text of its script. Its blob: URL is revoked at the worker's first message, error or
// messageerror, or at terminate(); new Worker throwing (a CSP without worker-src blob:) is rethrown.
interface SourceWorker { readonly worker: Worker; terminate(): void }
startSourceWorker(source: string): SourceWorker;
workerErrorText(event: unknown): string;                  // 'worker error: <message> at <file>:<line>' for a warning; names a messageerror
// From @waveform-playlist/worklets (a dependency of @dawcore/react and @dawcore/components): the peaks
// worker both editors use, started with core's startSourceWorker. Resolves the waveform-data binary
// (WaveformData.create reads it). A refused worker rejects every request with the CSP hint; a worker that fails
// (error, or an unreadable answer: messageerror) rejects what runs and isTerminated() is true.
interface WaveformDataRequest { channels: ArrayBuffer[]; length: number; sampleRate: number; scale: number; bits: 8 | 16; splitChannels: boolean }
interface WaveformDataWorker { generate(request: WaveformDataRequest): Promise<ArrayBuffer>; isTerminated(): boolean; terminate(): void }
createWaveformDataWorker(): WaveformDataWorker;
const MAX_PEAK_GENERATION_ATTEMPTS = 3;                    // both editors stop asking for a buffer's peaks after 3 failed requests
peakGenerationFailureText(attempts: number, err: unknown): string; // the warning for one failed request ('… giving up …' at the limit)
// (back to @waveform-playlist/core)
isTimeLimit(milliseconds: number): boolean;               // false for Infinity and for more than a timer holds (2^31 - 1 ms)
assertTimeLimit(value: number, label: string): void;      // throws unless a number above 0
timeoutError(message: string): Error;                     // an Error named 'TimeoutError'
followSignal(signal: AbortSignal): { controller: AbortController; release(): void }; // a controller that follows signal
isAbortSignal(value: unknown): value is AbortSignal;     // a duck test (aborted + addEventListener): a signal of another realm too
refuseSignalAsOptions(options: unknown, entry: string, shape: string): void; // TypeError for a signal where options go
// Every call that takes { signal } in an options object (fetchArrayBuffer, fetchPeaksFile, the peaks loaders,
// parseMidiUrl, loadMidiTracks, SoundFontCache.load/fromUrl, fetchWamLibrary/Descriptor, and <daw-editor>'s
// loadMidi, loadFiles, addTrack, addClip) rejects a signal passed in the options' place: "[waveform-playlist] parseMidiUrl takes the signal in its options:
// parseMidiUrl(url, { signal }), not parseMidiUrl(url, signal)", and so on. null options are options not given.

// Whether a server answers range requests (206 → 'supported', 200 → 'unsupported', anything else 'unknown')
type RangeSupport = 'supported' | 'unsupported' | 'unknown';
interface ProbeRangeSupportOptions {
  stallTimeout?: number;  // ms to wait for the response headers (default 30000; Infinity: no limit); then 'unknown'
}
probeRangeSupport(url: string, fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>, options?: ProbeRangeSupportOptions): Promise<RangeSupport>; // fetchImpl: the global fetch by default

// Waveform data (BBC audiowaveform), fetched with core's fetchPeaksFile: a .dat path (any case;
// the query is ignored) is binary, anything else JSON, which must be an object.
// Rejects with: an Error named 'TimeoutError' after stallTimeout without data; `Failed to fetch <url>: <status>`
// for a response that is not ok; the signal's reason on an abort. The URL is named without its query or credentials.
type WaveformDataLoadOptions = FetchArrayBufferOptions; // from @waveform-playlist/core
//   signal?: AbortSignal;  aborts the fetch; rejects with its reason, as fetch() does
//   stallTimeout?: number; ms the fetch may go without receiving data (default 30000; Infinity: no limit)
loadWaveformData(src: string, options?: WaveformDataLoadOptions): Promise<WaveformData>;
waveformDataToPeaks(waveformData: WaveformData, channelIndex?: number): { data: Int8Array | Int16Array; bits: 8 | 16; length: number; sampleRate: number };
loadPeaksFromWaveformData(src: string, channelIndex?: number, options?: WaveformDataLoadOptions): Promise<{ data: Int8Array | Int16Array; bits: 8 | 16; length: number; sampleRate: number }>;
getWaveformDataMetadata(src: string, options?: WaveformDataLoadOptions): Promise<{ sampleRate: number; channels: number; duration: number; samplesPerPixel: number; length: number; bits: 8 | 16 }>;

// Where a multitrack timeline is drawn to, past what it holds (from `@waveform-playlist/core`).
// Unit-free: both arguments and the result are seconds, or pixels at the current scale.
// reach: the further of the visible right edge and the playhead; a value that is not a finite
//   number of 0 or more counts as 0. visible: the width of the view; with no width (0, or not a
//   finite number above 0) the result is the reach itself.
// Otherwise (Math.floor(reach / visible) + 2) * visible: one to two visible widths past the reach,
// in steps of one visible width. Both editors draw to max(what the timeline holds, this).
endlessTimelineEnd(reach: number, visible: number): number;

// Effects (from `@dawcore/react/tone`; built-in Tone.js effects only)
effectDefinitions: EffectDefinition[];
effectCategories: { id: EffectCategory; name: string }[];
getEffectDefinition(id: string): EffectDefinition | undefined;
getEffectsByCategory(category: EffectCategory): EffectDefinition[];
// chorus, tremolo, autoPanner and autoFilter have their LFO started for you, on a suspended live context once it runs:
// do not call start() on instance.input
createToneEffectInstance(
  definition: EffectDefinition,
  initialParams?: Record<string, number | string | boolean>
): EffectInstance;
createEffectChain(effects: EffectInstance[]): {
  input: ToneAudioNode | AudioNode;
  output: ToneAudioNode | AudioNode;
  dispose: () => void;
};
getAvailableEffects(): EffectDefinition[]; // built-ins, then (native-context mode only) the custom types the app registered; another host's `builtIn` catalogue (dawcore's native-*) is left out
// The registry functions (registerEffect, createEffectInstance, …) are from
// `@waveform-playlist/core` — see "Effect registry" above.

// Pan stage (from `@waveform-playlist/core`) — every renderer pans tracks with
// this, never a StereoPannerNode or Tone Panner: the law is the TRACK's own,
// not the layout its pre-fader effects output.
//
// A track's pan law (#684). 'mono': equal power, -3 dB per side at centre, the
// channels never mixed. 'stereo': unity at centre, panning folds one channel
// into the other. 'auto': not decided yet (the default). In an arrangement the
// law is a mixer value: the first decoded audio a track holds decides it, and
// the track's clips never change it afterwards (only setTrackPanLaw, undo, redo).
type PanLaw = 'auto' | 'mono' | 'stereo';
type DecidedPanLaw = 'mono' | 'stereo';
const DEFAULT_PAN_LAW: PanLaw; // 'auto'
isDecidedPanLaw(value: unknown): value is DecidedPanLaw;
// 'stereo' if a clip's buffer has 2+ channels, 'mono' if a clip has a buffer, else null
audioPanLaw(track: { clips: ReadonlyArray<{ audioBuffer?: { numberOfChannels: number } }> }): DecidedPanLaw | null;
// The law a renderer pans with: track.panLaw when decided, else audioPanLaw(track), else 'mono'
trackPanLaw(track: { panLaw?: PanLaw; clips: ReadonlyArray<{ audioBuffer?: { numberOfChannels: number } }> }): DecidedPanLaw;

interface PanMatrix { ll: number; lr: number; rl: number; rr: number }
type PanStageContext = Pick<
  BaseAudioContext,
  'createGain' | 'createChannelSplitter' | 'createChannelMerger' | 'currentTime'
>;
interface PanStage {
  readonly input: AudioNode;
  readonly output: AudioNode;
  setPan(pan: number): void; // -1 … 1
  setPanLaw(panLaw: DecidedPanLaw): void; // the four gains ramp over PAN_LAW_RAMP_SECONDS (0.01)
  dispose(): void;
}
const PAN_LAW_RAMP_SECONDS: number; // 0.01
// panMatrix, createPanStage and PanStage.setPanLaw throw a TypeError for a panLaw that is not 'mono' or 'stereo'
panMatrix(pan: number, panLaw: DecidedPanLaw): PanMatrix;
createPanStage(context: PanStageContext, pan: number, panLaw: DecidedPanLaw): PanStage;

// Keyboard: the `KeyboardShortcut` type and `handleKeyboardEvent` are from
// `@waveform-playlist/core` (not exported by `@dawcore/react`).
// `getShortcutLabel` is removed from both packages (#770): build a label from the
// shortcut's fields (key, metaKey, ctrlKey, altKey, shiftKey) with the app's own strings.
```
