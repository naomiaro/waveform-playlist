---
sidebar_position: 3
description: 'React hooks API reference for playback, state, controls, effects, recording, and export'
---

# Hooks

React hooks for accessing playlist state and controls.

## Import

```tsx
// Under either provider
import {
  useIsPlaying,
  useCurrentTime,
  useSelection,
  useActiveAnnotation,
  useAnnotations,
  useAnnotationOptions,
  usePlaybackControls,
  usePlaybackRefs,
  useAudioSettings,
  useDisplaySettings,
  useZoom,
  // Annotation store hooks
  useCreateAnnotationStore,
  useStoredAnnotations,
  // Specialized hooks
  useTimeFormat,
  // Drag & drop
  useDragSensors,
  useSnapFunction,
  // Keyboard shortcuts
  useKeyboardShortcuts,
  usePlaybackShortcuts,
} from '@dawcore/react';

// WebAudioProvider only
import {
  useArrangement,
  useEditorControls,
  useEngineRefs,
  useTimeline,
  useMixer,
  useTrackReorderPreview,
  useLoop,
  useSelectedTrackId,
  useSelectedClipId,
  useUndoRedo,
  useTrack, // inside <WaveformTrackControls> only
  useTrackReorderHandle, // inside <WaveformTrackControls> only
  // Arrangement hooks
  useCreateArrangement,
  useArrangementTracks,
  useArrangementSources,
  useMusicalTime,
  // Drag & drop
  useClipDragHandlers,
  // Clip editing
  useClipSplitting,
} from '@dawcore/react/web-audio';

// MediaElementProvider only
import { usePlaybackRate, useMediaElementTrack } from '@dawcore/react/media-element';

// The createAdapter of WebAudioProvider for the Tone.js engine
import { useToneAdapter } from '@dawcore/react/tone-adapter';

// Tone.js batteries-included hooks (import from /tone to keep core bundle engine-free)
import {
  useDynamicEffects,
  useTrackDynamicEffects,
  useExportWav,
  useOutputMeter,
} from '@dawcore/react/tone';

// Recording primitives (lower-level hooks)
import {
  useMicrophoneAccess,
  useRecording,
  useMicrophoneLevel,
  useRecordingProgress,
} from '@dawcore/react/recording';

// Throttled React state from a meter or any other value source
import { useMeterLevels, useThrottledValue } from '@dawcore/react/ui';
```

---

## Core Context Hooks

These hooks read the nearest playlist provider. Each one returns a group of fields that change together, and a component re-renders only when the value of a hook it calls changes. Call the hook that has the field you need, in the smallest component that needs it.

`WebAudioProvider` and `MediaElementProvider` publish what they share through the same hooks, so a component written against the first group below works under either.

**Under either provider:**

