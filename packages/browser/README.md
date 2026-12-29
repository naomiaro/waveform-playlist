# @waveform-playlist/browser

React components, hooks, and context providers for building a multitrack Web Audio editor and player — canvas waveform rendering, clip-based editing, and playback controls on top of Tone.js or a native `HTMLAudioElement`.

## Features

- **Multitrack editor** — `<Waveform />` renders canvas waveforms, per-track controls (mute/solo/volume/pan), a time ruler, and a playhead for any number of tracks. It is a ready-made composition of exported parts (`WaveformRoot`, `WaveformTimescale`, `WaveformTrackControls`, `WaveformTracks`, `WaveformClipHeaders`, `WaveformFades`, `WaveformPlayhead` and more): compose them yourself to choose what is drawn, the timeline grid under the rows included (`<WaveformGrid />` in `<WaveformTracks>`, at the ruler's ticks in time or beats mode). The control panel of a track is composed too: the children of `<WaveformTrackControls>` are rendered once per track, from the default panel (`DefaultTrackControls`), its pieces (`TrackName`, `TrackMuteButton`, `TrackSoloButton`, `TrackVolumeSlider`, `TrackPanSlider`, `TrackMenuButton`, `TrackRemoveButton`, `TrackReorderGrip`) or your own component, which reads its track with `useTrack()`
- **An arrangement owns the tracks** — `WebAudioProvider` takes an `arrangement` (from `useCreateArrangement`): the tracks, their mix, the undo history and the loading of the audio the clips name. A track names its audio with `audioTrack({ src })` from `@waveform-playlist/core`; the arrangement fetches and decodes it, and the view draws a placeholder for a clip still loading when its length is known
- **Clip-based editing** — drag-to-move, boundary trimming with collision detection, splitting at the playhead, snap-to-grid (bars, beats and note values, time steps, or the ruler's smallest step), undo/redo
- **Split context providers** — `WebAudioProvider` (multitrack, Tone.js-backed) and `MediaElementProvider` (single-track, `<audio>`-backed with pitch-preserving playback rate)
- **Focused context hooks** — one hook per group of fields that change together (`useIsPlaying`, `useCurrentTime`, `useSelection`, `useAnnotations`, `usePlaybackControls`, `usePlaybackRefs`, `useAudioSettings`, `useTimeline`, `useMixer`, `useLoop`, `useEditorControls` and more), so a component re-renders only for the group it reads, not on every pointer move, slider step or annotation boundary
- **Audio effects** — 20 Tone.js effects (reverb, delay, modulation, filter, distortion, dynamics, spatial) with runtime parameter control, master and per-track chains, plus WAM 2.0 plugin hosting
- **Recording** — pairs with `@waveform-playlist/recording` for mic input, overdubbing, and live waveform preview; a take starts at rest at the cursor and replaces the content it overlaps; Pause, Stop and their keys end and save the running take and stop playback, the playhead stays with the take, and the recorded-over track plays muted for it (its Mute button shows it and is unavailable, `aria-disabled="true"`; the track's own mute is not changed, so a mute set during the take stays)
- **Annotations & spectrogram** — optional integration contexts for `@waveform-playlist/annotations` and `@waveform-playlist/spectrogram`. Under either provider, `<WaveformAnnotationBoxes>` (a part of the view; it wires the drag of the box edges itself) and `<AnnotationList>` (the text list, anywhere under the provider) draw the annotations
- **WAV export** — render the full mix (including effects) offline to a downloadable WAV file
- **MediaElement player mode** — a lightweight single-track player with pitch-preserving speed control, for podcast/audiobook-style use cases that don't need multitrack mixing

## Installation

```bash
npm install @waveform-playlist/browser @waveform-playlist/playout @waveform-playlist/core tone @dnd-kit/react
```

`@waveform-playlist/browser` requires these peer dependencies:

| Package                                                                            | Purpose                                                                       |
| ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `react` / `react-dom`                                                              | ^19.0.0                                                                       |
| `styled-components`                                                                | ^6.0.0 — CSS-in-JS styling                                                    |
| `tone`                                                                             | ^15.0.0 — Web Audio engine (optional: needed by `useToneAdapter` and `/tone`) |
| `@dnd-kit/react`                                                                   | ^0.5.0 — drag-and-drop (includes `@dnd-kit/dom` and `@dnd-kit/abstract`)      |
| `@waveform-playlist/playout`                                                       | Tone.js playout engine (optional peer, imported by `useToneAdapter`)          |
| `@waveform-playlist/media-element-playout`                                         | engine for `MediaElementProvider` (optional peer)                             |
| `@waveform-playlist/annotations` / `@waveform-playlist/recording` / `@dawcore/wam` | optional, install only if you use those features                              |

**One entry per provider:** each entry names only the engine its users install, so a bundler never asks for another one.

| Import from                                | What                                                                                        | Needs installed                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `@waveform-playlist/browser`               | what works under both providers: the shared hooks, transport buttons, view parts, shortcuts | —                                          |
| `@waveform-playlist/browser/web-audio`     | `WebAudioProvider`, the arrangement hooks, `Waveform`, track controls, clip editing         | — (you pass `createAdapter`)               |
| `@waveform-playlist/browser/tone-adapter`  | `useToneAdapter`: the Tone.js `createAdapter`, which loads Tone.js when the engine is built | `@waveform-playlist/playout`, `tone`       |
| `@waveform-playlist/browser/media-element` | `MediaElementProvider`, `MediaElementWaveform`, `PlaybackRateSelect`, its hooks             | `@waveform-playlist/media-element-playout` |
| `@waveform-playlist/browser/tone`          | effects hooks, `useExportWav`, `useOutputMeter`, `useMasterAnalyser`, WAM pieces            | `@waveform-playlist/playout`, `tone`       |

`WebAudioProvider` loads no engine of its own: pass `useToneAdapter()` as its `createAdapter`, or a stable function of your own (a new function builds a new engine).

## Quick Start

```tsx
import { WaveformViewOptions, PlayPauseButton, StopButton } from '@waveform-playlist/browser';
import {
  WebAudioProvider,
  Waveform,
  useCreateArrangement,
} from '@waveform-playlist/browser/web-audio';
import { useToneAdapter } from '@waveform-playlist/browser/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';

function MyEditor() {
  // One arrangement for the life of the component: it owns the tracks and loads their audio
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/vocals.mp3', name: 'Vocals' }),
    audioTrack({ src: '/audio/guitar.mp3', name: 'Guitar' }),
  ]);
  // The Tone.js engine, loaded when the provider builds it
  const createAdapter = useToneAdapter();

  return (
    <WebAudioProvider
      arrangement={arrangement}
      createAdapter={createAdapter}
      samplesPerPixel={1024}
    >
      <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
        <PlayPauseButton />
        <StopButton />
      </div>
      <WaveformViewOptions waveHeight={128}>
        <Waveform />
      </WaveformViewOptions>
    </WebAudioProvider>
  );
}
```

`<WaveformViewOptions>` sets the options that only affect how a view draws (`waveHeight`, `barWidth`, `barGap`, `roundedBars`, `progressBarWidth`, and `emptyTracksHeight`, the height of the tracks area with no track, default 200), `untitledTrack`, the word for a track with no name in its controls and its clip headers (default `Untitled`), and `timelineLabel`, the spoken name of the view's scroll area (a region that is a Tab stop while it has something to scroll; default `Timeline`; give each view on a page its own), for every view below it. They are not provider props. It works under either provider and may sit above the provider, also above several.

The multitrack timeline has no end: under `WebAudioProvider` playback runs until it is stopped or paused, past the end of the audio, and the view always fills its scroll container and is drawn ahead of the visible right edge and of the playhead. A `<MediaElementWaveform />` is as long as its audio.

Prefer a lightweight single-track player instead? Use `MediaElementProvider` with `@waveform-playlist/media-element-playout` — no Tone.js, no AudioBuffer decoding, and pitch-preserving playback rate out of the box.

## Context Hooks

Each provider splits its context into one hook per group of fields that change together, so components only re-render for the data they actually read. The two providers serve what they share through the same hooks, so a component written against the first table works under either; a hook reads the nearest provider.

Under either provider:

| Hook                   | Exposes                                                                                                                                                                                                                                                                                     | Re-renders on                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useIsPlaying`         | `isPlaying`, `isStarting`, `canPlay`                                                                                                                                                                                                                                                        | play, a play that starts to wait, pause, stop, the first ready                                                                                                                             |
| `useCurrentTime`       | `currentTime` — where the cursor rests; does not advance during playback                                                                                                                                                                                                                    | a play, a seek, a pause, a stop and a leftward selection drag                                                                                                                              |
| `useSelection`         | `selectionStart`, `selectionEnd`                                                                                                                                                                                                                                                            | every pointer move of a selection drag, so only components that show the selection should call it                                                                                          |
| `useActiveAnnotation`  | `activeAnnotationId`: the selected annotation, written by the user and by `setActiveAnnotationId`, never by playback or Stop. `playingAnnotationId`: the annotation the playhead is in while playing, or the cursor while paused, `null` in a gap and once playback stops; read-only        | every annotation boundary during playback and a change of the selection, so only components that show one of the two should call it                                                        |
| `useAnnotations`       | `annotations`                                                                                                                                                                                                                                                                               | an annotation edit                                                                                                                                                                         |
| `useAnnotationOptions` | `editable`, `linkEndpoints`, `continuousPlay`: the three annotation options. They start from the provider's `annotationList` prop and follow it. `shortcuts`: the prop's `annotationList.shortcuts`, the remap of the annotation keys (`null` for the defaults)                             | one of the three options changing value (a toggle, or a field of the `annotationList` prop taking a value the option does not have), or the content of `annotationList.shortcuts` changing |
| `usePlaybackControls`  | Actions — `play`, `pause`, `stop`, `seekTo`, `setSelection`, and the annotation, scroll and time-format setters                                                                                                                                                                             | a new `annotationStore` prop                                                                                                                                                               |
| `usePlaybackRefs`      | `currentTimeRef` (the live position), `visualTimeRef` (the position to draw), `registerFrameCallback()` / `unregisterFrameCallback()` for 60fps-driven UI (playhead, progress bars)                                                                                                         | never                                                                                                                                                                                      |
| `useAudioSettings`     | What the provider was configured with that a view also reads: `sampleRate`, `mono`. The view options are not here: inside a view, `useWaveformViewInfo()` from `@waveform-playlist/ui-components` has the resolved `waveHeight`, `barWidth`, `barGap`, `roundedBars` and `progressBarWidth` | a provider prop change                                                                                                                                                                     |
| `useDisplaySettings`   | `timeFormat`, `isAutomaticScroll`                                                                                                                                                                                                                                                           | the user changing either setting                                                                                                                                                           |
| `useZoom`              | `samplesPerPixel`, `canZoomIn`, `canZoomOut`                                                                                                                                                                                                                                                | a zoom                                                                                                                                                                                     |
| `useTimelineAxis`      | Where times and beats are drawn: `pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat`, `beatAtPixel`. Even time, or even bars with the provider's `timelineAxis={beatsAxis}`                                                                                                                   |
| `useAnnounce`          | A function that says a message to a screen reader: `announce('Mix saved')`                                                                                                                                                                                                                  | never                                                                                                                                                                                      |

`WebAudioProvider` only (from `@waveform-playlist/browser/web-audio`):

| Hook                     | Exposes                                                                                                                                                                                                        | Re-renders on                                                                                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useArrangement`         | The provider's `Arrangement`: change the tracks through it                                                                                                                                                     | never                                                                                                                                                                            |
| `useEditorControls`      | Actions — track mute/solo/volume/pan (by track id; each an undo step, `{ gesture }` makes a slider drag one), track order, zoom, loop, undo/redo (on the arrangement, engine or not)                           | a change of the values of the `zoomLevels` prop                                                                                                                                  |
| `useEngineRefs`          | `playoutRef` (the engine), `getPlaybackTime()`, `getAudioContextTime()`, `getLookAhead()`, `getOutputLatency()`, `playbackStartTimeRef`, `audioStartPositionRef`                                               | never                                                                                                                                                                            |
| `useTimeline`            | `tracks` (loaded clips only, read-only), `peaksDataArray` (with placeholder records for clips still loading), `duration` (loaded audio), `isReady`                                                             | every clip operation (a trim once, on release), a zoom (`peaksDataArray` is computed per zoom level), audio or peaks arriving, `isReady` changing                                |
| `useMixer`               | `trackStates` (one entry per track in the order of `tracks`, also while a track loads), `masterVolume`                                                                                                         | every mute, solo, volume or pan change (each step of a slider drag, an undo or a redo of one); a take starting or ending on a track; tracks added, removed, renamed or reordered |
| `useTrack`               | Among the children of `<WaveformTrackControls>` only: the track whose panel is being drawn (id, name, mixer state, `isSelected`, `isRecording`) and actions bound to it (`setMuted`, `setVolume`, `moveUp`, …) | a change of that track's state, position or selection                                                                                                                            |
| `useTrackReorderPreview` | `trackDragPreview`                                                                                                                                                                                             | every drag-over of a track reorder                                                                                                                                               |
| `useLoop`                | `isLoopEnabled`, `loopStart`, `loopEnd`                                                                                                                                                                        | a loop change                                                                                                                                                                    |
| `useSelectedTrackId`     | `selectedTrackId`                                                                                                                                                                                              | another track being selected                                                                                                                                                     |
| `useSelectedClipId`      | `selectedClipId` (set with `useEditorControls().setSelectedClipId`)                                                                                                                                            | another clip being selected, or none                                                                                                                                             |
| `useUndoRedo`            | `canUndo`, `canRedo`: whether a step can be made now (one that brings back another tempo waits until nothing plays)                                                                                            | after an edit, and when playback or a take begins or ends while the next step brings back another tempo                                                                          |

`useMusicalTime(arrangement)` gives the song's tempos and time signatures (`arrangement.musicalTime`) and re-renders when one changes. It takes the arrangement, as `useArrangementTracks` and `useArrangementSources` do, so it works outside the provider and before there is a track.

`MediaElementProvider` only (from `@waveform-playlist/browser/media-element`):

| Hook                   | Exposes                                                                                         | Re-renders on                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `usePlaybackRate`      | `playbackRate`, `setPlaybackRate`                                                               | the speed changing                                              |
| `useMediaElementTrack` | `duration`, `isReady`, `peaksDataArray` (its clip carries the fades), `playoutRef` (the player) | the track or the zoom level changing, the player becoming ready |

`useTimeline` and `useMixer` change during an interaction; call them in the smallest component that needs them. `usePlaybackRefs` and `useEngineRefs` never re-render the component that calls them: read a ref's `.current` in a handler, an effect or a frame callback.

The transport buttons (`PlayPauseButton`, `StopButton`, `RewindButton`, `FastForwardButton`, `SkipBackwardButton`, `SkipForwardButton`), `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs` and `AutomaticScrollCheckbox` work under either provider. `PlaybackRateSelect` works under `MediaElementProvider` only (`/media-element`); `LoopButton`, `SetLoopRegionButton`, the zoom buttons and `MasterVolumeControl` under `WebAudioProvider` only (`/web-audio`).

## Arrangement Hooks

`useCreateArrangement(init?, options?)` makes the `Arrangement` (from `@waveform-playlist/engine`) that owns a multitrack editor's tracks, one per component instance: pass it to `<WebAudioProvider arrangement>`. `useArrangementTracks(arrangement)` returns its tracks, loading clips included, and re-renders when they change, not on a mix change; `useArrangementSources(arrangement)` returns where each source is (`pending`, `loaded` or `failed`) with `pendingCount`, `failedCount` and `isLoading`. They are in the `/web-audio` entry. See the [hooks reference](https://naomiaro.github.io/waveform-playlist/docs/react/api/hooks#arrangement-hooks) and the [Loading Audio guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/loading-audio).

## Examples & Documentation

- [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/) — guides, API reference, and live examples
- [Basic Usage guide](https://naomiaro.github.io/waveform-playlist/docs/react/getting-started/basic-usage) — walkthrough of the provider pattern
- [`examples/media-element-player`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/media-element-player) — `MediaElementProvider` starter (`pnpm example:media-element`)

## License

MIT
