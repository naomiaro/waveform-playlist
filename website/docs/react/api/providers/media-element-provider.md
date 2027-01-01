---
sidebar_position: 2
description: 'MediaElementProvider API — single-track HTMLAudioElement provider with pitch-preserving playback rate'
---

# MediaElementProvider

A simplified playlist provider for single-track playback using `HTMLAudioElement`. Ideal for language learning apps, podcast players, and single-track audio viewers.

## Key Differences from WebAudioProvider

| Feature       | MediaElementProvider                                                                      | WebAudioProvider                                           |
| ------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Instances     | Multiple per page                                                                         | **Single instance only** (shared Tone.js Transport)        |
| Tracks        | Single track (`track` prop)                                                               | Multiple tracks (an `arrangement`, the `arrangement` prop) |
| Audio engine  | HTMLAudioElement                                                                          | Tone.js / Web Audio API                                    |
| Waveform data | Pre-computed (`WaveformDataObject`)                                                       | Decoded from AudioBuffer                                   |
| Playback rate | Pitch-preserving, any rate the audio element plays                                        | Not built-in                                               |
| Editing       | View only                                                                                 | Drag, trim, split                                          |
| Effects       | Via Tone.js bridge (see [guide](/docs/react/guides/media-element-playout#tonejs-effects)) | 20 built-in Tone.js effects                                |

## Import

```tsx
import { MediaElementProvider } from '@dawcore/react/media-element';
```

## Basic Usage

```tsx
import { MediaElementProvider, MediaElementWaveform } from '@dawcore/react/media-element';

<MediaElementProvider
  track={{
    source: '/audio/episode.mp3',
    waveformData: waveformDataJson,
    name: 'Episode 1',
  }}
  samplesPerPixel={1024}
>
  <MediaElementWaveform />
</MediaElementProvider>;
```

The options that only affect how the view draws (row height, bar style, playhead width) are not provider props. Set them with [`<WaveformViewOptions>`](/docs/react/api/components#waveformviewoptions), which may sit above several providers:

```tsx
import { WaveformViewOptions } from '@dawcore/react';
import { MediaElementProvider, MediaElementWaveform } from '@dawcore/react/media-element';

<WaveformViewOptions waveHeight={100} barWidth={2} barGap={1}>
  <MediaElementProvider track={episodeOne}>
    <MediaElementWaveform />
  </MediaElementProvider>
  <MediaElementProvider track={episodeTwo}>
    <MediaElementWaveform />
  </MediaElementProvider>
</WaveformViewOptions>;
```

## Props

### Required Props

#### `track`

**Type:** `MediaElementTrackConfig`

Single track configuration object.

```typescript
interface MediaElementTrackConfig {
  /** Audio source URL or Blob URL */
  source: string;
  /** Pre-computed waveform data (required for visualization) */
  waveformData: WaveformDataObject;
  /** Track name for display */
  name?: string;
  /** Fade in configuration (requires audioContext on provider); its duration is seconds of the media, at any playback rate */
  fadeIn?: FadeConfig;
  /** Fade out configuration (requires audioContext on provider); its duration is seconds of the media, at any playback rate */
  fadeOut?: FadeConfig;
}

// FadeConfig is from @waveform-playlist/core
interface FadeConfig {
  /** Duration of the fade in seconds */
  duration: number;
  /** Type of fade curve (default: core's `DEFAULT_FADE_TYPE`, 'logarithmic') */
  type?: 'linear' | 'logarithmic' | 'exponential' | 'sCurve';
}
```

### Display Props

#### `samplesPerPixel`

**Type:** `number`
**Default:** `1024`

Zoom level for waveform rendering. The provider follows it: a new value redraws the waveform at it, and the player is not rebuilt. There is no zoom control under this provider (`canZoomIn` and `canZoomOut` are always `false`), so this prop is the only place the level is set. Text is read by HTML's float rules, as `<daw-editor samples-per-pixel>` reads it: `'512'` and `'512px'` are 512. A value that is not a number above 0 (`0`, a negative number, `NaN`, `Infinity`, text that does not start with one, such as `'abc'`) is drawn as `1024`, with one console warning.

On a change the view keeps one point in place, as far as the scroll range allows: the time under a mouse or pen hovering over the timeline (the tracks or the ruler); without one, a selected range that is on screen and does not fill the view (its centre, or the centre of its visible part); else the cursor, when it is on screen; else the centre of the view. A value finer than the waveform data (below its `scale`, the samples per pixel the `.dat` file was made at) is drawn at the data's own resolution, and `useZoom().samplesPerPixel` reports that value.

`waveHeight`, `barWidth`, `barGap`, `roundedBars` and `progressBarWidth` are props of [`<WaveformViewOptions>`](/docs/react/api/components#waveformviewoptions), not of the provider. `waveHeight` is the height of one channel and is 100 px by default; the row is that times the number of channels, plus the clip header when the view has one. A leftover one on the provider is a compile error in TypeScript and is ignored in plain JavaScript (the defaults are drawn). See the [upgrade guide](/docs/react/upgrading#the-options-that-only-affect-how-a-view-draws-are-waveformviewoptions-they-leave-the-providers).

The time ruler is not a provider prop. It is a part of the view: `<MediaElementWaveform />` draws it, and a composition has it when it renders `<WaveformTimescale />` inside `<MediaElementWaveformRoot>`. There is no controls column for this player. See [Composing the View](/docs/react/guides/composing-the-view).

#### `timelineAxis`

**Type:** `TimelineAxisKind` (from `@waveform-playlist/core`)
**Default:** `timeAxis`

What the timeline spaces evenly: time, or bars with core's `beatsAxis`. The bars are those of `musicalTime`, and `samplesPerPixel` is then the zoom at 120 bpm. See [Even Time or Even Bars](/docs/react/guides/beats-and-bars#even-time-or-even-bars). A value that is neither draws even time, with a development warning. The prop is followed.

```tsx
import { beatsAxis } from '@waveform-playlist/core';

<MediaElementProvider track={track} musicalTime={musicalTime} timelineAxis={beatsAxis}>
  <MediaElementWaveform />
</MediaElementProvider>;
```

#### `musicalTime`

**Type:** `MusicalTime` (from `@waveform-playlist/core`)
**Default:** 120 bpm in 4/4

The tempos and time signatures of the audio, by beat (a quarter note from 0): where the beats ruler ([`BeatsAndBarsProvider`](/docs/react/guides/beats-and-bars)) has its bars, and what a musical `snap` value of `ClipInteractionOptions` snaps to. It changes nothing about how the audio plays.

It is also the tempo of the annotations placed by beats: with it they can be [edited](/docs/react/guides/annotations#editing-a-beat-based-list), and their `start` and `end` follow their beats. Without it they are left as they are, and an edit of their times is refused.

```tsx
<MediaElementProvider
  track={track}
  musicalTime={{
    tempos: [{ beat: 0, bpm: 98 }],
    meters: [{ beat: 0, numerator: 3, denominator: 4 }],
  }}
>
```

An empty list is 120 bpm or 4/4. The provider follows the prop and compares it by content, so an object written in the JSX is fine. A value that cannot be a song's (a `bpm` of 0, a time signature of 4/6) draws the default, with a development warning that says what is wrong, and counts as no tempo for the annotations.

### Web Audio

#### `audioContext`

**Type:** `AudioContext`

When provided, audio routes through a Web Audio graph enabling fades and effects. Required for `fadeIn`/`fadeOut` on the track config and for bridging into Tone.js effects. Each provider instance should use its own `AudioContext` — `createMediaElementSource()` is called once per audio element.

A play while the context is suspended first asks the browser whether it may, with a `play()` and a `pause()` on a new, empty audio element in one task. Where that may not play, the player's own element is asked, and `onPlayRefused` is called when that may not either. Listeners you add to the player's audio element (`getTrack(id).element` of the player, or an element of your own in a player from `createPlayout`) then get two `volumechange` events when it is muted, two when it is at volume 0 and four when it is both: its sound is on for the question, which nothing is heard of, and is put back at once. In WebKit an element that a click has played before may play without another click; it sends a `play` and a `pause`, often with a `playing` or `waiting` between them, before the real `play`. The library's own state and the player's `on('play')` and `on('pause')` leave those out.

### Playback

#### `playbackRate`

**Type:** `number`
**Default:** `1`

The playback rate. Any finite number is handed to the audio element, which decides which rates it plays (`HTMLMediaElement.playbackRate`; in our runs Chromium took 0 and 0.0625 to 16, Firefox 0 and every number above 0, WebKit negative rates too): a rate it refuses keeps the rate that plays, with a console warning, and `usePlaybackRate()` returns the rate that plays. The provider clamps nothing, the prop or `setPlaybackRate`. Text is read by HTML's float rules, as `<daw-player playback-rate>` reads it (`'1.5'` is 1.5). A value that is not a finite number plays at 1, with one console warning; `undefined` and `null` are 1 without a warning. The user can change the speed with `setPlaybackRate` from `usePlaybackRate()` (the `PlaybackRateSelect` control); a later change of this prop replaces their choice, for the audio and for the value `usePlaybackRate()` returns, until they choose again. A player that replaces another plays at the current speed, with two exceptions: a child that sets a speed in a `useLayoutEffect` in the same commit as a change of this prop (the new player gets the prop's speed; use `useEffect`), and a `setPlaybackRate` call made while the provider is inside a hidden `<Activity>` after this prop changed while hidden (on reveal the player gets the prop's speed). A player from a custom `createPlayout` is not created with the speed: the provider calls its `setPlaybackRate` with the current speed when it arrives. Changing the prop recreates the player. The track's fades follow the speed: a fade's `duration` is seconds of the media, so it covers the part of the waveform `<WaveformFades />` draws at any rate, and at a rate of 0 or below the fade's gain holds where the media stands.

#### `preservesPitch`

**Type:** `boolean`
**Default:** `true`

Whether to preserve pitch when changing playback rate. When `true`, the browser's built-in time-stretching keeps pitch constant while speed changes. Set to `false` when using an external pitch processor (e.g., SoundTouch AudioWorklet) that handles pitch compensation itself.

#### `automaticScroll`

**Type:** `boolean`
**Default:** `false`

Auto-scroll to keep the playhead centered during playback. This is the initial value: afterwards the provider owns the setting, which `usePlaybackControls().setAutomaticScroll()` (or the `AutomaticScrollCheckbox`) changes, and a later change of the prop is not followed. While it is on, a drag on the waveform during playback does not select a range: the press and its release seek to where the press landed.

### Theming

#### `theme`

**Type:** `Partial<WaveformTheme>`

Theme keys to change. The provider merges the object over `defaultTheme` (`{ ...defaultTheme, ...theme }`), so a key left out keeps its `defaultTheme` value, and a key given as `undefined` or `null` keeps its `defaultTheme` value too; without the prop the theme is `defaultTheme`. It is a provider prop and not a view option: the transport controls, the checkboxes and the annotation list are drawn outside a view and read it too. See [Theming Guide](/docs/react/guides/theming).

### Screen Readers

#### `announcementText`

**Type:** `Partial<AnnouncementText>` (from `@waveform-playlist/core`)

The words announced to a screen reader when something happened that is not where the focus is: a pause, a stop, the end of the audio, audio that loaded or could not be loaded. A message left out is said in English, and a function that returns `''` silences its message. It is read for each message, so an object written inline costs nothing. Every message: [Screen Reader Announcements](/docs/react/guides/screen-readers).

### Annotations

#### `annotationStore`

**Type:** `AnnotationStore` (from `@waveform-playlist/core`)

The owner of the annotations. Make it with `useCreateAnnotationStore` and change the annotations with its methods, `set(list)`, `update(fn)` and `rename(from, to)`. The provider publishes what the store holds (`useAnnotations()`) and keeps no copy; the edge drag, the boundary keys and the list's text, id and action edits write to the store, and so does the provider, with a [`musicalTime`](#musicaltime), when the seconds of [beat-based annotations](/docs/react/guides/annotations#beat-based-annotations-and-the-tempo) do not match their beats. The same prop on both providers, and the same store works under either.

Without it there are no annotations: `useAnnotations().annotations` is `[]`, and the provider makes no store of its own. `usePlaybackControls().annotationStore` is this prop, or `undefined`.

```tsx
const annotationStore = useCreateAnnotationStore(() => initialAnnotations);

<MediaElementProvider track={track} annotationStore={annotationStore}>
```

To save the annotations, subscribe to the store (`annotationStore.subscribe(…)`) or read it with `useStoredAnnotations(annotationStore)`. See [The Annotation Store](/docs/react/guides/annotations#the-annotation-store) for `beforeChange` and what the store refuses.

#### `annotationList`

**Type:** `AnnotationListProp`: `{ editable?: boolean; linkEndpoints?: boolean; isContinuousPlay?: boolean; shortcuts?: AnnotationShortcutMap | null }`

The starting values of the three annotation options, and the keys of the annotation actions. The same prop on both providers. The annotations are not here: they are `annotationStore`'s.

- `editable`: annotations can be edited (text, ids, edges). Default `false`.
- `linkEndpoints`: a dragged edge takes the edge it touches along. Default `false`.
- `isContinuousPlay`: a play of an annotation (a click on its box or row, `playAnnotation`) runs on past the annotation's end. Default `false`. A play started any other way is never cut at an annotation's end.
- `shortcuts`: another key for an annotation action of `<WaveformAnnotationBoxes />` and `<AnnotationList />`, one binding per action (`{ moveStartEarlier: { key: ',' } }`, core's `AnnotationShortcutMap`). A remapped action has that binding in place of its default keys; the others keep theirs. Not an option with a setter: it is read from the prop on every render, compared by its content, and published as `useAnnotationOptions().shortcuts`. See [Keyboard](/docs/react/guides/annotations#keyboard).

The three options are provider state that follows the prop: each starts from its field, and when the value of a field changes, the option takes the new value. A field left out is `false`. Between two changes of the prop, a setter of `usePlaybackControls()` (`setAnnotationsEditable`, `setLinkEndpoints`, `setContinuousPlay`) or one of the checkboxes changes the option; the prop is not told. Read the options with `useAnnotationOptions()`.

The action buttons of the annotation list are not set here: pass them to `<AnnotationList actions>`.

### Callbacks

#### `onReady`

**Type:** `() => void`

Called when the media element has loaded its metadata: it knows its length and can be played and seeked. Called each time a player's media has loaded: once per player (the player is created again when the track or one of the player options changes), and again if your code calls `playoutRef.current.setSource()`. Not called for a source that cannot be loaded; see `onError`. Some browsers load metadata only when playback is asked for, so do not make Play wait for it. Pass a stable function: a new identity creates the player again.

#### `onError`

**Type:** `(error: Error) => void`

Called when the player could not be created (a missing optional peer, a throwing `createPlayout`, an error from the engine's `addTrack`) and when the media element reports an error (a source that cannot be loaded or decoded, or a network failure during playback, which also ends playback), and when `onReady` throws. The provider does not put the source URL in the message. The provider also logs each of them: a warning, or a console error for a throwing `onReady` (the player is ready all the same). Pass a stable function.

#### `onPlayRefused`

**Type:** `(error: Error) => void`

Called when the browser refuses to start a play, most often a play without a user gesture (a play from a mount effect, or one queued until the player arrived). Also a Stop, a Pause, a seek or a selection the player throws on, playing or not, and a `play()` after the player could not be built. The error is the browser's or the player's own. It is called after the provider has ended the play in its own state, so a `play()` called from the callback starts a new play; the `isPlaying` that components read turns `false` with the next render. The cursor is where the play was to start, or where the seek or selection was to go; after a Stop it is where the play began, and after a Pause where playback was. The play can be tried again, for example after a click. A refusal the browser reports while nothing plays is not passed on. A throw from `onPlayRefused` is written to the console and goes no further. It is read when it is called: unlike `onReady` and `onError`, a new function identity does not recreate the player.

`onError` is not called for a refused play.

## Context Hooks

`MediaElementProvider` publishes what it shares with `WebAudioProvider` through the same hooks, so a component written against them works under either provider. The interfaces are in the [hooks reference](/docs/react/api/hooks#core-context-hooks).

| Hook                     | Returns under this provider                                                                                                                                                                                                                                                                                       |
| ------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useIsPlaying()`         | `isPlaying`, `isStarting` (a play waits for the player), `canPlay` (always `true` here)                                                                                                                                                                                                                           |
| `useCurrentTime()`       | `currentTime`: where the cursor rests. It does not advance during playback                                                                                                                                                                                                                                        |
| `useSelection()`         | `selectionStart`, `selectionEnd`. New audio (another `source` or `waveformData`) sets both to 0                                                                                                                                                                                                                   |
| `useActiveAnnotation()`  | `activeAnnotationId` (the selection; playback and Stop do not change it), `playingAnnotationId` (the annotation the playhead is in while playing, or the cursor while paused; read-only). New audio sets both to `null`; the selection is also `null` once its annotation leaves the store                        |
| `useAnnotations()`       | `annotations`                                                                                                                                                                                                                                                                                                     |
| `useAnnotationOptions()` | `editable`, `linkEndpoints`, `continuousPlay`, `shortcuts`                                                                                                                                                                                                                                                        |
| `usePlaybackControls()`  | `play`, `pause`, `stop`, `seekTo`, `setSelection`, `setTimeFormat`, `setAutomaticScroll`, `getScrollContainers`, `registerScrollContainer`, `getViewNumber`, `setContinuousPlay`, `setAnnotationsEditable`, `setLinkEndpoints`, `annotationPreview`, `annotationStore`, `setActiveAnnotationId`, `playAnnotation` |
| `usePlaybackRefs()`      | `currentTimeRef`, `visualTimeRef` (the same ref as `currentTimeRef` here: a media element reports the audible position), `registerFrameCallback`, `unregisterFrameCallback`                                                                                                                                       |
| `useAudioSettings()`     | `sampleRate`; `mono` is always `false`. The view options are not here: inside a root, `useWaveformViewInfo()` from `@dawcore/react/ui` has the resolved `waveHeight`, `barWidth`, `barGap`, `roundedBars` and `progressBarWidth`                                                                                  |
| `useDisplaySettings()`   | `timeFormat` (default `'hh:mm:ss.uuu'`), `isAutomaticScroll`                                                                                                                                                                                                                                                      |
| `useZoom()`              | `samplesPerPixel`; `canZoomIn` and `canZoomOut` are always `false`                                                                                                                                                                                                                                                |
| `useTimelineAxis()`      | where times and beats are drawn: `pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat`, `beatAtPixel`                                                                                                                                                                                                                 |
| `useAnnounce()`          | a function that says a message to a screen reader                                                                                                                                                                                                                                                                 |

Two hooks exist under this provider only:

### usePlaybackRate

The playback speed and its setter.

```typescript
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

### useMediaElementTrack

The one track of the player.

```typescript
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

### Hooks that throw under this provider

`useEditorControls()`, `useEngineRefs()`, `useTimeline()`, `useMixer()`, `useTrackReorderPreview()`, `useLoop()`, `useSelectedTrackId()`, `useSelectedClipId()` and `useUndoRedo()` need `WebAudioProvider`. Under this provider they throw, also when it is nested inside a `WebAudioProvider`: every hook reads the nearest playlist provider. The message reads, for example, "useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it".

### Controls

The library's `PlayPauseButton`, `StopButton`, `RewindButton`, `FastForwardButton`, `SkipBackwardButton`, `SkipForwardButton`, `ClearAllButton`, `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs`, `AutomaticScrollCheckbox`, `AnnotationList` (which draws nothing without `<AnnotationProvider>`) and `KeyboardShortcuts` work under this provider, and so do `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` and `DownloadAnnotationsButton` of `@dawcore/react/annotations`. `PlaybackRateSelect` works under this provider only. `<KeyboardShortcuts playback />` gives Space, Escape and 0 here, and its `additionalShortcuts` work; its `clipSplitting` and `undo` do nothing, as there are no clips to split and no edit history (`usePlaybackShortcuts()` works here too). The annotation keys belong to `<WaveformAnnotationBoxes />` and `<AnnotationList />` and act while one of them has focus, as under `WebAudioProvider`. The loop and zoom buttons, `MasterVolumeControl` and `ExportWavButton` do not work here: there is no loop and no zoom. See [Components](/docs/react/api/components#which-provider-each-control-needs).

`playoutRef.current.outputNode` returns the native `GainNode` output — use it to bridge into Tone.js effect chains (see [guide](/docs/react/guides/media-element-playout#tonejs-effects)).

## TypeScript

Full type definition:

```typescript
interface MediaElementProviderProps {
  // Required
  track: MediaElementTrackConfig;
  children: React.ReactNode;

  // Display
  samplesPerPixel?: number;
  timelineAxis?: TimelineAxisKind; // what is spaced evenly: core's timeAxis (the default) or beatsAxis
  musicalTime?: MusicalTime; // { tempos, meters }, for the beats ruler, a musical snap and beat-based annotations

  // Web Audio
  audioContext?: AudioContext;

  // Playback
  playbackRate?: number;
  preservesPitch?: boolean;
  automaticScroll?: boolean;

  // Theming
  theme?: Partial<WaveformTheme>;

  // Annotations
  annotationStore?: AnnotationStore;
  annotationList?: AnnotationListProp; // { editable?, linkEndpoints?, isContinuousPlay?, shortcuts? }

  // Callbacks
  onReady?: () => void;
  onError?: (error: Error) => void;
  onPlayRefused?: (error: Error) => void; // a play was refused, or the player threw; playback has ended; read when called

  // Custom engine
  /** Supply a custom MediaElementPlayout — skips dynamic import of @waveform-playlist/media-element-playout.
   *  It must implement on() and emit 'loadedmetadata'; isPlaying is read at its 'play' and 'pause'. */
  createPlayout?: () => MediaElementPlayout;
}
```

## See Also

- [WebAudioProvider](/docs/react/api/providers/web-audio-provider) - Multi-track provider with full editing support
