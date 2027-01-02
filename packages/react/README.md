# @dawcore/react

React components, hooks, and context providers for building a multitrack Web Audio editor and player — canvas waveform rendering, clip-based editing, and playback controls on top of Tone.js or a native `HTMLAudioElement`.

## Features

- **Multitrack editor** — `<Waveform />` renders canvas waveforms, per-track controls (mute/solo/volume/pan), a time ruler, and a playhead for any number of tracks. It is a ready-made composition of exported parts (`WaveformRoot`, `WaveformTimescale`, `WaveformTrackControls`, `WaveformTracks`, `WaveformClipHeaders`, `WaveformFades`, `WaveformPlayhead` and more): compose them yourself to choose what is drawn, the timeline grid under the rows included (`<WaveformGrid />` in `<WaveformTracks>`, at the ruler's ticks in time or beats mode). The control panel of a track is composed too: the children of `<WaveformTrackControls>` are rendered once per track, from the default panel (`DefaultTrackControls`), its pieces (`TrackName`, `TrackMuteButton`, `TrackSoloButton`, `TrackVolumeSlider`, `TrackPanSlider`, `TrackMenuButton`, `TrackRemoveButton`, `TrackReorderGrip`) or your own component, which reads its track with `useTrack()`
- **An arrangement owns the tracks** — `WebAudioProvider` takes an `arrangement` (from `useCreateArrangement`): the tracks, their mix, the undo history and the loading of the audio the clips name. A track names its audio with `audioTrack({ src })` from `@waveform-playlist/core`; the arrangement fetches and decodes it, and the view draws a placeholder for a clip still loading when its length is known
- **Clip-based editing** — drag-to-move, boundary trimming with collision detection, splitting at the playhead, snap-to-grid (bars, beats and note values, time steps, or the ruler's smallest step), undo/redo
- **Split context providers** — `WebAudioProvider` (multitrack, Tone.js-backed) and `MediaElementProvider` (single-track, `<audio>`-backed with pitch-preserving playback rate)
- **Focused context hooks** — one hook per group of fields that change together (`useIsPlaying`, `useCurrentTime`, `useSelection`, `useAnnotations`, `usePlaybackControls`, `usePlaybackRefs`, `useAudioSettings`, `useTimeline`, `useMixer`, `useLoop`, `useEditorControls` and more), so a component re-renders only for the group it reads, not on every pointer move, slider step or annotation boundary
- **Audio effects** — 20 Tone.js effects (reverb, delay, modulation, filter, distortion, dynamics, spatial) with runtime parameter control, master and per-track chains, plus WAM 2.0 plugin hosting
- **Recording** — the `/recording` entry has the hooks for mic input, overdubbing, and live waveform preview; a take starts at rest at the cursor and replaces the content it overlaps; Stop, Space and Escape end and save the running take and stop playback, the playhead stays with the take, and the recorded-over track plays muted for it (its Mute button shows it and is unavailable, `aria-disabled="true"`; the track's own mute is not changed, so a mute set during the take stays)
- **Annotations & spectrogram** — the `/annotations` and `/spectrogram` entries, loaded only by an app that imports them. Under either provider, `<WaveformAnnotationBoxes>` (a part of the view; it wires the drag of the box edges itself) and `<AnnotationList>` (the text list, anywhere under the provider) draw the annotations
- **WAV export** — render the full mix (including effects) offline to a downloadable WAV file
- **MediaElement player mode** — a lightweight single-track player with pitch-preserving speed control, for podcast/audiobook-style use cases that don't need multitrack mixing

## Installation

```bash
npm install @dawcore/react @waveform-playlist/playout @waveform-playlist/core tone @dnd-kit/react
```

`@dawcore/react` requires these peer dependencies:

| Package                                    | Purpose                                                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `react` / `react-dom`                      | ^19.0.0                                                                                        |
| `styled-components`                        | ^6.0.0 — CSS-in-JS styling                                                                     |
| `tone`                                     | ^15.0.0 — Web Audio engine (optional: needed by `useToneAdapter`, `/tone` and `/recording`)    |
| `@dnd-kit/react`                           | ^0.5.0 — drag-and-drop (includes `@dnd-kit/dom` and `@dnd-kit/abstract`)                       |
| `@waveform-playlist/playout`               | Tone.js playout engine (optional peer, imported by `useToneAdapter`, `/tone` and `/recording`) |
| `@waveform-playlist/media-element-playout` | engine for `MediaElementProvider` (optional peer)                                              |
| `@dawcore/wam`                             | WAM 2.0 plugin hosting (optional peer, loaded by the WAM pieces of `/tone`)                    |

**One package, nine entries.** Install `@dawcore/react` and import each name from the entry that exports it. An entry is imported, never installed, and an app loads only the entries it imports. Each entry names only the engine its users install, so a bundler never asks for another one.

| Import from                    | What                                                                                                                                        | Needs installed                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `@dawcore/react`               | what works under both providers: the shared hooks, transport buttons, view parts, shortcuts                                                 | —                                          |
| `@dawcore/react/web-audio`     | `WebAudioProvider`, the arrangement hooks, `Waveform`, track controls, clip editing                                                         | — (you pass `createAdapter`)               |
| `@dawcore/react/tone-adapter`  | `useToneAdapter`: the Tone.js `createAdapter`, which loads Tone.js when the engine is built                                                 | `@waveform-playlist/playout`, `tone`       |
| `@dawcore/react/media-element` | `MediaElementProvider`, `MediaElementWaveform`, `PlaybackRateSelect`, its hooks                                                             | `@waveform-playlist/media-element-playout` |
| `@dawcore/react/tone`          | effects hooks, `useExportWav`, `useOutputMeter`, `useMasterAnalyser`, WAM pieces                                                            | `@waveform-playlist/playout`, `tone`       |
| `@dawcore/react/ui`            | the components driven by props, the theme, `SegmentedVUMeter`, the virtual scrolling hooks: [the UI kit](#the-ui-kit-dawcorereactui)        | —                                          |
| `@dawcore/react/annotations`   | `AnnotationProvider`, the annotation components and controls, Aeneas import and export: [Annotations](#annotations-dawcorereactannotations) | —                                          |
| `@dawcore/react/recording`     | the recording hooks: [Recording](#recording-dawcorereactrecording)                                                                          | `@waveform-playlist/playout`, `tone`       |
| `@dawcore/react/spectrogram`   | `SpectrogramProvider`, the spectrogram menu items and settings dialog: [Spectrograms](#spectrograms-dawcorereactspectrogram)                | —                                          |

`WebAudioProvider` loads no engine of its own: pass `useToneAdapter()` as its `createAdapter`, or a stable function of your own (a new function builds a new engine).

## Quick Start

```tsx
import { WaveformViewOptions, PlayPauseButton, StopButton } from '@dawcore/react';
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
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

| Hook                   | Exposes                                                                                                                                                                                                                                                                              | Re-renders on                                                                                                                                                                              |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `useIsPlaying`         | `isPlaying`, `isStarting`, `canPlay`                                                                                                                                                                                                                                                 | play, a play that starts to wait, pause, stop, the first ready                                                                                                                             |
| `useCurrentTime`       | `currentTime` — where the cursor rests; does not advance during playback                                                                                                                                                                                                             | a play, a seek, a pause, a stop and a leftward selection drag                                                                                                                              |
| `useSelection`         | `selectionStart`, `selectionEnd`                                                                                                                                                                                                                                                     | every pointer move of a selection drag, so only components that show the selection should call it                                                                                          |
| `useActiveAnnotation`  | `activeAnnotationId`: the selected annotation, written by the user and by `setActiveAnnotationId`, never by playback or Stop. `playingAnnotationId`: the annotation the playhead is in while playing, or the cursor while paused, `null` in a gap and once playback stops; read-only | every annotation boundary during playback and a change of the selection, so only components that show one of the two should call it                                                        |
| `useAnnotations`       | `annotations`                                                                                                                                                                                                                                                                        | an annotation edit                                                                                                                                                                         |
| `useAnnotationOptions` | `editable`, `linkEndpoints`, `continuousPlay`: the three annotation options. They start from the provider's `annotationList` prop and follow it. `shortcuts`: the prop's `annotationList.shortcuts`, the remap of the annotation keys (`null` for the defaults)                      | one of the three options changing value (a toggle, or a field of the `annotationList` prop taking a value the option does not have), or the content of `annotationList.shortcuts` changing |
| `usePlaybackControls`  | Actions — `play`, `pause`, `stop`, `seekTo`, `setSelection`, and the annotation, scroll and time-format setters                                                                                                                                                                      | a new `annotationStore` prop                                                                                                                                                               |
| `usePlaybackRefs`      | `currentTimeRef` (the live position), `visualTimeRef` (the position to draw), `registerFrameCallback()` / `unregisterFrameCallback()` for 60fps-driven UI (playhead, progress bars)                                                                                                  | never                                                                                                                                                                                      |
| `useAudioSettings`     | What the provider was configured with that a view also reads: `sampleRate`, `mono`. The view options are not here: inside a view, `useWaveformViewInfo()` from `@dawcore/react/ui` has the resolved `waveHeight`, `barWidth`, `barGap`, `roundedBars` and `progressBarWidth`         | a provider prop change                                                                                                                                                                     |
| `useDisplaySettings`   | `timeFormat`, `isAutomaticScroll`                                                                                                                                                                                                                                                    | the user changing either setting                                                                                                                                                           |
| `useZoom`              | `samplesPerPixel`, `canZoomIn`, `canZoomOut`                                                                                                                                                                                                                                         | a zoom                                                                                                                                                                                     |
| `useTimelineAxis`      | Where times and beats are drawn: `pixelAtSeconds`, `secondsAtPixel`, `pixelAtBeat`, `beatAtPixel`. Even time, or even bars with the provider's `timelineAxis={beatsAxis}`                                                                                                            |
| `useAnnounce`          | A function that says a message to a screen reader: `announce('Mix saved')`                                                                                                                                                                                                           | never                                                                                                                                                                                      |

`WebAudioProvider` only (from `@dawcore/react/web-audio`):

| Hook                     | Exposes                                                                                                                                                                                                        | Re-renders on                                                                                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `useArrangement`         | The provider's `Arrangement`: change the tracks through it                                                                                                                                                     | never                                                                                                                                                                            |
| `useEditorControls`      | Actions — track mute/solo/volume/pan (by track id; each an undo step, `{ gesture }` makes a slider drag one), track order, zoom, loop, undo/redo (on the arrangement, engine or not)                           | a change of the values of the `zoomLevels` prop                                                                                                                                  |
| `useEngineRefs`          | `playoutRef` (the engine), `getPlaybackTime()`, `getAudioContextTime()`, `getLookAhead()`, `getOutputLatency()`, `playbackStartTimeRef`, `audioStartPositionRef`                                               | never                                                                                                                                                                            |
| `useTimeline`            | `tracks` (loaded clips only, read-only), `peaksDataArray` (with placeholder records for clips still loading), `duration` (loaded audio), `isReady`                                                             | every clip operation (a trim once, on release), a zoom (`peaksDataArray` is computed per zoom level), audio or peaks arriving, `isReady` changing                                |
| `useMixer`               | `trackStates` (one entry per track in the order of `tracks`, also while a track loads), `masterVolume`                                                                                                         | every mute, solo, volume or pan change (each step of a slider drag, an undo or a redo of one); a take starting or ending on a track; tracks added, removed, renamed or reordered |
| `useTrack`               | Among the children of `<WaveformTrackControls>` only: the track whose panel is being drawn (id, name, mixer state, `isSelected`, `isRecording`) and actions bound to it (`setMuted`, `setVolume`, `moveUp`, …) | a change of that track's state, position or selection                                                                                                                            |
| `useTrackReorderPreview` | `trackDragPreview`                                                                                                                                                                                             | each new drop place of a track reorder                                                                                                                                           |
| `useLoop`                | `isLoopEnabled`, `loopStart`, `loopEnd`                                                                                                                                                                        | a loop change                                                                                                                                                                    |
| `useSelectedTrackId`     | `selectedTrackId`                                                                                                                                                                                              | another track being selected                                                                                                                                                     |
| `useSelectedClipId`      | `selectedClipId` (set with `useEditorControls().setSelectedClipId`)                                                                                                                                            | another clip being selected, or none                                                                                                                                             |
| `useUndoRedo`            | `canUndo`, `canRedo`: whether a step can be made now (one that brings back another tempo waits until nothing plays)                                                                                            | after an edit, and when playback or a take begins or ends while the next step brings back another tempo                                                                          |

`useMusicalTime(arrangement)` gives the song's tempos and time signatures (`arrangement.musicalTime`) and re-renders when one changes. It takes the arrangement, as `useArrangementTracks` and `useArrangementSources` do, so it works outside the provider and before there is a track.

`MediaElementProvider` only (from `@dawcore/react/media-element`):

| Hook                   | Exposes                                                                                         | Re-renders on                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `usePlaybackRate`      | `playbackRate`, `setPlaybackRate`                                                               | the speed changing                                              |
| `useMediaElementTrack` | `duration`, `isReady`, `peaksDataArray` (its clip carries the fades), `playoutRef` (the player) | the track or the zoom level changing, the player becoming ready |

`useTimeline` and `useMixer` change during an interaction; call them in the smallest component that needs them. `usePlaybackRefs` and `useEngineRefs` never re-render the component that calls them: read a ref's `.current` in a handler, an effect or a frame callback.

The transport buttons (`PlayPauseButton`, `StopButton`, `RewindButton`, `FastForwardButton`, `SkipBackwardButton`, `SkipForwardButton`), `AudioPosition`, `TimeFormatSelect`, `SelectionTimeInputs` and `AutomaticScrollCheckbox` work under either provider. `PlaybackRateSelect` works under `MediaElementProvider` only (`/media-element`); `LoopButton`, `SetLoopRegionButton`, the zoom buttons and `MasterVolumeControl` under `WebAudioProvider` only (`/web-audio`).

## Arrangement Hooks

`useCreateArrangement(init?, options?)` makes the `Arrangement` (from `@waveform-playlist/engine`) that owns a multitrack editor's tracks, one per component instance: pass it to `<WebAudioProvider arrangement>`. `useArrangementTracks(arrangement)` returns its tracks, loading clips included, and re-renders when they change, not on a mix change; `useArrangementSources(arrangement)` returns where each source is (`pending`, `loaded` or `failed`) with `pendingCount`, `failedCount` and `isLoading`. They are in the `/web-audio` entry. See the [hooks reference](https://naomiaro.github.io/waveform-playlist/docs/react/api/hooks#arrangement-hooks) and the [Loading Audio guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/loading-audio).

## The UI kit: `@dawcore/react/ui`

The components the editor is composed from, driven by props: canvas-rendered waveform, spectrogram and piano-roll channels, track controls, VU metering, and the styled-components theming layer. Reach for this entry when you build playlist UI of your own (a bespoke VU meter, a themed control, a view built from the drawing parts) without the full editor: it imports nothing from the providers, so an app that imports only `/ui` loads no provider code.

### Features

- **Canvas waveform rendering** — `Channel` draws peaks as bars, with an optional `roundedBars` mode
- **Spectrogram & piano-roll channels** — `SpectrogramChannel` and `PianoRollChannel` render alongside waveform as alternate track visualizations
- **Track controls** — mute/solo/volume, track menu, and other transport-adjacent controls
- **Theming** — `ThemeProvider` + `WaveformTheme` (with `defaultTheme` and `darkTheme`) drive every styled component from a single theme object
- **Virtual scrolling** — chunked canvases and viewport tracking so long timelines don't render off-screen content
- **`SegmentedVUMeter`** — standalone level meter with configurable color stops, orientation, and scale
- **`WaveformErrorBoundary`** — catches render errors without depending on `ThemeProvider`

### Usage

Most of these components are drawn by the view parts under a provider, but standalone pieces like `SegmentedVUMeter` work with just props:

```tsx
import { SegmentedVUMeter } from '@dawcore/react/ui';

function TrackMeter({ levels }: { levels: number[] }) {
  return <SegmentedVUMeter levels={levels} channelLabels={['L', 'R']} orientation="vertical" />;
}
```

For a live meter, pass the `meter` source returned by `useOutputMeter` (`@dawcore/react/tone`) or `useMicrophoneLevel` (`@dawcore/react/recording`). The component draws each reading straight to the DOM and does not re-render for it:

```tsx
import { SegmentedVUMeter, useMeterLevels } from '@dawcore/react/ui';
import type { MeterSource } from '@waveform-playlist/core';

function LiveMeter({ meter }: { meter: MeterSource }) {
  return <SegmentedVUMeter meter={meter} channelLabels={['L', 'R']} />;
}

// The numbers as React state, at most 10 times a second by default.
function PeakReadout({ meter }: { meter: MeterSource }) {
  const { peakLevels } = useMeterLevels(meter);
  return <span>{Math.round(Math.max(...peakLevels) * 100)}%</span>;
}
```

### The drawing context: `useWaveformViewInfo()`

The drawing primitives (`Track`, `SmartChannel`, `SmartScale`, `SmartGrid`, `TimeScale`) read what they need from the view they are drawn in through `WaveformViewInfoContext`. A view root (`WaveformRoot`, `MediaElementWaveformRoot`) always publishes it for its view: the options of the `<WaveformViewOptions>` above it (the defaults for those not set), the axis of the provider (where times and beats are drawn: its zoom, its sample rate and the song's tempos) and the height of the timescale strip. Only where there is no root above do the context's own defaults apply: an `axis` of even time at 48000 Hz and 1024 samples per pixel (core's `DEFAULT_SAMPLE_RATE` and `DEFAULT_SAMPLES_PER_PIXEL`), `waveHeight` 100, `timeScaleHeight` 30, `barWidth` 1, `barGap` 0, `roundedBars` false, `progressBarWidth` 1.

```tsx
import { useWaveformViewInfo, type WaveformViewInfo } from '@dawcore/react/ui';

const {
  axis, // axis.pixelAtSeconds(seconds), axis.pixelAtBeat(beat), axis.samplesPerPixel, …
  waveHeight, // px of one channel; default 100
  timeScaleHeight, // px of the timescale strip; inside a root, 0 when the view has none
  barWidth, // default 1
  barGap, // default 0
  roundedBars, // default false
  progressBarWidth, // px of the playhead line; default 1
}: WaveformViewInfo = useWaveformViewInfo();
```

If you render `<WaveformViewInfoContext value={…}>` yourself, give it every field of `WaveformViewInfo` (`axis` is core's `timeAxis.create({ tempos, sampleRate, samplesPerPixel })`, made for the tempos of the `MusicalTimeContext` above and kept until one of these changes; `roundedBars` and `progressBarWidth` are required; `controls` and `zoomLevels` are no longer part of it). The defaults (`DEFAULT_WAVE_HEIGHT` 100, `DEFAULT_BAR_WIDTH` 1, `DEFAULT_BAR_GAP` 0) are exported by `@waveform-playlist/core`.

`Channel` steps from one bar to the next by `barWidth + barGap` rounded up to whole pixels, and at least 1 (core's `barStep`): a `barWidth + barGap` under 1 is drawn with a step of 1, and `barWidth={1.5}` draws a 1.5 px bar every 2 px. The bar keeps its `barWidth`.

`SpectrogramChannel` takes the background of its area from the theme key `spectrogramBackgroundColor` (`#000` without it). That background shows until the spectrogram has been drawn and where a chunk is not mounted. A new `waveHeight`, `length`, `offsetSamples` or `durationSamples` (a trim changes `durationSamples` and `length`, and from the left edge `offsetSamples` too) mounts new canvases: each old canvas's id goes to `onCanvasUnregister` first, then the new canvas to `onCanvasRegister` under the same id. During a trim the old canvas stays in the page, in its place in the audio, until the registration's `onDrawn` is called for the new one, or for 1.5 seconds when nothing calls it; steps made meanwhile are drawn together after it. Under several views of one provider, give each channel `getViewNumber`, a function that returns the view's number (`() => getViewNumber(scrollElementRef.current)`, with `getViewNumber` from `usePlaybackControls()` of `@dawcore/react`), and `getScrollContainer`, a function that returns the view's scrolling element: both are read when a canvas registers, the number ends the canvas id (`@2`), and the spectrogram provider draws the chunks on screen in that view first.

A `Clip` given `isPlaceholder` (the clip's audio is still loading) is drawn without drag and trim handles, its body (the channels) dimmed to the theme key `placeholderClipOpacity` (a number from 0 to 1; 0.5 when not set); the header keeps full opacity. A placeholder with no peaks to draw gets `<ClipPlaceholderBody />` as its child: a box over the clip's channel area in the colour of the waveform's bars (`waveFillColor`, `selectedWaveFillColor` with `isSelected`, `grey` when the theme gives no usable colour), carrying `data-clip-placeholder-body="true"`; the clip dims it, and it sets no opacity of its own.

### The timeline grid: `SmartGrid`

`SmartGrid` draws the timeline grid from the same ticks as `SmartScale`: a 1 px line at every tick of the time ruler, or under a `BeatsAndBarsProvider` in beats mode at every tick of the beats ruler, with a stripe on every other beat. Props: `durationMs` (the length of the timeline, as `SmartScale`'s), `width` and `height` in pixels. The lines and stripes are elements (1 CSS px lines), for the visible part of the timeline only. Its box carries `data-waveform-grid`; it is decorative (`aria-hidden`) and takes no pointer events. `<WaveformGrid />` draws it under the track rows; render it yourself only in a view built from these components, under the rows.

Its colours are the theme keys `gridMajorLineColor`, `gridMinorLineColor` and `gridHighlightColor` (the stripes; `transparent` for none), set in `defaultTheme` and `darkTheme` and optional in `WaveformTheme`: a theme without them gets `defaultTheme`'s. `gridSelectedTrackBackground` is the tint of a selected row over the grid. In forced colours the lines are `GrayText`, the minor ones dashed, and no stripe is drawn. Two props serve a grid of your own: `Track`'s `selectedBackgroundColor` (the background of a selected row, instead of `theme.selectedTrackBackground`) and `Clip`'s `backgroundColor` (a fill for the whole clip box, so a clip stays solid over the grid).

### Theming

Wrap your tree in styled-components' `ThemeProvider` with a `WaveformTheme` object — `defaultTheme` and `darkTheme` are exported as starting points and can be partially overridden:

```tsx
import { ThemeProvider } from 'styled-components';
import { defaultTheme } from '@dawcore/react/ui';

<ThemeProvider theme={{ ...defaultTheme, waveOutlineColor: '#ff6600' }}>
  {/* playlist components */}
</ThemeProvider>;
```

The track controls (`Button`, `CloseButton`, `TrackMenu`'s button, the three buttons of `ReorderRail`, and `Slider`'s input) are pointer targets of at least 24 × 24 CSS px (WCAG 2.5.8; core's `MIN_TARGET_SIZE`). `TrackMenu` gives the focus back to its button when it closes on Escape or after a choice, and one press of Enter on `CloseButton`, or on `Button` and `BaseControlButton` with `aria-pressed` (a toggle), is one click, however long it is held. The other buttons repeat, as the move buttons of `ReorderRail` do: for one of your own whose repeat does harm, pass core's `ignoreHeldEnter` as `onKeyDown`.

The track-control `Button`'s `danger` and `info` variants (a pressed Mute and Solo) are filled with `muteButtonColor` and `soloButtonColor` under `pressedButtonTextColor`, and keep the fill under the pointer; `CloseButton` is `textColorMuted` at rest and `removeButtonHoverColor` under the pointer; `ClipBoundary` (a clip's trim handle) draws a line of `clipBoundaryColor` on the clip's edge, 2 px under the pointer and 4 px while dragged, with nothing beside it, over the clip header; a custom dark theme sets the key. These keys are optional in `WaveformTheme`, set in both built-in themes, and a theme without one gets `defaultTheme`'s. `FadeOverlay` (a clip's fade) draws a see-through `fadeOverlayColor` fill above the curve and a 1 px line along it in `fadeCurveColor`, an optional key the built-in themes leave out, else `clipBoundaryColor`.

`WebAudioProvider` sets this up for you via its own `theme` prop — you only need `ThemeProvider` directly when using these components outside that provider.

## Annotations: `@dawcore/react/annotations`

Time-synchronized text annotations: mark up an audio timeline with editable regions for transcripts, podcast chapters, cue points, or music markers.

Make an annotation store with `useCreateAnnotationStore`, pass it as `annotationStore` to `WebAudioProvider` or `MediaElementProvider`, and render `AnnotationProvider` above the view. `<Waveform />` and `<MediaElementWaveform />` then render the annotation boxes and the annotation text list. To give either one an option, compose the view with `<WaveformAnnotationBoxes>` and `<AnnotationList>` from `@dawcore/react`.

### Features

- **Timeline annotation boxes** — a row of boxes under the waveform, with a drag handle on each edge while annotations are editable. A click on a box selects its annotation and plays it. The row is a listbox, one Tab stop: while a box has focus, the arrow keys, Home and End move the selection, Enter plays the focused annotation, Escape deselects, and `[` `]` `Shift+[` `Shift+]` move the selected annotation's edges while annotations are editable
- **Editable text list** — a scrollable list of annotation text that follows the selection and playback. A click on a row selects its annotation and plays it. The list is a grid, one Tab stop, with the same keys while a row has focus; F2 moves focus into a row's fields and buttons, Escape back to the row (cancelling a field's edit; Enter keeps it)
- **Selected and playing, shown apart** — the selected annotation keeps its look until the user or the app changes it; the box and the list row's cell the playhead is in while playing, or the cursor while paused, carry `aria-current="true"` and a lighter look of their own
- **Drag-to-edit boundaries** — move an annotation's start or end by dragging the edge of its box, with optional linked endpoints so adjacent segments stay contiguous. `<WaveformAnnotationBoxes>` wires the drag itself
- **Continuous play mode** — off: playing an annotation (a click on it, Enter, `playAnnotation`) stops at its end; on: playback runs on through the following annotations. A play started any other way is never cut at an annotation's end
- **Aeneas import/export** — `parseAeneas` / `serializeAeneas` for the Aeneas forced-alignment JSON format
- **Prebuilt controls** — `ContinuousPlayCheckbox`, `LinkEndpointsCheckbox`, `EditableCheckbox` and `DownloadAnnotationsButton`, bound to the playlist provider above them (either one)
- **Composable building blocks** — use `AnnotationBox`, `AnnotationBoxesWrapper`, and `AnnotationText` directly for custom annotation UIs

### Usage

```tsx
import { useCreateAnnotationStore } from '@dawcore/react';
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';
import { AnnotationProvider } from '@dawcore/react/annotations';

function AnnotatedPlaylist() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/podcast.mp3', name: 'Podcast' }),
  ]);

  // The owner of the annotations: the boxes, the list and your code change them through it.
  const annotationStore = useCreateAnnotationStore(() => [
    { id: '1', start: 0, end: 5, lines: ['Introduction'] },
    { id: '2', start: 5, end: 15, lines: ['Topic Overview'] },
    { id: '3', start: 15, end: 30, lines: ['Main Discussion'] },
  ]);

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

Change the annotations with `annotationStore.set(list)` and `annotationStore.update((current) => next)`; read them with `useStoredAnnotations(annotationStore)` (also above the provider) or `useAnnotations()` below it. To save them, subscribe to the store. The store keeps the list in time order, and refuses (a `TypeError`) an annotation without finite numeric `start` and `end`, a time below 0 or at 2^22 seconds and past, two annotations with one id, two that overlap (touching is fine), one ending before it starts, and a list that mixes beat-based (`startBeat` and `endBeat`, in quarter notes) and seconds-based annotations ([What a List Must Be](https://naomiaro.github.io/waveform-playlist/docs/react/guides/annotations#what-a-list-must-be)). An action button whose result breaks one of these rules changes nothing and warns. See the [Annotations guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/annotations#the-annotation-store).

Each annotation is a plain object:

```typescript
interface AnnotationData {
  id: string; // Unique identifier
  start: number; // Start time in seconds
  end: number; // End time in seconds
  lines: string[]; // Text content as array of lines
  language?: string; // Optional language code (e.g., 'en', 'es')
}
```

`annotationList` holds the annotation options: `editable`, `linkEndpoints` and `isContinuousPlay`. The three options (`editable`, `linkEndpoints`, `isContinuousPlay`) are provider state that follows the prop. Read them with `useAnnotationOptions()` and change them with `setAnnotationsEditable`, `setLinkEndpoints` and `setContinuousPlay` from `usePlaybackControls()`, or render this entry's checkboxes:

```tsx
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformAnnotationBoxes,
  WaveformSelection,
  WaveformPlayhead,
  AnnotationList,
} from '@dawcore/react';
import { WaveformRoot } from '@dawcore/react/web-audio';
import {
  ContinuousPlayCheckbox,
  LinkEndpointsCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
} from '@dawcore/react/annotations';

// Under either playlist provider:
<ContinuousPlayCheckbox />
<LinkEndpointsCheckbox />
<EditableCheckbox>Allow editing</EditableCheckbox>
<DownloadAnnotationsButton filename="chapters.json">Save chapters</DownloadAnnotationsButton>

<WaveformRoot>
  <WaveformTimescale />
  <WaveformTracks />
  <WaveformAnnotationBoxes height={30} />
  <WaveformSelection />
  <WaveformPlayhead />
</WaveformRoot>
<AnnotationList height={300} />
```

Without `AnnotationProvider` the boxes and the list draw nothing. The checkboxes and the download button do not need it: they read the playlist provider (`useAnnotationOptions()`, `usePlaybackControls()`, `useAnnotations()`) and throw without one.

The checkboxes take `disabled`, `children` (the label; default "Continuous Play", "Link Endpoints", "Editable Annotations") and `className`. The download button takes `filename` (default `annotations.json`), `children` (the label; default "Download JSON"), `title` (the tooltip; default one of two English sentences), `disabled` and `className`; with `disabled`, and while there are no annotations, it is unavailable (`aria-disabled="true"`: it keeps focus and ignores a press). Every string the four controls draw can be supplied by your app. None of the four has a controlled form: `checked`, `onChange` and `annotations` props are not read.

`AnnotationText`, `AnnotationBox` and `AnnotationBoxesWrapper` are driven by props, for an annotation UI that does not go through a playlist provider. `AnnotationText` draws its `annotations` and writes its text, id and action edits to its `store` prop (an `AnnotationStore`: `createAnnotationStore` of `@waveform-playlist/core`, or `useCreateAnnotationStore`); without `store` the list is read-only. Its `controls` (core's `AnnotationAction[]`; `actions` on `<AnnotationList>`) are the buttons of a row: a held Enter runs an action once, unless the action has `repeats: true`. `activeAnnotationId` (on `AnnotationText`) and `isActive` (on `AnnotationBox`) are the selected annotation; `playingAnnotationId` and `isPlaying` are the one the playhead is in while playing, or the cursor while paused, which gets `aria-current="true"`. A function passed as `renderAnnotationItem` is called with `{ annotation, index, isActive, isPlaying, onClick, formatTime, fieldTabIndex }`; give `fieldTabIndex` to each button, field or link of the row. For keyboard use, `AnnotationText` takes `gridProps`, `tabStopId` and `takesKeyFirst` (asked before F2 enters a row), `AnnotationBox` takes `tabIndex` and `accessibleName`, and `AnnotationBoxesWrapper` takes `widgetProps`: build them from the `onKeyDown`, `onFocus` and `tabStopId` of `useAnnotationKeyboardControls` (`@dawcore/react`), as `<AnnotationList>` and `<WaveformAnnotationBoxes>` do. For a checkbox with a state of your own there, build one from `BaseCheckboxWrapper`, `BaseCheckbox` and `BaseCheckboxLabel` of `@dawcore/react/ui`; move an edge with `updateAnnotationBoundaries` of `@waveform-playlist/core`; save with `annotations.map(serializeAeneas)`.

`parseAeneas(fragment)` converts one Aeneas fragment to one annotation, and `serializeAeneas(annotation)` converts one back: `fragments.map(parseAeneas)`.

Guide: [Annotations](https://naomiaro.github.io/waveform-playlist/docs/react/guides/annotations) (provider configuration, keyboard controls, styling, Aeneas import and export). Live example: [Annotations](https://naomiaro.github.io/waveform-playlist/examples/annotations).

## Recording: `@dawcore/react/recording`

Audio recording using AudioWorklet: mic capture, live waveform preview, VU metering, and overdub, as a set of React hooks. The hooks record on the audio context of the Tone.js engine, so an app that imports this entry installs `@waveform-playlist/playout` and `tone` (the entries table above). Guide: [Recording](https://naomiaro.github.io/waveform-playlist/docs/react/guides/recording), with a full `WebAudioProvider` integration.

### Features

- **AudioWorklet-based capture** — direct PCM access on the audio thread, no `ScriptProcessorNode`
- **Live waveform preview** — incremental per-channel peaks as you record, before the final `AudioBuffer` exists
- **Sample-accurate VU metering** — a dedicated meter worklet measures peak/RMS on every sample, not just once per animation frame
- **Multi-channel recording** — auto-detects the microphone's actual channel count from the `MediaStream`
- **Overdub with latency compensation** — record against existing playback; the clip skips the look-ahead of the adapter that plays, and its output latency or the round trip you measured (`useToneAdapter({ roundTripLatency })`)
- **Device selection & hot-plug** — enumerate microphones, switch devices between takes (refused while actively recording — a mid-recording switch would silently record silence), no microphone is opened by the hooks themselves: when the open one is unplugged, `stream` is cleared and the app asks again
- **Hooks only** — no bundled UI components; wire the state into your own controls or `@dawcore/react/ui`'s `SegmentedVUMeter`

### Usage

#### Basic Recording

```tsx
import { useMicrophoneAccess, useRecording, useRecordingProgress } from '@dawcore/react/recording';

function RecordButton() {
  const { stream, requestAccess } = useMicrophoneAccess();
  const { isRecording, progress, startRecording, stopRecording } = useRecording(stream);
  // `progress` is a source ({ duration, peaks }), not state: useRecording does
  // not re-render as the take grows. This reads it 10 times a second.
  const { duration } = useRecordingProgress(progress);

  const handleRecord = async () => {
    if (!stream) {
      await requestAccess();
      return;
    }

    if (isRecording) {
      const audioBuffer = await stopRecording();
      // audioBuffer is the finalized AudioBuffer — add it to a track, upload it, etc.
    } else {
      await startRecording();
    }
  };

  return (
    <button onClick={handleRecord}>
      {isRecording ? `Stop (${duration.toFixed(1)}s)` : 'Record'}
    </button>
  );
}
```

#### VU Meter

`useMicrophoneLevel` drives level monitoring independently of recording — useful for an input-check screen before the user hits record.

```tsx
import { useMicrophoneAccess, useMicrophoneLevel } from '@dawcore/react/recording';
import { SegmentedVUMeter } from '@dawcore/react/ui';

function MicMonitor() {
  const { stream, requestAccess } = useMicrophoneAccess();
  const { meter } = useMicrophoneLevel(stream, { channelCount: 2 });

  return (
    <>
      <button onClick={() => requestAccess()}>Enable Microphone</button>
      <SegmentedVUMeter meter={meter} />
    </>
  );
}
```

`meter` is a source, not state: levels change about 60 times a second, and the hook does not re-render for them. `SegmentedVUMeter` draws each reading straight to the DOM. For the numbers in render, use `useMeterLevels(meter)` from `@dawcore/react/ui` (10 updates a second by default), or `meter.subscribe(callback)` to draw them yourself.

#### Integrated Recording (into an arrangement)

`useIntegratedRecording` combines microphone access, metering, and recording into one hook that adds the finalized clip to a track of an `Arrangement` — the object `useCreateArrangement` makes and `WebAudioProvider` plays.

```tsx
import { useIsPlaying } from '@dawcore/react';
import { useIntegratedRecording, useRecordingProgress } from '@dawcore/react/recording';
import { stopUnavailableClicks } from '@dawcore/react/ui';
import type { RecordingProgressSource, TrackId } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

// Only this label re-renders as the take grows.
function ElapsedTime({ progress }: { progress: RecordingProgressSource }) {
  const { duration } = useRecordingProgress(progress);
  return <>{duration.toFixed(1)}s</>;
}

// Rendered inside <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
function Recorder({
  arrangement,
  selectedTrackId,
}: {
  arrangement: Arrangement;
  // `useSelectedTrackId()` of `@dawcore/react/web-audio`, not a copy in your own state
  selectedTrackId: TrackId | null;
}) {
  const {
    isRecording,
    meter, // live microphone levels — <SegmentedVUMeter meter={meter} />
    progress, // the take's elapsed time and live peaks — <WaveformRecordingPreview recordingState={{ …, progress }} />
    devices,
    selectedDevice,
    requestMicAccess,
    changeDevice,
    startRecording,
    stopRecording,
    error,
  } = useIntegratedRecording(arrangement, selectedTrackId, {
    channelCount: 2,
  });

  // A take starts at rest, once the playlist is ready
  const { isPlaying, isStarting, canPlay } = useIsPlaying();
  const isUnavailable = !isRecording && (!selectedTrackId || isPlaying || isStarting || !canPlay);

  return (
    <div>
      <button onClick={() => requestMicAccess()}>Enable Microphone</button>
      <button
        ref={stopUnavailableClicks} // stops a press while aria-disabled
        aria-disabled={isUnavailable || undefined}
        onClick={isRecording ? stopRecording : () => startRecording()}
      >
        {isRecording ? (
          <>
            Stop (<ElapsedTime progress={progress} />)
          </>
        ) : (
          'Record'
        )}
      </button>
      {error && <p>{error.message}</p>}
    </div>
  );
}
```

Stopping adds a new `AudioClip` to the track that was selected when the take STARTED (`recordingTrackId`), at the cursor: the take lands exactly there and REPLACES any existing clip content it overlaps — partial overlaps are trimmed, fully-covered clips removed, and a clip spanning the take is split in two. The take and that carve are one `arrangement.updateTrack()`: one undo step. The clip is named by `startRecording({ clipName })`, trimmed, else `Recording`; the live preview's header reads the same name when `recordingState.clipName` is given (`recordingClipName`), else `Recording…`. To translate the default words, pass the translated name with each take.

`startRecording()` resolves `false`, records nothing and sets `error` (a message that starts with `Cannot start recording: ` and names the track) when no track is selected, before the playlist's first ready (`arrangement.canPlay`), while the playlist plays, when the arrangement holds no track of the selected id, for a MIDI track, and for a track holding a clip whose audio is not loaded (still loading, failed to load, or a clip that cannot be made from its audio). Start it in a click or a key press: where the browser lets no audio start without one it resolves `false` with an `error` named `NotAllowedError`, and the next press records. A denied microphone has the same name; `stream` is `null` then, and open for the refused take.

### API Reference

#### Hooks

##### `useMicrophoneAccess()`

Manages microphone permission, device enumeration, and hot-plug detection.

**Returns (`UseMicrophoneAccessReturn`):**

- `stream: MediaStream | null` — the open microphone, `null` while none is open (before a grant, while a request opens one, after `stopStream()`, a failed request, an unplug or a hide); `stream !== null` says a microphone is open
- `devices: MicrophoneDevice[]` — `{ deviceId, label, groupId }`
- `hasLabels: boolean` — `devices` names the real microphones. Browsers hide them until microphone permission is granted (usually one entry with an empty `deviceId`). In our runs (headless, fake devices) Chromium holding the permission named them before any stream was open, so a picker can offer them and `requestAccess(deviceId)` opens only the one chosen; Firefox and WebKit named them only once a stream was open
- `isLoading: boolean`
- `requestAccess: (deviceId?: string, audioConstraints?: MediaTrackConstraints) => Promise<void>`
- `stopStream: () => void`
- `error: Error | null`

Requested audio constraints default to `echoCancellation: false`, `noiseSuppression: false`, `autoGainControl: false`, `latency: 0` (raw signal, low latency) — pass `audioConstraints` to override.

##### `useRecording(stream, options?)`

The core AudioWorklet-based recording hook.

**Parameters:**

- `stream: MediaStream | null`
- `options?: RecordingOptions`
  - `channelCount?: number` — fallback used only if the stream doesn't report its own channel count (default: `1`)
  - `samplesPerPixel?: number` — peak resolution for the live preview (default: `1024`)
  - `bits?: 8 | 16` — peak value bit depth (default: `16`)

**Returns (`UseRecordingReturn`):**

- `isRecording: boolean`
- `progress: RecordingProgressSource` — a source of `{ duration: number; peaks: (Int8Array | Int16Array)[] }` (seconds elapsed; one peaks entry per channel, growing live). Published once per animation frame while recording; the hook does not re-render for it. After a stop, `duration` is the recorded buffer's length
- `audioBuffer: AudioBuffer | null` — set after `stopRecording()` resolves, and when a take ends by itself (microphone unplugged, component hidden mid-take)
- `startRecording: () => Promise<boolean>` — resolves `true` when the capture pipeline actually started (`false`: no stream, already recording, worklet failure, or no click where the browser lets no audio start without one: `error.name` is `NotAllowedError`); check it before starting synchronized playback
- `stopRecording: () => Promise<AudioBuffer | null>` — awaits the worklet's final flush before resolving, so the last samples are never dropped
- `error: Error | null`

##### `useRecordingProgress(progress, options?)`

A recording's `{ duration, peaks }` as React state, at most `options.updateRate` times a second (default: `10`). Use it for slow displays such as an elapsed-time label. Pass the `progress` source itself to `<WaveformRecordingPreview recordingState>` (from `@dawcore/react/web-audio`, a child of `<WaveformTracks>`) for the live preview.

##### `useMicrophoneLevel(stream, options?)`

Sample-accurate VU metering via a separate meter AudioWorklet — independent of `useRecording`, so it works before recording starts.

**Parameters:**

- `stream: MediaStream | null`
- `options?: UseMicrophoneLevelOptions`
  - `updateRate?: number` — Hz (default: `60`)
  - `channelCount?: number` (default: `1`)

**Returns (`UseMicrophoneLevelReturn`):**

- `meter: MeterSource` — a source of `{ levels: number[]; peakLevels: number[]; rmsLevels: number[] }`, per channel, normalized 0–1. Stable identity; the hook does not re-render as levels change. Read it with `<SegmentedVUMeter meter={meter} />`, `useMeterLevels(meter)`, or `meter.subscribe(callback)` / `meter.getSnapshot()`
- `resetPeak: () => void` — clears held peak indicators, e.g. on device switch
- `error: Error | null`

##### `useIntegratedRecording(arrangement, selectedTrackId, options?)`

Batteries-included hook: wires `useMicrophoneAccess` + `useMicrophoneLevel` + `useRecording` together and adds the finalized recording to the arrangement's track as a new `AudioClip`, with one `arrangement.updateTrack()` (one undo step). It keeps no copy of the tracks: it reads the arrangement when a take starts and when it ends. The provider that plays the arrangement announces the end of a take and the hook's `error` to a screen reader ([guide](https://naomiaro.github.io/waveform-playlist/docs/react/guides/screen-readers)): show the error without a `role="alert"` of your own.

**Parameters:**

- `arrangement: Arrangement` (from `@waveform-playlist/engine`; `useCreateArrangement` of `@dawcore/react/web-audio`), `selectedTrackId: TrackId | null` (the track the next take is recorded onto)
- `options?: IntegratedRecordingOptions`
  - `audioConstraints?: MediaTrackConstraints`
  - `channelCount?: number` (default: `1`)
  - `samplesPerPixel?: number` — the zoom of the live preview's peaks while no provider plays the arrangement (default: `1024`); under `WebAudioProvider` they follow its zoom

**Returns (`UseIntegratedRecordingReturn`):** recording state (`isRecording`, `recordingTrackId`: the track the running take was started on, `null` when none is running; `recordingClipName`: the `clipName` it was started with, `null` without one or when none is running; `recordingStartSample`: where it began, in samples at the provider's rate, `null` when none is running; pass it to the preview as `recordingState.startSample`), the two live sources (`meter`: microphone levels; `progress`: the take's elapsed time and per-channel preview peaks), microphone state (`stream`, `null` while no microphone is open, `devices`, `hasLabels`, and `selectedDevice`: the id the open stream reports, `null` while no microphone is open; `'default'` in Chromium for the default microphone), controls (`startRecording({ clipName? })` — resolves `true` when capture actually started, `false` with `error` set when the take is refused, `stopRecording`, `requestMicAccess`, `changeDevice`), a combined `error`, and `lostTake` (type `LostTake`): the audio of a take that is on no track, with its place, set together with `error` and `null` again from the next start.

**Recording into a `@dawcore/react` playlist:** nothing to wire: the hook adds the take to the arrangement (`arrangement.takes`), and the provider reads it there. A take starts at rest, at the cursor: while the playlist plays `startRecording()` is refused and playback goes on. The track of a take cannot be removed until the take is saved (`arrangement.removeTrack()` throws; `<TrackRemoveButton />` and `<ClearAllButton />` are unavailable). It cannot be paused (`<PlayPauseButton />` is unavailable): Space, `pause()`, Stop, Escape, `stop()` and `stopRecording()` all end and save it, stop the playback that runs with it, and return the cursor to where the take began. The playhead cannot be moved during a take and a loop does not wrap. The recorded-over track plays muted for the take (punch-in replaces what it holds) while its own mute stays as it is; its built-in `<TrackMuteButton />` is unavailable (`aria-disabled="true"`) and `useTrack().isRecording` is true for it. For an overdub, call `play()` once `startRecording()` has resolved `true`, not before it. `play()` does nothing before the playlist's first ready.

#### Types

`MicrophoneDevice`, `RecordingOptions`, `UseRecordingReturn`, `UseMicrophoneAccessReturn` are all exported from the entry for consumers building their own UI around these hooks.

### Architecture

```
getUserMedia → MediaStream
                    ↓
   MediaStreamSource (shared global AudioContext)
                    ↓
    AudioWorklet Processors (from @waveform-playlist/worklets)
    - recording-processor: captures raw PCM per channel
    - meter-processor: sample-accurate peak/RMS
                    ↓
        Main Thread (React Hooks)
          - Accumulates audio data per channel
          - Generates live peaks incrementally
          - Updates VU meter state
                    ↓
   Final AudioBuffer (after stopRecording's stop-handshake)
```

Each hook creates its own `MediaStreamSource` from the shared context rather than reusing one across hooks — required for Firefox, which throws if source and destination nodes come from different context instances.

### Browser Support

- Chrome 66+
- Firefox 76+
- Edge 79+
- Safari 14.1+

Requires HTTPS or localhost for microphone access.

## Spectrograms: `@dawcore/react/spectrogram`

A provider and UI for rendering tracks as FFT spectrograms: color-mapped time-frequency plots instead of (or alongside) the time-domain waveform. [`@dawcore/spectrogram`](https://www.npmjs.com/package/@dawcore/spectrogram), a dependency of this package, owns the FFT computation, the Web Worker and the chunked rendering; this entry supplies the React layer: mount `<SpectrogramProvider>` inside `<WebAudioProvider>`.

### Features

- **Per-track FFT spectrograms** rendered from the real `AudioBuffer` — no separate analysis step
- **Render-mode switching** per track — `'waveform'`, `'spectrogram'`, or `'both'` (waveform on top, spectrogram below)
- **Six built-in color maps** (`viridis`, `magma`, `inferno`, `grayscale`, `igray`, `roseus`) plus custom `[r, g, b]` palettes
- **Five frequency scales** — linear, logarithmic, mel, bark, erb
- **Drop-in settings UI** — `<SpectrogramSettingsModal>` (FFT size, hop size, window function, gain/range, frequency bounds) and `spectrogramMenuItems()`, a function that returns the render-mode and settings items for a `TrackMenu` (`@dawcore/react/ui`). Under the provider, the default track controls of `@dawcore/react` show that menu already (`<TrackMenuButton />` in a panel you compose; `useTrack().setRenderMode()` and `.openSpectrogramSettings()` in your own)
- **Viewport-aware rendering** — a Web Worker pool computes the visible chunks first, then a scroll buffer, then the rest in the background, so long timelines stay responsive

### Usage

Put `<SpectrogramProvider>` inside `<WebAudioProvider>`, around the view, and set a track's `renderMode`:

```tsx
import { WebAudioProvider, Waveform, useCreateArrangement } from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';
import { audioTrack } from '@waveform-playlist/core';
import { SpectrogramProvider } from '@dawcore/react/spectrogram';

function MyEditor() {
  const createAdapter = useToneAdapter();
  const arrangement = useCreateArrangement(() => [
    audioTrack({ src: '/audio/vocals.opus', name: 'Vocals', renderMode: 'spectrogram' }),
  ]);

  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
      <SpectrogramProvider config={{ fftSize: 2048, frequencyScale: 'mel' }} colorMap="viridis">
        <Waveform />
      </SpectrogramProvider>
    </WebAudioProvider>
  );
}
```

`<SpectrogramProvider>` has a config and a colour map for every track. A track's own `renderMode` says how it is drawn, its `spectrogramConfig` counts for the fields it gives (the provider's for the rest), and its `spectrogramColorMap` takes the place of the provider's. At runtime the track menu changes the render mode and the settings dialog it opens changes the config and colour map, in the arrangement (each change an undo step). `<SpectrogramSettingsModal>` used on its own changes nothing: it hands the result to its `onApply`.

Guide: [Spectrogram](https://naomiaro.github.io/waveform-playlist/docs/react/guides/spectrogram) (the `SpectrogramConfig` reference, color maps, frequency scales, and the Web Components equivalent).

## Examples & Documentation

- [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/) — guides, API reference, and live examples
- [Basic Usage guide](https://naomiaro.github.io/waveform-playlist/docs/react/getting-started/basic-usage) — walkthrough of the provider pattern
- [`examples/media-element-player`](https://github.com/naomiaro/waveform-playlist/tree/main/examples/media-element-player) — `MediaElementProvider` starter (`pnpm example:media-element`)

## License

MIT
