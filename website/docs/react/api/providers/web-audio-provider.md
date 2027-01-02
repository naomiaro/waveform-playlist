---
sidebar_position: 1
description: 'WebAudioProvider API — the root React context provider for multitrack Web Audio editing'
---

# WebAudioProvider

The `WebAudioProvider` is the core component that manages all playlist state and provides context to child components. It plays through the `PlayoutAdapter` you give it as `createAdapter`: `useToneAdapter` makes the Tone.js one (multi-track playback, mixing, effects), and an adapter of your own works as well. The provider loads no engine itself.

:::caution Single Instance Per Page
Only one `WebAudioProvider` should be mounted at a time. It uses a shared Tone.js Transport singleton for scheduling — multiple instances will conflict with each other's playback, timing, and effects. For multiple independent players on the same page, use [`MediaElementProvider`](/docs/react/api/providers/media-element-provider) which creates independent `HTMLAudioElement` instances.
:::

## Import

```tsx
import { WebAudioProvider } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
```

## Basic Usage

```tsx
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function Editor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
    audioTrack({ src: '/audio/drums.mp3', name: 'Drums' }),
  ]);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      <Waveform />
    </WebAudioProvider>
  );
}
```

The options that only affect how a view draws (row height, bar style, playhead width, the filled layout) are not provider props. Set them with [`<WaveformViewOptions>`](/docs/react/api/components#waveformviewoptions), above or below the provider:

```tsx
import { WaveformViewOptions } from '@dawcore/react';
import { WebAudioProvider, Waveform } from '@dawcore/react/web-audio';

<WaveformViewOptions waveHeight={128} barWidth={2} barGap={1}>
  <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} samplesPerPixel={1024}>
    <Waveform />
  </WebAudioProvider>
</WaveformViewOptions>;
```

## Props

### Required Props

#### `arrangement`

**Type:** `Arrangement` (from `@waveform-playlist/engine`)

What the provider plays and draws. The arrangement owns the tracks and their clips, the mix (volume, mute, solo and pan by track id), the undo history and the loading of the audio the clips name. The provider derives everything it publishes from it (`useTimeline()`, `useMixer()`, `useUndoRedo()`) and never keeps a copy of its own. Make it with [`useCreateArrangement`](/docs/react/api/hooks#usecreatearrangement), declare the first tracks in its initializer, and change it through its methods: `addTrack`, `removeTrack`, `updateTrack`, `setTracks`, the mixer setters, `undo` and so on. Below the provider, `useArrangement()` returns the same object.

```tsx
const arrangement = useCreateArrangement(() => [audioTrack({ src: '/audio/track.mp3', name: 'Track' })]);

// From a handler: the provider and the engine follow. A file the user picks is their edit: one undo step
// (an add without { undoable: true } is none, so content your app loads stays through every Undo)
const addFile = (file: File) => arrangement.addTrack(audioTrack({ src: file }), { undoable: true });

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
```

The prop is required: without it (or with a value that is not an object) the provider throws an `Error` while it renders, in every build, whose message starts ``[waveform-playlist] WebAudioProvider needs an `arrangement` prop`` and links to the [upgrade guide](/docs/react/upgrading).

Keep one arrangement for the life of the playlist. A new `arrangement` object is a new playlist: everything below the provider mounts again, with a new engine. Playback stops, and the zoom, the selection, the loop, the master volume and the scroll position start from their initial values. A development build says so once with a console warning.

A track change (added, removed, replaced, all tracks set) never builds a new engine: the engine follows the arrangement. An engine is built when the provider mounts, when the `createAdapter` function changes identity (`useToneAdapter` returns a new one only when its `effects` option changes) and when `zoomLevels` changes content. A running play waits for the new engine and goes on at its position. The new engine plays every tempo and time signature of the arrangement (`arrangement.musicalTime`; `useMusicalTime(arrangement)` in a component). `sampleRate` is read when the provider mounts; a later change is not followed until a new `arrangement` object remounts it.

Audio starts loading when the provider has its first adapter: nothing is fetched before. See [Loading Audio](/docs/react/guides/loading-audio).

### Display Props

#### `samplesPerPixel`

**Type:** `number`
**Default:** `1024`

The zoom level the provider starts at. Higher values show more audio, lower values show more detail. This is the initial value: afterwards the provider owns the level, which `useEditorControls().zoomIn()` and `zoomOut()` change (through `zoomLevels`), and a later change of the prop is not followed. Text is read by HTML's float rules, as `<daw-editor samples-per-pixel>` reads it: `'512'` and `'512px'` are 512. A value that is not a number above 0 (`0`, a negative number, `NaN`, `Infinity`, text that does not start with one, such as `'abc'`) starts at the default, `1024`, with one console warning, exactly as when the prop is left out: the fallback is not fitted to `zoomLevels`, so with levels that do not include `1024` the build fails as it does for an omitted prop (`samplesPerPixel 1024 is not in zoomLevels […]`). A positive number that is not one of `zoomLevels` is drawn at, but no engine can be built for it (`onError` gets the reason and the playlist stays in its loading state). On a zoom the view keeps one point in place, as far as the scroll range allows: the time under a mouse or pen hovering over the timeline (the tracks or the ruler); without one, a selected range that is on screen and does not fill the view (its centre, or the centre of its visible part); else the cursor, when it is on screen; else the centre of the view. A click on Zoom In or Zoom Out puts the pointer on the button, so the buttons use the range, the cursor or the centre; pressed from the keyboard while the mouse rests over the timeline, they keep the time under the mouse.

| Value | Use Case         |
| ----- | ---------------- |
| 256   | Detailed editing |
| 512   | Close view       |
| 1024  | Default view     |
| 2048  | Overview         |
| 4096+ | Long files       |

#### `timelineAxis`

**Type:** `TimelineAxisKind` (from `@waveform-playlist/core`)
**Default:** `timeAxis`

What the timeline spaces evenly: time, or bars with core's `beatsAxis`. With even bars `samplesPerPixel` is the zoom at 120 bpm, and the clips of audio tracks without a `timebase` stay on their beats when the tempo changes. See [Even Time or Even Bars](/docs/react/guides/beats-and-bars#even-time-or-even-bars). A value that is neither draws even time, with a development warning. The prop is followed.

```tsx
import { beatsAxis } from '@waveform-playlist/core';

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} timelineAxis={beatsAxis}>
  <WaveformEditor />
</WebAudioProvider>;
```

`waveHeight`, `barWidth`, `barGap`, `roundedBars` and `progressBarWidth` are props of [`<WaveformViewOptions>`](/docs/react/api/components#waveformviewoptions), not of the provider. A leftover one on the provider is a compile error in TypeScript and is ignored in plain JavaScript (the defaults are drawn). See the [upgrade guide](/docs/react/upgrading#the-options-that-only-affect-how-a-view-draws-are-waveformviewoptions-they-leave-the-providers).

The time ruler and the column of track controls are not provider props. They are parts of the view: `<Waveform />` draws both (the column 200 px wide), and a composition has them when it renders `<WaveformTimescale />` and `<WaveformTrackControls width={180} />`. See [Composing the View](/docs/react/guides/composing-the-view).

### Theming

#### `theme`

**Type:** `Partial<WaveformTheme>`

Theme keys to change. The provider merges the object over `defaultTheme` (`{ ...defaultTheme, ...theme }`), so a key left out keeps its `defaultTheme` value, and a key given as `undefined` or `null` keeps its `defaultTheme` value too; without the prop the theme is `defaultTheme`. See [Theming Guide](/docs/react/guides/theming).

```tsx
<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  theme={{
    waveFillColor: '#00ff00',
    playheadColor: '#ff0000',
  }}
>
```

The theme is a provider prop and not a view option: the transport controls, the checkboxes and the annotation list are drawn outside a view and read it too.

### Annotations

#### `annotationStore`

**Type:** `AnnotationStore` (from `@waveform-playlist/core`)

The owner of the annotations. Make it with `useCreateAnnotationStore` and change the annotations with its methods, `set(list)`, `update(fn)` and `rename(from, to)`. The provider publishes what the store holds (`useAnnotations()`) and keeps no copy; the edge drag, the boundary keys and the list's text, id and action edits write to the store, and so does the provider when the tempo moves the seconds of [beat-based annotations](/docs/react/guides/annotations#beat-based-annotations-and-the-tempo). The same prop on both providers, and the same store works under either.

Without it there are no annotations: `useAnnotations().annotations` is `[]`, and the provider makes no store of its own. `usePlaybackControls().annotationStore` is this prop, or `undefined`.

```tsx
const annotationStore = useCreateAnnotationStore(() => initialAnnotations);

<WebAudioProvider
  arrangement={arrangement}
  createAdapter={createAdapter}
  annotationStore={annotationStore}
>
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

There is no `onTracksChange`: a clip move, trim or split, a reorder, an undo and a take each change the arrangement, and the arrangement is where you read the tracks (`arrangement.getTracks()`, `arrangement.subscribe()`, or `useArrangementTracks(arrangement)` in a component).

#### `onReady`

**Type:** `() => void`

Called once per mount of the provider for each arrangement it plays, when an engine is attached to it and it can play: the arrangement's first ready (`arrangement.canPlay`), when no source is still pending and no `arrangement.holdFirstReady()` hold is open. A source whose load failed counts as settled. An empty arrangement is ready as soon as its engine is attached. It is called again after a change of the `arrangement` prop to one this mount has not announced, and on a mount on an arrangement that was ready already (when that mount's engine is attached); not after a later engine build, a StrictMode remount or an `<Activity>` hide and reveal. At the same moment the provider dispatches the window event `webaudio-provider:ready` and `useTimeline().isReady` turns true (see [Loading Audio](/docs/react/guides/loading-audio#ready)).

`play()` does nothing before that moment. `play()` called from `onReady` itself works.

The function is read when it is called: a new function identity (an inline arrow) builds nothing. If the callback throws, the provider logs `[waveform-playlist] The onReady callback threw: …` as a console error and calls `onError` with the error; the playlist is ready all the same.

#### `onError`

**Type:** `(err: Error) => void`

Called when the engine or its adapter cannot be built, for example a missing optional peer, a `createAdapter` that throws, or an invalid `zoomLevels` / `samplesPerPixel`, and when `onReady` throws. It is called only for a build that is still current: not for one replaced by a newer build or a remount, nor after the provider unmounted. The provider already logs the error; use this to show it in your UI. Like `onReady`, it is read when it is called.

It is not called for audio that fails to load: that is in `useArrangementSources(arrangement)`, with its error. A track the arrangement refuses (a duplicate id, a clip of the wrong kind) throws at the call that offered it, not here: see [Where errors land](/docs/react/guides/loading-audio#where-errors-land).

#### `onPlayRefused`

**Type:** `(error: Error) => void`

Called when the engine refuses to start a play: a `play()` or a click on an annotation; a seek or a `setSelection` during playback; continuous play switched on during playback; or a play resumed on a rebuilt engine. Also a Stop, a Pause, a seek or a selection the engine throws on, playing or not, and a `play()` after a later engine could not be built. A take that runs then has ended and is saved. The error is the engine's own: the browser does not let the audio start, most often for a play without a click such as one from an effect (its `name` is `NotAllowedError`), the audio context cannot start for another reason (the engine's `init()` throws), or the adapter throws (its `play()`, `stop()`, `seek()` or `setPlayEnd()`). It is called after the provider has ended the play in its own state, so a `play()` called from the callback starts a new play; the `isPlaying` that components read turns `false` with the next render. The cursor is where the play was to start or go on; when the engine throws on a Pause, or on continuous play switched on, it is where playback was. The playlist still works, and the play can be tried again, for example after a click. `play()` itself resolves. A play that a newer request replaced is not reported. A throw from `onPlayRefused` is written to the console and goes no further. Like `onError`, it is read when it is called.

`onError` is not called for a refused play.

#### `onAdapterError`

**Type:** `(error: Error) => void`

Called when the playout adapter throws on a change of the arrangement: an edit (a track or clip added, changed, moved, trimmed, split or removed, the mix, an undo or redo, a recorded take and its mute), or audio that arrives after its clip was added. The change stands, the view shows it and the editor goes on, but the sound may be out of step with it. When it threw on a change of a track or a clip, the next change of the tracks, the tempo or the time signature sends it every track again; to start the audio over, pass a new `createAdapter` function, which builds a new engine.

It is called once for each change the adapter threw on, in order, before the call that made the change returns. The library's own drags, track controls, shortcuts and hooks (`useEditorControls()`, `useClipSplitting()`, `useIntegratedRecording()`) then return normally. An `arrangement` method your app calls itself (`arrangement.moveClip()`, `addTrack()`) also throws the error: to tell it from a refusal in your `catch`, run the call through the engine's [`callPastAdapter`](/docs/framework-agnostic/engine). A change you make from inside a listener of the arrangement reaches the adapter after its own call returned, so that call does not throw; the report comes before the outer call returns. A change the arrangement refuses (it throws and changes nothing) is not reported here.

The provider already logs the error. A throw from `onAdapterError` is written to the console and goes no further. Like `onError`, it is read when it is called. `onError` is not called for an adapter that throws on a change. `<daw-editor>` reports the same failures with `daw-error` (`operation: 'adapter'`).

### Other options

#### `mono`

**Type:** `boolean`
**Default:** `false`

Draw and analyse every track as one channel. It is a provider option and not a view option because the provider computes the peaks with it.

It changes the drawing, not the sound. Bars average the channels' lowest and highest values, while the line at 2 samples per pixel and closer is their true mix, so channels that cancel each other show bars, and a flat line there.

#### `regeneratePeaks`

**Type:** `boolean`
**Default:** `false`

Whether peaks are generated from the audio of a clip that has pre-computed ones (`waveformData`). Off, such a clip is drawn only from those, and nothing is generated: scaled to the clip when their sample rate is not the view's, and blank, with one console warning, at a zoom finer than they reach. On, a worker generates peaks from the audio once that has loaded, where they are needed: they replace peaks at another rate, and they are drawn at the zooms that peaks at the view's rate do not reach. Until they are ready, or when the clip has no audio, the pre-computed ones are drawn where they reach. Peaks to replace ones at another rate are generated only once the adapter is there, since its sample rate decides whether they are needed. It can be changed while the provider is mounted. `<daw-editor>` has the same option as `regenerate-peaks`. See [Generating Peaks Beside Pre-computed Ones](/docs/react/guides/loading-audio#generating-peaks-beside-pre-computed-ones).

#### `zoomLevels`

**Type:** `number[]`

Array of zoom levels in samples per pixel. A clip with pre-computed peaks is blank at a level finer than they reach, unless [`regeneratePeaks`](#regeneratepeaks) is on: offer levels your peaks files reach. A clip drawn from its audio is drawn at any level.

#### `automaticScroll`

**Type:** `boolean`
**Default:** `false`

Auto-scroll to keep the playhead centered during playback. This is the initial value: afterwards the provider owns the setting, which `usePlaybackControls().setAutomaticScroll()` (or the `AutomaticScrollCheckbox`) changes, and a later change of the prop is not followed. While it is on, a drag on the waveform during playback does not select a range: the press and its release seek to where the press landed. It waits while a held key moves or trims a clip: the view then follows that clip.

:::note The timeline has no end (matched with dawcore)
Playback runs until an explicit `stop()` or `pause()`: past the end of the audio, and on an empty timeline too. A play with a length, `play(start, duration)` (selection playback, a play of an annotation with continuous play off), stops at its end and returns the cursor to where that play began (for selection playback, also one resumed part-way, the selection's start). The multitrack view always fills its scroll container and is drawn one to two container widths ahead of the visible right edge and of the playhead, and automatic scroll follows the playhead on an empty timeline too. Removing the last track during playback does not stop it. `<daw-editor>` plays past the end, keeps playing when its last track is removed and draws its timeline by the same rules; it has no automatic scroll, and its `play(start, end)` returns the cursor to that play's own start (it has no selection playback that resumes part-way).
:::

#### `announcementText`

**Type:** `Partial<AnnouncementText>` (from `@waveform-playlist/core`)

The words announced to a screen reader when something happened that is not where the focus is: an edit, an undo, a pause, a stop, a finished export, a failure. A message left out is said in English, and a function that returns `''` silences its message. It is read for each message, so an object written inline costs nothing. Every message: [Screen Reader Announcements](/docs/react/guides/screen-readers).

#### `sampleRate`

**Type:** `number`

The sample rate the provider draws with until the first adapter exists; from then on it uses the rate of the adapter's `AudioContext`. Without the prop it assumes the rate of the audio its tracks hold until then (the first loaded clip with an `audioBuffer`), or 48000 when none holds any, as `<daw-editor>` does; `useAudioSettings().sampleRate` is that rate, and it can change as clips are added or removed. Pre-computed peaks (`.dat` files) are drawn from the file when their rate matches; peaks at another rate are drawn scaled to the clip (see [`regeneratePeaks`](#regeneratepeaks)). Read when the provider mounts; a later change is not followed until a new `arrangement` object remounts it. Without it, no placeholder is drawn until the first adapter exists.

Placeholders for clips that are still loading are drawn only once the provider has a rate: from mount at this prop's rate, otherwise from the first adapter on. When the first adapter's context runs at another rate, they are drawn again at that one. Without the prop, and with an adapter that can never be built, no placeholder is drawn.

This prop does not ask the `AudioContext` for a rate. To request one from the Tone.js engine, pass `sampleRate` to [`useToneAdapter`](#createadapter): playout's `configureGlobalContext` keeps the rate of a global context that already exists (one made by `getGlobalAudioContext()`, for example for a SoundFont cache), and Tone.js 15.1.22 ignores the request (with a console warning when the context runs at another rate; 15.5.x honours it).

#### `createAdapter`

**Type:** `() => PlayoutAdapter | Promise<PlayoutAdapter>`
**Required**

Makes the playout adapter of each engine. The provider loads no engine of its own, so an app needs neither `@waveform-playlist/playout` nor `tone` unless it passes the Tone.js adapter. It is called once per engine build, and the provider disposes the adapter with its engine. A new function identity builds a new engine, so the function must be stable: written at module level, or in `useCallback`.

For the Tone.js engine pass `useToneAdapter()` from `@dawcore/react/tone-adapter`. Nothing of `tone` or `playout` loads until the provider builds an engine. Its options are what the Tone.js adapter is made with:

| Option             | Type                                                      | Notes                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------ | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `effects`          | `EffectsFunction`                                         | Master effects chain from `useDynamicEffects()`. A new function returns a new `createAdapter`, so the provider builds a new engine.                                                                                                                                                                                                                                                                      |
| `trackEffects`     | `(trackId: TrackId) => TrackEffectsFunction \| undefined` | Returns the effects function of a track by id: pass `getTrackEffectsFunction` from `useTrackDynamicEffects()`. Called when a track's audio graph is built, with the function of the latest render, so an inline arrow rebuilds nothing. Another function for a track that is there applies when the track is removed and added again; `arrangement.setTracks()` does not build a track again that stays. |
| `soundFontCache`   | `SoundFontCache`                                          | Sample-based MIDI playback: MIDI clips use SoundFont samples instead of PolySynth synthesis. The adapter is made with it and told when it changes, without a rebuild. See [MIDI](/docs/react/guides/midi).                                                                                                                                                                                               |
| `sampleRate`       | `number`                                                  | The `AudioContext` rate to request, as described under [`sampleRate`](#samplerate).                                                                                                                                                                                                                                                                                                                      |
| `ppqn`             | `number`                                                  | Ticks per quarter note, 192 when not given. Also the `PPQ` of `Tone.getTransport()`, for [your own Tone.js parts](/docs/framework-agnostic/engine#your-own-tonejs-parts-beside-the-clips). Read when an adapter is made                                                                                                                                                                                  |
| `outputLatency`    | `number`                                                  | Output latency in seconds, when you know it better than the browser. The playhead waits for it, and a take skips it when `roundTripLatency` is not given. A change reaches the running engine, without a rebuild.                                                                                                                                                                                        |
| `roundTripLatency` | `number`                                                  | Round trip in seconds, output and input together, as you measured it. Takes skip it. See [Latency Compensation](/docs/react/guides/recording#latency-compensation).                                                                                                                                                                                                                                      |

```tsx
const trackFx = useTrackDynamicEffects();
const createAdapter = useToneAdapter({ trackEffects: trackFx.getTrackEffectsFunction });

<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
```

With a `createAdapter` of your own, set `outputLatency` and `roundTripLatency` on the adapter it makes (`NativePlayoutAdapter` and `createToneAdapter()` take them as options and have them as properties): keep the adapter, and set them on it when they change. The provider has no props for them.

An adapter of your own calls core's `askToStart(audioContext)` right before it resumes the context, or a play without a click waits for ever: see [When the browser refuses to start the audio](/docs/framework-agnostic/engine#when-the-browser-refuses-to-start-the-audio).

Tracks are plain data and have no `effects` field.

The provider decodes audio with the current adapter's `AudioContext`. A load in flight when an engine is rebuilt carries on with the previous adapter's context, so an adapter whose `dispose()` closes its context can make such a load fail; `arrangement.retry(src)` starts it again.

## Context Values

The provider exposes state and controls through React Context. Access them using the provided hooks.

Each hook returns one group of fields that change together, and a component re-renders only when the value of a hook it calls changes. See [hooks.md](/docs/react/api/hooks#core-context-hooks) for what triggers each one and for the full interfaces with JSDoc comments.

The hooks marked "either provider" below are the same hooks `MediaElementProvider` serves, so a component written against them works under both. The others need `WebAudioProvider` and throw when the nearest playlist provider is a `MediaElementProvider`.

### Playing (useIsPlaying)

```typescript
interface IsPlayingContextValue {
  isPlaying: boolean;
  /** A play was asked for and waits, for the audio context or a new engine. pause() and stop() cancel it. */
  isStarting: boolean;
  /** A press of Play would play: false under WebAudioProvider until the first ready (#1203); always true under MediaElementProvider. */
  canPlay: boolean;
}
```

### Playback refs (usePlaybackRefs)

Either provider. The value never changes, so calling this hook never re-renders the component.

```typescript
interface PlaybackRefsContextValue {
  /** The playback position, in seconds. Advances during playback. */
  currentTimeRef: RefObject<number>;
  /** The position to draw: the audible position (the raw time less output
   *  latency and lookahead) while playing, the raw position otherwise. */
  visualTimeRef: RefObject<number>;
  /** Register a per-frame callback driven by the single animation loop. */
  registerFrameCallback: (id: string, cb: (data: FrameData) => void) => void;
  /** Unregister a per-frame callback. */
  unregisterFrameCallback: (id: string) => void;
}
```

### Engine refs (useEngineRefs)

`WebAudioProvider` only. The value never changes.

```typescript
interface EngineRefsContextValue {
  playbackStartTimeRef: RefObject<number>;
  audioStartPositionRef: RefObject<number>;
  /** Returns current playback time from engine (auto-wraps at loop boundaries). */
  getPlaybackTime: () => number;
  /** Current time of the adapter's AudioContext, in seconds. */
  getAudioContextTime: () => number;
  /** Adapter scheduler lookahead in seconds (~0.1 s for Tone.js, 0 for native). */
  getLookAhead: () => number;
  /** Output latency in seconds: the value you gave the adapter, else the browser's. */
  getOutputLatency: () => number;
  /** The engine. `current` is null until the first build and during a rebuild. */
  playoutRef: RefObject<EditorEngine | null>;
}
```

### Selection (useSelection)

```typescript
interface SelectionContextValue {
  selectionStart: number;
  selectionEnd: number;
}
```

### Resting cursor position (useCurrentTime)

```typescript
interface CurrentTimeContextValue {
  /** Where the cursor rests, in seconds. Does not advance during playback. */
  currentTime: number;
}
```

Changes on a seek, a pause, a stop and a selection whose start moves. For a live position during playback use `usePlaybackRefs()`: `visualTimeRef` to show it, `currentTimeRef` to act on it, or a frame callback.

### Selected and playing annotation (useActiveAnnotation)

```typescript
interface ActiveAnnotationContextValue {
  /** The selection: written by the user (a click, a selection key) and by
   *  `setActiveAnnotationId`. Playback and Stop never change it. It names an
   *  annotation the store holds (`null` once that leaves the store). */
  activeAnnotationId: string | null;
  /** The annotation the playhead is in while playing, `null` in a gap.
   *  On pause the one the cursor is in, `null` once playback stops. Read-only. */
  playingAnnotationId: string | null;
}
```

Either provider. See [`useActiveAnnotation`](../hooks.md#useactiveannotation).

### Annotations (useAnnotations)

Either provider.

```typescript
interface AnnotationsContextValue {
  /** The annotation store's list: never write to it (frozen in development). */
  annotations: readonly AnnotationData[];
}
```

### Annotation options (useAnnotationOptions)

Either provider.

```typescript
interface AnnotationOptionsContextValue {
  editable: boolean;
  linkEndpoints: boolean;
  continuousPlay: boolean;
  shortcuts: AnnotationShortcutMap | null; // the annotationList.shortcuts remap; null for the defaults
}
```

### Loop (useLoop)

```typescript
interface LoopContextValue {
  isLoopEnabled: boolean;
  loopStart: number; // seconds; a tempo change moves both, to stay on their beats
  loopEnd: number;
}
```

### Selected track (useSelectedTrackId)

```typescript
interface SelectedTrackIdContextValue {
  selectedTrackId: TrackId | null;
}
```

### Selected clip (useSelectedClipId)

```typescript
interface SelectedClipIdContextValue {
  selectedClipId: ClipId | null; // a clip of the selected track
}
```

### Undo and redo (useUndoRedo)

```typescript
interface UndoRedoContextValue {
  canUndo: boolean; // whether undo() does something now: a step that brings back another tempo waits until nothing plays
  canRedo: boolean;
}
```

### Playback controls (usePlaybackControls)

Either provider. The actions both providers have, and the annotation store. The value changes only when the `annotationStore` prop does.

```typescript
interface PlaybackControlsContextValue {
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
  getScrollContainers: () => readonly HTMLElement[]; // every view's scrolling element, in registration order; stable
  registerScrollContainer: (element: HTMLElement | null) => (() => void) | undefined; // a ref callback: adds a view, returns its removal; stable
  getViewNumber: (element: HTMLElement | null) => number | undefined; // the provider's number for a registered view; stable
  setContinuousPlay: (enabled: boolean) => void;
  setAnnotationsEditable: (enabled: boolean) => void;
  setLinkEndpoints: (enabled: boolean) => void;
  annotationPreview: ValueSourceHandle<AnnotationData[] | null>; // edge drag in progress; stable
  annotationStore: AnnotationStore | undefined; // the annotationStore prop
  setActiveAnnotationId: (id: string | null) => void;
  playAnnotation: (annotation: AnnotationData) => void; // what a click on a box or a list row does
}
```

### Editor controls (useEditorControls)

`WebAudioProvider` only. The actions only the multitrack editor has. The value changes only when the values of the `zoomLevels` prop change (`zoomIn` and `zoomOut` step through them).

```typescript
interface EditorControlsContextValue {
  // Track mixer, by track id: the arrangement's mix, also while no engine is
  // attached. A first argument that is not a string, or an id no track has,
  // is ignored. Each call is an undo step; options (MixerChangeOptions from
  // @waveform-playlist/engine): { gesture } makes the calls of one drag one
  // step, { undoable: false } makes no step.
  setTrackMute: (trackId: TrackId, muted: boolean, options?: MixerChangeOptions) => void;
  setTrackSolo: (trackId: TrackId, soloed: boolean, options?: MixerChangeOptions) => void;
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setTrackVolume: (trackId: TrackId, volume: number, options?: MixerChangeOptions) => void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setTrackPan: (trackId: TrackId, pan: number, options?: MixerChangeOptions) => void;
  setTrackPanLaw: (
    trackId: TrackId,
    panLaw: 'mono' | 'stereo',
    options?: MixerChangeOptions
  ) => void;
  /** An undo step of the arrangement. `toIndex` is an integer; anything else throws a `TypeError`. */
  reorderTrack: (trackId: TrackId, toIndex: number) => void;
  /** Internal wiring of the reorder handle. */
  setTrackDragPreview: Dispatch<SetStateAction<TrackDragPreview | null>>;
  setSelectedTrackId: (trackId: TrackId | null) => void;
  setSelectedClipId: (clipId: ClipId | null) => void; // and its track; null leaves the track
  zoomIn: () => void;
  zoomOut: () => void;
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setMasterVolume: (volume: number) => void;
  setLoopEnabled: (enabled: boolean) => void;
  setLoopRegion: (start: number, end: number) => void;
  setLoopRegionFromSelection: () => void;
  clearLoopRegion: () => void;
  /** The arrangement's history, engine or not. Does nothing during a clip or track drag (#848). */
  undo: () => void;
  redo: () => void;
}
```

### Audio settings (useAudioSettings)

Either provider. What the provider was configured with that a view also reads. Changes on a prop change (and once when the real sample rate is known; until then the assumed one follows the audio in the tracks), not on a settings click.

```typescript
interface AudioSettingsContextValue {
  sampleRate: number;
  /** Whether tracks are drawn and analysed as one channel. Always false under the MediaElement provider. */
  mono: boolean;
}
```

The view options (`waveHeight`, `barWidth`, `barGap`, `roundedBars`, `progressBarWidth`) are not in this value. They are set with `<WaveformViewOptions>`; a component drawn inside a root reads the resolved values with `useWaveformViewInfo()` from `@dawcore/react/ui`.

### Display settings (useDisplaySettings)

The two settings a user toggles. Changes when the user changes either.

```typescript
interface DisplaySettingsContextValue {
  timeFormat: TimeFormat;
  isAutomaticScroll: boolean;
}
```

### Zoom (useZoom)

```typescript
interface ZoomContextValue {
  samplesPerPixel: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
}
```

### Timeline (useTimeline)

Changes on every clip operation (a trim once, on release), on a zoom (`peaksDataArray` is computed per zoom level), when audio arrives for a clip, when peaks arrive and when `isReady` changes.

```typescript
interface TimelineContextValue {
  /** The arrangement's tracks without the clips that are still loading. Never write to them. */
  tracks: readonly ClipTrack[];
  /** One row per track. A row also holds a placeholder record (isPlaceholder: true)
   *  for each clip still loading that can be drawn. */
  peaksDataArray: TrackClipPeaks[];
  /** The end, in seconds, of the loaded audio. */
  duration: number;
  /** False until an engine is attached and the first sources have settled;
   *  then false while a later engine is being built. */
  isReady: boolean;
}
```

`tracks`, `peaksDataArray` and `trackStates` (from `useMixer()`) have one entry per track of the arrangement, in its order, so `tracks[i]`, `peaksDataArray[i]` and `trackStates[i]` are the same track. Below the track, nothing pairs by position: a placeholder record in `peaksDataArray[i]` has no clip in `tracks[i].clips`, so find a clip's record by `clipId`. A track whose clips are all loaded is the arrangement's own object, frozen outside production builds; one that holds a clip still loading is a copy without that clip. Change tracks through the arrangement.

`duration` counts loaded audio only; the view is still drawn wide enough for a placeholder that ends later.

### Mixer (useMixer)

Changes on every mute, solo, volume or pan change (each step of a slider drag, and an undo or a redo that moves one), when a take starts or ends on a track, and when tracks are added, removed, renamed or reordered.

```typescript
interface MixerContextValue {
  trackStates: TrackState[];
  masterVolume: number;
}
```

`trackStates` has one entry per track, in the order of `tracks`, from the moment the track enters the arrangement (also while its audio loads). The values are the arrangement's mix (`arrangement.getMixer()`), kept by track id, so a track keeps its mute, solo, volume and pan when other tracks are removed, added or moved. A mixer change is an undo step: an undo or a redo brings back the values of the state it returns to. While a take is recorded onto a track its `muted` is true (the take's mute), while `getMixer()` holds its own mute. A track's own `volume`, `muted`, `soloed` and `pan` fields are only the values it entered with. Details: [`useMixer`](/docs/react/api/hooks#usemixer). Inside a track's control panel, [`useTrack()`](/docs/react/api/hooks#usetrack) has the state and the setters of that track.

### Track reorder preview (useTrackReorderPreview)

```typescript
interface TrackReorderPreviewContextValue {
  /** Non-null while a track-reorder drag is live; null otherwise */
  trackDragPreview: TrackDragPreview | null;
}
```

## Example: Custom Wrapper

Create a custom wrapper with your application's defaults:

```tsx
import type { ComponentProps, ReactNode } from 'react';
import { WaveformViewOptions } from '@dawcore/react';
import { WebAudioProvider } from '@dawcore/react/web-audio';
import type { Arrangement } from '@waveform-playlist/engine';

// The props type is not exported; take it from the component.
type ProviderProps = ComponentProps<typeof WebAudioProvider>;

interface MyEditorProps extends Partial<ProviderProps> {
  arrangement: Arrangement;
  children: ReactNode;
}

function MyEditorProvider({ arrangement, children, ...props }: MyEditorProps) {
  return (
    <WaveformViewOptions waveHeight={100}>
      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        samplesPerPixel={1024}
        theme={myTheme}
        {...props}
      >
        {children}
      </WebAudioProvider>
    </WaveformViewOptions>
  );
}
```

## TypeScript

Full type definition:

```typescript
interface WebAudioProviderProps {
  // Required
  /** The tracks, the mix, the undo history and the loading. A new object mounts everything below again. */
  arrangement: Arrangement;
  /** Makes the playout adapter of each engine; `useToneAdapter()` makes the Tone.js one. Keep it stable. */
  createAdapter: CreateAdapter;
  children: React.ReactNode;

  // Display
  samplesPerPixel?: number;
  /** What is spaced evenly: time (core's timeAxis, the default) or bars (beatsAxis). */
  timelineAxis?: TimelineAxisKind;
  /** Draw and analyse every track as one channel. The provider computes the peaks with it. */
  mono?: boolean;
  /** Generate peaks from the audio of clips with `waveformData` at another rate, or too coarse for the zoom. */
  regeneratePeaks?: boolean;
  zoomLevels?: number[];
  automaticScroll?: boolean;

  // Theming
  theme?: Partial<WaveformTheme>;

  // Annotations
  annotationStore?: AnnotationStore;
  annotationList?: AnnotationListProp; // { editable?, linkEndpoints?, isContinuousPlay?, shortcuts? }

  // Callbacks (read when called: a new identity builds nothing)
  /** Once per mount for each arrangement played: an engine attached to it, and it can play. */
  onReady?: () => void;
  /** The engine or its adapter could not be built, or onReady threw. Not for a source that
   *  fails to load (see useArrangementSources). The provider already logs the error. */
  onError?: (err: Error) => void;
  /** A play was refused or the engine threw; playback has ended. play() resolves. */
  onPlayRefused?: (error: Error) => void;
  /** The playout adapter threw on a change of the arrangement, or on audio that arrived later.
   *  The change stands; the sound may be out of step. The provider already logs the error. */
  onAdapterError?: (error: Error) => void;

  // Screen readers
  /** The words announced to a screen reader; a message left out is said in English. */
  announcementText?: Partial<AnnouncementText>;

  // Advanced
  /** The sample rate to draw with until the first adapter exists; without it, that of the audio
   *  the tracks hold, else 48000. Pre-computed peaks (.dat) render
   *  instantly when they match; peaks at another rate are drawn scaled to the clip. Read on mount (a new `arrangement` object remounts the provider). */
  sampleRate?: number;
}

type CreateAdapter = () => PlayoutAdapter | Promise<PlayoutAdapter>;
```

## See Also

- [Waveform Component](/docs/react/api/components#waveform)
- [WaveformViewOptions](/docs/react/api/components#waveformviewoptions)
- [Core Context Hooks](/docs/react/api/hooks#core-context-hooks)
- [Arrangement Hooks](/docs/react/api/hooks#arrangement-hooks)
- [Loading Audio](/docs/react/guides/loading-audio)
- [usePlaybackControls Hook](/docs/react/api/hooks#useplaybackcontrols)
- [useEditorControls Hook](/docs/react/api/hooks#useeditorcontrols)