| Hook                                              | Returns                                                                                                                     | The component re-renders on                                                                                                                                                             |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`useIsPlaying()`](#useisplaying)                 | `isPlaying`, `isStarting`, `canPlay`                                                                                        | play, a play that starts to wait, pause, stop, the first ready                                                                                                                          |
| [`useCurrentTime()`](#usecurrenttime)             | `currentTime`                                                                                                               | a play, a seek, a pause, a stop, a selection whose start moves                                                                                                                          |
| [`useSelection()`](#useselection)                 | `selectionStart`, `selectionEnd`                                                                                            | every pointer move of a selection drag                                                                                                                                                  |
| [`useActiveAnnotation()`](#useactiveannotation)   | `activeAnnotationId`, `playingAnnotationId`                                                                                 | every annotation boundary during playback; a change of the selected annotation                                                                                                          |
| [`useAnnotations()`](#useannotations)             | `annotations`                                                                                                               | an annotation edit                                                                                                                                                                      |
| [`useAnnotationOptions()`](#useannotationoptions) | `editable`, `linkEndpoints`, `continuousPlay`, `shortcuts`                                                                  | one of the three options changing value (a toggle, or a field of the `annotationList` prop taking a value the option does not have), or `annotationList.shortcuts` changing its content |
| [`usePlaybackControls()`](#useplaybackcontrols)   | `play`, `pause`, `stop`, `seekTo`, `setSelection`, the annotation store, and the annotation, scroll and time-format setters | a new `annotationStore` prop                                                                                                                                                            |
| [`usePlaybackRefs()`](#useplaybackrefs)           | `currentTimeRef`, `visualTimeRef`, `registerFrameCallback`, `unregisterFrameCallback`                                       | never                                                                                                                                                                                   |
| [`useAudioSettings()`](#useaudiosettings)         | `sampleRate`, `mono`                                                                                                        | a provider prop change; before the first adapter also the audio in the tracks, and then the adapter's own rate                                                                          |
| [`useDisplaySettings()`](#usedisplaysettings)     | `timeFormat`, `isAutomaticScroll`                                                                                           | the user changing either setting                                                                                                                                                        |
| [`useZoom()`](#usezoom)                           | `samplesPerPixel`, `canZoomIn`, `canZoomOut`                                                                                | a zoom                                                                                                                                                                                  |
| [`useTimelineAxis()`](#usetimelineaxis)           | `pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat`, `beatAtPixel`                                                            | a zoom; a tempo change; a new `sampleRate` in `useAudioSettings()`                                                                                                                      |
| [`useAnnounce()`](#useannounce)                   | a function that says a message to a screen reader                                                                           | never                                                                                                                                                                                   |

**`WebAudioProvider` only:**

| Hook                                                  | Returns                                                                                                   | The component re-renders on                                                                                                                           |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`useArrangement()`](#usearrangement)                 | the provider's `Arrangement`                                                                              | never                                                                                                                                                 |
| [`useEditorControls()`](#useeditorcontrols)           | track mixer and order, zoom, loop, undo, recording                                                        | a change of the values of the `zoomLevels` prop                                                                                                       |
| [`useEngineRefs()`](#useenginerefs)                   | `playoutRef`, the engine's clock refs and functions                                                       | never                                                                                                                                                 |
| [`useTimeline()`](#usetimeline)                       | `tracks`, `peaksDataArray`, `duration`, `isReady`                                                         | every clip operation (a trim once, on release), a zoom, audio or peaks arriving, `isReady` changing                                                   |
| [`useMixer()`](#usemixer)                             | `trackStates`, `masterVolume`                                                                             | every mute, solo, volume or pan change (also by an undo or a redo); a take starting or ending on a track; tracks added, removed, renamed or reordered |
| [`useTrack()`](#usetrack)                             | one track's id, name, mixer state and bound actions. Only among the children of `<WaveformTrackControls>` | a change of that track's state, position or selection                                                                                                 |
| [`useTrackReorderPreview()`](#usetrackreorderpreview) | `trackDragPreview`                                                                                        | each new drop place of a track reorder                                                                                                                |
| [`useLoop()`](#useloop)                               | `isLoopEnabled`, `loopStart`, `loopEnd`                                                                   | a loop change                                                                                                                                         |
| [`useSelectedTrackId()`](#useselectedtrackid)         | `selectedTrackId`                                                                                         | another track being selected                                                                                                                          |
| [`useSelectedClipId()`](#useselectedclipid)           | `selectedClipId`                                                                                          | another clip being selected                                                                                                                           |
| [`useUndoRedo()`](#useundoredo)                       | `canUndo`, `canRedo`                                                                                      | after an edit, and when playback or a take begins or ends while the next step brings back another tempo                                               |

**`MediaElementProvider` only:**

| Hook                                              | Returns                                               | The component re-renders on                                     |
| ------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| [`usePlaybackRate()`](#useplaybackrate)           | `playbackRate`, `setPlaybackRate`                     | the speed changing                                              |
| [`useMediaElementTrack()`](#usemediaelementtrack) | `duration`, `isReady`, `peaksDataArray`, `playoutRef` | the track or the zoom level changing, the player becoming ready |

A hook of the first group throws outside both providers: `useIsPlaying must be used within WebAudioProvider or MediaElementProvider`. A hook of the other two groups throws outside its provider, and also when the nearest playlist provider is of the other kind, even if a provider of the right kind is further out: `useLoop needs WebAudioProvider, and the nearest playlist provider here is MediaElementProvider, which does not provide it`. When providers are nested, every hook reads the nearest one.

The value types (`AudioSettingsContextValue` and the others named below) are exported from the entry of their hook: `@dawcore/react` for the hooks of either provider, `@dawcore/react/web-audio` for those of `WebAudioProvider` only (`TrackDragPreview` too), `@dawcore/react/media-element` for those of `MediaElementProvider` only. `ClipPeaks`, `TrackClipPeaks` and `FrameData` come from `@dawcore/react`, so every field can be named.

Upgrading? The [upgrade guide](../upgrading.md#one-set-of-hooks-and-controls-for-both-providers) lists where each field of `usePlaylistControls()` and the `useMediaElement*` hooks went, and [an earlier entry](../upgrading.md#useplaylistdata-useplayliststate-and-useplaybackanimation-are-replaced-by-one-hook-per-group-of-fields) does the same for the combined data, state and animation hooks.

### useAudioSettings

What the provider was configured with that a view also reads. The value changes on a provider prop change (and once when the real sample rate is known; until then the assumed one follows the audio in the tracks), not on a settings click, and never during an interaction.

```typescript
function useAudioSettings(): AudioSettingsContextValue;

interface AudioSettingsContextValue {
  sampleRate: number;
  /**
   * Whether tracks are drawn and analysed as one channel. On the provider
   * because the provider computes the peaks with it. Always false under the
   * MediaElement provider.
   */
  mono: boolean;
}
```

The options that only affect how a view draws (`waveHeight`, `barWidth`, `barGap`, `roundedBars`, `progressBarWidth`) are not in this value: a leftover read of one is `undefined`. They are props of [`<WaveformViewOptions>`](/docs/react/api/components#waveformviewoptions). A component drawn inside a root reads the values the root resolved with `useWaveformViewInfo()` from `@dawcore/react/ui`:

```typescript
import { useWaveformViewInfo } from '@dawcore/react/ui';

const { waveHeight, barWidth, barGap, roundedBars, progressBarWidth } = useWaveformViewInfo();
// also: axis (useTimelineAxis() of the provider), timeScaleHeight
```

Outside a root `useWaveformViewInfo()` returns its defaults, not the options of a `<WaveformViewOptions>` above.

### useDisplaySettings

The two settings a user toggles: the time format and automatic scroll. The value changes when the user changes either. They are apart from `useAudioSettings()` because every clip's progress overlay and the visualization read `useAudioSettings()`, so a toggle there would re-render all of them. Set them with `setTimeFormat(format)` and `setAutomaticScroll(enabled)` from `usePlaybackControls()`.

```typescript
function useDisplaySettings(): DisplaySettingsContextValue;

interface DisplaySettingsContextValue {
  timeFormat: TimeFormat;
  isAutomaticScroll: boolean;
}
```

### useZoom

The zoom level. The value changes on a zoom. Under `MediaElementProvider` the level is its `samplesPerPixel` prop (followed, no finer than the waveform data): `canZoomIn` and `canZoomOut` are always `false`.

```typescript
function useZoom(): ZoomContextValue;

interface ZoomContextValue {
  samplesPerPixel: number; // with even bars (timelineAxis={beatsAxis}), the zoom at 120 bpm
  canZoomIn: boolean;
  canZoomOut: boolean;
}
```

To turn a time into a pixel, use `useTimelineAxis()` and not this number.

### useTimelineAxis

Where times and beats are drawn. The four functions do not round.

```typescript
function useTimelineAxis(): TimelineAxis; // from @waveform-playlist/core

interface TimelineAxis {
  readonly pixelAtSeconds: (seconds: number) => number;
  readonly secondsAtPixel: (pixel: number) => number;
  readonly pixelAtBeat: (beat: number) => number; // a beat is a quarter note from 0
  readonly beatAtPixel: (pixel: number) => number;
  /** 'seconds' when time is evenly spaced, 'beats' when bars are. */
  readonly timebase: 'seconds' | 'beats';
  readonly sampleRate: number;
  readonly samplesPerPixel: number;
  // clipBox and clipSegments: see the LLM reference
}
```

```tsx
const { pixelAtSeconds, pixelAtBeat } = useTimelineAxis();
<div style={{ position: 'absolute', left: pixelAtSeconds(12.5) }} />; // at 12.5 s
<div style={{ position: 'absolute', left: pixelAtBeat(16) }} />; // at bar 5 in 4/4
```

What it spaces evenly is the provider's prop `timelineAxis` ([Even Time or Even Bars](/docs/react/guides/beats-and-bars#even-time-or-even-bars)). The object changes with the zoom, the tempos of the song and that prop. The parts and modifiers of a view of your own take it whole, as their prop or option `axis`.

### useAnnounce

Either provider. Returns a function that says a message to a screen reader through the provider's live regions. Its identity never changes.

```typescript
function useAnnounce(): (message: string, options?: { assertive?: boolean }) => void;
```

```tsx
const announce = useAnnounce();
announce('Mix saved');
announce('The mix could not be saved', { assertive: true }); // interrupts: for failures only
```

What the provider announces by itself, and how to change those texts: [Screen Reader Announcements](/docs/react/guides/screen-readers).

### useTimeline

`WebAudioProvider` only. What is on the timeline, derived from the provider's arrangement and never written back. The value changes on every clip operation (a trim once, on release: its pointer moves are a preview that only the dragged clip follows), on a zoom (`peaksDataArray` is computed per zoom level), when audio or peaks arrive for a clip and when `isReady` changes, so call this hook only in a component that draws tracks or needs the timeline length during render.

```typescript
function useTimeline(): TimelineContextValue;

interface TimelineContextValue {
  /**
   * The arrangement's tracks without the clips that are still loading:
   * derived from the arrangement, never written back. Change them through
   * `useArrangement()`.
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

- **One entry per track.** `tracks[i]`, `peaksDataArray[i]` and `useMixer().trackStates[i]` are the same track of the arrangement, also while its audio loads.
- **Clips: by id, not by position.** A clip still loading is not in `tracks[i].clips`; when it has a `duration` or `waveformData` its placeholder record is in `peaksDataArray[i]`, so the two arrays of a row do not line up. Look a record up by `clipId`.
- **A MIDI clip's record** has `midiNotes` and `pixelAtBeat(beat)`: the pixel of the clip, from its left edge, for a beat of its notes, at the song's tempos and the current zoom. A piano roll of your own passes both to `SmartChannel` or `PianoRollChannel` (`@dawcore/react/ui`), or places the notes with core's `placeNotes(midiNotes, { pixelAtBeat, clipWidth })`. It is the same function until the clip, the tempo or the zoom changes.
- **Do not write to them.** A track whose clips are all loaded is the arrangement's own object (frozen outside production builds); a track that holds a clip still loading is a copy without it. Change tracks through the arrangement.
- **`duration`** counts loaded audio only. The view is drawn wide enough for a placeholder that ends later.
- **`isReady`** is false until the first time an engine is attached and no source of the arrangement is pending (a failed source counts as settled); from then on it is false only while a later engine is being built (a new `createAdapter` function, which `useToneAdapter` makes when its `effects` change, or a `zoomLevels` change), whatever is still loading then. `play()` does nothing until the first `true`. See [Loading Audio](/docs/react/guides/loading-audio#ready).

### useMixer

`WebAudioProvider` only. Mixer state. The value changes on every mute, solo, volume or pan change (each step of a slider drag, and an undo or a redo that moves one), when a take starts or ends on a track, and when tracks are added, removed, renamed or reordered, so call this hook in the component that shows the mixer values, not in the component that renders the page.

```typescript
function useMixer(): MixerContextValue;

interface MixerContextValue {
  trackStates: TrackState[];
  masterVolume: number;
}

interface TrackState {
  name: string;
  /** The track's own mute, or true while a take is recording onto it. */
  muted: boolean;
  soloed: boolean;
  volume: number;
  pan: number;
  /** The pan law: `'auto'` until the track's first decoded audio decides it. */
  panLaw: PanLaw; // 'auto' | 'mono' | 'stereo'
}
```

`trackStates` has one entry per track, in the order of `useTimeline().tracks`: `trackStates[i]` belongs to `tracks[i]`, and `trackStates.length` equals `tracks.length`. Every track has its entry from the moment it enters the arrangement, also while its audio loads; no entry is `undefined`.

```tsx
const anySolo = trackStates.some((s) => s.soloed);
```

The values are the arrangement's mix (`arrangement.getMixer()`), kept by track id. A track keeps its mute, solo, volume and pan for as long as its id is in the arrangement: when other tracks are removed, when tracks are added in front of it, and when it is reordered. A mixer change is an undo step, so an undo or a redo brings back the values of the state it returns to. While a take is recorded onto a track (`arrangement.takes`), its `muted` is true: the take plays the track muted, while `arrangement.getMixer()` holds the track's own mute. A track that enters with an id the arrangement has no mix for starts from its own `muted`, `soloed`, `volume` and `pan` fields; after that those fields are only the values it entered with, and the current ones are here. The `name` follows the track's `name`.

The array keeps its identity while no entry changed (a trim or another clip edit gives new `tracks` and the same `trackStates`), and a change to one track replaces the object of that track only.

To change a value, call the setters of [`useEditorControls()`](#useeditorcontrols) with the track's id. Inside a track's control panel, [`useTrack()`](#usetrack) has the values and the setters of that one track.

### useTrackReorderPreview

`WebAudioProvider` only. The live track-reorder drag. The value changes with each new drop place of a track reorder.

```typescript
function useTrackReorderPreview(): TrackReorderPreviewContextValue;

interface TrackReorderPreviewContextValue {
  /** Non-null while a track-reorder drag is live: the dragged track and the
   *  index it would drop at. Null otherwise. */
  trackDragPreview: TrackDragPreview | null;
}
```

A control panel of your own does not need it: the part positions and lifts the slots itself. Read `trackDragPreview` to mirror the drag in your own UI, in a panel or outside the view.

### useAnnotations

Either provider. The annotations: the list of the provider's [annotation store](#annotation-store-hooks), `[]` when the provider has none. The value changes on an annotation edit; an edge drag that uses the preview source changes it once, on release. The active annotation is not here: see [`useActiveAnnotation`](#useactiveannotation). The three annotation options are not here either: see [`useAnnotationOptions`](#useannotationoptions). Change the annotations through the store: `annotationStore` of [`usePlaybackControls()`](#useplaybackcontrols), or the store your app made.

```typescript
function useAnnotations(): AnnotationsContextValue;

interface AnnotationsContextValue {
  /** The annotation store's list: never write to it (frozen in development). */
  annotations: readonly AnnotationData[];
}
```

### useAnnotationOptions

Either provider. The three annotation options: whether annotations can be edited, whether a dragged edge takes the edge it touches along, and whether playback runs on past the end of an annotation; and the keys of the annotation actions. The value changes when one of the options is toggled, or when the content of `annotationList.shortcuts` changes.

```typescript
function useAnnotationOptions(): AnnotationOptionsContextValue;

interface AnnotationOptionsContextValue {
  editable: boolean;
  linkEndpoints: boolean;
  continuousPlay: boolean;
  /** The `annotationList.shortcuts` remap of the lane's and the list's keys; `null` for the defaults. */
  shortcuts: AnnotationShortcutMap | null;
}
```

`shortcuts` is read from the provider's `annotationList` prop on every render, compared by its content (an object written inline changes nothing); it has no setter. `<WaveformAnnotationBoxes />` and `<AnnotationList />` read it (see [Keyboard](/docs/react/guides/annotations#keyboard) in the annotations guide).

The options are provider state. Each starts from its field of the provider's `annotationList` prop (`editable`, `linkEndpoints`, `isContinuousPlay`; a field left out is `false`) and takes the field's new value when that value changes. Set them with `setAnnotationsEditable`, `setLinkEndpoints` and `setContinuousPlay` from [`usePlaybackControls()`](#useplaybackcontrols), or render `<EditableCheckbox />`, `<LinkEndpointsCheckbox />` and `<ContinuousPlayCheckbox />` from `@dawcore/react/annotations`. A setter does not change the prop; the prop's next change wins for the field that changed.

### useLoop

`WebAudioProvider` only. The loop region, in seconds, which is separate from the selection. The value changes on a loop change.

The loop stays on its beats: a tempo change (`arrangement.setMusicalTime()` or `playoutRef.current.setTempo(140)`) moves `loopStart` and `loopEnd`, as it moves MIDI clips, the clips of tracks with `timebase: 'beats'`, the selection and the cursor. The tempo changes only while nothing plays or records; otherwise both calls throw. A loop set on the engine itself is not followed; use `setLoopRegion` of `useEditorControls()`.

```typescript
function useLoop(): LoopContextValue;

interface LoopContextValue {
  isLoopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
}
```

### useSelectedTrackId

`WebAudioProvider` only. The track selected for editing operations. The value changes when another track is selected.

```typescript
function useSelectedTrackId(): SelectedTrackIdContextValue;

interface SelectedTrackIdContextValue {
  selectedTrackId: TrackId | null;
}
```

### useSelectedClipId

`WebAudioProvider` only. The selected clip, always a clip of the selected track: the one the clip panel edits ([Editing Clips](/docs/react/guides/editing-clips)). The value changes when another clip is selected. Select one with `useEditorControls().setSelectedClipId`.

```typescript
function useSelectedClipId(): SelectedClipIdContextValue;

interface SelectedClipIdContextValue {
  selectedClipId: ClipId | null;
}
```

### useUndoRedo

`WebAudioProvider` only. Whether undo and redo do something now. The value changes after an edit, and when playback or a take begins or ends while the next step brings back another tempo. A step that brings back another tempo (a MIDI file that set the song's) is made only while nothing plays or records: until then `canUndo` or `canRedo` is `false`, and the call does nothing. Both are the arrangement's history, with or without an engine playing it; `<daw-editor>`'s `canUndo` / `canRedo` are the same (#1243).

```typescript
function useUndoRedo(): UndoRedoContextValue;

interface UndoRedoContextValue {
  canUndo: boolean;
  canRedo: boolean;
}
```

### useIsPlaying

Whether playback is running (`isPlaying`), whether a play was asked for and still waits (`isStarting`), and whether a press of Play would play (`canPlay`). The value changes on play, pause and stop, when a play starts to wait, and once at the first ready.

The first play of a page waits for the browser's audio context; a play can also wait for a new engine or for the media player. While it waits, `isStarting` is true, `isPlaying` stays what it was, the cursor is already at the play's start, and `pause()`, `stop()`, Space and Escape cancel it. Test `isPlaying || isStarting` where a control must treat a waiting play as playback, as the built-in buttons do.

```typescript
function useIsPlaying(): IsPlayingContextValue;

interface IsPlayingContextValue {
  /** There is sound, or there was when a play that waits took its place. */
  isPlaying: boolean;
  /** A play was asked for and waits: for the audio context, a new engine or the media player. pause() and stop() cancel it. */
  isStarting: boolean;
  /** A press of Play would play: false under WebAudioProvider until the first ready (#1203); always true under MediaElementProvider. */
  canPlay: boolean;
}
```

#### Example

```tsx
function StatusBar() {
  const { isPlaying } = useIsPlaying();
  const { continuousPlay } = useAnnotationOptions();
  const { duration } = useTimeline(); // WebAudioProvider only

  return (
    <div>
      <span>{isPlaying ? 'Playing' : 'Stopped'}</span>
      <span>Duration: {duration.toFixed(2)}s</span>
      <span>Continuous: {continuousPlay ? 'On' : 'Off'}</span>
    </div>
  );
}
```

### usePlaybackRefs

The playback position refs and the per-frame animation registry. A single `requestAnimationFrame` loop inside the provider drives all visual updates; components register callbacks instead of spinning their own loops.

The value keeps its identity for the life of the provider, so calling this hook never re-renders the component. Read a ref's `.current` in an event handler, an effect or a frame callback, not during render. To re-render when the value behind a ref changes, also call the hook that carries it: `useCurrentTime()` or `useIsPlaying()`.

```typescript
interface FrameData {
  /** Raw engine time (use for state/logic — NOT for visual positioning). */
  readonly time: number;
  /** engine.getAudibleTime() while playing, raw time when resting. Use for any DOM
   *  positioning that should match the audible output. */
  readonly visualTime: number;
  /** Where that time is drawn: axis.pixelAtSeconds(visualTime). */
  readonly axis: TimelineAxis;
}

function usePlaybackRefs(): PlaybackRefsContextValue;

interface PlaybackRefsContextValue {
  /**
   * The playback position, in seconds: the one to give to `play()` and `seekTo()`.
   * Advances during playback. The Tone.js adapter schedules ahead, so there it is
   * about 0.1 s plus the output latency in front of the sound: show `visualTimeRef`.
   */
  currentTimeRef: RefObject<number>;
  /**
   * The position to show: a playhead, a time readout. Under the WebAudio provider it is the audible
   * position (the raw time less output latency and lookahead while playing);
   * under the MediaElement provider it is `currentTimeRef` itself, because a
   * media element reports the audible position.
   */
  visualTimeRef: RefObject<number>;
  /** Register a per-frame callback driven by the provider's one animation loop. */
  registerFrameCallback: (id: string, cb: (data: FrameData) => void) => void;
  /** Unregister a per-frame callback. */
  unregisterFrameCallback: (id: string) => void;
}
```

The engine's refs and clock functions (`playoutRef`, `getPlaybackTime` and the others) are on [`useEngineRefs()`](#useenginerefs).

#### Example

Use `registerFrameCallback` rather than your own `requestAnimationFrame` loop — it shares the provider's single rAF, runs only while playing, and hands you a fresh `FrameData` so closure values can't go stale during zoom changes. A callback may call `pause()`, `stop()`, `play()`, `seekTo()` or `setSelection()` itself, for example to stop at a marker.

```tsx
function AnimatedPlayhead() {
  const { registerFrameCallback, unregisterFrameCallback } = usePlaybackRefs();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    registerFrameCallback('playhead', ({ visualTime, axis }) => {
      if (!ref.current) return;
      const pixels = axis.pixelAtSeconds(visualTime);
      ref.current.style.transform = `translateX(${pixels}px)`;
    });
    return () => unregisterFrameCallback('playhead');
  }, [registerFrameCallback, unregisterFrameCallback]);

  return <div ref={ref} className="playhead" />;
}
```

For static positioning when playback is stopped (initial render, after pause/seek), read `visualTimeRef.current` instead — the provider writes it on a seek, a pause and a stop, so it is current outside of playback too. A component that does so must also call `useCurrentTime()`, so that it re-renders when the resting position changes.

### useEngineRefs

`WebAudioProvider` only. Refs and functions of the multitrack engine. Like `usePlaybackRefs()`, the value never changes, so calling this hook never re-renders the component. `playoutRef.current` is `null` until the engine is first built and during a rebuild: read it in an event handler, or in an effect that depends on `isReady` from `useTimeline()`. The provider owns the selection, the loop, the zoom, the selected track and the master volume and gives them to the engine: change them with the setters of `usePlaybackControls()` and `useEditorControls()`. A call on the engine for one of them (`playoutRef.current.setSelection(…)`, `.zoomIn()`) is not followed by the view. The engine's own `play()`, `pause()` and `stop()` are followed: `isPlaying`, the cursor and the next Play are as after the provider's. The provider's `play()` initialises the engine; before a first `play()` of your own, `await playoutRef.current.init()` (the Tone.js engine throws without it).

```typescript
function useEngineRefs(): EngineRefsContextValue;

interface EngineRefsContextValue {
  /** context.currentTime when playback started */
  playbackStartTimeRef: RefObject<number>;
  /** Audio position when playback started */
  audioStartPositionRef: RefObject<number>;
  /** Returns raw playback time from engine (auto-wraps at loop boundaries). */
  getPlaybackTime: () => number;
  /** Current time of the adapter's AudioContext, in seconds. */
  getAudioContextTime: () => number;
  /** Returns the current adapter scheduler lookahead (Tone ~0.1s, native 0). Use this
   *  for any audible-latency calculation that must match the playhead. */
  getLookAhead: () => number;
  /** Returns the engine's output latency in seconds: the value you gave the adapter, else
   *  the browser's. `adapter.audioContext.outputLatency` is undefined with Tone.js. */
  getOutputLatency: () => number;
  /** The engine, from @waveform-playlist/engine. `current` is null until the
   *  first build and during a rebuild. */
  playoutRef: RefObject<EditorEngine | null>;
}
```

### usePlaybackRate

`MediaElementProvider` only. The playback speed and its setter. The value changes when the speed does.

```typescript
function usePlaybackRate(): PlaybackRateContextValue;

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

`MediaElementProvider` only. The one track of a MediaElement player. The value changes when the track or the zoom level does, and when the player becomes ready.

```typescript
function useMediaElementTrack(): MediaElementTrackContextValue;

interface MediaElementTrackContextValue {
  /** The length of the track's audio, from its waveform data. Never 0 for a real track. */
  duration: number;
  /** True once the media element has loaded its metadata, false again while a
   *  replaced player loads. Use this, not `duration`, as "the player can be used". */
  isReady: boolean;
  /** One track with one clip (`[]` when the peak data could not be read). The clip carries the track's fadeIn / fadeOut. */
  peaksDataArray: TrackClipPeaks[];
  /** The player. `current` is null until it has been created. */
  playoutRef: RefObject<MediaElementPlayout | null>;
}
```

---

## Arrangement Hooks

An `Arrangement` (type from `@waveform-playlist/engine`) owns a multitrack editor's tracks, their mix, the undo history and the loading of the audio the clips name. `WebAudioProvider` takes one as its `arrangement` prop and derives everything it publishes from it. These hooks are exported by `@dawcore/react/web-audio`, not by `/tone`. The arrangement's own methods (`addTrack`, `removeTrack`, `updateTrack`, `setTracks`, `retry`, …) are listed in [Using the Engine Directly](/docs/framework-agnostic/engine#the-arrangement).

### useCreateArrangement

```typescript
function useCreateArrangement(
  init?: () => readonly NewTrack[], // from core: a MIDI clip's times may be missing
  options?: UseCreateArrangementOptions
): Arrangement;

interface UseCreateArrangementOptions {
  musicalTime?: MusicalTime; // the first tempos and time signatures (from core). Default: 120 bpm, 4/4
  loadSource?: LoadSource; // how a clip's source is fetched and decoded
  loadMidiSource?: LoadMidiSource; // how a MIDI file a clip names becomes notes: loadMidiSource of @dawcore/midi
  undoLimit?: number; // how many undo steps the arrangement keeps (default 100)
  sourceTimeout?: number; // ms; the total time one load may take. Default: no limit (Infinity)
  sourceStallTimeout?: number; // ms; how long a load may receive no data. Default 30000; Infinity: no limit
}
```

Makes one `Arrangement` per component instance and returns the same one on every render. `init` and `options` are read on the first render only; a later render with other values changes nothing. Only `musicalTime`, `loadSource`, `loadMidiSource`, `undoLimit`, `sourceTimeout` and `sourceStallTimeout` are read from the options. A `musicalTime` that cannot be played throws out of the render. The two limits are described in [Loading Audio](/docs/react/guides/loading-audio#a-load-that-takes-too-long); one that is neither `undefined` nor `null` and is not a number above 0 throws out of the render. The tracks the initializer returns are not an undo step.

```tsx
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function Editor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ name: 'Drums', src: '/audio/drums.mp3' }),
    audioTrack({ name: 'Bass', src: '/audio/bass.mp3', start: 4 }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <Waveform />
    </WebAudioProvider>
  );
}
```

An initializer that throws (a track whose clips are not of its kind, a duplicate track id, two clips with one id on a track, clips on a track that overlap) throws out of the render, so it lands in the nearest error boundary above the component that calls the hook, not in a provider's `onError`. Under StrictMode the initializer runs twice and one result is kept.

A MIDI track may name a file in a clip, `{ kind: 'midi', id, src, midiTrack }`, when the options have `loadMidiSource`: see [Clips That Name a MIDI File](/docs/react/guides/midi#clips-that-name-a-midi-file).

Creating an arrangement fetches nothing. A loading clip's source is fetched and decoded once a decode context is attached: `WebAudioProvider` attaches its adapter's `AudioContext` when its first adapter exists, and takes it away again when it unmounts.

### useArrangement

```typescript
function useArrangement(): Arrangement;
```

The arrangement of the nearest `WebAudioProvider`, for a component below it that changes the tracks. The value never changes for a mount of the provider, so calling this hook never re-renders the component. It throws outside a provider and when the nearest playlist provider is a `MediaElementProvider`.

```tsx
import { useArrangement } from '@dawcore/react/web-audio';
import { audioTrack } from '@waveform-playlist/core';

function AddFileButton() {
  const arrangement = useArrangement();
  return (
    <input
      type="file"
      accept="audio/*"
      onChange={(e) => {
        const file = e.target.files?.[0];
        // The user's pick: one undo step (an add without the option is none)
        if (file) arrangement.addTrack(audioTrack({ src: file }), { undoable: true });
      }}
    />
  );
}
```

### useArrangementTracks

```typescript
function useArrangementTracks(arrangement: Arrangement): readonly ArrangementTrack[];
```

Returns `arrangement.getTracks()`, loading clips included (narrow a clip with `isLoadingClip` from `@waveform-playlist/core`). `useTimeline().tracks` is the same tracks without the clips still loading. The component re-renders when the tracks change, not when the mix changes (a volume, mute, solo or pan). Do not write to what it returns. The argument is required, so the hook also works above the provider.

### useMusicalTime

```typescript
function useMusicalTime(arrangement: Arrangement): MusicalTime;
```

Returns `arrangement.musicalTime`: every tempo and time signature of the song, with or without tracks in it. It is the same object until one of them changes (`arrangement.setMusicalTime()`, a MIDI file that brings its own, an undo of either), so an edit of the tracks does not re-render the component. An empty list is 120 bpm or 4/4. Do not write to what it returns. The argument is required, so the hook also works above the provider.

```tsx
import { useArrangement, useMusicalTime } from '@dawcore/react/web-audio';

function TempoReadout() {
  const { tempos } = useMusicalTime(useArrangement());
  return <span>{tempos[0]?.bpm ?? 120} bpm</span>;
}
```

### useArrangementSources

```typescript
function useArrangementSources(arrangement: Arrangement): ArrangementSourcesValue;

interface ArrangementSourcesValue {
  sources: ReadonlyMap<ClipSource, ArrangementSourceState>; // the order of the entries means nothing
  pendingCount: number;
  failedCount: number;
  isLoading: boolean; // true while a source is pending
  canPlay: boolean; // false until the first ready, then true for good (#1203)
}

interface ArrangementSourceState {
  status: 'pending' | 'loaded' | 'failed';
  error?: Error; // only on a failed source
}
```

Where each source the arrangement's clips name is. It is the same object until a status changes, a source is added or dropped, or `canPlay` turns true (the first ready). The argument is required. A failed source is reported here and nowhere else: it does not call the provider's `onError`. `arrangement.retry(src)` starts a failed source again.

```tsx
import { useArrangement, useArrangementSources } from '@dawcore/react/web-audio';

function LoadingStatus() {
  const arrangement = useArrangement();
  const { sources, pendingCount, isLoading } = useArrangementSources(arrangement);
  const failed = Array.from(sources).filter(([, state]) => state.status === 'failed');

  return (
    <div>
      {isLoading && <span>Loading {pendingCount} file(s)…</span>}
      {failed.map(([src, state], i) => (
        <span key={i}>
          {state.error?.message}{' '}
          <button type="button" onClick={() => arrangement.retry(src)}>
            Retry
          </button>
        </span>
      ))}
    </div>
  );
}
```

`useAudioTracks` and `useDynamicTracks` are removed: a track names its audio with `audioTrack({ src })` in the arrangement, which loads it. See the [upgrade guide](../upgrading.md#useaudiotracks-and-usedynamictracks-are-removed-a-track-names-its-audio-with-audiotrack).

---

## Annotation Store Hooks

An `AnnotationStore` (type from `@waveform-playlist/core`) owns the annotations. Both providers take one as their `annotationStore` prop, publish what it holds and keep no copy; every change, the library's and yours, is a call to its `set(list)`, `update(fn)` or `rename(from, to)`. These hooks are in the main entry of `@dawcore/react`. The store itself, `beforeChange`, what it refuses and how to save the annotations are in the [Annotations guide](/docs/react/guides/annotations#the-annotation-store).

### useCreateAnnotationStore

```typescript
function useCreateAnnotationStore(
  init?: () => readonly AnnotationData[],
  options?: AnnotationStoreOptions
): AnnotationStore;

interface AnnotationStoreOptions {
  /** Returns the list to store: `next` to accept, `current` to refuse, another list to adjust.
   *  An adjusted list with the same content as `current` changes nothing and tells nobody. */
  beforeChange?: (
    next: readonly AnnotationData[],
    current: readonly AnnotationData[]
  ) => readonly AnnotationData[];
}
```

Makes one store per component instance and returns the same one on every render. `init` is read on the first render only. An initializer whose list the store refuses (an annotation without finite numeric `start` and `end`, a time below 0 or at 2^22 seconds and past, two annotations with one id, two that overlap, one ending before it starts, or a list that mixes beat-based and seconds-based annotations; see [What a List Must Be](../guides/annotations.md#what-a-list-must-be)) throws out of the render, to the nearest error boundary above the component that calls the hook. Under StrictMode the initializer runs twice and one result is kept.

`options.beforeChange` is followed: the store calls the function passed on the most recent committed render, so a rule that reads your component's state sees its current value. It is not called for the initial list.

```tsx
import { useCreateAnnotationStore } from '@dawcore/react';
import { WebAudioProvider, Waveform } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { AnnotationProvider } from '@dawcore/react/annotations';

function Editor({ arrangement, initialAnnotations }) {
  const createAdapter = useToneAdapter();
  const annotationStore = useCreateAnnotationStore(() => initialAnnotations);

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      annotationStore={annotationStore}
      annotationList={{ editable: true }}
    >
      <AnnotationProvider>
        <Waveform />
      </AnnotationProvider>
    </WebAudioProvider>
  );
}
```

`createAnnotationStore(initial?, options?)` from `@waveform-playlist/core` makes a store without React.

### useStoredAnnotations

```typescript
function useStoredAnnotations(store: AnnotationStore): readonly AnnotationData[];
```

The store's list, for your own components; the component re-renders when it changes. The argument is required, so the hook works above the provider as well as below it. It is the same array until the annotations change. Do not write to it: in a development build (`process.env.NODE_ENV` is not `'production'`, unset included; a page with no `process` at all freezes nothing) it is frozen, and a write in place throws (`.sort()` in any code, a field assignment in strict code). Change the annotations with `store.set` or `store.update`.

```tsx
import { useEffect } from 'react';
import { useStoredAnnotations } from '@dawcore/react';

function SaveAnnotations({ store }) {
  const annotations = useStoredAnnotations(store);
  useEffect(() => {
    localStorage.setItem('annotations', JSON.stringify(annotations));
  }, [annotations]);
  return null;
}
```

---

## useSelection

The selected time range, in seconds. It has its own context because it changes on every pointer move of a selection drag; a component that calls this hook re-renders that often, and components that do not call it are not re-rendered by the drag.

### Signature

```typescript
function useSelection(): SelectionContextValue;
```

### Returns

```typescript
interface SelectionContextValue {
  /** Equal to `selectionEnd` when nothing is selected */
  selectionStart: number;
  selectionEnd: number;
}
```

### Example

```tsx
function SelectionReadout() {
  const { selectionStart, selectionEnd } = useSelection();
  const { setSelection } = usePlaybackControls();

  if (selectionStart === selectionEnd) return <span>No selection</span>;

  return (
    <span>
      {selectionStart.toFixed(2)}s to {selectionEnd.toFixed(2)}s{' '}
      <button onClick={() => setSelection(selectionStart, selectionStart)}>Clear</button>
    </span>
  );
}
```

Available under either provider.

---

## useCurrentTime

Where the cursor rests, in seconds: the position playback starts from. It changes on a play (to where it starts), a seek (`seekTo`), a pause, a stop (including playback that ends by itself: the end of a range, and under `MediaElementProvider` the end of the audio) and a selection whose start moves. It does **not** advance during playback; for a live position read `visualTimeRef` (to show it) or `currentTimeRef` (to act on it), or register a frame callback, all from `usePlaybackRefs()`.

It has its own context so that a component reading `isPlaying` (`useIsPlaying()`) or a ref (`usePlaybackRefs()`) is not re-rendered by every seek, nor by every pointer move of a selection drag to the left.

### Signature

```typescript
function useCurrentTime(): CurrentTimeContextValue;
```

### Returns

```typescript
interface CurrentTimeContextValue {
  /** Where the cursor rests, in seconds. Does not advance during playback. */
  currentTime: number;
}
```

### Example

```tsx
function CursorReadout() {
  const { currentTime } = useCurrentTime();
  return <span>Cursor at {currentTime.toFixed(2)}s</span>;
}
```

Available under either provider.

---

## useActiveAnnotation

Two ids, each `null` when there is none: the selected annotation and the playing one. They have their own context because the playing one changes at every annotation boundary during playback; a component that calls this hook re-renders that often, and components that only call `useAnnotations()` do not.

### Signature

```typescript
function useActiveAnnotation(): ActiveAnnotationContextValue;
```

### Returns

```typescript
interface ActiveAnnotationContextValue {
  /**
   * The selection: the annotation the user chose (a click, a selection key)
   * or the app set (`setActiveAnnotationId`). Playback never changes it, and
   * neither does Stop. It names an annotation the store holds: `null` once
   * that annotation leaves the store, and the new id after the store's
   * `rename`. The same meaning as `activeAnnotationId` of
   * `<daw-annotation-track>`.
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

| Aspect                                                                                                                                   | `activeAnnotationId` (the selection)                                                                                                                          | `playingAnnotationId`                                                                 |
| ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Written by                                                                                                                               | a click on a box or a list row (`playAnnotation`), the keys of a focused annotation box or list row, `setActiveAnnotationId(id)` from `usePlaybackControls()` | the provider only; there is no setter                                                 |
| During playback                                                                                                                          | does not change                                                                                                                                               | follows the playhead: the annotation it is in, `null` in a gap                        |
| Pause                                                                                                                                    | kept                                                                                                                                                          | the annotation the cursor is in, `null` in a gap                                      |
| Stop, a play that reaches its own end (a play with a length, a play of an annotation), the end of the audio under `MediaElementProvider` | kept                                                                                                                                                          | `null`                                                                                |
| `seekTo`, `setSelection`                                                                                                                 | kept                                                                                                                                                          | follows the playhead while playing and the cursor while paused; stopped, stays `null` |
| New audio under `MediaElementProvider` (another `source` or `waveformData`)                                                              | `null`                                                                                                                                                        | `null`                                                                                |
| The selected annotation leaves the store (removed, its id changed by `set` or `update`, another store)                                   | `null`                                                                                                                                                        | worked out again: on the next frame, or at once while paused                          |
| The store's `rename(from, to)` of the selected annotation                                                                                | the new id                                                                                                                                                    | worked out again: on the next frame, or at once while paused                          |
| `setActiveAnnotationId(id)` with an id the store does not hold when the provider renders                                                 | not changed (a warning in development)                                                                                                                        | not changed                                                                           |

The built-in boxes and list rows draw both: the selected look for the selected annotation, a lighter look for the playing one when it is not the selected one, and `aria-current="true"` on the playing one. See [Styling](../guides/annotations.md#styling-annotations) for the theme keys.

### Example

```tsx
function NowPlaying() {
  const { annotations } = useAnnotations();
  const { playingAnnotationId } = useActiveAnnotation();
  const playing = annotations.find((a) => a.id === playingAnnotationId);

  return playing ? <p>{playing.lines.join(' ')}</p> : null;
}
```

Available under either provider.

---

## usePlaybackControls

The actions both providers have. The value changes only when the provider is given another `annotationStore`, so calling this hook does not re-render the component otherwise.

### Signature

```typescript
function usePlaybackControls(): PlaybackControlsContextValue;
```

### Returns

```typescript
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
   * element's ref. Every registered view follows playback and keeps its zoom
   * anchor on its own. A removal takes the element out of the list at once;
   * an element registered again in the same task keeps its place. Each
   * registration's removal acts once, and only while it is the element's
   * latest registration. The library's views register themselves. Stable identity.
   */
  registerScrollContainer: (element: HTMLElement | null) => (() => void) | undefined;
  /**
   * The number the provider gave an element when it first registered (1, 2,
   * …; never reused, kept for the element's life), or `undefined` for `null`
   * and an element never registered here. Stable identity.
   */
  getViewNumber: (element: HTMLElement | null) => number | undefined;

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
  /**
   * Select an annotation, or `null` for none. Judged when the provider
   * renders: a call in the same batch as the `set` that adds the id works,
   * and an id the store does not hold is ignored, as if the call had not been
   * made (a warning in development).
   */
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
```

### Example

```tsx
function CustomControls() {
  const { play, pause, stop, seekTo } = usePlaybackControls();

  return (
    <div>
      <button onClick={() => play()}>Play</button>
      <button onClick={() => pause()}>Pause</button>
      <button onClick={() => stop()}>Stop</button>
      <button onClick={() => seekTo(0)}>Go to Start</button>
    </div>
  );
}
```

---

## useEditorControls

The actions only the multitrack editor has. `WebAudioProvider` only. The value changes only when the values of the provider's `zoomLevels` prop change (`zoomIn` and `zoomOut` step through them).

### Signature

```typescript
function useEditorControls(): EditorControlsContextValue;
```

### Returns

```typescript
interface EditorControlsContextValue {
  // Track mixer, by track id. An id no track has is ignored. They change the
  // arrangement's mix, also while no engine is attached. Each call is an undo
  // step of the arrangement; `options` (`MixerChangeOptions` from
  // `@waveform-playlist/engine`) makes calls with one `gesture` id one step,
  // or a value with `undoable: false` no step. Inside a track's control
  // panel, `useTrack()` has the same actions already bound to that track.
  setTrackMute: (trackId: TrackId, muted: boolean, options?: MixerChangeOptions) => void;
  setTrackSolo: (trackId: TrackId, soloed: boolean, options?: MixerChangeOptions) => void;
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setTrackVolume: (trackId: TrackId, volume: number, options?: MixerChangeOptions) => void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setTrackPan: (trackId: TrackId, pan: number, options?: MixerChangeOptions) => void;
  /** `'mono'` or `'stereo'`; any other value, `'auto'` included, throws a `TypeError`. */
  setTrackPanLaw: (
    trackId: TrackId,
    panLaw: 'mono' | 'stereo',
    options?: MixerChangeOptions
  ) => void;
  /** Move a track to a new index in the vertical track order. Purely
   *  organizational — playback is not interrupted. An undo step of the
   *  arrangement. `toIndex` is an integer: one outside the order is the
   *  first or the last place, anything else throws a `TypeError`. */
  reorderTrack: (trackId: TrackId, toIndex: number) => void;
  /** Internal wiring: the reorder handle publishes the live track-reorder drag
   *  preview and clears it with the drop. */
  setTrackDragPreview: Dispatch<SetStateAction<TrackDragPreview | null>>;

  setSelectedTrackId: (trackId: TrackId | null) => void;
  /** Selects a clip, and its track with it; `null` selects none and leaves the
   *  track. An id that no track holds is ignored, with a development warning. */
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

  // Undo/redo: the arrangement's history, engine or not. Both do nothing while
  // a clip move, a clip trim or a track-reorder drag is in progress (#848).
  undo: () => void;
  redo: () => void;
}
```

The four mixer setters take the track's **id** (they took its index before; see the [upgrade guide](../upgrading.md#track-controls-are-composed-from-pieces-bound-to-a-track-the-mixer-setters-take-a-track-id)). A first argument that is not a string is ignored, and in development each setter says so once in the console. A string that is no track's id is ignored without a message.

The mixer setters, `reorderTrack`, `undo` and `redo` call the provider's arrangement, so they work before the first engine is built and while an engine is rebuilt; the next engine plays what they changed. A value set while a track's audio is still loading is kept. `undo` and `redo` do nothing while a clip move, a clip trim or a track-reorder drag is in progress (an undo in the middle of a drag would land the clip away from the pointer); the drag does not change `canUndo` / `canRedo`, so an Undo button stays enabled and pressing it does nothing ([#848](https://github.com/naomiaro/waveform-playlist/issues/848)).

Each mixer call is an undo step, and an undo, a redo or an aborted transaction brings back the mix of the state it returns to: Undo after a fader move moves the fader back. A slider that calls a setter on every move makes one step per move unless it passes one `gesture` id for the whole drag; the built-in `<TrackVolumeSlider />` and `<TrackPanSlider />` do, so a drag, or a held arrow key, is one step. For a slider of your own, make one `createMixerGesture()` (from `@waveform-playlist/core`) per slider, attach it to the input and pass `{ gesture: gesture.id }` (see the [upgrade guide](../upgrading.md#a-slider-of-your-own-makes-one-undo-step-per-move-until-it-passes-a-gesture)). A value that is not the user's edit, such as automation or a mix restored from a saved project, takes `{ undoable: false }`: no step, and no undo or redo brings back an older value. Keyboard Undo (`<KeyboardShortcuts undo />`) does not fire while a slider has focus, which it keeps after a mouse drag ([#730](https://github.com/naomiaro/waveform-playlist/issues/730)); an Undo button, or the key once focus has left the slider, works.

If the provider unmounts (or is hidden by `<Activity>`) while a take is recording onto a track, the take's mute is cleared then too.

```tsx
const { tracks } = useTimeline();
const { setTrackMute, setTrackVolume } = useEditorControls();

setTrackMute(tracks[0].id, true);
tracks.forEach((track) => setTrackVolume(track.id, 0.8));
```

---

## useTrack

The track whose control panel the calling component is part of. `WebAudioProvider` only, and only among the children of [`<WaveformTrackControls>`](/docs/react/api/components#waveformtrackcontrols), which renders its children once per track, each copy inside that track's context. The built-in pieces (`<TrackMuteButton />` and the others) are components that call this hook.

### Signature

```typescript
function useTrack(): TrackContextValue;
```

### Returns

```typescript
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
  /** The pan law: `'auto'` until the track's first decoded audio decides it. */
  panLaw: PanLaw;
  /** How the track is drawn. Always `'waveform'` for a MIDI track. */
  renderMode: RenderMode;

  /** Whether this is the selected track. */
  isSelected: boolean;
  isFirst: boolean;
  isLast: boolean;
  /**
   * True for an audio track under a `<SpectrogramProvider>`: `setRenderMode`
   * and `openSpectrogramSettings` then do something.
   */
  hasSpectrogram: boolean;
  /**
   * True while a take is being recorded onto this track (one of
   * `arrangement.takes`, past its start). The track plays muted for the take and `muted` is
   * true, while the track's own mute (`arrangement.getMixer()`) is not
   * changed by the take: a mute set meanwhile stays after it. The built-in
   * `<TrackMuteButton />` is unavailable (`aria-disabled`) while this is true; an app's own mute
   * control can do the same, since toggling from `muted` here would set the
   * track's own mute from the take's mute.
   */
  isRecording: boolean;

  // Actions. Each keeps its identity while the track's slot is mounted and a
  // track menu neither becomes available nor stops being so. The four mixer
  // actions are undo steps; `options` (`MixerChangeOptions` from
  // `@waveform-playlist/engine`) makes calls with one `gesture` id one step,
  // or a value with `undoable: false` no step.
  setMuted: (muted: boolean, options?: MixerChangeOptions) => void;
  setSoloed: (soloed: boolean, options?: MixerChangeOptions) => void;
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setVolume: (volume: number, options?: MixerChangeOptions) => void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setPan: (pan: number, options?: MixerChangeOptions) => void;
  /** `'mono'` or `'stereo'`; any other value throws a `TypeError`. Nothing happens for a MIDI track. */
  setPanLaw: (panLaw: 'mono' | 'stereo', options?: MixerChangeOptions) => void;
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
```

The values are the arrangement's mix for this track, also while its audio is still loading, and the actions work then: a value set while the track loads is kept. Each mixer action is an undo step, as for the [setters of `useEditorControls()`](#useeditorcontrols); a slider of your own passes one `gesture` id per drag, as in the example below. The built-in pieces are enabled while a track loads. `isLoading` is removed (a leftover read is `undefined`); to show loading, read `useArrangementSources(useArrangement())`.

The value changes when something about this track changes: its mixer state, its position (a reorder, or a track removed above it), whether it is selected, its render mode, whether a take is being recorded onto it. A volume step on one track renders the components that call `useTrack()` in that track's panel and in no other. Selecting a track renders them in two panels: the one that stops being selected and the one that becomes selected.

No reorder remounts a slot, whether by drag or by the move buttons: React state held inside a panel survives it.

### Example

```tsx
import { useEffect, useRef, useState } from 'react';
import { WaveformTrackControls, useTrack } from '@dawcore/react/web-audio';
import { createMixerGesture, DEFAULT_TRACK_CONTROL_TEXT } from '@waveform-playlist/core';
import { stopUnavailableClicks } from '@dawcore/react/ui';

function TrackStrip() {
  const { name, muted, volume, isRecording, setMuted, setVolume } = useTrack();
  // One gesture helper per slider: a drag, or a held arrow key, is one undo step.
  const [gesture] = useState(createMixerGesture);
  const sliderRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const input = sliderRef.current;
    return input ? gesture.attach(input) : undefined;
  }, [gesture]);
  return (
    <div style={{ height: '100%', padding: 8, boxSizing: 'border-box' }}>
      <strong>{name}</strong>
      {/* Named with the track, after the word. Pressed during a take, and
          unavailable: a click would set the track's own mute from it.
          stopUnavailableClicks stops the click of an aria-disabled button,
          so onClick is not called. */}
      <button
        ref={stopUnavailableClicks}
        aria-pressed={muted}
        aria-label={`Mute, ${name}`}
        aria-disabled={isRecording || undefined}
        onClick={() => setMuted(!muted)}
      >
        Mute
      </button>
      <input
        ref={sliderRef}
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={volume}
        aria-label={`Volume, ${name}`}
        aria-valuetext={DEFAULT_TRACK_CONTROL_TEXT.formatVolumeText(volume)}
        onChange={(e) => setVolume(parseFloat(e.target.value), { gesture: gesture.id })}
      />
    </div>
  );
}

<WaveformTrackControls width={180}>
  <TrackStrip />
</WaveformTrackControls>;
```

A range input of your own also needs two lines for touch screens, or a scroll that starts on it changes its value: see [Touch](/docs/react/guides/track-management#a-panel-of-your-own-with-usetrack).

### Where it throws

Outside the children of `<WaveformTrackControls>` the hook throws `useTrack must be used within <WaveformTrackControls>…`. That is the case for a mixer strip elsewhere on the page: there, read `useMixer().trackStates` and call the setters of `useEditorControls()` with a track id. It is also the case everywhere under `MediaElementProvider`, which has one track and no mixer (those two hooks throw there as well). A scope that makes the pieces work outside the part is tracked in #797.

---

## useTrackReorderHandle

Makes the track whose control panel the caller is part of draggable by an element of your own, to reorder the tracks. `<TrackReorderGrip />` is this hook with the built-in grip. Only among the children of `<WaveformTrackControls>`, and the drag needs a `DragDropProvider` above the view: `ClipInteractionProvider`, or [one of your own](/docs/react/guides/custom-drag-setup#track-reordering-needs-no-wiring-here). The handle carries the drag out under either: it selects the track, shows where it would land and reorders the tracks at the drop, as one undo step. Another order of the tracks meanwhile (a track added or removed, a reorder from code) cancels the drag, and undo and redo do nothing until it ends. A handle that leaves the page during its drag cancels it, as Escape does.

### Signature

```typescript
function useTrackReorderHandle(): TrackReorderHandle;

interface TrackReorderHandle {
  /** Attach to the element the track is dragged by (a grip). */
  handleRef: (element: Element | null) => void;
  /** True while this track is the one being dragged. */
  isDragSource: boolean;
}
```

### Example

```tsx
import { useTrack, useTrackReorderHandle } from '@dawcore/react/web-audio';

function MyGrip() {
  const { name } = useTrack();
  const { handleRef, isDragSource } = useTrackReorderHandle();
  return (
    <button
      ref={handleRef}
      aria-label={`Drag to reorder track ${name}`}
      style={{ cursor: isDragSource ? 'grabbing' : 'grab' }}
    >
      ⠿
    </button>
  );
}

<WaveformTrackControls>
  <DefaultTrackControls />
  <MyGrip />
</WaveformTrackControls>;
```

- The element that moves is the slot `<WaveformTrackControls>` draws around the panel, not an element of yours. The part draws it lifted (opaque, with a shadow) while it is dragged.
- The drag is vertical only and skips clip collision and snapping. The track takes the place of the furthest row whose middle the pointer has reached.
- `<MyGrip />` above is written beside the default panel, where it is outside the visible slot unless it positions itself (`position: absolute`); or put it inside your own panel.
- For move buttons, `useTrack()` has `moveUp`, `moveDown`, `isFirst` and `isLast`.

---

## useTimeFormat

Control time format display.

### Signature

```typescript
import type { TimeFormat } from '@dawcore/react/ui';

function useTimeFormat(): {
  timeFormat: TimeFormat; // starts as 'hh:mm:ss.uuu'
  setTimeFormat: (format: TimeFormat) => void;
  formatTime: (seconds: number) => string;
  /** Seconds, or `null` when the text is not a time in the current format. */
  parseTime: (timeString: string) => number | null;
};
```

The hook keeps its own format state; it is not the provider's time format (read that with `useDisplaySettings().timeFormat`).

### Available Formats

What `formatTime(123.456)` returns in each format. A negative, `NaN` or infinite time prints as zero in the format (`0`, `0.000`, `00:00:00.000`), and hours do not wrap at 24.

| Format         | Example      |
| -------------- | ------------ |
| `seconds`      | 123          |
| `thousandths`  | 123.456      |
| `hh:mm:ss`     | 00:02:03     |
| `hh:mm:ss.u`   | 00:02:03.5   |
| `hh:mm:ss.uu`  | 00:02:03.46  |
| `hh:mm:ss.uuu` | 00:02:03.456 |

`parseTime` reads a plain number in `seconds` and `thousandths`. In the clock formats it also reads `1.5` (seconds) and `1:30` (minutes and seconds) besides `00:02:03.456`. It returns `null` for empty text, letters, a negative number, a number followed by other text, and minutes or seconds of 60 or more after a larger part.

### Example

```tsx
import type { TimeFormat } from '@dawcore/react/ui';

function TimeDisplay() {
  // The resting cursor position; it does not advance during playback
  const { currentTime } = useCurrentTime();
  const { formatTime, setTimeFormat } = useTimeFormat();

  return (
    <div>
      <span>{formatTime(currentTime)}</span>
      <select onChange={(e) => setTimeFormat(e.target.value as TimeFormat)}>
        <option value="thousandths">0.000</option>
        <option value="hh:mm:ss">00:00:00</option>
        <option value="seconds">Seconds</option>
      </select>
    </div>
  );
}
```

---

## Integrated Recording

### useIntegratedRecording

_From `@dawcore/react/recording`_

Full-featured recording hook that integrates with the playlist: microphone access, recording, live peaks, and the take added to the arrangement.

```typescript
function useIntegratedRecording(
  arrangement: Arrangement, // the owner of the tracks (useCreateArrangement)
  selectedTrackId: TrackId | null, // the track the next take is recorded onto
  options?: IntegratedRecordingOptions
): UseIntegratedRecordingReturn;
```

The hook keeps no copy of the tracks: it reads the arrangement when a take starts and when it ends. The take is placed at the playlist's cursor. At the end it is added to the track it was started on with one `arrangement.updateTrack()`, so a take, together with the clips it trims, removes or splits (punch-in), is one undo step.

`startRecording()` resolves `false`, records nothing and sets `error` when no track is selected, before the playlist's first ready (`arrangement.canPlay`, `useIsPlaying().canPlay`), while the playlist plays (start the take, then `play()`), when the arrangement holds no track of the selected id, for a MIDI track, and for a track that holds a clip whose audio is not loaded (still loading, failed to load, or a clip that cannot be made from its audio); then, when no microphone is open (`No microphone stream available`) or the open one has ended, and last, when the browser lets no audio start without a click (`error.name` is `NotAllowedError`, with `stream` open; a denied microphone has the same name and leaves `stream` at `null`). Each of the others starts with `Cannot start recording: ` and one about a track names it, for example `Cannot start recording: the selected track "t1" is not in the arrangement. Add it with arrangement.addTrack() first.` The track of a take cannot be removed until the take is saved. A take whose track an Undo, a Redo or an aborted transaction took away, and which is not back when the take ends, sets `error` (`The recording on "Vocals" could not be saved: the track is gone.`) and `lostTake`, which holds its audio; so does a take the arrangement refuses (`… the track does not take it.`, with the arrangement's error as `cause`).

#### Options

```typescript
interface IntegratedRecordingOptions {
  audioConstraints?: MediaTrackConstraints; // Override recording-optimized defaults
  channelCount?: number; // Default: 1 (auto-detected from stream; fallback)
  samplesPerPixel?: number; // The preview's zoom while no provider plays the arrangement (default: 1024); else the provider's
}
```

The latency a take skips at its start is the adapter's: give a value you measured to `useToneAdapter({ roundTripLatency })`. See [Latency Compensation](/docs/react/guides/recording#latency-compensation).

#### Returns

```typescript
interface UseIntegratedRecordingReturn {
  // Recording state
  isRecording: boolean;
  // The track the running take will be added to (the one selected when
  // startRecording() was called); null whenever isRecording is false.
  recordingTrackId: TrackId | null;
  // The clipName the running take was started with, as given; null without one
  // and whenever isRecording is false. Pass it on as recordingState.clipName.
  recordingClipName: string | null;
  // Where the running take begins, in samples at the provider's rate: the place
  // its clip gets. null whenever isRecording is false. Pass it on as
  // recordingState.startSample.
  recordingStartSample: number | null;

  // Live microphone levels: { levels, peakLevels, rmsLevels } per channel (0-1).
  // A source, not state: the hook does not re-render as levels change.
  meter: MeterSource;

  // Elapsed time and live-preview peaks of the take: { duration, peaks }.
  // A source, not state. Pass it to <WaveformRecordingPreview recordingState={{ …, progress }} />.
  progress: RecordingProgressSource;

  // Device management
  // The open microphone; null while none is open (stream !== null: one is open).
  stream: MediaStream | null;
  devices: MicrophoneDevice[];
  // devices names the real microphones (false before a first grant). When it is
  // true before one is open (Chromium holding the permission), a picker can
  // offer them and changeDevice(id) opens only that one.
  hasLabels: boolean;
  // The open microphone, read from the stream (getSettings().deviceId);
  // null while none is open or opening. Chromium reported 'default' for the
  // default one.
  selectedDevice: string | null;

  // Controls
  /** Resolves true when the capture pipeline actually started; false (and sets error)
   *  when the take is refused. options.clipName names the take (else 'Recording'). */
  startRecording: (options?: { clipName?: string }) => Promise<boolean>;
  /** Ends the take, stops the playback that runs with it, and adds the take to the
   *  track it was started on: one undo step. Cancels one that is still starting.
   *  A take that ends by itself (microphone unplugged, component hidden or
   *  unmounted mid-take) is added the same way. */
  stopRecording: () => Promise<void>;
  /** Both open a microphone. They need no click for the audio: where the browser lets
   *  none start yet they return with no error, and startRecording() reports it. */
  requestMicAccess: () => Promise<void>;
  changeDevice: (deviceId: string) => Promise<void>;

  // Error handling
  error: Error | null;
  // The last take that was recorded and is on no track, with its place in
  // seconds: { trackId, audioBuffer, start, duration, offset }. Set together
  // with error; null otherwise, and once the next take starts.
  lostTake: LostTake | null;
}
```

`meter` and `progress` keep the same identity for the life of the hook. See [Value sources](#value-sources) for how to read them.

#### Example

```tsx
import { useIsPlaying } from '@dawcore/react';
import { useArrangement, useSelectedTrackId } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { useIntegratedRecording, useRecordingProgress } from '@dawcore/react/recording';
import { SegmentedVUMeter, stopUnavailableClicks } from '@dawcore/react/ui';
import type { RecordingProgressSource } from '@waveform-playlist/core';

// Rendered inside <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
function RecordingControls() {
  const arrangement = useArrangement();
  const { selectedTrackId } = useSelectedTrackId();

  const {
    isRecording,
    meter,
    progress,
    devices,
    hasLabels,
    stream,
    selectedDevice,
    startRecording,
    stopRecording,
    requestMicAccess,
    changeDevice,
    error,
  } = useIntegratedRecording(arrangement, selectedTrackId);

  // A take starts at rest, once the playlist is ready
  const { isPlaying, isStarting, canPlay } = useIsPlaying();
  const isUnavailable = !isRecording && (isPlaying || isStarting || !canPlay);

  // Before a first grant the browser names no device: open the default one.
  if (!stream && !hasLabels) {
    return <button onClick={requestMicAccess}>Enable Microphone</button>;
  }
  // A <select> whose value matches no option would show its first device.
  const listed = devices.some((d) => d.deviceId === selectedDevice);

  return (
    <div>
      {/* Shows the open microphone when the list has it; choosing one opens only that one. */}
      <select
        value={(listed && selectedDevice) || ''}
        onChange={(e) => changeDevice(e.target.value)}
      >
        {!listed && (
          <option value="" disabled>
            Choose a microphone
          </option>
        )}
        {devices.map((d) => (
          <option key={d.deviceId} value={d.deviceId}>
            {d.label}
          </option>
        ))}
      </select>
      <button
        ref={stopUnavailableClicks}
        aria-disabled={isUnavailable || undefined}
        onClick={isRecording ? stopRecording : () => startRecording()}
      >
        {isRecording ? 'Stop' : 'Record'}
      </button>
      {isRecording && <ElapsedTime progress={progress} />}
      <SegmentedVUMeter meter={meter} />
    </div>
  );
}

// Only this small component re-renders as the take grows (10 times a second).
function ElapsedTime({ progress }: { progress: RecordingProgressSource }) {
  const { duration } = useRecordingProgress(progress);
  return <span>Recording: {duration.toFixed(1)}s</span>;
}
```

---

## Drag & Drop Hooks

### useClipDragHandlers

Handles clip dragging (move) and boundary trimming on the provider's arrangement (`useArrangement()`): `WebAudioProvider` only; it throws outside one and under `MediaElementProvider`. A move is one `arrangement.moveClip()` on drop. A trim is previewed in the view while the handle is dragged (only the dragged clip's view follows; the tracks do not change) and is one `arrangement.trimClip()` on release, so each is one undo step. The move of a MIDI clip is previewed the same way, since its width can change over another tempo; for that pass `onDragMove` to `DragDropProvider` as it is, or hand on both of its arguments. Escape clears the preview and changes nothing. From the start of a clip's drag to its release (or the unmount of the component that holds the handlers) `useEditorControls().undo()` / `redo()` do nothing (#848). A setup that calls `onDragStart` must also call `onDragEnd`, which makes the change: without it the clip stays as it was, its preview goes and undo works again. It may be called later, after a dialog for example, with the event of the release: it then commits what was released, in seconds and once, whatever the zoom is by then. That holds until the next drag is released; one that is cancelled does not count. A call for any other drag changes nothing and leaves the drag under way alone (with a warning in development). A move or a trim released while no engine is attached (before the first build, during a rebuild) is kept, and the next engine plays it. A move or a trim commits the clip and track picked up at drag start (by their ids), also if the row moves or other clips change position during the drag. A move whose clip is no longer in that track at the drop is dropped with a console warning. A clip still loading cannot be dragged (its placeholder has no handles). Collision detection for moves is `ClipCollisionModifier`, passed to the `modifiers` prop of `DragDropProvider`. A pointer move is turned into samples at the provider's zoom level (`useZoom().samplesPerPixel`), which the hook reads itself.

```typescript
function useClipDragHandlers(options?: UseClipDragHandlersOptions): {
  onDragStart: (event: DragStartEvent) => void;
  onDragMove: (event: DragMoveEvent, manager?: DragDropManager) => void; // dnd-kit passes the manager
  onDragEnd: (event: DragEndEvent) => void;
};
```

#### Options

```typescript
interface UseClipDragHandlersOptions {
  /** Optional snap function for boundary trims: snaps a sample position to the nearest grid line. */
  snapSamplePosition?: (samplePosition: number) => number;
}
```

#### Example

```tsx
import { useMemo } from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import {
  ClipCollisionModifier,
  ClipInteractionOptions,
  useDragSensors,
  useTimelineAxis,
} from '@dawcore/react';
import { WaveformEditor, useArrangement, useClipDragHandlers } from '@dawcore/react/web-audio';

function EditablePlaylist() {
  const arrangement = useArrangement();
  const axis = useTimelineAxis();
  const sensors = useDragSensors();

  const { onDragStart, onDragMove, onDragEnd } = useClipDragHandlers();
  // Memoized: an array built in the JSX is a new `modifiers` prop on every render.
  const modifiers = useMemo(
    () => [
      RestrictToHorizontalAxis,
      // Reads the arrangement's tracks and tempo: a move stops where moveClip does
      ClipCollisionModifier.configure({ arrangement, axis }),
    ],
    [arrangement, axis]
  );

  return (
    <DragDropProvider
      sensors={sensors}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      modifiers={modifiers}
    >
      <ClipInteractionOptions enabled>
        <WaveformEditor />
      </ClipInteractionOptions>
    </DragDropProvider>
  );
}
```

### useDragSensors

Pre-configured drag sensors for clip editing.

```typescript
function useDragSensors(options?: DragSensorOptions): PluginDescriptor[];
```

While a trim handle or an annotation's edge is held, the view does not scroll: neither with playback nor at its border. Call the hook below the provider; dnd-kit's own `PointerSensor` does not do this.

### useSnapFunction

The snap function `ClipInteractionProvider` builds for a snap value, for a drag setup of your own: give it to `SnapToGridModifier` (`snap`) and to `useClipDragHandlers` (`snapSamplePosition`). A value of core's `SnapTo` is resolved from the provider's zoom (`useZoom()`), its sample rate (`useAudioSettings()`), the ruler that is drawn (`'smart'` follows it) and the tempos and time signatures of the song (the musical values); a function is returned as it is. The function returns whole samples, and changes only when the value or one of those inputs does. Works under `WebAudioProvider` and `MediaElementProvider`; throws outside a provider.

```typescript
function useSnapFunction(value: SnapTo | SnapFunction | null | undefined): SnapFunction | undefined;
```

`undefined` is no snap: `'off'`, `null`, `undefined`, `'smart'` at a zoom where the ruler draws no step, and a value that is not a `SnapTo`, which warns once per value for the page, in development builds. What each value snaps to: [Snap-to-Grid](/docs/react/guides/beats-and-bars#snap-to-grid); a full setup: [Custom Drag Setup](/docs/react/guides/custom-drag-setup#built-in-snap-values).

### useAnnotationDragHandlers

Drag handlers for the edges of annotation boxes, for `@dnd-kit/react`'s `DragDropProvider`. `<WaveformAnnotationBoxes>` calls this hook itself and has its own `DragDropProvider`: with the built-in boxes you do not call it, and a `DragDropProvider` of your own around the view receives no annotation drag. Call it for a row of boxes you draw yourself (see the [Annotations guide](/docs/react/guides/annotations#a-row-of-boxes-of-your-own)).

```typescript
function useAnnotationDragHandlers(options: {
  store: AnnotationStore | undefined; // usePlaybackControls().annotationStore
  axis: TimelineAxis; // useTimelineAxis()
  duration: number; // how far an end may be moved, in seconds; Infinity for no end but the 2^22 s limit
  linkEndpoints: boolean;
  preview?: AnnotationPreviewHandle;
}): { onDragStart; onDragMove; onDragEnd };
```

Pass `preview: annotationPreview` (from `usePlaybackControls()`) to keep the drag out of the store until it ends: each move is published to the preview, which the built-in annotation boxes and list follow, and the store is written once, on release. The drag keeps the bounds (`start` and `end`; in a beat-based list `startBeat` and `endBeat`, and the seconds follow) of every annotation it has touched (the dragged one and the neighbours it moved, also one moved back to where it was), and works out each move over the store's current list with those bounds on top, so a neighbour moved elsewhere during the drag stops the edge, or is carried by it, from where it is now. The release writes the touched bounds, by id, onto the store's list as it is then: an annotation added during the drag stays, and so does any other edit made elsewhere, also a bound your app gave a neighbour the drag had moved; the bounds of the dragged annotation are the drag's. A beat-based annotation needs a tempo: under `MediaElementProvider` without a valid `musicalTime` there is none, and the drag is refused with a warning. During the drag the preview shows the store's current list with the drag's bounds on top, so a change made elsewhere is drawn at once. Without `preview`, every move writes all the touched bounds, which re-renders whatever reads the annotations for each one. Without a store the handlers do nothing.

The drag ends, its preview cleared, when your app gives the dragged annotation other times, removes it (a "clear all" included) or gives it a new id with the store's `rename`, when the `store` option becomes another store, when the component unmounts, when the tempo changes (the arrangement's, or the `musicalTime` of `MediaElementProvider`), under `WebAudioProvider`, when the engine leaves, and when a `useDragDropMonitor` handler of your app throws at the release, before `onDragEnd` is called. What your app wrote stays, and what the drag had moved goes back: with `preview` nothing was written, and without it the hook writes the store once more, just after your app's change. Your app's writes during the drag are checked against what the store holds:

- Without `preview` the moves are in the store: a `set` or `update` of your app that overlaps them throws the store's `TypeError` in your call, for example when it adds back a neighbour that the dragged edge now covers. Times for the dragged annotation that cover the place a neighbour had before the drag are accepted, and that neighbour then stays where the drag had it.
- With `preview` the store has every annotation where it was before the drag: adding that neighbour back does not throw, and times that cover its place do.

The preview ends at the release, also when your own `onDragEnd` does not call the hook's, which stores it. To refuse a drop, do not call it: the annotations stay as they were. It may be called later with the event of the release, which then stores what was released, once and at any zoom, until the next drag is released (not cancelled); a call for any other drag changes nothing (with a warning in development). Without `preview` the moves are in your list already at the release, and the hook cannot take them back when it is not called: the edge stays where it was dragged to.

Pressing Escape cancels the drag and puts back every annotation it touched, carried neighbours included: with `preview` nothing was written; without it each touched annotation's bounds from the start of the drag are written back.

The dragged edge snaps with the `snap` of a `ClipInteractionOptions` or `ClipInteractionProvider` above the component that calls the hook, as in the built-in boxes; a snap function of your own counts in samples at `axis.sampleRate`. Without one it follows the pointer.

### useAnnotationsWithPreview

```typescript
function useAnnotationsWithPreview(
  annotations: readonly AnnotationData[],
  preview: AnnotationPreviewHandle
): readonly AnnotationData[];
```

For a custom annotation list or row of boxes: returns the previewed annotations while an edge is being dragged with a preview, and `annotations` otherwise. Call it in the component that draws the annotations, so that only it re-renders per pointer move.

---

## Clip Editing Hooks

### useClipSplitting

Split clips at the playhead position. Each split is one `arrangement.splitClip()` on the provider's arrangement (`useArrangement()`): an undo step, kept also while no engine is attached; the engine and the view follow the arrangement. `WebAudioProvider` only: it throws outside one and under `MediaElementProvider`.

```typescript
function useClipSplitting(): UseClipSplittingResult;
```

The split is at the exact time of the playhead, whatever the zoom.

#### Returns

```typescript
interface UseClipSplittingResult {
  splitClipAtPlayhead: () => boolean;
  splitClipAt: (clipId: ClipId, splitTime: number) => boolean;
}
```

`splitClipAt` takes the clip's id (it finds the clip on whichever track holds it) and returns `false`, changing nothing, for a clip id that is not in the arrangement, for a clip still loading, and for a split point outside the clip or too close to one of its edges (with a console warning). Otherwise it returns `true`, also with no engine attached, and also when the playout adapter threw on the split: the split stands, and the provider's [`onAdapterError`](/docs/react/api/providers/web-audio-provider#onadaptererror) is called. A split the arrangement refuses warns and returns `false`. `splitClipAtPlayhead()` splits the loaded clip under the playhead on the selected track, during playback where the playhead is drawn and heard (`visualTimeRef`).

#### Example

```tsx
function SplitButton() {
  const { splitClipAtPlayhead } = useClipSplitting();

  return <button onClick={splitClipAtPlayhead}>Split Clip (S)</button>;
}
```

---

## Effects Hooks

Both effects hooks also host third-party [WAM 2.0](https://www.webaudiomodules.com/) plugins alongside the built-in Tone.js effects — see the [WAM Plugins guide](/docs/wam-plugins) for native-context setup, bypass semantics, `WamEffectGui`, and plugin discovery.

### useDynamicEffects

Manage master effects chain with real-time parameter updates. The hook does not re-render when the chain changes, and everything it returns keeps its identity for the life of the component (`masterEffects` follows `fftSize`; `availableEffects` is read from the registry each time the calling component renders). Read the chain with [`useActiveEffects`](#useactiveeffects).

The chains are state: they survive a StrictMode remount, Fast Refresh and a hidden `<Activity>` with their lists and live instances; the hooks run no cleanup on unmount. Add defaults on mount behind a ref guard (an unguarded mount effect adds twice under StrictMode in development). After a real unmount the instances are disposed when the chain is garbage-collected (`FinalizationRegistry`; best effort, not prompt, not guaranteed); call `clearAllEffects()` / `clearTrackEffects(trackId)` to dispose them at a known moment. A clear also drops an add still in flight: its promise rejects with "…aborted: the effects chain was cleared before …". An unmount does not abort an add. If a change cannot be wired (a node on another AudioContext), the previous chain is restored, the new instance is disposed, the list is not changed and the add rejects. A type re-registered while its `prepare` was running is added as the new definition. See [Lifetime of a chain](/docs/react/guides/effects#lifetime-of-a-chain).

```typescript
function useDynamicEffects(fftSize?: number): UseDynamicEffectsReturn; // default: 256
```

#### Returns

```typescript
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

`ValueSource` is from `@waveform-playlist/core` (see [Value sources](#value-sources)).

### useTrackDynamicEffects

Per-track effects management. Each track id has its own chain. The hook does not re-render when a chain changes. The chains have the same lifetime as the master chain (see above): they survive a remount, and `clearTrackEffects(trackId)` disposes one track's effects.

```typescript
function useTrackDynamicEffects(): UseTrackDynamicEffectsReturn;
```

#### Returns

```typescript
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

Subscribe a component to one effects chain.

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
```

```tsx
import { WebAudioProvider, Waveform, useArrangementTracks } from '@dawcore/react/web-audio';
import type { TrackId } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  useDynamicEffects,
  useTrackDynamicEffects,
  useActiveEffects,
  type UseDynamicEffectsReturn,
  type UseTrackDynamicEffectsReturn,
} from '@dawcore/react/tone';
import { useToneAdapter } from '@dawcore/react/tone-adapter';

function App({ arrangement }: { arrangement: Arrangement }) {
  // Call each hook once and pass the result down. A second call creates a
  // second, empty set of chains.
  const masterFx = useDynamicEffects();
  const trackFx = useTrackDynamicEffects();
  const tracks = useArrangementTracks(arrangement);
  const createAdapter = useToneAdapter({
    effects: masterFx.masterEffects,
    trackEffects: trackFx.getTrackEffectsFunction,
  });

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <MasterRack masterFx={masterFx} />
      {tracks.map((track) => (
        <TrackRack key={track.id} trackId={track.id} trackFx={trackFx} />
      ))}
      <Waveform />
    </WebAudioProvider>
  );
}

function MasterRack({ masterFx }: { masterFx: UseDynamicEffectsReturn }) {
  const activeEffects = useActiveEffects(masterFx.effects);
  return (
    <ul>
      {activeEffects.map((effect) => (
        <li key={effect.instanceId}>{effect.definition.name}</li>
      ))}
    </ul>
  );
}

function TrackRack({
  trackId,
  trackFx,
}: {
  trackId: TrackId;
  trackFx: UseTrackDynamicEffectsReturn;
}) {
  const trackEffects = useActiveEffects(trackFx.getTrackEffects(trackId));
  return (
    <ul>
      {trackEffects.map((effect) => (
        <li key={effect.instanceId}>{effect.definition.name}</li>
      ))}
    </ul>
  );
}
```

### getAvailableEffects

```typescript
/**
 * The effects that can be added right now: the built-in effects, followed by
 * every registered custom effect when the app is in native-context mode (a
 * registered effect cannot be added without it). Returns the same array until
 * that set changes, so it is safe to read during render. It is a read, not a
 * subscription: a type registered later appears the next time this is called.
 */
function getAvailableEffects(): EffectDefinition[];
```

Both hooks return this list as `availableEffects`, read when the calling component renders. Register custom effects before the component that shows the picker renders. Adding by id (`addEffect('my-id')`) does not depend on the list. Effects that belong to another library's own catalogue in the shared registry are not listed: when `@dawcore/components` is loaded on the same page, its `native-*` effects stay out of the React list (they are marked `builtIn`), and can still be added by id.

### Effect types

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
```

### Custom effects

A type registered with `registerEffect()` from `@waveform-playlist/core` can be added by id with `addEffect(id)` / `addEffectToTrack(trackId, id)`. It requires native-context mode. `addEffect` awaits the definition's `prepare` itself; with `<daw-editor>`, whose `addEffect()` is synchronous, call `await editor.prepareEffect(type)` first. See the [Custom Effects guide](/docs/react/guides/effects#custom-effects).

```typescript
// From @waveform-playlist/core
function registerEffect(type: string, definition: NativeEffectDefinition): void;
function unregisterEffect(type: string): boolean;
function getEffectDefinitions(): Map<string, NativeEffectDefinition>;

interface NativeEffectDefinition {
  label: string;
  category: string;
  defaults: Record<string, number>;
  params: Record<string, EffectParamDef>;
  /** Name of the wet/dry param, when the effect has one. Bypass zeroes it;
   *  effects without one are bypassed by disconnection. */
  wetParam?: string;
  /** Async setup that must finish before `create` can run on a context
   *  (typically `audioContext.audioWorklet.addModule(url)`). Runs once per
   *  context, including the OfflineAudioContext of every export. Must be safe
   *  to run more than once on the same context. */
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
  getState?: () => Promise<unknown>;
  createGui?: () => Promise<HTMLElement>;
  destroyGui?: (gui: HTMLElement) => void;
  getParameterInfo?: () => Promise<unknown>;
  getParameterValues?: (normalized?: boolean) => Promise<unknown>;
}
```

---

## Recording Hooks

From `@dawcore/react/recording`:

### useMicrophoneAccess

```typescript
function useMicrophoneAccess(): {
  stream: MediaStream | null; // the open microphone; null while none is open
  devices: MicrophoneDevice[];
  hasLabels: boolean; // devices names the real microphones (false before a first grant)
  isLoading: boolean;
  error: Error | null;
  requestAccess: (deviceId?: string, audioConstraints?: MediaTrackConstraints) => Promise<void>;
  stopStream: () => void;
};
```

### useRecording

```typescript
function useRecording(
  stream: MediaStream | null,
  options?: RecordingOptions
): {
  isRecording: boolean;
  /** Elapsed time and live-preview peaks: { duration, peaks }. A source, not
   *  state; published once per animation frame while recording. After a stop,
   *  duration is the recorded buffer's length. */
  progress: RecordingProgressSource;
  audioBuffer: AudioBuffer | null;
  /** Resolves true when the capture pipeline actually started. Where the browser lets
   *  no audio start without a click: false, with a NotAllowedError in `error`. */
  startRecording: () => Promise<boolean>;
  stopRecording: () => Promise<AudioBuffer | null>;
  error: Error | null;
};
```

### useRecordingProgress

A recording's elapsed time and preview peaks as React state, at most `updateRate` times a second. Use it for slow displays such as an elapsed-time label. The live waveform takes the source itself (`<WaveformRecordingPreview recordingState={{ …, progress }} />`).

```typescript
function useRecordingProgress(
  progress: RecordingProgressSource,
  options?: { updateRate?: number } // Default: 10 (updates per second)
): RecordingProgress; // { duration: number; peaks: (Int8Array | Int16Array)[]; lineSamplesPerPixel?: number }
```

### useMicrophoneLevel

```typescript
function useMicrophoneLevel(
  stream: MediaStream | null,
  options?: {
    channelCount?: number; // Default: 1 (mono). Set to 2 for stereo.
    updateRate?: number; // Default: 60 (Hz)
  }
): {
  meter: MeterSource; // Live { levels, peakLevels, rmsLevels } per channel (0-1); a source, not state
  resetPeak: () => void; // Reset all held peak levels
  error: Error | null; // Meter setup error
};
```

### Value sources

Meter levels and recording progress change about 60 times a second. Held in React state, they would re-render the component that calls the hook at that rate. The hooks return a source instead, and the hook's component does not re-render when the value changes.

```typescript
// From @waveform-playlist/core
interface ValueSource<T> {
  subscribe(listener: (value: T) => void): () => void; // returns unsubscribe
  getSnapshot(): T; // same object until the next change
}

interface MeterLevels {
  levels: number[]; // Per-channel smoothed peak levels (0-1)
  peakLevels: number[]; // Per-channel held peak levels since the last reset (0-1)
  rmsLevels: number[]; // Per-channel RMS levels (0-1)
}
type MeterSource = ValueSource<MeterLevels>;

interface RecordingProgress {
  duration: number; // Elapsed seconds
  peaks: (Int8Array | Int16Array)[]; // Per-channel preview peaks
  lineSamplesPerPixel?: number; // Set at 2 samples per pixel and closer: how many of the pairs fill a pixel
}
type RecordingProgressSource = ValueSource<RecordingProgress>;
```

Four ways to read one:

```tsx
// 1. Hand it to the component that draws it.
<SegmentedVUMeter meter={meter} />;

// 2. Throttled React state: at most `updateRate` renders a second (default 10).
const { levels, peakLevels, rmsLevels } = useMeterLevels(meter, { updateRate: 10 });
const { duration } = useRecordingProgress(progress);
const value = useThrottledValue(anySource); // generic form

// 3. Full-rate React state.
const { levels } = useSyncExternalStore(meter.subscribe, meter.getSnapshot);

// 4. Draw it yourself, without rendering.
useEffect(() => meter.subscribe(({ levels }) => drawBars(levels)), [meter]);
```

`useMeterLevels` and `useThrottledValue` come from `@dawcore/react/ui`; `useRecordingProgress` from `@dawcore/react/recording`.

### useOutputMeter

_From `@dawcore/react/tone`_

Monitor the master output level of the playlist. Must be used inside `WebAudioProvider`.

```typescript
function useOutputMeter(options?: UseOutputMeterOptions): UseOutputMeterReturn;
```

#### Options

```typescript
interface UseOutputMeterOptions {
  channelCount?: number; // Default: 2
  updateRate?: number; // Default: 60 (Hz)
  isPlaying?: boolean; // Reset levels when false (prevents frozen meters)
}
```

#### Returns

```typescript
interface UseOutputMeterReturn {
  meter: MeterSource; // Live { levels, peakLevels, rmsLevels } per channel (0-1); a source, not state
  resetPeak: () => void; // Reset all peak hold indicators
  error: Error | null; // Meter setup error
}
```

#### Example

```tsx
import { useOutputMeter } from '@dawcore/react/tone';
import { useMeterLevels } from '@dawcore/react/ui';

function OutputMeter() {
  const { meter, resetPeak } = useOutputMeter({ channelCount: 2 });
  // Text readout: 10 renders a second is enough.
  const { levels, peakLevels } = useMeterLevels(meter);

  return (
    <div>
      {levels.map((level, ch) => (
        <div key={ch}>
          <span>
            {ch === 0 ? 'L' : 'R'}: {(level * 100).toFixed(0)}%
          </span>
          <span>Peak: {(peakLevels[ch] * 100).toFixed(0)}%</span>
        </div>
      ))}
      <button onClick={resetPeak}>Reset Peak</button>
    </div>
  );
}
```

---

## Export Hooks

### useExportWav

Export the playlist to WAV format using offline rendering.

```typescript
function useExportWav(): {
  exportWav: (
    tracks: readonly ClipTrack[],
    trackStates: readonly (TrackState | undefined)[],
    options?: ExportOptions
  ) => Promise<ExportResult>;
  isExporting: boolean; // true while any export started from this hook call is running
  progress: number; // milestone 0, 0.1, 0.9 or 1 of the export started last from this hook call
  error: string | null; // message of the last failed export; cleared when an export starts
};
```

`trackStates[i]` is the mix of `tracks[i]`; a track with no entry is rendered with its own `muted`, `soloed`, `volume` and `pan`, the values it was created with and not the arrangement's current mix (under the provider, `useMixer().trackStates` has an entry for every track). An export refused at once (no tracks or no clips and no `duration`, an unknown `trackId`, a `channels` that is not 1 or 2, a `duration` that is not a finite number above 0) rejects and sets `error` without changing `isExporting` or `progress`. The state belongs to the hook call: each `useExportWav()` has its own, so `ExportWavButton`'s is not visible to the page. To show it, call `useExportWav()` and draw the button yourself (the example below).

`progress` is a milestone, not a measured fraction of rendering. It resets to 0 on start. The `onProgress` callback reports 0.1 before offline rendering, 0.9 after it, and 1 after WAV encoding. It does not run during the offline render, so show an indeterminate state if you draw your own export button.

### ExportOptions

```typescript
interface ExportOptions {
  filename?: string; // Filename for download (default: 'export'); one track: '<filename>_<track name>', control characters and / \ : * ? " < > | in the name replaced by _
  trackId?: TrackId; // The one track to export; left out or undefined, the mix
  channels?: 1 | 2; // Channels of the file (default: 2)
  duration?: number; // Length of the file in seconds, exactly (default: the content and the tail of its effects)
  bitDepth?: 16 | 32; // WAV bit depth (default: 16)
  effectsFunction?: OfflineEffectsFunction; // Master effects chain for export (native + WAM)
  createOfflineTrackEffects?: (trackId: TrackId) => OfflineTrackEffectsFunction | undefined; // Each track's chain
  autoDownload?: boolean; // Trigger automatic download (default: true)
  onProgress?: (progress: number) => void;
}
```

- **The mix** (no `trackId`): every audible track. A muted track is left out, soloed or not; when a track is soloed, only soloed tracks are audible.
- **One track** (`trackId`): that track as it sounds on its own, with its volume, pan and track effects, through the master chain when `effectsFunction` is given; its mute and the other tracks' solo are ignored. The file lasts as long as the mix, so stems exported one by one line up (when each is exported after loading has finished: `tracks` hold loaded clips only). Any value that is not the id of one of `tracks` (`null` included; only a left-out or `undefined` `trackId` means the mix) rejects with `No track with id "<id>" to export`.
- **Length**: the file ends at the end of the last clip on any track, rendered or not, or of the last MIDI note still fading out after it. With effects it runs on until their tail is quiet (about -90 dBFS), at most 60 s; an effect that still sounds then is cut there, with a 10 ms fade. Bypassed effects, those of a track that is not heard and those with nothing to play into them (no clips) add nothing, also when an effect makes a sound by itself. An export with effects renders 60 s more than the content and cuts off what is not needed: most of the time of a short project's export, and more memory for a long one.
- **One track's length** is the mix's, so its export also renders the tracks of the mix that can ring on, to find it. A track that is not heard in the mix (muted, or not soloed) and rings on longer is cut at the mix's end, with a 10 ms fade. When the mix cannot be rendered, the file keeps the length of its own sound, with a warning in the console.
- **A given `duration`** is the file's length exactly, for the mix and for one track: no tail is looked for, a tail or a clip past it is cut off without a fade, and a longer one ends in silence. Tracks without clips are then exported too, as silence. `undefined` and `null` are the default; any other value that is not a finite number above 0 rejects with a `TypeError`. For several tracks, pass the mix's ([One File per Track](#one-file-per-track)).
- **Channels**: two by default, for the mix and for one track, also when every track is mono: effects and pan can differ between the sides. `channels: 1` writes the mix of both sides, (left + right) / 2; the built-in Tremolo on a centred mono track is then a fixed gain, since it moves the two sides in opposite directions. Any other value rejects with a `TypeError`.
- **MIDI tracks** are rendered by the provider's adapter with the voices that play them: on Tone.js the SoundFont given to `useToneAdapter({ soundFontCache })`, else the built-in synths, so `useExportWav()` in a button of your own needs no option for it. The voices are those of the moment the export starts. An export started while the engine is being built waits for it, as long as your `createAdapter` takes: when its promise never settles, neither does the export. MIDI tracks are left out, with a warning in the console for each, when there is no adapter (outside `WebAudioProvider`, inside `MediaElementProvider`, after a failed engine build) or the adapter has no [`prepareMidiRender()`](/docs/framework-agnostic/engine#playoutadapter), as `NativePlayoutAdapter`, which plays no MIDI.
- **Fades** are always rendered. **Effects** are rendered when their functions are given: leave out `effectsFunction` and `createOfflineTrackEffects` for an export without effects. The chains of the effects hooks are rendered as they are when the export starts, also when it has to wait for another one.

### Effects Function

When an `effectsFunction` is provided, export renders through the effects chain — native Tone.js effects and hosted WAM plugins alike. WAM entries are re-instantiated on the offline context from their URL-cached factories with the live instance's state transferred; a WAM plugin that fails to re-instantiate fails the export. The function may return a cleanup callback synchronously or asynchronously.

```typescript
type OfflineEffectsCleanup = void | (() => void);

type OfflineEffectsFunction = (
  masterVolume: Volume,
  destination: ToneAudioNode,
  isOffline: boolean // true during export
) => OfflineEffectsCleanup | Promise<OfflineEffectsCleanup>;
```

### ExportResult

```typescript
interface ExportResult {
  audioBuffer: AudioBuffer; // Rendered audio buffer
  blob: Blob; // WAV file as Blob
  duration: number; // Duration of audioBuffer in seconds, the effects' tail included
}
```

### One File per Track

Export the mix first and give its `duration` to each track. Every file then has the same length, and none of the exports has to measure the mix again. Without it the lengths can differ: Tone's `Reverb` makes a new random impulse response for every render, so its tail does not end at the same time twice.

```tsx
const options = { effectsFunction, createOfflineTrackEffects, autoDownload: false };
const mix = await exportWav(tracks, trackStates, options);
const stems = [];
for (const { id } of tracks) {
  const stem = await exportWav(tracks, trackStates, {
    ...options,
    trackId: id,
    duration: mix.duration,
  });
  stems.push(stem.blob);
}
```

### Example

`useTimeline().tracks` holds loaded clips only, so an export started while audio is still loading renders the clips that have loaded.

```tsx
function ExportButton() {
  const { tracks } = useTimeline();
  const { trackStates } = useMixer();
  const { exportWav, isExporting } = useExportWav();

  const handleExport = async () => {
    try {
      const result = await exportWav(tracks, trackStates, {
        filename: 'my-mix',
        bitDepth: 16,
      });
      console.log('Exported:', result.duration, 'seconds');
    } catch (error) {
      console.error('Export failed:', error);
    }
  };

  return (
    <button onClick={handleExport} disabled={isExporting}>
      {isExporting ? 'Exporting WAV…' : 'Export WAV'}
    </button>
  );
}
```

---

## Keyboard Shortcuts

### usePlaybackShortcuts

Enable common playback keyboard shortcuts, under `WebAudioProvider` or `MediaElementProvider`. The keys act on the whole window. While `enabled`, the hook's keys go before the keys of a focused annotation box or list row of the same provider, as `<KeyboardShortcuts playback />`'s do: its `additionalShortcuts` and Stop while playing or recording; given a `shortcuts` list in place of the built-in keys, the keys of that list only (Stop goes first only if the list holds it). The first Escape of a playing editor there stops it and keeps the selection; the next one deselects.

#### Default Shortcuts

| Key      | Action                                                                                        |
| -------- | --------------------------------------------------------------------------------------------- |
| `Space`  | Toggle play/pause; during a take, end and save it                                             |
| `Escape` | Stop playback, and end and save a running take (during a drag it only cancels the drag, #848) |
| `0`      | Rewind to start (nothing while a take runs)                                                   |

Each is the key alone: with Ctrl, Cmd or Alt held (Space also with Shift) the key is left to the browser and to your own shortcuts. The bindings are `DEFAULT_PLAYBACK_SHORTCUTS` in `@waveform-playlist/core`, the same keys `<daw-keyboard-shortcuts playback>` uses.

#### Signature

```typescript
function usePlaybackShortcuts(options?: UsePlaybackShortcutsOptions): {
  togglePlayPause: () => void;
  stopPlayback: () => void;
  rewindToStart: () => void;
  shortcuts: KeyboardShortcut[];
};
```

#### Options

```typescript
interface UsePlaybackShortcutsOptions {
  enabled?: boolean; // Enable shortcuts (default: true)
  additionalShortcuts?: KeyboardShortcut[]; // Your own shortcuts, matched before the defaults
  playbackShortcuts?: PlaybackShortcutMap | null; // Another key per default action: { playPause: { key: 'p' } }
  shortcuts?: KeyboardShortcut[]; // Override all shortcuts
}
```

#### Example

```tsx
// Basic usage - enables default shortcuts
usePlaybackShortcuts();

// With additional custom shortcuts. They are matched first, so the one on
// Space runs in place of the default play/pause.
usePlaybackShortcuts({
  additionalShortcuts: [
    { key: 's', action: splitClipAtPlayhead, description: 'Split clip' },
    { key: ' ', action: togglePlay, description: 'Play/Pause' },
  ],
});

// Override defaults completely
usePlaybackShortcuts({
  shortcuts: [{ key: 'Home', action: rewindToStart, description: 'Go to start' }],
});
```

---

### useKeyboardShortcuts

Low-level hook for custom keyboard shortcuts.

#### Signature

```typescript
function useKeyboardShortcuts(options: UseKeyboardShortcutsOptions): void;
```

#### KeyboardShortcut

```typescript
interface KeyboardShortcut {
  key: string; // Key to listen for
  action: () => void; // Function to call
  ctrlKey?: boolean; // true: Ctrl must be held; unset or false: must not be
  shiftKey?: boolean; // true: Shift must be held; false: must not be; unset: either
  metaKey?: boolean; // true: Meta/Cmd must be held; unset or false: must not be
  altKey?: boolean; // true: Alt must be held; unset or false: must not be
  description?: string; // Human-readable description
  preventDefault?: boolean; // Prevent default behavior (default: true)
}
```

A shortcut runs only on its exact Ctrl, Cmd (`metaKey`) and Alt state: one that names none of them is the key alone, so `{ key: 's' }` does not run on Cmd+S. Shift is the exception: left unset it matches with or without Shift, because Shift changes the key itself (`?`, `{`); `shiftKey: true` and `shiftKey: false` are exact. For a shortcut on both Ctrl+K and Cmd+K, list two. Of two shortcuts in the list that match a key press, the first runs.

#### Example

```tsx
useKeyboardShortcuts({
  shortcuts: [
    {
      key: 's',
      action: () => splitClip(),
      description: 'Split clip at playhead',
    },
    {
      key: 'z',
      metaKey: true,
      action: () => undo(),
      description: 'Undo',
    },
    {
      key: 'z',
      metaKey: true,
      shiftKey: true,
      action: () => redo(),
      description: 'Redo',
    },
  ],
  enabled: !isInputFocused,
});
```

#### A label for a shortcut

The library draws no text for a shortcut and exports no label function. Build the label from the shortcut's own fields (`key`, `metaKey`, `ctrlKey`, `altKey`, `shiftKey`), with your app's names for the keys and the modifiers:

```tsx
import type { KeyboardShortcut } from '@waveform-playlist/core';

// Your own names for the keys that need one, in your own language.
const KEY_NAMES: Record<string, string> = { ' ': 'Space' };

const shortcutLabel = (shortcut: KeyboardShortcut): string =>
  [
    shortcut.metaKey ? 'Cmd' : null,
    shortcut.ctrlKey ? 'Ctrl' : null,
    shortcut.altKey ? 'Alt' : null,
    shortcut.shiftKey ? 'Shift' : null,
    KEY_NAMES[shortcut.key] ?? shortcut.key.toUpperCase(),
  ]
    .filter(Boolean)
    .join('+');
```

```tsx
shortcutLabel({ key: 's', metaKey: true, shiftKey: true, action: save }); // "Cmd+Shift+S"
shortcutLabel({ key: ' ', action: togglePlay }); // "Space"
```

---

## Best Practices

### 1. Use Specific Hooks

Use the split context hooks for optimal performance:

```tsx
// Re-renders on play, pause and stop only
const { isPlaying } = useIsPlaying();
const { play, pause } = usePlaybackControls();
```

### 2. Memoize Callbacks

When passing to child components:

```tsx
const handleVolumeChange = useCallback(
  (value: number) => {
    setVolume(value);
  },
  [setVolume]
);
```

### 3. Context Boundaries

Hooks must be used within their providers:

```tsx
// Correct
<WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
  <ComponentUsingHooks />
</WebAudioProvider>

// Error
<ComponentUsingHooks /> // Outside provider
```

## See Also

- [WebAudioProvider](/docs/react/api/providers/web-audio-provider)
- [Components](/docs/react/api/components)
- [Recording Guide](/docs/react/guides/recording)
- [Annotations Guide](/docs/react/guides/annotations)
- [WAM Plugins Guide](/docs/wam-plugins)
