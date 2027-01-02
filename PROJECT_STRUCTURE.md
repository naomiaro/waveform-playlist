# Project Structure

## Overview

Waveform-playlist is a **monorepo** organized with pnpm workspaces. It's a multitrack Web Audio editor and player with canvas-based waveform visualizations.

**Stack:** React + Tone.js + styled-components (`@dawcore/react`); Lit Web Components + native Web Audio (`@dawcore/components`); the framework-agnostic core, engine and audio backends under both (`@waveform-playlist/*` and the other `@dawcore/*` packages)

## Monorepo Structure

```
waveform-playlist/
├── packages/              # Workspace packages (modular architecture)
│   ├── core/              # Core types and interfaces
│   ├── dawcore/           # Web Components (Lit) — framework-agnostic DAW UI (@dawcore/components)
│   ├── dawcore-faust/     # @dawcore/faust — in-browser Faust DSP → WAM compilation
│   ├── dawcore-midi/      # @dawcore/midi — framework-agnostic MIDI parsing, loadMidiTracks and addMidiTracks (optional peer of dawcore)
│   ├── dawcore-spectrogram/  # Framework-agnostic FFT computation, worker, viewport orchestrator
│   ├── dawcore-wam/       # @dawcore/wam — WAM 2.0 plugin hosting (host, loader, GUI, library, transport bridge)
│   ├── engine/            # Framework-agnostic timeline engine
│   ├── media-element-playout/  # Audio playback (HTMLAudioElement, no Tone.js)
│   ├── playout/           # Audio playback (Tone.js wrapper)
│   ├── react/             # @dawcore/react — the React package: providers, hooks, components (nine entries)
│   │   └── src/
│   │       ├── ui/           # entry /ui: reusable React UI components and the theme (incl. SegmentedVUMeter)
│   │       ├── annotations/  # entry /annotations: annotation components
│   │       ├── recording/    # entry /recording: audio recording hooks (no UI components)
│   │       └── spectrogram/  # entry /spectrogram: React Provider + UI for spectrograms (computation/worker in @dawcore/spectrogram)
│   ├── transport/         # @dawcore/transport — native Web Audio transport (clock, scheduler, clip player)
│   ├── webaudio-peaks/    # Waveform peak generation
│   └── worklets/          # Shared AudioWorklet processors (metering, recording) and the peaks worker
│
├── examples/              # Standalone Vite example apps (decoupled from package builds)
│   ├── dawcore-native/    # Web Components + NativePlayoutAdapter (basic, multiclip, effects, record, …)
│   ├── dawcore-tone/      # Web Components + TonePlayoutAdapter (Tone.js backend, MIDI, SoundFont)
│   ├── dawcore-wam/       # WAM 2.0 plugins end-to-end (library picker, GUIs, Faust compilation, export)
│   ├── faust-precompiled/ # Shared sources of the precompiled-Faust demo pages (no server of its own)
│   ├── tone-transport/    # Shared sources of the Tone.js Transport demo pages (no server of its own)
│   ├── media-element-player/  # React MediaElementProvider starter (no Tone.js/playout deps)
│   └── react-starter/     # React WebAudioProvider starter on the Tone.js engine
│
├── debug/                 # Standalone reproductions and debug apps
│   ├── tonejs/            # HTML reproductions of upstream Tone.js bugs
│   ├── standalone-midi/   # Vite+React app for isolating rendering bugs
│   └── standalone-multi-clip/  # Vite+React multi-clip debug app
│
├── e2e/                   # Playwright end-to-end tests
├── scripts/e2e/           # check-areas.mjs (`pnpm test:areas`): the area tags of the Playwright suite and the pages its specs open, against e2e/areas.ts; unit tests run with `node --test`
├── scripts/release/       # Used by .github/workflows/publish-next.yml: check-version-run.mjs (also `--stable`, by hand at a stable release), apply-version-bump.mjs, publish-next.mjs, workspace.mjs (shared), ranges.mjs (reads the hand-written peer ranges, sets `>=floor <ceiling-0`; shared with scripts/build/)
├── scripts/build/         # install-specs.mjs: what the install hints of `@dawcore/react` and dawcore name (peer ranges as published; a caret on the version built with for a hand-written range on a package under packages/ when the caret lies inside it, or for a package not peered on), a tsup and vitest define (`__INSTALL_SPECS__`); docs-base.mjs: which docs site (stable or next) the messages of `@dawcore/react` link, from the package's version (`__DOCS_BASE__`; the website defines it from `DOCS_CHANNEL`); docs-links-check.mjs: the checks of `@dawcore/react`'s docsUrl test (no written-out URL, every linked page and heading exists)
│
└── website/               # Docusaurus documentation site
    ├── src/
    │   ├── components/examples/  # React example components
    │   │   ├── MinimalExample.tsx
    │   │   ├── StemTracksExample.tsx
    │   │   ├── StereoExample.tsx
    │   │   ├── EffectsExample.tsx
    │   │   ├── FadesExample.tsx
    │   │   ├── NewTracksExample.tsx
    │   │   ├── MultiClipExample.tsx
    │   │   ├── AnnotationsExample.tsx
    │   │   ├── RecordingExample.tsx
    │   │   ├── RecordingControls.tsx         # Recording UI helper (not an example)
    │   │   ├── BeatsAndBarsExample.tsx       # BPM, time signature, snap-to-grid, grid toggle
    │   │   ├── MidiExample.tsx               # MIDI playback with piano roll
    │   │   ├── FlexibleApiExample.tsx
    │   │   ├── StylingExample.tsx
    │   │   ├── WaveformDataExample.tsx       # BBC peaks demo
    │   │   ├── MediaElementExample.tsx       # HTMLAudioElement streaming
    │   │   ├── MirSpectrogramExample.tsx     # Spectrogram visualization
    │   │   ├── MobileAnnotationsExample.tsx  # Mobile-optimized annotations
    │   │   ├── MobileMultiClipExample.tsx    # Mobile-optimized multi-clip
    │   │   ├── WcBasicExample.tsx            # Web Components (<daw-editor>) basic
    │   │   └── WcMulticlipExample.tsx        # Web Components multi-clip
    │   ├── pages/examples/       # Example page wrappers
    │   ├── hooks/                # Docusaurus-specific hooks
    │   │   └── useDocusaurusTheme.ts
    │   └── theme/                # Theme customizations
    │       └── Root.tsx          # Radix Themes provider
    ├── static/media/audio/       # Audio and peaks files
    │   ├── *.mp3                 # Audio files
    │   └── *-8bit.dat            # BBC pre-computed peaks
    └── docusaurus.config.ts      # Webpack aliases for workspace packages
```

## Package Descriptions

### 🎯 Core Packages

#### `@waveform-playlist/core`

- **Purpose:** Core TypeScript interfaces, types, and utilities
- **Exports:** AudioClip, MidiClip, TrackClip, ClipTrack, Timeline interfaces, factory functions, clip time helpers, dB/beats utilities, the rulers of both editors, viewport arithmetic, clip snaps, keyboard shortcuts
- **Dependencies:** None (pure types and math)
- **Used by:** All other packages
- **Utilities:**
  - `clipTime.ts` — the clip-time grid: `CLIP_TIME_UNITS_PER_SECOND`, `MIN_CLIP_DURATION_SECONDS`, `clipTimeUnits`, `clipTimeSeconds`, `clipEndUnits`, `clipDurationUnits`, and the two derivations of sample counts, `clipTimelineSamples` (a view's or an engine's rate) and `clipSourceSamples` (a buffer's or the peaks' rate)
  - `endlessTimeline.ts` — `endlessTimelineEnd(reach, visible)`: where a multitrack timeline is drawn to past what it holds, one to two visible widths past the reach (the further of the visible right edge and the playhead), in steps of one visible width. Unit-free (seconds or pixels); both editors draw to the larger of it and what the timeline holds
  - `ids.ts` — `TrackId`, `ClipId` and the one id generator (`createTrackId`, `createClipId`, `createAnnotationId`)
  - `clipTimeHelpers.ts` — `clipPixelWidth` (the pixel width of a clip from its samples of the view)
  - `dBUtils.ts` — `dBToNormalized`, `normalizedToDb`, `gainToNormalized` (dB ↔ 0-1 conversions for VU meters)
  - `valueSource.ts` — `ValueSource<T>` (`subscribe` + `getSnapshot`), `createValueSource()`, `MeterLevels`/`MeterSource`, `RecordingProgress`/`RecordingProgressSource`, `silentMeterLevels()` (values that change ~60 times a second and are kept out of UI state)
  - `annotations/store.ts` — `createAnnotationStore(initial?, { beforeChange? })`, `AnnotationStore`, `AnnotationStoreOptions`: the one owner of the annotations, which both React providers take as `annotationStore` (#867). `set` / `update` apply before they return; every list is put in time order and validated (finite numeric `start`/`end` and beats, unique ids, and the rules of `listRules.ts`; a `TypeError` otherwise); `beforeChange(next, current)` accepts, refuses or adjusts each change; `updateAnnotationsIfValid(store, fn)` is one `update` that returns the rule broken instead of throwing (the editors' own edits use it and warn). `annotations/devFreeze.ts` (not exported) freezes what it holds outside production builds
  - `annotations/listRules.ts` — the rules a list of annotations follows (#960): every time in range (`isAnnotationTime`: from 0 to under the clip-time limit on the grid; a given beat 0 or more), one kind (`isBeatBasedAnnotation`: both beats), none ending before it starts, no overlap; a list in beats judged on its beats, a seconds list on the clip-time grid. `compareAnnotationOrder` (the store's order: start, then end, judged on beats or seconds), `annotationEntryProblem`, `annotationListProblem` (internal: the store's), `annotationProblemMessage`, `changedBeatBasedAnnotation` and `changedDerivedSeconds` (what an action button of React's list may not change, without a tempo and with one), `AnnotationProblem`, `AnnotationTimeField`. dawcore's `<daw-annotation-track>` judges its entries and requests with them.
  - `mixerGesture.ts` — `createMixerGesture()`, `MixerGesture`: the gesture id of one mixer control, so that a fader drag is one undo step of the engine's mixer setters (#843). In core, not the engine, so dawcore's `<daw-editor>` can use it and keep its engine import lazy
  - `sliderTouch.ts` — `followSliderTouch(input, press)`, `SLIDER_TOUCH_ACTION`: a finger that scrolls from a range input leaves its value; every slider of both editors and of the WAM parameter panel uses it
  - `holdFocus.ts` — `holdFocus(doc, isMoved)`: gives the focus back to an element that lost it by being moved in the DOM (a dragged clip or track in React, a track reorder in dawcore)
  - `focusAfterRemoval.ts` — where the focus goes when its item is removed: `focusAfterRemoval(focusedId, before, after)`, `createRowFocus(isDragged?)` (the rows of track controls of both editors), `ignoreHeldEnter(event)`
  - `annotations/bounds.ts` — `applyAnnotationBounds(current, changes)`, `AnnotationBoundsChange`: writes `start`/`end` by id, keeps everything else, returns `current` when nothing changes (what the tempo sweep writes)
  - `annotations/edgeMove.ts`, `edgeDrag.ts`, `edgeTypes.ts`, `edgeMerge.ts` (internal) — how a boundary key (`moveAnnotationEdge`) and an edge drag (`moveAnnotationEdgeDrag` and the functions of its record, `AnnotationEdgeDrag`) move an annotation's edge, in seconds or beats; React's hooks and dawcore's track and drag handler run them
  - `annotations/sameList.ts` (not exported) — whether two lists hold the same content; when a rule adjusted a change back to that, the store tells nobody
  - `annotations/secondsSweep.ts` — `createAnnotationSecondsSweep(options)`: the seconds of beat-based annotations at the tempos of the song; both React providers and `<daw-editor>` run it
  - `annotations/lookup.ts` — `createAnnotationLookup()`, `AnnotationLookup`: per-frame lookups for a playback loop, `atTime` (the annotation the playhead is in: `start <= time < end`, the first in list order) and `byId`, cached against the array's identity. Both React providers and dawcore's annotation lane and list find the playing annotation with it
  - `annotations/playEnd.ts` — `annotationPlayEnd()`: where a running play of an annotation ends, the end the annotation has now; both React providers and `<daw-editor>` call it
  - `annotations/formatTime.ts` — `formatAnnotationTime(seconds)`: the time both annotation lists print (React's `AnnotationText` and the `formatTime` of its custom rows, dawcore's `<daw-annotation-list>`), `formatRulerTime(seconds, 3)`
  - `annotations/widgetKeys.ts` — the keys of the two annotation widgets of both editors, the lane (a `listbox`) and the list (a `grid`), which act only while focus is in one of them: `annotationWidgetAction` (the action a key press means, or `null`), `annotationIndexAfter` (where a navigation key moves the Tab stop), `annotationRowKey` (F2 / Escape in a list row), `annotationFocusAfterChange` (focus after a rename or a removal), `annotationBoxName` (a box's accessible name), `DEFAULT_ANNOTATION_WIDGET_LABEL`, `AnnotationWidgetState`
  - `dragThreshold.ts`, `mainButton.ts`, `touchHold.ts`, `timelinePointer.ts` — the start of a drag in both editors: how far a press moves first (`isPastDragThreshold`), which `mousedown` is a press (`isMainButtonPress`, for the React parts that follow mouse events), how long a finger holds with the touch option (`TOUCH_HOLD_DELAY`, `leavesTouchHold`, `TOUCH_HOLD_ACTION`) and when the held item moves (`movesHeldItem`), and where a snapped press or drag on the timeline is (`timelinePointerPosition`)
  - `drawnScale.ts` — `drawnScaleY(element)`, `drawnScaleX(element)`: pixels of the viewport in a CSS pixel of an element (a `zoom` or a scale around it; not for a rotated one)
  - `trackReorder.ts` — the geometry of a track reorder drag in both editors: `trackDropIndex` (the index a drop gives), `trackDragAnchorOffset`, `applyTrackOrderPreview` and `computeTrackLayout` (where every row is drawn during and after it)
  - `edgeScroll.ts` — the scroll of the page, or of a box around what is dragged, while the pointer is near one of its edges: `createEdgeScroll`, and the two numbers the React editor gives dnd-kit; `drawnParent.ts` (internal) is the parent of an element as drawn, through slots and shadow roots
  - `clipBoundaryLook.ts` — the widths of a clip's trim handle, with and without the touch option, and of the line it draws, in both editors
  - `shortcutsFirst.ts` — `registerShortcutsFirst` / `takenByShortcutsFirst` (`TakesKeyFirst`): the checks that take a key press before the annotation widgets' keys (the app's own shortcuts, Stop while playing or recording); React's `<KeyboardShortcuts>` and `usePlaybackShortcuts` and dawcore's `<daw-keyboard-shortcuts>` register one for their own editor while mounted, and a widget asks its own editor's; a `WeakMap` by editor (the `<daw-editor>`, or the React provider's `currentTimeRef`) on `globalThis`, so two copies of core share it
  - `utils/meterLevels.ts` — `readMeterMessage()` (one meter-worklet message → `MeterLevels`; shared by `useOutputMeter` and `useMicrophoneLevel`)
  - `beatsAndBars.ts` — `PPQN` (192), `ticksPerBeat`, `ticksPerBar`, `ticksToSamples`, `samplesToTicks`, `snapToGrid`
  - `viewport.ts` — the viewport arithmetic of virtual scrolling, shared by both editors and the spectrogram: `calculateViewportBounds`, `shouldUpdateViewport`, `initialViewportWidth` (the container width before the first measurement; `SERVER_WINDOW_WIDTH` where there is no window, which the `ui` entry's server render uses too), `initialVisibleRange` (the range before the first scroll measurement: 2.5 window widths from 0), `visibleChunkRange` (the first and last chunk in a range, with floor and ceil, no loop), `getVisibleChunkIndices`, `VIEWPORT_OVERSCAN` (1.5), `VIEWPORT_SCROLL_THRESHOLD` (100 px). Each function's work is bounded by the visible range, never by the total width
  - `rootFontSize.ts` — `rootFontSizePx()` and `observeRootFontSize(callback)`: the root font size the rulers of both editors space their labels by, and one page-wide observation of its changes (a hidden 1rem element under a `ResizeObserver`); dawcore's `RootFontSizeController` and the `ui` entry's `useRootFontSize` call it
  - `peakBars.ts` — the waveform bar drawing of both editors (the `ui` entry's `Channel`, dawcore's `<daw-waveform>`; both piano rolls draw their notes through `addBarToPath`): `barStep` (the step from bar to bar: `barWidth + barGap` rounded up, at least 1), `aggregatePeaks`, `scalePeakByGain`, `calculateBarRects` (a bar over its peaks' real range), `addBarToPath` (a rounded rectangle, square without `ctx.roundRect`), `calculateFirstBarPosition`, `WaveformDrawMode`
  - `selectionPlay.ts` — `isSelectionPlay`, whether a play is the highlighted selection being played, and `storedSelection` / `newSelectionPlayEnd`, what a new selection stores and where a running play then ends, `selectionOrCursorPlay`, what the Play button and Space play, and `isClickRange`, whether a drag is too short to be a selection (both React providers and `<daw-editor>`)
  - `playback/` — the play state of a player (stopped, starting, playing, paused): `playTransition` (pure: what each event does) and `createPlayback` (its owner, over a `PlaybackPort`); both React providers, `<daw-editor>` and `<daw-player>` run on it
  - `announcements/` — what both editors say to a screen reader: the table of messages with the English texts (`text.ts`), when each is said and what takes its place (`announcer.ts`: `createAnnouncer`), times as words (`spokenTime.ts`)
  - `clips/` — the rules of the list of clips and of the panel that edits the selected one, for both editors: the keys (`shortcuts.ts`), how far a step goes (`step.ts`), the focus and the spoken names (`list.ts`), the panel's words (`controlsText.ts`) and its time fields (`typedTime.ts`)
  - `contextMenuClick.ts` — `isContextMenuClick`, a Mac's Ctrl+click, which plays no annotation in either editor
  - `peaksScale.ts` — `peaksScaleAtZoom` (the scale to cut peaks at when the audio is at another rate than the view), `fitPeaksToWidth` and `fitTakePeaks` (the cut fitted to a clip's or a running take's pixels), `finestZoomOfPeaks` (the finest zoom peaks of a scale can be drawn at), `peaksReachZoom`, `wantsGeneratedPeaks` and `peaksToDraw` (a clip's given peaks or those generated from its audio)
  - `givenPeaks.ts` — `usableWaveformData` (a clip's `waveformData` when it can be drawn from) and `warnClipsWithNothingToDraw` (the development warning of both editors about a loaded clip with nothing to draw from)
  - `sampleLine.ts` — the line through the samples that both editors draw at the closest zooms: `sampleLineZoom` (where), `generatedPeaksScale` and `sampleLinePeaks` (its peaks), `addSampleLineToPath` and `SAMPLE_LINE_STYLE` (its path)
  - `clipSegments.ts` — `ClipSegment` and `segmentPosition` (`segmentPixel`, the way back, is internal): a clip whose pixels are of different lengths (dawcore under a tempo that changes inside it), and the way from a pixel to its position
  - `tempoMap.ts` — `tempoOf` (seconds and beats of a `MusicalTime`, `SongTempo`) and `TempoMap` (seconds and ticks, for who counts ticks), with several tempos and ramps
  - `beatTime.ts` — the grid that beats are compared on: `BEAT_UNITS_PER_QUARTER` (322,560), `beatUnits`, `beatOfUnits`, `tickOfBeatUnits`, `beatProblem`
  - `musicalTime.ts`, `meterChanges.ts` — `MusicalTime`, `TempoChange`, `MeterChange` and their rules: `musicalTimeProblem`, `meterChangesProblem`
  - `beatNotation.ts` — `notationToBeats('8n.')`, `positionToBeat('2:1:0', musicalTime)`
  - `oldTicks.ts` — `warnOfOldTicks`: one warning for a clip or an annotation that still has its place in ticks
  - `midiClip.ts` — `createMidiClip` (a `NewMidiClip`, whose times may be missing), `validMidiNotes`, `assertMidiClipBeats`
  - `midiClipTime.ts` — where the notes of a MIDI clip are in time: `timedNotes` (their seconds at the song's tempos), `secondsAtBeat`, `clipAndNotesBeat`, `midiNotesEndBeat`
  - `noteBoxes.ts` — `beatPixels`: the pixel of a clip for a beat of its notes (`PixelAtBeat`); `placeNotes`: which notes a canvas of a piano roll draws, and where, for both editors
  - `audioPeaks.ts` — `cutAudioPeaks`: the exact bars (or, at the closest zooms, the samples) of a clip drawn from its audio, from generated peaks of 128 samples each and the audio's samples at the edges of a pixel; `audioBars` and `audioSamples` are its two halves
  - `drawnChannels.ts` — `drawnChannelCount`, how many channels a clip is drawn with (React's waveform and spectrogram)
  - `monoMix.ts` — `mixPeaksToMono`, the mono mix of a clip's channel peaks, which every view draws for a clip drawn with one channel
  - `exportChannels.ts` — `exportChannelCount`, the channels both editors' exports render with (two unless one is asked for)
  - `exportLength.ts` — how long both editors' exports are: the content, and with effects on until their tail is quiet (`exportEndFrame`, `cutExport`), or the caller's `duration` (`exportDuration`)
  - `drawnSizes.ts` — the sizes both editors draw with and their defaults (`DEFAULT_WAVE_HEIGHT` 100, `DEFAULT_CLIP_HEADER_HEIGHT` 24, `DEFAULT_BAR_WIDTH` 1, `DEFAULT_BAR_GAP` 0, `DEFAULT_ANNOTATION_LANE_HEIGHT` 32, `DEFAULT_TIMESCALE_HEIGHT` 30, `DEFAULT_EMPTY_TRACKS_HEIGHT` 200, `DEFAULT_PLAYHEAD_WIDTH` 1, `MAX_PIXELS`) and the rules for what can be drawn (`drawnPixels`, `isValidBarWidth`, `isValidBarGap`, and `WHOLE_PIXELS_RULE`, `WHOLE_PIXELS_OR_ZERO_RULE`, `POSITIVE_RULE`, `BAR_WIDTH_RULE`, `BAR_GAP_RULE`, `PLAYBACK_RATE_RULE` for `numberUnder`): React's `useResolvedViewOptions` and `<WaveformAnnotationBoxes>`, dawcore's waveform number specs and lane height; the timescale height is read by React's `<WaveformTimescale>` and `WaveformViewInfoContext`, dawcore's ruler band and `<daw-ruler>`; the empty tracks height by React's `<WaveformViewOptions emptyTracksHeight>` and dawcore's scroll-area `min-height` fallback
  - `playheadLook.ts` — how both editors draw the playhead line: its black or white edge (`playheadEdgeColor`, `playheadEdgeCss`, `PLAYHEAD_EDGE_WIDTH`) and its place and width in whole device pixels (`snapToDevicePixel`, `snapWidthToDevicePixel`)
  - `focusRing.ts` — the focus ring of both editors: its width (`FOCUS_RING_WIDTH`) and the ring drawn over a clip, an annotation box and the scroll area (`edgedFocusRingCss`), and how far a focused clip's name moves off it (`FOCUSED_CLIP_NAME_SHIFT`)
  - `trackButtonLook.ts` — how both editors dim an unavailable control, where its focus ring sits, and its smallest size
  - `followPlayhead.ts` — automatic scroll: `centrePlayhead` keeps the playhead still in the middle, and shifts the content by the part of a pixel the browser does not keep of the scroll position; `endCentring` takes the shift back
  - `htmlNumbers.ts` — how both editors read a number given as text: HTML's parsers (lenient and strict) and `numberUnder(given, rule)`; dawcore's number attributes and React's size options read through it
  - `positiveFinite.ts` — `isPositiveFinite`, the finite-and-above-0 check every package that depends on core calls (the worklets and the spectrogram worker keep their own: no core at run time there; transport's tempo-ramp curve checks a different rule, above 0 and below 1)
  - `viewDefaults.ts` — the view both editors start with: `DEFAULT_SAMPLES_PER_PIXEL`, `DEFAULT_ZOOM_LEVELS`, `DEFAULT_SAMPLE_RATE`
  - `shownValue.ts` — `shownValue(value)`: how every package's error messages and warnings name a refused value (a number as itself, a string as a string, an array by its first 10 parts then `… N more` (a nested array, or one that cannot be read, by its type), anything else by its type; never throws)
  - `selectedTrackLook.ts` — the widths of the mark both editors draw on the selected track (React's `SelectedTrackMark`, dawcore's `.selected-mark`).
  - `selectedTrackAbsence.ts` — the selected track id when an editor is shown again after it could not hear its arrangement; React's `useSelectedTrack` and `<daw-editor>`.
  - `toggleInput.ts` — whether an event's target is a checkbox or a radio button; both editors select a track after such a click, not during it.
  - `forcedColors.ts` — `FORCED_COLORS_QUERY` and `FORCED_SYSTEM_COLORS`: the system colour each part of both editors takes in forced colours (the canvases draw in it; the playhead, selection, loop region and grid line elements opt out of forcing and use it; React's SVG fades take it from a stylesheet rule). Each editor keeps its own subscription: the `ui` entry's `useForcedColors`, dawcore's `ForcedColorsController`.
  - `gridStripes.ts` — the timeline grid of both editors: `beatStripeRanges` (every other beat of each meter segment in a pixel range, through the caller's `pixelOf`)
  - `songGrid.ts` — `songGrid` (a song's tempos and time signatures as what the beats ruler, the stripes and a musical snap take, on an axis: both editors' one source for all three), `timeGrid` (the same for minutes and seconds) and `meterUnits` (time signatures in units of the beat grid, both editors). `utils/beatLines.ts`, internal: which lines are drawn where a song of several tempos has its beats too close
  - `timelineAxis.ts` — `TimelineAxis`: where the times and beats of a song are drawn at one zoom, for both editors; `timeAxis`, the kind that spaces time evenly
  - `beatsAxis.ts`, `tempoSteps.ts` — `beatsAxis`, the kind that spaces bars evenly; no other source file imports them, so that only an app that names `beatsAxis` has them in its bundle
  - `segmentPeaks.ts` — the peaks of a clip under a changing tempo on even bars, cut and drawn in stretches, for both editors
  - `drawnFades.ts` — `drawnClipFades`: the widths a clip's fades are drawn in, for both editors
  - `trackControlText.ts` — `DEFAULT_TRACK_CONTROL_TEXT` (the English texts of a track's controls, both editors), `trackControlName` (`Mute, Vocals`), `callTextFunction` (an app's text function, with a fallback on a throw or a non-string), `readableText` (the text trimmed; a blank one is no text) and `shownTrackName` (the untitled word for an empty or blank track name)
  - `utils/timeRuler.ts` — the time ruler of both editors: `timeRulerSteps(pixelsPerSecond, sampleRate)` (the major, minor and minorMinor steps of a zoom as fractions of seconds, from a table keyed by pixels per second, never under one sample), `formatRulerTime` (`m:ss`, `h:mm:ss`), `computeTimeTicks` (the ticks and drawn labels in a pixel range), types `RulerStep`, `TimeRulerSteps`, `TimeTick`, `TimeTickParams`
  - `utils/rulerTickStyle.ts` — how both rulers draw a tick: `rulerTickHeight(type, height)` (major full, minor half, minorMinor a quarter) and `RULER_MINOR_TICK_ALPHA` (0.6)
  - `utils/beatRuler.ts` — the beats ruler's tiers: `beatRulerSteps(pixelsPerBeat, numerator)` (`BeatRulerSteps`), and the ticks and labels of one meter segment in a range (internal, `segmentTicks`)
  - `utils/musicalTicks.ts` — `computeMusicalTicks` (the beats ruler's ticks in a pixel range, segment by segment over the meter entries), `meterSegmentsInRange` (those segments in a tick range; the grid stripes, `beatStripeRanges`, read them too), `snapToTicks`, `ticksToBarBeat`, `SnapTo` (the one snap value of both editors: musical values, time values, `'smart'`, `'off'`), `TickType`, `MusicalTick`
  - `utils/gridSnap.ts` — `snapTickToGrid`, and internal: the two lines of a musical value around a tick and the nearer of two on the timeline drawn
  - `utils/rulerLabels.ts` — (internal) the width rule both rulers thin their labels with: characters × `labelCharWidth` plus padding
  - `utils/snap.ts` — the snaps of both editors, for every `SnapTo` value: `snapTick` (a position in ticks: a musical value through `snapTickToGrid`, `'smart'` on the beats ruler's drawn step), `snapTickLine` (the same line, or `null` where there is no grid) and `snapSample` (a position in samples: time values through `snapSampleToStep`, musical values through ticks with a `SnapTempo`), `constantTempo`; and `snapSampleToStep` (a ruler step, through the tick's index, so it lands on the ruler's ticks) and `snapSampleToBeats` (the musical grid at one bpm), to compose a snap of one's own
  - `utils/snapValues.ts` — the list of snap values for both editors: `SNAP_TO_VALUES`, `isSnapTo`, `isTimeSnap`, `isMusicalSnap`, `snapsInTicks`
  - `utils/tempoMeterRules.ts` — the tempo and meter rules of both editors and `@dawcore/transport`: `isValidTempo` and `tempoProblem` (1 to 1000 bpm), `meterProblem` (a whole numerator 1-32 over a power of 2 up to 32, a beat of whole ticks at the ppqn), `meterEntriesProblem` (whole ticks from 0, increasing, each change on a bar line of the meter before it)
  - `fetchArrayBuffer.ts` — `fetchArrayBuffer(url, { signal, stallTimeout })`: the fetch every fetch of the library goes through, except `probeRangeSupport` (a timer of its own): audio, peaks, MIDI, SoundFonts, WAM manifests and descriptors (a WAM plugin's module `import()`, an AudioWorklet module's `audioWorklet.addModule(url)` and an `<audio>` element's source are not fetches of the library); a request that receives no data for `stallTimeout` (30 s by default) fails with an `Error` named `TimeoutError`
  - `fetchPeaksFile.ts` — `fetchPeaksFile(src, options)`: a peaks file through `fetchArrayBuffer`, a `.dat` path as bytes, anything else as a JSON object (core does not depend on `waveform-data`); at most two at once on the page, through `fetchQueue.ts`
  - `fetchQueue.ts` — `createFetchQueue(concurrency)`: a first-in, first-out limit on fetches running at once; a waiting call whose signal aborts rejects without starting. Internal (not in the package entry)
  - `timeLimits.ts` — `DEFAULT_STALL_TIMEOUT`, `isTimeLimit`, `assertTimeLimit`, `timeoutError`, `followSignal`: the time limits on a load, shared by the stall limit and the engine's `sourceTimeout`
  - `utils/withTake.ts` — `withTake(track, take, tracks)` (`TrackWithTake`): a take added to the track it was recorded onto, the one implementation of both editors (React's `useIntegratedRecording`, dawcore's `addRecordedClip`): `carveTrackClipRange` with every clip id of the arrangement and the take's as `takenIds`, the take last, the dropped tails as `removedClips`
  - `utils/abort.ts` — `isAbortSignal` (a duck test) and `refuseSignalAsOptions`: the `TypeError` every call that takes its signal in an options object (the loaders, `<daw-editor>`'s `addTrack`, `addClip` and `loadFiles`) gives for a signal passed where its options go
  - `sourceLabel.ts` — `sourceLabel(src)`: what an error message calls a source (a URL without its query, fragment and credentials)
  - `workers/` — `startSourceWorker` (a worker from script text; its `blob:` URL kept until the worker's first message, error or terminate) and `workerErrorText`: used by `@dawcore/transport`'s timer and by the peaks worker in `@waveform-playlist/worklets` (`src/peaks/`)
  - `probeRangeSupport.ts` — `probeRangeSupport(url, fetchImpl?, { stallTimeout })`: whether a server answers range requests, `'unknown'` when no response starts in time
  - `keyboard.ts` — `KeyboardShortcut` type, `handleKeyboardEvent()` (matches event to shortcut array)
  - `shortcuts.ts` — the built-in key bindings of both editors (`DEFAULT_*_SHORTCUTS`), `bindShortcuts`, `remapBindings`, `remapUndoBindings`, the shortcut map types
  - `clipFades.ts` — `scheduleClipFades(param, schedule)`, `ClipFadeSchedule`: a clip's fade envelope on its gain `AudioParam` for one start of its source (curve types, a start mid-clip, the fade-out at the clip's own end, a clip played at a `rate`); `scheduleLiveClipFades(param, context, schedule, clipLabel)`: the same for a player on a live context. The offline exports (dawcore's `exportAudio()`, React's `useExportWav`) call the first; the players (transport's `ClipPlayer`, playout's `ToneTrack`, `MediaElementTrack`) call the second
  - `clipHandover.ts` — `isSameClipSound(a, b)`, `clipHandoverTime(context)`, `playsToHandover(…)`, `clipJoinTime(join)`: an edit of a track that plays, for transport's `ClipPlayer` and playout's `ToneTrack`: which clips play on, and when the sources of the others are exchanged
  - `fadeTypes.ts` — `FADE_TYPES`, `isFadeType`: the four fade curve types; `DEFAULT_FADE_TYPE`: the curve of a fade with no type (logarithmic), read by every player, the export and the fade drawing; `fadeProblem`: the one rule of a playable clip fade, which the arrangement (so both editors) and the media element player apply (#489)
  - `spectrogramSettings.ts` — `trackSpectrogramConfig`: a track's own spectrogram config over the shared one, for both editors
  - `trackView.ts` — `changeTrackView`: a change of how a track is drawn, for both editors; `isSameTrackView`, for the engine's history
  - `spectrogramLayers.ts` — `SpectrogramLayers`: which pictures of a trimmed spectrogram clip are shown, and where, until the new one is drawn; for `SpectrogramChannel` and `<daw-spectrogram>`
  - `spectrogramCanvasId.ts` — the `SpectrogramCanvasRegistration` type (what a spectrogram canvas registers with; declared here once, for the `ui` and `spectrogram` entries and the providers) and `buildSpectrogramCanvasId()`/`parseSpectrogramCanvasId()`: the canonical `${clipId}-ch${channelIndex}-chunk${chunkIndex}` canvas-ID contract (with `@${viewNumber}` after it for a canvas of a numbered view; React's views number every canvas, so ids end `@1` even with one view), single-sourced here (zero-dependency, already a dependency of every producer/consumer) so `@dawcore/react/spectrogram`, `@dawcore/spectrogram`, and the `<daw-spectrogram>` element can't drift on the format (#560)

**Important Architectural Decision: Clip Times Are Seconds, Compared on One Grid**

A clip holds **seconds** and no sample rate, so it means the same on every machine:

```typescript
interface AudioClip {
  readonly id: string;
  readonly audioBuffer?: AudioBuffer;
  readonly start: number; // Position on the timeline (seconds)
  readonly startBeat?: number; // Position in quarter notes (places the clip on a track in beats)
  readonly duration: number; // How much of the audio plays (seconds)
  readonly offset: number; // Where in the audio playing starts (seconds)
  readonly sourceDuration: number; // Length of the whole source (seconds)
  // ... every field readonly: an edit makes a new clip
}
```

- Clip times are compared in whole units of one grid (`clipTime.ts`: `clipTimeUnits`, 282,240,000 units per second, which every common sample rate divides). An edit computes in units and stores the result, so clips that touch keep touching.
- A sample count is derived where one is needed, at the rate of the thing being indexed: `clipTimelineSamples(clip, rate)` for a timeline at a view's or an engine's rate, `clipSourceSamples(clip, rate)` for the clip's own buffer or peaks.
- Audio clips are made with `createClipFromSeconds()` or `createClipFromBeats()`, MIDI clips with `createMidiClip()`. A `MidiClip` has `midiNotes` (in quarter notes) in place of the audio, the gain and the fades, and its start, length and offset in beats (`startBeat`, `durationBeats`, `offsetBeats`), from which the arrangement works out its seconds; `TrackClip` is either of the two.

**Location:** `packages/core/src/types/clip.ts`

#### `@waveform-playlist/webaudio-peaks`

- **Purpose:** Generate waveform visualization data from audio buffers
- **Exports:** Peak data structures, peak generation functions
- **Key concept:** Converts AudioBuffer → peak data for canvas rendering
- **Dependencies:** Core

#### `@waveform-playlist/engine`

- **Purpose:** Framework-agnostic timeline engine — stateful `EditorEngine` class with event emitter
- **Architecture:** Three layers — pure operations functions, the arrangement (owner of the tracks, the mix and the undo history), and the stateful class that plays an arrangement
  - `operations/clipOperations.ts` — Drag constraints, boundary trim, split, and where a clip is after an edit (`timesAfterMove`, `timesAfterTrim`)
  - `operations/midiClipOperations.ts` — The same rules for a MIDI clip, judged in beats
  - `operations/timelineOperations.ts` — Duration, zoom, seek
  - `arrangement/index.ts` — `createArrangement()` and the public arrangement types
  - `arrangement/types.ts` — `Arrangement` (tracks, mix, history, the running takes (`takes`, `addTake`) the tracks they mute (`recordingTrackIds`) and keep (`takeTrackIds`), `sources`, `retry`), `ClipBounds`, `AddTrackOptions`, `AddClipOptions`, `RemoveTrackOptions`, `RemoveClipOptions`, `MixerChangeOptions`, `CreateArrangementOptions` (`tracks`, `undoLimit`, `loadSource`, `loadMidiSource`, `sourceTimeout`, `sourceStallTimeout`)
  - `arrangement/Arrangement.ts` — `ArrangementImpl` (internal): tracks (loaded and loading clips), mix, history, transactions, ordered delivery of changes
  - `arrangement/takes.ts` — `RecordingTake`, `TakePhase`; the takes of one arrangement and the two lists derived from them; `endTakes`
  - `arrangement/sources.ts` — `ArrangementSources`: which sources the states name, the one source loader, the switch of a loading clip to a loaded one, `ArrangementSourcesValue`
  - `arrangement/loadSource.ts` — `LoadSource`, `defaultLoadSource` (core's `fetchArrayBuffer` or a read, then decode; a fetch that receives no data for the stall limit fails)
  - `arrangement/resolveLoadingClip.ts` — A `LoadingClip` and its `AudioBuffer` become an `AudioClip`, or the reason they cannot
  - `arrangement/loadMidiSource.ts` — `LoadMidiSource`, `MidiSource`: how a MIDI file that a clip names becomes notes (`@dawcore/midi` implements it)
  - `arrangement/resolveLoadingMidiClip.ts` — A `LoadingMidiClip` and its file become a MIDI clip, or the reason they cannot
  - `arrangement/attach.ts` — The three attach points under `Symbol.for` keys: `attachDecodeContext()`, the engine's time base, and the playback of an editor (`attachPlayback()`, `takePosition()`, `takeSkip()`, `playbackSampleRate()`, `playbackSamplesPerPixel()`)
  - `arrangement/takeSkip.ts` — `TakeSkip`, `PlaybackLatency`: how much of a take comes before its playback and how late that is heard, one value per take
  - `arrangement/mixer.ts` — `TrackMixerValues`; the mix as pure functions over a Map by track id
  - `arrangement/history.ts` — Undo/redo as pure functions over references to earlier states (each a tracks array and a mixer Map, and the tempos when the step set them)
  - `arrangement/clipEdits.ts` — Move, trim and split as pure functions over a tracks array
  - `arrangement/clipMapper.ts` — Clip mapping across states (`clipMapper`)
  - `arrangement/midiClips.ts` — `MidiClips`: a MIDI clip on its way in, and at another tempo (its beats are the one record of where it is)
  - `arrangement/places.ts` — `ClipPlaces`: what the arrangement remembers of where its clips were placed (the beats of clips that are still loading, where each started before a tempo change, which an arriving clip is cut by)
  - `arrangement/validate.ts` — A track's clips are of its kind (a loading clip is an audio clip unless it has `kind: 'midi'`), unique track ids, unique clip ids within a track, clips that do not overlap, numbers that can be played (#985)
  - `arrangement/devFreeze.ts` — Freezes handed-out tracks outside production builds
  - `arrangement/describeEdit.ts` — what one undo step changed (`ArrangementEdit`), read from the two states it lies between
  - `arrangement/announce.ts` — `announceArrangement()`: an arrangement's edits, loads and takes, said through core's announcer, for both editors
  - `arrangement/clipEditing.ts` — `createClipEditing()`: moving and trimming a clip by a key, a button or a typed time, for both editors; `clipRows()` and `clipFacts()`, the tracks as the list and the panel of clips read them; `isClipInPlace()` (in `clipEdits.ts`), whether a change leaves a held clip where it was, for a key and for the pointer
  - `exportMidi.ts` — `prepareExportMidi`, `warnMidiLeftOut`: the MIDI tracks of an export, from the adapter's `prepareMidiRender` (both editors)
  - `adapterSync.ts` — `AdapterSync`: the adapter call for each arrangement change, and the projection that `getState().tracks` and the adapter are given (each track without its loading clips, with the current mix)
  - `heardPosition.ts` — `HeardPosition`: the position that is heard, for `getAudibleTime()` (latency, look-ahead, loop wraps)
  - `loopRegion.ts` — `LoopRegion`: the loop in beats, and its seconds after a tempo change
  - `musicalTime.ts` — the tempos and time signatures of an arrangement, in beats, and what moves when a tempo changes
  - `checkedMusicalTime.ts` — what `setMusicalTime()` and the `musicalTime` option refuse
  - `latency.ts` — Which latency counts: the app's on the adapter, else the browser's; a take's round trip
  - `EditorEngine.ts` — Transport, selection, loop, zoom + events; follows its arrangement by subscription and hands each change to its `AdapterSync`
- **Build:** tsup (not vite) — `pnpm typecheck && tsup`. Outputs ESM + CJS + DTS.
- **Testing:** vitest unit tests in `src/__tests__/`. Run with `npx vitest run` from `packages/engine/`.
- **Key Types:** `PlayoutAdapter` (pluggable audio backend, optional `addTrack()` for incremental additions), `Arrangement` (from `createArrangement()`), `EngineState` (state incl. `tracksVersion`/`mixerVersion`; `tracks` is `readonly ClipTrack[]`, shared and not a copy), `EngineEvents` (statechange, play/pause/stop, adaptererror)
- **State Ownership:** The arrangement owns the tracks, the per-track mix, the undo history (of the tracks and the mix), which tracks a take is recording onto and the audio sources its clips name (one loader; a loading clip becomes a loaded clip when its source arrives). The engine owns transport, and selection, loop, selectedTrackId, zoom and masterVolume for a host that uses it by itself and for dawcore (except the selected track); `WebAudioProvider` owns those five and gives them to its engine (#826), subscribing only to the engine's `stop`. `<daw-editor>` owns its selected track (`editor.selectedTrackId`, writable) and gives it to each engine it builds.
- **Clip Mutations:** `moveClip()`, `trimClip()`, `splitClip()` change the arrangement (new array, new track and clip objects for what changed); the engine, told by the arrangement, syncs the adapter via `adapter.updateTrack()` (or `adapter.setTracks()` when the adapter has no `updateTrack`) and emits `statechange`. The React provider is given the arrangement (`arrangement` prop) and derives what it publishes from it; nothing is mirrored back.
  - `moveClip()` returns constrained delta (number). Accepts optional `skipAdapter` parameter to skip adapter sync during high-frequency drags.
  - `trimClip()` accepts optional `skipAdapter` parameter.
  - `getClipBounds()` — returns clip boundary info for constraint calculations.
  - `constrainTrimDelta()` — wraps pure `constrainBoundaryTrim` for per-frame collision detection during trim drag.
- **Undo/Redo:** Built-in undo stack with configurable `undoLimit` (default 100). `undo()`, `redo()`, `canUndo`, `canRedo` getters. Transactions (`beginTransaction()` / `commitTransaction()` / `abortTransaction()`) group multiple mutations (e.g., a drag gesture) into a single undo step. A transaction that changed nothing pushes no undo step, so a no-op drag leaves no phantom entry. Each saved state holds the tracks and the mix, so an undo, a redo or an abort also brings back volume, mute, solo and pan; the four mixer setters are undo steps (`{ gesture }` groups a fader drag into one, `{ undoable: false }` is no step), and the running takes with their mute (`addTake`) are outside the history. `addTrack` / the arrangement's `addClip` are no step unless `{ undoable: true }`: what the page or the app adds is written into every saved state.
- **Dependencies:** Only peer dependency is `@waveform-playlist/core`
- **No React, no Tone.js** — zero framework dependencies

### 🎨 UI Layer

#### `@dawcore/react/ui`

- **Type:** An entry of `@dawcore/react` (`packages/react/src/ui`). It reaches no file of the package outside its folder, so a view can be built from it alone (`entryLayers.test.ts`)
- **Purpose:** Reusable React components for waveform UI
- **Tech:** React, styled-components
- **Structure:**
  ```
  src/ui/
  ├── components/        # Public components
  │   ├── WaveformFrame.tsx           # Main container
  │   ├── Track.tsx              # Individual track
  │   ├── Clip.tsx               # Audio clip (draggable)
  │   ├── ClipHeader.tsx         # Draggable title bar
  │   ├── ClipPlaceholderBody.tsx # The body of a placeholder clip with no peaks: a box of its extent in the bar colour
  │   ├── ClipBoundary.tsx       # Trim handles (left/right edges)
  │   ├── Channel.tsx            # Waveform canvas rendering
  │   ├── SmartChannel.tsx       # Auto-selects Channel/PianoRoll/Spectrogram
  │   ├── PianoRollChannel.tsx   # MIDI piano roll canvas
  │   ├── SpectrogramChannel.tsx # Spectrogram canvas (chunked)
  │   ├── SpectrogramLabels.tsx  # Frequency axis labels
  │   ├── Playhead.tsx           # Playback position indicator
  │   ├── Selection.tsx          # Selection overlay
  │   ├── LoopRegion.tsx         # TimescaleLoopRegion and LoopRegionMarkers (the loop in the timescale)
  │   ├── FadeOverlay.tsx        # Fade in/out visualization
  │   ├── SegmentedVUMeter.tsx   # LED-style VU meter (multi-channel; `meter` source or `levels` props)
  │   ├── ErrorBoundary.tsx      # WaveformErrorBoundary (plain CSS)
  │   ├── TimeInput.tsx          # Time value input
  │   ├── SelectionTimeInputs.tsx # Selection start/end inputs
  │   ├── TimeScale.tsx          # Timeline ruler canvas: draws the ticks of the visible chunks
  │   ├── SmartScale.tsx         # Beats/bars or time scale, from core's rulers, visible chunks only
  │   ├── SmartGrid.tsx          # Timeline grid of line elements: lines at SmartScale's ticks, beat stripes in beats mode
  │   ├── TimeFormatSelect.tsx   # Time format dropdown
  │   ├── MasterVolumeControl.tsx # Volume slider
  │   ├── AutomaticScrollCheckbox.tsx # Auto-scroll toggle
  │   ├── PlaybackRateSelect.tsx # Playback speed dropdown
  │   ├── TrackMenu.tsx          # Per-track dropdown menu
  │   └── TrackControls/         # The primitives a track control panel is built from
  │       ├── Controls.tsx       # Panel container (fills its slot)
  │       ├── Header.tsx         # Header row (the track name)
  │       ├── Button.tsx         # Compact button (mute, solo)
  │       ├── ButtonGroup.tsx    # Button group layout
  │       ├── CloseButton.tsx    # Close/remove button
  │       ├── Slider.tsx         # Range slider
  │       ├── SliderWrapper.tsx  # Slider row with icons
  │       ├── ReorderRail.tsx    # Drag grip with move up / move down buttons
  │       ├── GripIcon.tsx       # Drag grip icon
  │       ├── MoveUpIcon.tsx     # Move up icon
  │       ├── MoveDownIcon.tsx   # Move down icon
  │       ├── DotsIcon.tsx       # Menu dots icon
  │       ├── TrashIcon.tsx      # Delete icon
  │       ├── VolumeDownIcon.tsx # Volume down icon
  │       ├── VolumeUpIcon.tsx   # Volume up icon
  │       └── index.tsx
  ├── contexts/          # React contexts
  │   ├── ScrollViewport.tsx    # Virtual scrolling: viewport state, chunk visibility
  │   ├── ClipViewportOrigin.tsx # Clip pixel offset for correct chunk culling
  │   ├── BeatsAndBars.tsx      # BPM, time signature, scale mode
  │   └── ...                   # Theme, playlist info, device pixel ratio contexts
  ├── utils/             # Utilities (time formatting, peak rendering, stopUnavailableClicks: the click stop of an aria-disabled button); the unit conversions are core's
  ├── styled/            # Shared styled components
  │   ├── BaseCheckbox.tsx    # BaseCheckboxWrapper, BaseCheckbox, BaseCheckboxLabel
  │   ├── BaseControlButton.tsx # BaseControlButton
  │   └── ...                 # BaseButton, BaseInput, BaseLabel, BaseSelect, BaseSlider
  ├── wfpl-theme.ts      # Theme interface and default theme
  ├── styled.d.ts        # styled-components type augmentation
  └── index.tsx          # Public API
  ```
- **Shared Styled Components:**
  - **Pattern:** Extract commonly duplicated styled components into `styled/` directory
  - **BaseCheckbox:** Shared checkbox components used across all checkbox controls
    - `BaseCheckboxWrapper`, `BaseCheckbox`, `BaseCheckboxLabel`
    - ~60% code reduction in checkbox components
  - **BaseControlButton:** Shared control button
    - `BaseControlButton` - Large control button
    - Separate from `TrackControls/Button` (compact UI button)
  - **Benefits:** DRY principle, consistent styling, easier maintenance
- **Theming System:**
  - **Architecture:** Centralized theme defined in `wfpl-theme.ts`, provided via `WebAudioProvider` → styled-components `ThemeProvider` → `useTheme()` hook
  - **Theme Interface:** `WaveformTheme` defines all visual properties
    - Waveform colors: `waveOutlineColor`, `waveFillColor`, `waveProgressColor`
    - Timescale: `timeColor`, `timeMinorTickColor`, `timeMinorLabelColor` (optional; unset, `timeColor` faded), `timescaleBackgroundColor`
    - Playback UI: `playheadColor`, `playheadEdgeColor` (optional), `selectionColor`
    - Clip headers: `clipHeaderBackgroundColor`, `clipHeaderBorderColor`, `clipHeaderTextColor`
  - **Default Theme:** Exported `defaultTheme` object with sensible defaults
  - **Type Safety:** `styled.d.ts` extends styled-components' `DefaultTheme` for autocomplete
  - **Pattern:** Components access theme via `props.theme.propertyName` in styled components
    ```typescript
    const Header = styled.div`
      background: ${(props) => props.theme.clipHeaderBackgroundColor};
      color: ${(props) => props.theme.clipHeaderTextColor};
    `;
    ```
  - **Benefits:**
    - ✅ Single source of truth for all visual properties
    - ✅ TypeScript autocomplete for theme properties
    - ✅ No prop drilling (colors from context, not props)
    - ✅ Consistent theming across all components
  - **Location:** `packages/react/src/ui/wfpl-theme.ts`, `packages/react/src/ui/styled.d.ts`
- **Key components:**
  - `WaveformFrame` - Main container component
  - `Track` - Individual waveform track
  - `Clip` - Audio clip with optional draggable header
  - `ClipHeader` - Draggable title bar for clips (uses theme)
  - `ClipBoundary` - Trim handles (left/right edges)
  - `Channel` / `SmartChannel` - Waveform rendering with device pixel ratio
  - `PianoRollChannel` - MIDI piano roll canvas rendering (chunked)
  - `SpectrogramChannel` - Spectrogram canvas rendering (chunked)
  - `SpectrogramLabels` - Frequency axis labels
  - `FadeOverlay` - Fade in/out visualization
  - `TimescaleLoopRegion` - The loop region in the timescale (draggable markers)
  - `SegmentedVUMeter` - LED-style VU meter (horizontal/vertical, multi-channel, configurable dB range/color stops/peak hold). Takes a `MeterSource` (`meter` prop, drawn directly to the DOM) or `levels`/`peakLevels` props
  - `useThrottledValue` / `useMeterLevels` (`src/ui/hooks/useThrottledValue.ts`) - a `ValueSource` as React state, at most `updateRate` times a second
  - `useProviderGatedDragRefs` (`src/ui/hooks/useProviderGatedDragRefs.ts`) - hands a draggable's elements to dnd-kit only under a `DragDropProvider` (never to dnd-kit's default manager); used by `Clip` and the track reorder grip
  - `useFocusKeptThroughDrag` (`src/ui/hooks/useFocusKeptThroughDrag.ts`, internal) - keeps the focus in a clip that dnd-kit moves in the DOM; used by `Clip`
  - `WaveformErrorBoundary` - Error boundary with plain CSS (no ThemeProvider dependency)
  - `TimeInput` / `SelectionTimeInputs` - Time value inputs
  - `TimeScale` / `SmartScale` - Timeline ruler: `SmartScale` computes core's time or beats ruler for the visible chunks (`computeTimeTicks`, `computeMusicalTicks`) and `TimeScale` draws them (`chunkTicks(chunkIndex)`, `renderChunkLabels(chunkIndex)`). `SmartGrid` (`durationMs`, `width`, `height`) draws the timeline grid from the same ticks (`hooks/useRulerChunkTicks.ts`, shared with `SmartScale`): a line at every tick, and in beats mode every other beat striped (core's `beatStripeRanges`)
  - `TimeFormatSelect` - Time format dropdown
  - `PlaybackRateSelect` - Playback speed dropdown (base component; the `/media-element` entry's wrapper reads `usePlaybackRate()`)
  - `Playhead` - Playback position indicator
  - `Selection` - Selection overlay
  - `MasterVolumeControl` - Volume slider
  - `AutomaticScrollCheckbox` - Auto-scroll toggle
  - `TrackMenu` - Per-track dropdown menu
  - `TrackControls/` - Mute, solo, volume, pan controls
  - `BeatsAndBarsProvider` - Which ruler is drawn (`scaleMode`), and nothing else. `MusicalTimeContext` - the song's tempos and time signatures, which the two providers fill. `useBeatsAndBars()` gives both, for `SmartScale`, `SmartGrid` and `useSnapFunction`.
- **Virtual Scrolling:**
  - `ScrollViewportProvider` wraps the scrollable container (as its parent: it measures the container on mount), tracks scroll position via `useSyncExternalStore` with RAF-throttled listener + ResizeObserver
  - `useScrollViewport()` returns full viewport state; `useScrollViewportSelector()` for fine-grained subscriptions
  - `useVisibleChunkIndices(totalWidth, chunkWidth, originX?)` returns memoized array of visible chunk indices, computed by core's `getVisibleChunkIndices`. `originX` converts local chunk coordinates to global viewport space. Without a provider it uses core's `initialVisibleRange()`; a server render uses the first 2.5 × 1024 px
  - `ClipViewportOriginProvider` wraps each clip's channels, supplying the clip's pixel `left` offset. Without it, clips not at position 0 get incorrect chunk culling
  - 1.5x viewport overscan buffer on each side; 100px scroll threshold skips updates that won't affect chunk visibility (core's `VIEWPORT_OVERSCAN`, `VIEWPORT_SCROLL_THRESHOLD`)
  - Components affected: `TimeScale`, `Channel`, `SpectrogramChannel`, `PianoRollChannel` — all use absolute positioning (`left: chunkIndex * 1000px`)

#### `@dawcore/react`

- **Purpose:** The React package — provider, hooks, components, effects. One package with nine entries: `.`, `/web-audio`, `/media-element`, `/tone-adapter`, `/tone`, and the four folders of `src` described under their own headings, `/ui`, `/annotations`, `/recording`, `/spectrogram`
- **Dependencies:** `@waveform-playlist/core`, `@waveform-playlist/engine`, `@waveform-playlist/worklets`, `@dawcore/spectrogram`, `waveform-data`, `@phosphor-icons/react`
- **Peer Dependencies:** React and react-dom ^19.0.0, styled-components ^6.0.0, `@dnd-kit/abstract`, `@dnd-kit/dom` and `@dnd-kit/react` ^0.5.0; optional: `tone` ^15.0.0, `@waveform-playlist/playout`, `@waveform-playlist/media-element-playout`, `@dawcore/wam`
- **Version:** follows semver, from 1.0.0 (the other `@dawcore/*` packages stay at 0.0.x)
- **Structure:**
  ```
  src/
  ├── index.tsx                         # Main entry point + API exports
  ├── WebAudioProvider.tsx        # Context provider (flexible API)
  ├── MediaElementProvider.tsx    # Context provider (HTMLAudioElement)
  ├── AnnotationIntegrationContext.tsx   # Optional annotation integration
  ├── SpectrogramIntegrationContext.tsx  # Optional spectrogram integration
  ├── contexts/
  │   ├── providerContexts.ts           # The context objects, value types and hooks of both providers (imports no provider and no engine)
  │   ├── mediaElementContexts.ts       # MediaElementProvider's own value types and hooks (usePlaybackRate, useMediaElementTrack): kept out of the root entry's declarations, which would name media-element-playout
  │   └── ClipInteractionContext.tsx    # Clip interaction options (ClipInteractionOptions)
  ├── providerInternals/                # What both providers are built from (internal; only the FrameData type is exported)
  │   ├── arrangementIdentity.ts        # WebAudioProvider: the key of its body per arrangement object (a new object remounts everything below), warned once in development
  │   ├── useEngineLifetime.ts          # WebAudioProvider: builds an engine on the arrangement (mount, a new createAdapter, zoomLevels), disposes it, attaches the decode context once per mount; the provider's sample rate
  │   ├── useArrangementView.ts         # WebAudioProvider: what it publishes, derived from the arrangement: loaded tracks, peaks rows with placeholder records, duration, trackStates, canUndo/canRedo
  │   ├── useArrangementEditing.ts      # WebAudioProvider: mixer setters, reorder, undo and redo on the arrangement; the take's track (RecordingTrackContext)
  │   ├── useReadyOnce.ts               # WebAudioProvider: isReady, onReady and the ready event once per mount for each arrangement; Play refused before the first ready
  │   ├── useAnnotationState.ts         # the annotationStore prop's list (read, never written), getAnnotations for the loop, preview, the selected annotation and the playing one (two values, one writer each), the three options (state that follows the annotationList prop); AnnotationListProp
  │   ├── useAnnotationSeconds.ts       # The seconds of beat-based annotations follow the tempo (when core's sweep runs)
  │   ├── useScrollFollow.ts            # the views' scrolling elements (registry, view numbers, their documents), automatic scroll
  │   ├── zoomAnchor.ts                 # useZoomAnchor: a zoom keeps each view anchored on the hovering pointer, else the selection, else the cursor, else the centre; the committed zoom for the loop
  │   ├── useFrameCallbacks.ts          # frame-callback registry + FrameData
  │   ├── createProviderPlayback.ts     # a provider's playback over core's play state (#1341): the frame loop, the two time refs, the playing annotation's mark, the cursor a selection drag draws
  │   ├── usePausedAnnotationMark.ts    # while paused, the playing annotation is the one the cursor is in
  │   ├── usePlayback.ts                # usePlayback: reads the play state into React; usePlayer: gives it the provider's engine or media player
  │   ├── useAdapterSource.ts           # the adapter for the WAV export: the one in place, or of the engine being built; and that it leaves, for an annotation edge drag
  │   ├── useNextPlayer.ts              # what a waiting play waits for: the engine or the media player in place, or the next one
  │   ├── useMergedTheme.ts             # the theme prop merged over defaultTheme
  │   ├── useAnnouncer.tsx              # the announcer of a provider (core's) and the two live regions it draws
  │   ├── useRunningTake.ts             # WebAudioProvider: joins the arrangement's running takes to its playback
  │   ├── useTrimPreview.ts             # the clip trim preview source and the stable function that draws the previewed clip (internal contexts)
  │   ├── dragGuard.ts                  # WebAudioProvider: the drags in progress (a counter), during which undo and redo do nothing (internal DragGuardContext)
  │   ├── hold.ts                       # createHold(): a counter of what is in progress; the drag guard's, and the scroll hold of both providers (internal ScrollHoldContext)
  │   ├── dragOutdated.ts               # a zoom, and a release where the page has hidden what is held, cancel a held clip, clip key or annotation edge
  │   ├── dragOver.ts                   # when the drag of a clip, an annotation's edge or a track is over, whatever the app's own listeners do, and which drag a late `onDragEnd` is of
  │   ├── DragWatch.tsx                 # inside ClipInteractionProvider: a change to the arrangement made elsewhere cancels the drag of a clip it changed (#848), and so does a zoom
  │   ├── DestroyAfterCommit.tsx        # inside ClipInteractionProvider's and the annotation boxes' DragDropProvider: one that leaves the page during a drag ends it after React's commit
  │   ├── useClipDragsOfView.ts         # in the tracks part: a clip drag ends when its view stops editing, or is removed or hidden
  │   └── useTrackReorderDrag.ts        # in the controls column: what the drag of a track does from its start to its end, for the reorder handle that is held
  ├── hooks/                            # Custom hooks
  │   ├── useAnimationFrameLoop.ts      # Shared rAF loop for providers
  │   ├── useAnnotationDragHandlers.ts  # Annotation drag logic
  │   ├── useAnnotationKeyboardControls.ts # The keys of an annotation widget (lane, list): onKeyDown + onFocus + tabStopId, no listener
  │   ├── useAnnotationsWithPreview.ts  # The annotations to draw while an edge drag is in progress
  │   ├── useArrangementSources.ts      # Where each audio source of an Arrangement is (pending, loaded, failed)
  │   ├── useArrangementTracks.ts       # The tracks of an Arrangement, loading clips included
  │   ├── useMusicalTime.ts             # The tempos and time signatures of an Arrangement
  │   ├── useAudioEffects.ts            # Audio effects management
  │   ├── useSlidersThatFit.ts          # Which sliders the default panel has room for (internal; core's trackSliderMinHeights)
  │   ├── useClipDragHandlers.ts        # Clip drag/move/trim on the provider's arrangement (a trim is a view-only preview, one call on release)
  │   ├── useClipSplitting.ts           # Split clips at playhead (arrangement.splitClip)
  │   ├── useCreateAnnotationStore.ts   # Makes core's AnnotationStore once per component instance; follows the latest beforeChange
  │   ├── useCreateArrangement.ts       # Makes the engine's Arrangement once per component instance
  │   ├── useDragSensors.ts             # @dnd-kit sensor config
  │   ├── useDynamicEffects.ts          # Master effects chain
  │   ├── useExportWav.ts               # WAV export via renderToneOffline (a Tone.Offline variant)
  │   ├── useKeyboardShortcuts.ts       # Flexible keyboard shortcut system
  │   ├── useLoopState.ts               # Loop state (owned by the hook, handed to the engine)
  │   ├── useMasterVolume.ts            # Master volume (owned by the hook, handed to the engine)
  │   ├── useOutputMeter.ts             # Master bus output VU metering via worklet (returns a MeterSource)
  │   ├── usePlaybackShortcuts.ts       # Default playback shortcuts
  │   ├── useRecordingLayout.ts         # Channel count and stepped timeline end of a take in progress
  │   ├── useSelectedTrack.ts           # Selected track ID (owned by the hook, handed to the engine), and how the use of a track's controls selects it (`trackUse`)
  │   ├── useSelectionDrag.ts           # The selection drag of both views; commits on release during playback
  │   ├── useSelectionDragTarget.ts     # What a drag at rest draws to, and how it is put back when it ends without a release (internal SelectionDragContext, both providers)
  │   ├── useSelectionState.ts          # Selection state (owned by the hook, handed to the engine)
  │   ├── useSnapFunction.ts            # The snap function of a snap value (core's SnapTo), as ClipInteractionProvider builds it (exported); the snap of an annotation edge (internal)
  │   ├── useStoredAnnotations.ts       # The annotations of an AnnotationStore (useSyncExternalStore)
  │   ├── useTimeFormat.ts              # Time formatting
  │   ├── useTrackDynamicEffects.ts     # Per-track effects
  │   ├── useTrackReorderHandle.ts      # Reorder drag handle for the track whose panel the caller is in (dnd-kit draggable under any DragDropProvider; publishes the preview and carries out the drop)
  │   ├── useTrimPreviewView.ts         # What the clip view and the root read of the trim preview: the previewed clip's drawing record, the stepped width past the end
  │   ├── useWaveformDataCache.ts       # Web worker peak generation per AudioBuffer (lookup + version counter)
  │   └── useZoomControls.ts            # Zoom state (owned by the hook, handed to the engine)
  ├── components/                       # React components
  │   ├── WaveformRoot.tsx              # Root of the multitrack view: timeline length, row layout, row selection on the release of a press, spectrogram modal
  │   ├── waveformParts.tsx             # The parts by name (exported), the timescale part, sortWaveformParts
  │   ├── partWarnings.ts               # Development-only warnings, once per message: a part rendered where it cannot work, a call with an argument of an older signature
  │   ├── waveformLayoutContext.ts      # A root's two layout values (extent, rows) read by the parts; the view's identity (number and scrolling element, as getters)
  │   ├── TrackRows.tsx                 # Tracks part: memoized rows, clips, recording preview; per-clip markers; the grid marker (`WaveformGrid`, drawn with the `ui` entry's `SmartGrid`)
  │   ├── TrackControlsColumn.tsx       # Track-controls part: memoized column; renders its children once per track, in a memoized slot with that track's context
  │   ├── trackContext.ts               # The per-track context of the controls part: useTrack(), TrackContextValue; internal shared and slot-wiring contexts
  │   ├── TrackControlPieces.tsx        # The pieces of a panel: TrackName, TrackMuteButton, TrackSoloButton, TrackVolumeSlider, TrackPanSlider, TrackMenuButton, TrackRemoveButton, TrackReorderGrip
  │   ├── DefaultTrackControls.tsx      # Default track control panel, composed from the pieces (memoized; children drawn below the sliders)
  │   ├── VisualizationOverlays.tsx     # Selection, playhead, loop region
  │   ├── visualizationLayout.tsx       # Shared row/slot styled components and channel-count helper
  │   ├── Waveform.tsx                  # Ready-made compositions: Waveform, WaveformEditor (clip headers + fades)
  │   ├── ClipInteractionProvider.tsx   # Declarative clip drag/trim/snap/collision
  │   ├── KeyboardShortcuts.tsx         # Declarative keyboard shortcut component, either provider (playback, splitting, undo props; remap maps); registers in core's registerShortcutsFirst
  │   ├── PlaybackControls.tsx          # Play/Pause/Stop/Rewind/FastForward buttons
  │   ├── ZoomControls.tsx              # Zoom in/out buttons
  │   ├── ExportControls.tsx            # WAV export controls
  │   ├── ChannelWithProgress.tsx       # Waveform channel with playback progress overlay (both providers)
  │   ├── AnimatedPlayhead.tsx          # Smooth 60fps playhead (both providers)
  │   ├── WaveformAnnotationBoxes.tsx   # Annotation boxes part (both providers): provider state, its own DragDropProvider + edge drag wiring
  │   ├── AnnotationBoxes.tsx           # The row of boxes it draws (internal; values as props)
  │   ├── AnnotationList.tsx            # The annotation text list (both providers); not a part of a root
  │   ├── MediaElementWaveformRoot.tsx  # Root of the MediaElement view: one row, as long as the audio
  │   ├── waveformFrame.tsx             # What both roots share (internal): parts by place, scrolling frame (registered with the provider), layout values, selection drag
  │   ├── WaveformViewOptions.tsx       # View options (row height, bar style, playhead width, untitled word, empty tracks height): the context the roots resolve them from
  │   ├── endlessTimeline.tsx           # The multitrack root's endless part (internal): the reach store, useEndlessTimeline, EndlessTimelineTracker (playhead, annotations' end)
  │   ├── MediaElementWaveform.tsx      # Ready-made composition for the MediaElement provider
  │   ├── ContextualControls.tsx        # Context-aware wrappers
  │   └── index.tsx                     # Component exports
  ├── modifiers/                        # @dnd-kit drag modifiers
  │   ├── ClipCollisionModifier.ts      # Prevents overlapping clips during drag
  │   └── SnapToGridModifier.ts         # Snap-to-grid of clip moves, by a snap function
  ├── utils/                            # Pure helpers (among them:)
  │   ├── stableTemplate.ts             # Keeps the controls part's children while a new render hands it equal ones
  │   ├── derivePeaks.ts                # Peaks per clip, derived during render
  │   ├── placeholderPeaks.ts           # The drawing record (isPlaceholder) of a clip that is still loading
  │   ├── loadedTracks.ts               # An arrangement's tracks without their loading clips (what the provider publishes as tracks)
  │   └── playbackRateProp.ts           # MediaElementProvider's playbackRate prop: not a finite number above 0 plays at 1, with one warning
  ├── playout/                           # The engines, loaded by import() only (#510, #892)
  │   ├── createAdapter.ts               # The CreateAdapter type (WebAudioProvider's required prop)
  │   ├── useToneAdapter.ts              # The Tone.js createAdapter: imports @waveform-playlist/playout + tone when an engine is built
  │   └── resolveMediaElementPlayout.ts  # Dynamic-imports @waveform-playlist/media-element-playout
  ├── effects/                          # Audio effects system
  │   ├── effectDefinitions.ts          # 20 Tone.js effect definitions
  │   ├── effectFactory.ts              # Effect instance creation
  │   └── index.ts
  ├── workers/                          # Web workers
  │   └── peaksWorker.ts                # The peaks worker of worklets, its result read into a WaveformData
  ├── waveformDataLoader.ts            # BBC waveform-data.js support
  ├── index.tsx                        # `.` entry: what works under both providers
  ├── web-audio.ts                     # `/web-audio` entry: WebAudioProvider and what works under it alone
  ├── media-element.ts                 # `/media-element` entry: MediaElementProvider and what works under it alone
  ├── tone-adapter.ts                  # `/tone-adapter` entry: useToneAdapter
  └── tone.ts                          # `/tone` subpath entry (Tone-coupled exports)
  ```
- **Build:** tsup, nine entry points (`src/index.tsx`, `web-audio.ts`, `media-element.ts`, `tone-adapter.ts`, `tone.ts`, `ui/index.tsx`, `annotations/index.ts`, `recording/index.ts`, `spectrogram/index.ts`) with `splitting: true`, so the entries share chunks and each context object exists once; then `scripts/build/entry-engines-check.mjs` checks which engine each built entry reaches. `entryLayers.test.ts` checks which folders of `src` each entry reaches. (tsup auto-externalizes `dependencies`/`peerDependencies`, see root CLAUDE.md pattern 5.)
- **Optional playout engines (#510, #892):** `@waveform-playlist/playout`, `@waveform-playlist/media-element-playout`, and `tone` are optional `peerDependencies`, and each entry names only its own engine. `WebAudioProvider` loads no engine: its required `createAdapter` makes each adapter, and `useToneAdapter` (`/tone-adapter`) is the Tone.js one, importing `playout` when an engine is built. `MediaElementProvider` imports its default player (`resolveMediaElementPlayout.ts`) unless given `createPlayout`. Every such `import()` has a `.catch()` with the install hint.
- **`/tone` subpath is the Tone-coupled surface:** it and `/recording`, which records on playout's audio context, import an engine statically; every other entry is structurally free of any static `tone`/`playout` import (enforced by `coreBarrelEngineFree.test.ts` and the build's entry check). Tone-dependent exports — the effects hooks/factory/definitions, `useExportWav` + `ExportWavButton`, `useOutputMeter`, `useMasterAnalyser`, WAM effect GUI helpers — live at `@dawcore/react/tone` only. A MediaElement-only or custom-adapter consumer that imports neither entry never resolves `tone`/`playout` under any bundler.

### 🔊 Audio Layer

#### `@waveform-playlist/playout`

- **Purpose:** Audio playback abstraction using Tone.js + Global AudioContext management
- **Key class:** `TonePlayout`
- **Global AudioContext:**
  - Single AudioContext shared across the entire application
  - Created on first use, never closed during app lifetime
  - Used by Tone.js (configured via `Tone.setContext()`)
  - Used by recording and metering hooks
  - Exports: `getGlobalContext()` (Tone.js Context), `getGlobalAudioContext()` (native AudioContext), `resumeGlobalAudioContext()`, `getGlobalAudioContextState()`, `closeGlobalAudioContext()`
  - **Rule:** Always use `getGlobalContext()` — never `new AudioContext()` or Tone.js `getContext()`
- **Features:**
  - Play/pause/stop control
  - Seeking
  - Timed segment playback
  - Track mixing
- **Dependencies:** Tone.js, Core
- **Optional peer of `@dawcore/react`:** resolved via dynamic `import()` (not a static dependency of the main entry) — see the React package's "Optional playout engines" note above.
- **Location:** `packages/playout/src/audioContext.ts`

#### `@waveform-playlist/media-element-playout`

- **Purpose:** Lightweight single-track audio playback using HTMLAudioElement (no Tone.js dependency)
- **Key classes:** `MediaElementPlayout` (engine, single track — warns + disposes on a second `addTrack`) wraps `MediaElementTrack` (one `<audio>` element)
- **Use Cases:**
  - Large audio files - streams without downloading entire file
  - Pre-computed peaks - use [audiowaveform](https://github.com/bbc/audiowaveform) server-side
  - Playback rate control - any rate the audio element plays, with pitch preservation
  - Single-track playback - simpler API, smaller bundle
  - Lightweight single-track players — backs `<daw-player>` in `@dawcore/components`
- **Features:**
  - Play/pause/stop control, plus player-mode `resume()` (continue from current position, vs. `play()`'s timeline-reset-to-0 semantics)
  - Seeking
  - Playback rate adjustment with pitch preservation
  - currentTime tracking via animation frame
  - `setSource()`/`load()` for in-place source swap (reuses the element, so the once-per-element `MediaElementAudioSourceNode` and any effects routing survive)
  - Typed event emitter (`on`/`off` over `loadedmetadata`/`play`/`pause`/`error`/`ended`/`timeupdate`), with legacy callback setters retained for back-compat
- **When to Use:**
  - Choose `MediaElementProvider` for streaming large files with pre-computed peaks
  - Choose `WebAudioProvider` (Tone.js) for multi-track mixing, effects, recording
- **Dependencies:** `@waveform-playlist/core` only (pure HTMLAudioElement, no Tone.js)
- **Optional peer of `@dawcore/react`:** resolved via dynamic `import()`, same pattern as `playout`.
- **Location:** `packages/media-element-playout/src/`
- **Browser Integration:**
  - `MediaElementProvider` - Context provider for media element playback
  - `MediaElementWaveform` - Single-track waveform component
  - Hooks: the shared context hooks (`useIsPlaying`, `usePlaybackControls`, `usePlaybackRefs` and the others both providers serve), plus `usePlaybackRate` and `useMediaElementTrack`
- **Web Components Integration:** `<daw-player>` in `@dawcore/components` wraps `MediaElementPlayout` directly — no `EditorEngine`, no adapter, no AudioContext
- **Example:** `website/src/pages/examples/media-element.tsx`, `examples/media-element-player/`

### 📊 BBC Waveform Data Support

The React package includes utilities for loading pre-computed waveform data in BBC's `waveform-data.js` format:

**Location:** `packages/react/src/waveformDataLoader.ts`

**Functions:**

- `loadWaveformData(src, options?)` - Load .dat or .json waveform file through core's `fetchPeaksFile`, returns WaveformData instance (`options.signal` aborts the fetch; a file that receives no data for `options.stallTimeout`, 30 s by default, rejects with a `TimeoutError`; at most two peaks files are fetched at once on the page)
- `waveformDataToPeaks(waveformData, channelIndex)` - Convert to our Peaks format (Int8Array/Int16Array)
- `loadPeaksFromWaveformData(src, channelIndex, options?)` - Combined load + convert
- `getWaveformDataMetadata(src, options?)` - Get metadata without full conversion

**Generating BBC Peaks:**

```bash
# Install audiowaveform (macOS)
brew install audiowaveform

# Generate 8-bit peaks (smaller files, ~11KB for 30s audio)
audiowaveform -i audio.mp3 -o peaks-8bit.dat -z 256 -b 8

# Generate 16-bit peaks (higher precision, ~22KB)
audiowaveform -i audio.mp3 -o peaks-16bit.dat -z 256 -b 16

# Generate stereo/multi-channel (Version 2 format)
audiowaveform -i audio.mp3 -o peaks-stereo.dat -z 256 --split-channels
```

**Use Case:** Progressive loading - show waveforms instantly (~44KB for 4 tracks) while audio loads in background (~1.9MB)

**Example:** `website/src/components/examples/WaveformDataExample.tsx`

### 📦 Optional Entries and Packages

#### `@dawcore/react/annotations`

- **Type:** An entry of `@dawcore/react` (`packages/react/src/annotations`); an app that does not import it does not load it
- **Purpose:** Complete annotation support for time-synchronized text segments
- **Tech:** React, styled-components
- **Structure:**
  ```
  src/annotations/
  ├── components/        # React components
  │   ├── AnnotationBox.tsx
  │   ├── AnnotationBoxesWrapper.tsx
  │   ├── AnnotationText.tsx            # Draws `annotations`; writes its edits to its `store` prop (read-only without one)
  │   ├── AnnotationCheckboxes.tsx      # ContinuousPlayCheckbox, LinkEndpointsCheckbox, EditableCheckbox (bound to the playlist provider)
  │   └── DownloadAnnotationsButton.tsx # Bound to the playlist provider
  ├── parsers/           # Import/export (Aeneas JSON)
  │   └── aeneas.ts
  ├── utils/
  │   ├── runAnnotationAction.ts        # Runs a list control's action on copies of the store's current list
  │   └── useRowKeys.ts                 # React keys of the list's rows that outlast an id edit (internal)
  ├── AnnotationProvider.tsx
  └── index.ts           # Public exports
  ```
- **Entry point:** `AnnotationProvider` (`AnnotationProvider.tsx`) puts the entry's components into the main entry's `AnnotationIntegrationContext`; `WaveformAnnotationBoxes` and `AnnotationList` read them from there. The integration holds the parser functions, `AnnotationText`, `AnnotationBox` and `AnnotationBoxesWrapper`
- **Controls:** the three checkboxes and the download button are owned by this entry and bound to the playlist provider: they read the main entry's `useAnnotationOptions()`, `usePlaybackControls()` and `useAnnotations()`, under either provider, and do not go through the integration context. The entry exports no hooks; the boundary math is `updateAnnotationBoundaries()` of `@waveform-playlist/core`
- **Components:**
  - Visual: AnnotationBox, AnnotationBoxesWrapper
  - Text: AnnotationText
  - Controls: ContinuousPlayCheckbox, LinkEndpointsCheckbox, EditableCheckbox, DownloadAnnotationsButton
- **Reaches:** the main entries (the controls read their hooks; the provider fills the integration context) and `/ui`; `@dnd-kit/react` and `@dnd-kit/dom` (the edge handles of `AnnotationBox`)
- **Use Cases:** Subtitle/caption editing, transcripts, audio labeling
- **Documentation:** See `website/docs/react/getting-started/installation.md`

#### `@dawcore/react/recording`

- **Type:** An entry of `@dawcore/react` (`packages/react/src/recording`). It reaches `/ui` and no provider; it imports `@waveform-playlist/playout`, an optional peer of the package, so an app that records installs `@waveform-playlist/playout` and `tone`
- **Purpose:** Recording hooks — no UI components (v10 removed RecordButton, VUMeter, etc.)
- **Tech:** React, AudioWorklet (via `@waveform-playlist/worklets`)
- **Structure:**

  ```
  src/recording/
  ├── hooks/             # Custom hooks
  │   ├── useRecording.ts
  │   ├── useMicrophoneAccess.ts
  │   ├── useMicrophoneLevel.ts
  │   ├── useIntegratedRecording.ts
  │   ├── useRecordingProgress.ts
  │   └── currentTake.ts
  ├── types/             # TypeScript types
  │   └── index.ts
  └── index.ts           # Public exports (hooks + types only)
  ```

- **Key Architecture:**
  - **MediaStreamSource Per Hook** - Each hook creates its own source from `getGlobalContext()` (playout)
    - Avoids Firefox cross-context errors when sources/nodes are created in different modules
    - Both `useRecording` and `useMicrophoneLevel` create independent sources from same stream
  - **Worklet-Based Metering** - Both hooks use AudioWorklet processors from `@waveform-playlist/worklets`:
    - `useMicrophoneLevel` - `meter-processor` worklet for sample-accurate peak/RMS (no transients missed)
    - `useRecording` - `recording-processor` worklet for multi-channel audio capture with live peaks
  - **AudioWorklet Processing** - Captures audio samples in worklet thread, sends to main thread
  - **Device Hot-Plug Detection** - `useMicrophoneAccess` listens for `devicechange` events. When the open microphone is unplugged, `useMicrophoneAccess` clears `stream`; no hook opens another device by itself, the app asks again (`requestMicAccess`, `changeDevice`).

- **Key Features:**
  - **Global AudioContext** - Uses shared global context via `getGlobalContext()` (same as Tone.js playback)
  - **Live waveform visualization** - Real-time peaks during recording
  - **Multi-channel support** - Auto-detects mono/stereo from mic, mirrors mono to fill requested channel count
  - **Microphone selection** - Enumerate and switch between input devices, with hot-plug detection; the selected device is the one the open stream reports
  - **Recording-optimized constraints** - Default audio constraints prioritize raw quality and low latency
  - **Overdub recording** - Record over existing audio with latency compensation (the look-ahead of the adapter that plays, and the round trip or output latency)
  - **Latency compensation** - Clip `offset` skips what engine's `takeSkip` says, a count-in included

- **Hooks:**
  - `useIntegratedRecording` - Combined recording + track management (mic access, VU meter, clip creation)
    - Returns: `isRecording`, `meter` (`MeterSource`), `progress` (`RecordingProgressSource`), `error`
    - Methods: `startRecording()`, `stopRecording()`, `requestMicAccess()`, `changeDevice()`
  - `useRecording` - Low-level recording lifecycle with AudioWorklet
    - Returns: `isRecording`, `progress` (`RecordingProgressSource`: `{ duration, peaks }`), `audioBuffer`
    - Methods: `startRecording()`, `stopRecording()`
  - `useMicrophoneAccess` - Device enumeration, permission handling, hot-plug detection
    - Returns: `stream` (`null` while no microphone is open), `devices`, `hasLabels`, `isLoading`, `requestAccess()`, `stopStream()`, `error`
  - `useMicrophoneLevel` - Real-time per-channel level monitoring via meter-processor worklet
    - Returns: `meter` (`MeterSource`: `{ levels, peakLevels, rmsLevels }`), `resetPeak()`, `error`
  - `useRecordingProgress` - A `RecordingProgressSource` as throttled React state (default 10 updates a second)

- **Important Patterns:**
  1. **AudioWorklet Debugging** - console.log in worklets doesn't appear in browser console
     - Use `postMessage()` to send debug data to main thread
  2. **Worklet Deployment** - Worklet files live in `@waveform-playlist/worklets`, bundled via tsup
     - Docusaurus webpack aliases handle module resolution
  3. **Try-Catch for Cleanup** - Wrap disconnect calls in try-catch for microphone switching

- **Needs installed:** `@waveform-playlist/playout` and Tone.js ^15.0.0 (recording shares playout's global AudioContext)
- **Use Cases:** Voice recording, podcast editing, audio capture, overdub recording
- **Example:** `website/src/components/examples/RecordingExample.tsx` + `RecordingControls.tsx`
- **Debugging:** See `packages/react/notes/recording-entry.md`

#### `@waveform-playlist/worklets`

- **Type:** Internal dependency (auto-installed with `@dawcore/react` and `@dawcore/components`)
- **Purpose:** Shared AudioWorklet processors for metering and recording, and the peaks worker both editors use
- **Structure:**
  ```
  src/
  ├── worklet/
  │   ├── meter-processor.worklet.ts      # Sample-accurate peak/RMS metering
  │   └── recording-processor.worklet.ts  # Multi-channel audio capture
  ├── peaks/
  │   ├── waveformDataWorker.ts           # createWaveformDataWorker: the waveform-data binary off the main thread (started with core's startSourceWorker)
  │   └── peakGenerationAttempts.ts       # MAX_PEAK_GENERATION_ATTEMPTS, peakGenerationFailureText
  └── index.ts           # Exports processor URLs, message types and the peaks worker
  ```
- **Key Architecture:**
  - Processors loaded via `rawContext.audioWorklet.addModule(url)` — never Tone.js `addAudioWorkletModule` (caches single URL)
  - `meter-processor` measures every sample — no transients missed between animation frames
  - `recording-processor` handles buffer boundary crossing at non-48kHz sample rates
- **Build:** `tsup` (ESM + CJS + worklet IIFE)

#### `@dawcore/react/spectrogram`

- **Type:** An entry of `@dawcore/react` (`packages/react/src/spectrogram`); an app that does not import it does not load it
- **Purpose:** React Provider + UI for spectrograms. Computation, worker, and the framework-agnostic orchestrator live in `@dawcore/spectrogram`. This entry is React glue.
- **Reaches:** `@dawcore/spectrogram`, `@waveform-playlist/core`, `@waveform-playlist/engine` (`callPastAdapter`), the main entries, and `/ui` (`useDevicePixelRatio`: the provider draws at the ratio of the `DevicePixelRatioProvider` that `WebAudioProvider` mounts, the view's)
- **Structure:**
  ```
  src/spectrogram/
  ├── SpectrogramProvider.tsx  # Provider (fills SpectrogramIntegrationContext, owns the worker pool)
  ├── spectrogramPainter.ts    # Draws the registered canvases that are not drawn yet, one FFT at a time
  ├── paintPlan.ts             # What each waiting canvas is drawn from: audio, part, look, place
  ├── drawOrder.ts             # Which chunks are next: on screen, overscan, rest, over all clips
  ├── spectrogram-helpers.ts   # Pure helpers: chunk tiers, sample ranges, config keys, registered ranges
  ├── audioRegistration.ts     # Which audio the pool holds: one key per AudioBuffer, spectrogram tracks only
  ├── canvasRegistry.ts        # Each view's canvases of a clip, by channel
  ├── useStableByContent.ts    # config/colorMap compared by content
  ├── components/              # UI components (menu items, settings modal)
  └── index.ts
  ```
- **Companion package:** `@dawcore/spectrogram` (framework-agnostic, full description under "🧱 Web Components" below) ships the FFT computation, Web Worker, `SpectrogramOrchestrator` class, and pure helpers (`classifyViewport`, `groupContiguousChunks`, `ColorLUTCache`, `computePaddedFftRange`). Used by this entry's Provider AND by the dawcore Lit element layer.
- **Canvas-ID contract:** the `${clipId}-ch${channelIndex}-chunk${chunkIndex}` format is single-sourced in `@waveform-playlist/core` (`buildSpectrogramCanvasId`/`parseSpectrogramCanvasId`, #560/#556) — this entry's `extractChunkNumber`/`parseCanvasId`/`computeChunkSampleRange` are thin adapters over core's parser + `@dawcore/spectrogram`'s `computePaddedFftRange`, not independent implementations.
- **Integration Pattern:**
  - The provider code defines `SpectrogramIntegrationContext` (nullable; `src/SpectrogramIntegrationContext.tsx`, exported by `/web-audio`)
  - The spectrogram entry provides `SpectrogramProvider` that fills this context
  - When no provider present, all spectrogram features are skipped (zero runtime cost)

  ```typescript
  // With spectrogram:
  <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
    <SpectrogramProvider config={config} colorMap="viridis">
      <Waveform />
    </SpectrogramProvider>
  </WebAudioProvider>

  // Without spectrogram (no change needed):
  <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
    <Waveform />
  </WebAudioProvider>
  ```

- **Example:** `website/src/components/examples/MirSpectrogramExample.tsx`

### 🧱 Web Components

#### `@dawcore/components`

- **Purpose:** Framework-agnostic Web Components (Lit) for multi-track audio editing. Wraps `EditorEngine` + a consumer-provided `PlayoutAdapter` (`NativePlayoutAdapter` from `@dawcore/transport` or `createToneAdapter()` from `@waveform-playlist/playout`).
- **Architecture:** Data elements (`<daw-track>`, `<daw-audio-clip>`, `<daw-midi-clip>`, `<daw-midi-file>`) keep their children in the light DOM (`<daw-track>` has a shadow root with one `<slot name="controls">`, #484); visual elements (`<daw-waveform>`, `<daw-playhead>`, `<daw-ruler>`) use Shadow DOM with chunked canvas rendering. `<daw-editor>` orchestrates everything.
- **Layout (frozen panes):** `.scroll-area` owns both scroll axes; the ruler band and controls column live in clipped viewports kept in sync via `translate3d` transforms by `ScrollSyncController` (also forwards wheel events — vertical over controls, horizontal scrub over the ruler). Track rows and controls rows (`.controls-row`, holding the strip or a track's `slot="controls"` content) share identical border-box geometry from one per-track `trackHeight`, so the two columns align exactly.
- **Build:** tsup — `pnpm typecheck && tsup`. `sideEffects: true` (element imports register custom elements globally).
- **Testing:** vitest with happy-dom. Run with `cd packages/dawcore && npx vitest run`.
- **Dev pages:** `pnpm example:dawcore-native` (Vite, `examples/dawcore-native/`), `pnpm example:dawcore-tone` (`examples/dawcore-tone/`), and `pnpm example:dawcore-wam` (`examples/dawcore-wam/`). Resolve workspace packages from source via Vite aliases.
- **Key Elements:**
  - `<daw-editor>` — Core orchestrator. Builds its engine once it is connected and has an `adapter`. Attributes: `interactive-clips`, `clip-headers`, `clip-header-height`. Methods: `undo()`, `redo()`, `togglePlayPause()`, `seekTo()`. Getters: `canUndo`, `canRedo`.
  - `<daw-midi-file>` — Declares a whole MIDI file: a track for each of its tracks
  - `<daw-track>`, `<daw-audio-clip>`, `<daw-midi-clip>`, `<daw-midi-file>` — Declarative data elements (children in the light DOM). A `<daw-track>`'s `slot="controls"` content replaces its strip in the controls column (#484): the editor's shadow root uses manual slot assignment (`interactions/controls-rows.ts`: `hasControlsContent`, `assignEditorSlots`, redone after each render), and track elements nested in a `<daw-track>` link to it.
  - `<daw-waveform>` — Chunked canvas rendering with dirty pixel tracking
  - `<daw-playhead>`, `<daw-ruler>`, `<daw-selection>` — Visual overlays. `<daw-ruler>` draws core's time or beats ruler for the visible chunks only (`visibleStart`/`visibleEnd`, from the editor)
  - `<daw-transport>`, `<daw-play-pause-button>`, `<daw-stop-button>`, `<daw-record-button>` — Transport controls (find target via `for` attribute, every control through `controllers/transport-target-controller.ts`); the buttons follow the target's playback through `controllers/transport-state-controller.ts`
  - `<daw-track-controls>` — The strip of one track, made of the eight track elements below (linked by `trackId` + `editor`; the grip and move buttons only with `track-reordering`). Height-responsive via CSS container queries: on short rows the pan slider drops first, then the volume slider (name + M/S always visible). Requires an explicit height (the editor sets one per track row).
  - `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>` — One track's control, anywhere on the page (#485): linked by `for` (a `<daw-track>` DOM id), `trackId` + `editor`, or by nesting in a `<daw-track>` (#484), re-resolved on every change that can move the link; draw the editor's state of the track, change it with `editor.updateTrack`. Files: `elements/track-linked-element.ts` (the base of all eight: linking, following, words), `track-control-element.ts` (the mix controls' word, spoken name and `updateTrack`), `track-button-element.ts`, `track-slider-element.ts`, one file per element, `track-control-strings.ts` (`DawTrackControlStrings`, English defaults, the resolver behind `editor.trackControlStrings`).
  - `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button>`, `<daw-track-grip>` — The strip's other parts, anywhere on the page (#484), linked like the mix controls: the track's name, and buttons that call `editor.removeTrack` / `editor.reorderTrack` or start the editor's reorder drag (a grip anywhere on the page drags its row by the pointer's movement). Files: `elements/track-action-button-element.ts` (the buttons' base: content slot, spoken name from `trackControlStrings`, enabled state re-read at the click), one file per element; `interactions/track-control-host.ts` (the internal channel the eight elements read and act through).
  - `<daw-clip-controls for>` — The panel that moves, trims and removes the selected clip (`selectedClipId`) without a drag; the page places it. The keys of a focused clip are `src/interactions/clip-list.ts`; both edit through the engine's `createClipEditing`
  - `<daw-keyboard-shortcuts>` — Render-less element. Boolean attribute presets: `playback`, `splitting`, `undo`. JS properties for remapping (`playbackShortcuts`, `splittingShortcuts`, `undoShortcuts`) and custom shortcuts (`customShortcuts`). Listener on `document`. Uses `handleKeyboardEvent` from `@waveform-playlist/core`.
  - `<daw-piano-roll>`, `<daw-spectrogram>`, `<daw-grid>` — Render-mode-specific visual elements (MIDI notes, spectrogram FFT via `@dawcore/spectrogram`, the timeline grid), in 1000px chunks as `<daw-waveform>`: canvases for the piano roll and the spectrogram, line and stripe elements for the grid. The piano roll is drawn for a `<daw-track kind="midi">`, the spectrogram for `render-mode="spectrogram"`; the editor draws `<daw-grid>` with `<daw-editor grid>`. `<daw-grid>` draws a line at every tick of core's time or beats ruler (`scaleMode`) and, in beats mode, stripes every other beat (core's `beatStripeRanges`), for the visible range only; the ruler and the grid share one label-width rule (`utils/ruler-label-width.ts`).
  - `<daw-time-display>`, `<daw-time-format>` — Transport-adjacent readouts/controls (target resolution like the transport buttons); target owns the state, controls sync via bubbled events.
  - `<daw-player>` — Lightweight single-track player, independent of `<daw-editor>`. Wraps `MediaElementPlayout` from `@waveform-playlist/media-element-playout` directly — no `EditorEngine`, no `PlayoutAdapter`, no AudioContext. Attributes: `src`, `name`, `peaks-src` (pre-computed BBC `.dat`/`.json` peaks), `wave-height`, `timescale`, `mono`, `bar-width`, `bar-gap`, `rounded-bars`, `playback-rate`. Composes `<daw-ruler>`/`<daw-waveform>`/`<daw-playhead>` internally; scrubber fallback when `peaks-src` is omitted.
- **Clip Interactions:**
  - `press-listeners.ts`, `touch-hold.ts` (`interactions/`) — the listeners of one press (its end anywhere, a second mouse button) and the hold of a finger with `touch-optimized`, shared by the four pointer drags
  - `controllers/editor-playback.ts` — the editor's play state: core's `createPlayback` over its engine, and the `daw-starting` / `daw-play` / `daw-pause` / `daw-stop` / `daw-seek` / `daw-error` events it sends
  - `controllers/player-playback.ts` — the same for `<daw-player>`, over its audio element: `daw-play` / `daw-pause` / `daw-stop` / `daw-ended` / `daw-error`
  - `ClipPointerHandler` (`interactions/clip-pointer-handler.ts`) — Move (header drag) and trim (boundary drag) with engine delegation
  - `snap-position.ts` — the snap of every site (clip move and trim, selection, seek click, annotation edges) in both scale modes: `snapSecondsAt` / `beatSnapOf` over core's `snapTickLine`, `snapTick` and `snapSample`, from the editor's `snapTo`
  - `splitAtPlayhead` (`interactions/split-handler.ts`) — Split clip at current playhead position (S key)
  - `takenByShortcutsFirst` (core's `shortcutsFirst.ts`) — each connected `<daw-keyboard-shortcuts>` registers a check there for the `<daw-editor>` it is in (a custom shortcut, or Stop while playing or recording), asked by the `<daw-annotation-track>`s of that editor and their `<daw-annotation-list>`s before they take a key
  - `clip-peak-sync.ts` — Regenerates peaks after split/trim via `_syncPeaksForChangedClips`
  - `peaks-files.ts` — `PeaksFiles`, the one owner of what the editor knows about its clips' peaks files (`peaks-src`): the data and preview of a clip still loading, the file's channels by clip while it loads and by audio buffer after (read by `PeakPipeline` for the cut)
  - `abort.ts` — cancellation: `AbortError`s that name their cause, one `AbortController` per arrangement while it is played (`PlaySignals`; a swap aborts the waits of the one leaving), `untilAborted` (#848)
  - `announcement-regions.ts` — the two live regions of `<daw-editor>` and `<daw-player>`, drawn from core's announcer apart from the element's own render. `elements/announcing-element.ts` (`AnnouncingElement`) is the base of both elements: the announcer, `announcementText`, `announce()` and the regions' CSS
  - `adapter-error-inbox.ts` — the errors the engine's `adaptererror` tells of, each sent once as `daw-error` (`operation: 'adapter'`), in order: where an edit of the editor's own flushes them, else in a microtask
  - `midi-files.ts` — `MidiFiles`: the one owner of the state of each `<daw-midi-file>` (waiting, loading, parsed, entering, loaded, failed) and of which tracks it added
  - `entry-group.ts` — `EntryGroup`: the queued tracks of one call (a drop, `loadFiles()`, `loadMidi()`) or one `<daw-midi-file>`, which enter together, and what runs before the first (a file's tempos)
  - `clip-rehome.ts` — A clip element the page moved into another `<daw-track>`: its clip moves there in one undo step (joining an app's open transaction, #995); a track of the other kind (#848) or a clip it would overlap (#859) refuses it
  - Move and trim preview in the view and call the engine once on release (#848: no transaction, nothing written during the drag)
  - `drag-watch.ts` — During a clip or track drag, a change to the arrangement made elsewhere cancels the drag when it changed what is dragged (#848), and so does another tempo under the clip
- **Arrangement (#848):** `editor.arrangement` is the one owner of the tracks (its own, declared by the `<daw-track>` children, or one the app hands in)
  - `arrangement-view.ts` — rows, `editor.tracks`, the mix and an export read from the arrangement (no copies)
  - `arrangement-swap.ts` — handing an arrangement in or back: the engine rebuilt on the kept adapter, effects chains of tracks no longer held disposed, `daw-track-ready` announced
  - `element-links.ts` — `<daw-track>` and the clip elements linked by id: pending, live (properties read the arrangement, a set is one undo step) or detached (`:state(detached)`)
  - `clip-fades.ts` — a clip's fades as core `Fade`s, one type per fade (#489): `requestedFade` (a request changes only the fades it names; a type from code without its fade's length is refused with a warning, a type attribute waits for a length above 0), `withFades`, the fade-type checks of the element and the methods, `fadeValues` (what the properties and `editor.tracks` read)
  - `track-control-host.ts` — the internal channel between the editor and the eight track elements: the state of a track (mix, name, take), its position, the `trackReordering` flag, the resolved strings, a subscription the editor calls from every arrangement delivery, a swap, a waiting track's declaration, a track's registration or removal, a new strings object and a change of `trackReordering` (also while the editor is out of the page), and the calls the elements make (`updateTrack`, `removeTrack`, `reorderTrack`, starting and cancelling a grip's reorder drag)
- **Annotations (`src/annotations/`, #983):** `<daw-annotation-track>` owns its annotations in a core `AnnotationStore`; the `<daw-annotation>` children are the page's declaration and the library writes none of their attributes or text. Internal (not exported)
  - `track-annotations.ts` — `TrackAnnotations`, the owner one track makes for its life: the store, a life-long `MutationObserver` on the track, the read-only `view` behind `track.annotationStore`, requests from the elements, the selection and the `daw-annotation-update` dispatch; `track-flush.ts` (the flush: one `store.update` from the observer's records and the waiting entries, and the take-over of a move), `track-judgement.ts` (the end-of-task judgement: what is still refused is detached and warned about), `track-events.ts`, `track-links.ts` (element to annotation id), `track-registry.ts` (module-wide host/element/owner links and the removal stash), `track-records.ts`, `track-selection.ts`, `track-patch.ts`
  - `reconcile.ts`, `reconcile-stable.ts`, `rekeys.ts` — the flush's pure step: removals, then re-keys until stable, then entries and moves in DOM order, judged on the final list; `changed-ids.ts` (the values that changed since the last dispatch), `parsing.ts` (a child the HTML parser may still be filling), `generated-id.ts`
  - `editor-tempo.ts` — the tempo of the host editor, for core's edge rule (the boundary methods and keys). The tempo sweep that derives the seconds of beat-based annotations is core's (`controllers/annotation-controller.ts` runs it; `interactions/annotation-drag.ts` is the edge drag)
- **Effects Chain (`src/effects/`):**
  - `effects-chain-controller.ts` — `EffectsChainController`, an ordered effect chain wired between owned input/output gain nodes; chain operations (add/remove/move/bypass) are kind-agnostic (`'native' | 'wam'`)
  - `effect-registry.ts` — the `native-*` built-in effects (BaseAudioContext nodes), registered on import through the shared registry in `@waveform-playlist/core` (`packages/core/src/effects/registry.ts`: `registerEffect` / `getEffectDefinitions` / `prepareEffect` / `createEffectInstance`, also used by the React effects hooks)
  - `effects-manager.ts` — `EffectsManager`, per-editor ownership of the master chain + per-track chains, wiring into the transport's `connectTrackEffects` (pre-fader track insert) / `connectMasterOutput` hooks, GUI lifecycle cache, persistence (`getEffectsState()` / `setEffectsState()`), and the WAM transport bridge
  - `optional-modules.ts` — dynamic imports of the optional `@dawcore/wam` / `@dawcore/faust` peers with install-hint rethrow (the `@dawcore/midi` pattern)
  - Element API: `addEffect` / `addWamPlugin(url)` / `addFaustEffect(dspCode)` / `removeEffect` / `setEffectParams` / `setEffectBypassed` / `moveEffect` / `openEffectGui` / `closeEffectGui` on `<daw-editor>` (master chain) and `<daw-track>` (delegates to the editor); `daw-effect-*` events
- **Offline Export (`interactions/export-audio.ts`):** `editor.exportAudio({sampleRate?, startTime?, duration?, channels?})` renders through all effect chains on an `OfflineAudioContext` — clips scheduled statically (no Transport), chains rebuilt from persisted state; with an effect and no `duration` the longest tail is rendered and cut where it is quiet (core's `exportLength.ts`)
- **Dependencies:** Lit, `@dawcore/spectrogram`, `@waveform-playlist/worklets` (the peaks worker and the recording processor), `waveform-data`; peers: `@waveform-playlist/core`, `@waveform-playlist/engine` (required), `@dawcore/transport`, `@dawcore/midi`, `@dawcore/wam`, `@dawcore/faust` (optional — adapter, MIDI loading, WAM plugins, Faust compilation)
- **Location:** `packages/dawcore/`

#### `@dawcore/transport`

- **Purpose:** Native Web Audio transport — replaces Tone.js Transport/scheduling without Tone.js. Tone.js remains available only for effects (consumer-side, optional).
- **Architecture:** Layered — core (clock/scheduler/timer) → timeline (samples/ticks/meters: `MeterMap`; core's `TempoMap`; branded `Tick`/`Sample` types) → audio (track nodes, `ClipPlayer`, metronome) → transport (orchestrator) → adapter (`NativePlayoutAdapter`, the `PlayoutAdapter` bridge for `EditorEngine`)
- **Scheduler:** Sliding-window event generation driven by a Web Worker `setTimeout` tick (25 ms; keeps its cadence in a hidden tab) with ~200ms lookahead; integer-tick loop boundaries (no float drift at loop wrap)
- **Effects insertion hooks:** `connectTrackEffects(trackId, input, output)` inserts any AudioNode chain (native, WAM, Tone.js) on a track as a pre-fader insert (clips → chain → volume → pan → mute); `connectMasterOutput(node)` / `disconnectMasterOutput()` do the same between the master gain and `audioContext.destination`. The transport has zero knowledge of plugin types.
- **Events:** `seek(time)` emits a `seek` event (`{ seconds }`) — consumed by the WAM transport bridge among others
- **Dependencies:** `@waveform-playlist/core` (runtime — the shared pan stage `createPanStage` and `trackPanLaw`); `@waveform-playlist/engine` is a type-only devDep
- **Location:** `packages/transport/`

#### `@dawcore/spectrogram`

- **Purpose:** Framework-agnostic spectrogram computation, Web Worker, and viewport-aware rendering orchestrator. A **regular dependency** of `@dawcore/components` (always loaded, unlike the optional `@dawcore/wam`/`@dawcore/faust` peers) and also consumed by `@dawcore/react/spectrogram`'s React Provider for the FFT/worker primitives.
- **Subpath exports:** root (computation + worker + orchestrator class), `./worker/spectrogram.worker` (Worker URL target), `./orchestrator` (ESM-only — orchestrator + pure helpers without the computation/worker graph)
- **`SpectrogramOrchestrator`:** Owns the worker pool, per-clip/per-canvas registries, the settings per track, viewport state, and a three-tier render dispatch (viewport → buffer/overscan → remaining via `requestIdleCallback`). Extends `EventTarget`, dispatches `viewport-ready` once per track for each look and view. Used by `<daw-spectrogram>` + `SpectrogramController` in `@dawcore/components`; the React `SpectrogramProvider` uses the lower-level worker pool directly and keeps its own tier pipeline (candidate for future consolidation).
- **Worker pool (`createSpectrogramWorkerPool`):** one-channel-per-worker invariant (the FFT cache key is channel-agnostic per worker); grows lazily when audio has more channels than pre-spawned workers. Canvases are routed by channel parsed from the canvas ID (`clipId-ch{N}-chunk{M}`) via `@waveform-playlist/core`'s `parseSpectrogramCanvasId`.
- **Shared FFT-range math (#560):** `computePaddedFftRange` (`computation/fftSampleRange.ts`) is the padded-by-`fftSize` sample range for a chunk group, single-sourced and shared with the React Provider's `computeChunkSampleRange` so the two spectrogram pipelines can't drift on FFT window sizing. A clip whose buffer is at another rate than the context is read at its own rate (`computation/bufferSamplesPerPixel.ts`, also the worker's pixel-to-frame mapping). A clip under a changing tempo comes with `segments` (core's `ClipSegment`, in seconds): `computation/segmentSamples.ts` gives the sample at each pixel for the range and for the `columnSamples` the orchestrator sends to the worker, which cannot import core.
- **Dependencies:** `@waveform-playlist/core`, `fft.js`
- **Location:** `packages/dawcore-spectrogram/`

#### `@dawcore/midi`

- **Purpose:** Framework-agnostic MIDI file loading and parsing — no React, no DOM, no Lit. Houses `parseMidiFile()`/`parseMidiUrl()`, `loadMidiTracks()` (with `LoadMidiTracksOptions`), `addMidiTracks()`, `loadMidiSource()` and the `MidiLoadOptions`/`MidiLoadResult` types. Separates `@tonejs/midi` into an opt-in package so audio-only users don't pay the bundle cost.
- **`loadMidiTracks()`** (`src/loadMidiTracks.ts`): loads a URL, a `File` or a `Blob` and resolves to `{ tracks, musicalTime, durationBeats, name }` (`tracks`: `NewTrack[]` of `kind: 'midi'`, notes in `clip.midiNotes`). One file gives one track per MIDI track; `flatten: true` merges them into one, keeping per-note channel identity via `MidiNoteData.channel`. Notes are in quarter notes, so no sample rate is needed. Moved here from `@waveform-playlist/midi`, which is no longer in the workspace (#807).
- **`addMidiTracks()`** (`src/addMidiTracks.ts`): puts what was loaded into an arrangement, all or nothing. `takeMidiTempos()`, which `<daw-editor>` asks too, says what the song takes of the file's tempos and time signatures: by default, in a song with no tracks, those it has not set (`musicalTime`: `'ifUnset'`, `'replace'`, `'region'`, `'keep'`).
- **`loadMidiSource()`** (`src/loadMidiSource.ts`): the notes of a file for the clips of an arrangement that name it (`createArrangement({ loadMidiSource })`).
- **`src/parseSource.ts`:** a URL, `File` or `Blob` to a parsed file, for both loaders.
- **`src/fileTime.ts`:** the tempos and time signatures of a file, in quarter notes, and those of a song that takes them.
- **`src/tempoRegion.ts`:** those of a song that has the file's only where the file plays (`'region'`).
- **Data pipeline only:** MIDI synthesis (PolySynth, SoundFont, Transport scheduling) lives in `@waveform-playlist/playout` via `MidiToneTrack`.
- **Consumers:** `@dawcore/components` (optional peer — `editor.loadMidi()` dynamic-imports this package on first call, loads with `loadMidiTracks()` and adds the tracks itself, as `<daw-midi-file>` does; `<daw-midi-clip src>` loads with `loadMidiSource()`) and React apps (`loadMidiTracks()`, `addMidiTracks()`, `loadMidiSource()`).
- **Dependencies:** `@waveform-playlist/core` (`createMidiClip`, `createTrack`, `fetchArrayBuffer`, `meterEntriesProblem`, `assertTimeLimit`, `refuseSignalAsOptions`, `shownValue`), `@tonejs/midi`. No peer dependencies — truly framework-agnostic.
- **Location:** `packages/dawcore-midi/`

#### `@dawcore/wam`

- **Purpose:** Framework-agnostic WAM 2.0 (Web Audio Modules) plugin hosting. Optional peer of `@dawcore/components`, loaded via dynamic import — non-WAM users pay zero bundle cost.
- **Modules:**
  - `host.ts` — `ensureWamHost(audioContext)`: idempotent per-context host initialization (accepts suspended `OfflineAudioContext` for offline export)
  - `loader.ts` — `loadWamFactory(url)` (URL-cached dynamic import), `createWamInstance(url, ctx, hostGroupId)` and `createWamInstanceFromFactory(factory, …)` with effect-only descriptor validation (audio input + output required); wrapper `WamPluginInstance` splits GUI and audio lifecycles
  - `gui.ts` — plain-DOM GUI helpers: `createParameterPanel` / `createWamParameterPanel` (generic slider panel fallback for headless plugins, themable via `--daw-*` CSS vars)
  - `library.ts` — `fetchWamLibrary(manifestUrl, { signal, stallTimeout })`: schema-validated `library.json` plugin discovery (webaudiomodules.com community format and variants), fetched through core's `fetchArrayBuffer` (a manifest that stalls rejects with its `TimeoutError`)
  - `descriptor.ts` — `fetchWamDescriptor(pluginUrl, { signal, stallTimeout })`: a plugin's `descriptor.json` flags, `null` when it cannot be read or stalls
  - `transport-bridge.ts` — `createWamTransportBridge(transport, getPluginNodes)`: broadcasts `wam-transport` events (tempo, time signature, bar position) to live plugin nodes on play/pause/stop/seek/tempo/meter changes
  - `cloneInstanceInto(instance, targetContext, hostGroupId)` — re-instantiates a plugin on another context (e.g. `OfflineAudioContext`) and transfers state, for offline export
- **No DOM frameworks:** No Lit/React — UI-flavored pieces are plain-DOM factories so a future React layer can reuse them
- **Dependencies:** `@waveform-playlist/core` (the fetch with a stall limit), `@webaudiomodules/api`, `@webaudiomodules/sdk` (exact-pinned alpha SDKs)
- **Location:** `packages/dawcore-wam/`

#### `@dawcore/faust`

- **Purpose:** In-browser Faust DSP → WAM 2.0 compilation. `compileFaustToWam(dspCode, { name? })` lazily loads the `@shren/faust2wam` compiler (single self-contained ~8 MB ESM bundle, no CDN fetches) and returns a WAM factory class. Optional peer of `@dawcore/components` via dynamic import.
- **Integration:** Instantiation of the compiled class goes through `@dawcore/wam`'s `createWamInstanceFromFactory` — this package never duplicates validate/wrap logic. In dawcore, `addFaustEffect(dspCode)` compiles before touching the chain (compile errors propagate unchanged with line/column diagnostics), then inserts a `kind: 'wam'` chain entry with `source: { faust: dspCode }` and no URL; persistence and offline export recompile from the saved DSP source.
- **Dependencies:** `@shren/faust2wam` (exact-pinned)
- **Location:** `packages/dawcore-faust/`

## Data Flow Architecture

### Current Architecture (React + Hooks + Context)

**Flexible API Pattern (Provider + Engine + Primitives):**

```
App component
    └─→ useCreateArrangement() → Arrangement (engine): tracks, mix, undo history, audio loading
    ↓  arrangement prop
User Interaction (React Events)
    ↓
WebAudioProvider (Split Contexts for Performance; everything below derived from the arrangement)
    ├─→ ArrangementContext (never changes)
    │   └─→ the Arrangement (useArrangement)
    ├─→ IsPlayingContext (play, pause, stop)
    │   └─→ isPlaying
    ├─→ PlaybackRefsContext (never changes; refs and frame callbacks for 60fps)
    │   └─→ currentTimeRef, visualTimeRef, registerFrameCallback(), unregisterFrameCallback()
    ├─→ AnnotationsContext (annotation edits)
    │   └─→ annotations
    ├─→ AnnotationOptionsContext (the three annotation options, the key remap)
    │   └─→ editable, linkEndpoints, continuousPlay, shortcuts
    ├─→ LoopContext (loop changes)
    │   └─→ isLoopEnabled, loopStart, loopEnd
    ├─→ SelectedTrackIdContext (track selection)
    │   └─→ selectedTrackId
    ├─→ UndoRedoContext (after an edit)
    │   └─→ canUndo, canRedo
    ├─→ SelectionContext (every pointer move of a selection drag)
    │   └─→ selectionStart, selectionEnd
    ├─→ CurrentTimeContext (seek, pause, stop, leftward selection drag)
    │   └─→ currentTime (the resting cursor position)
    ├─→ ActiveAnnotationContext (every annotation boundary during playback; a change of the selection)
    │   └─→ activeAnnotationId (the selection), playingAnnotationId (written by playback, and by the cursor while paused)
    ├─→ PlaylistControlsContext (stable functions)
    │   └─→ play(), pause(), zoomIn(), setSelection(), etc.
    ├─→ AudioSettingsContext (prop changes)
    │   └─→ sampleRate, mono
    ├─→ DisplaySettingsContext (the user changing a setting)
    │   └─→ timeFormat, isAutomaticScroll
    ├─→ ZoomContext (a zoom)
    │   └─→ samplesPerPixel, canZoomIn, canZoomOut
    ├─→ TimelineAxisContext (a zoom, a tempo change)
    │   └─→ pixelAtSeconds, secondsAtPixel, pixelAtBeat, beatAtPixel (core's TimelineAxis)
    ├─→ TimelineContext (every clip operation, a zoom, audio arriving)
    │   └─→ tracks (loaded clips), peaksDataArray (with placeholder records), duration, isReady
    ├─→ MixerContext (every mute, solo, volume or pan change; tracks added, removed, renamed or reordered)
    │   └─→ trackStates, masterVolume
    └─→ TrackReorderPreviewContext (each new drop place of a track reorder)
        └─→ trackDragPreview
    ↓
├─→ Primitive Components (subscribe to relevant contexts only)
│   ├─→ PlayPauseButton, StopButton
│   ├─→ ZoomInButton, ZoomOutButton
│   ├─→ MasterVolumeControl, TimeFormatSelect
│   └─→ Waveform / WaveformEditor, or WaveformRoot with the view's parts
│
├─→ UI Components (React)
│   └─→ Canvas Rendering (SmartChannel)
│
└─→ EditorEngine (state + events; built by the provider on mount, on an effects or zoomLevels change)
    ├─→ Owns: transport
    ├─→ Is given by the provider: selection, loop, zoom, master volume, selectedTrackId (the provider's hooks own them)
    ├─→ Plays the provider's Arrangement (tracks, mix, undo history), following it by subscription
    ├─→ Emits: stop → provider mirrors an engine-initiated stop
    └─→ ToneAdapter (PlayoutAdapter interface)
        └─→ TonePlayout (Tone.js)
            └─→ Web Audio API
```

**Arrangement State Flow:**

```
Hook or app calls an arrangement method (e.g., arrangement.moveClip(), addTrack(), undo())
    ↓
Arrangement changes its tracks, tells the engine (if one is attached; it syncs the adapter), then its subscribers
    ↓
Provider (useSyncExternalStore over arrangement.subscribe / arrangement.sources):
    ├─→ useArrangementView derives tracks, peaksDataArray, duration, trackStates, canUndo/canRedo
    └─→ useReadyOnce: engine attached + arrangement.canPlay → isReady, onReady, 'webaudio-provider:ready' (once per mount for each arrangement)

Provider setter for selection, loop, zoom, master volume or selected track (e.g., setSelection())
    ↓
The owning hook writes its state and ref, then calls the engine if there is one (a new engine is given the values when built)
```

**Context Splitting Architecture:**

`packages/react/src/contexts/providerContexts.ts` defines **35 contexts** (23 public and the twelve internal `AnnouncerContext` (read through `useAnnounce()`), `SelectedRowContext`, `PlaybackPhaseContext`, `AnnotationTabStopContext`, `TrimPreviewContext`, `TrimPreviewPeaksContext`, `PeaksOptionsContext`, `RecordingTrackContext`, `DragGuardContext`, `PlayoutAdapterContext`, `TrackUseContext` and `ClipListContext`), one per group of fields that change together, to optimize performance by isolating different update frequencies. Both providers render the same context objects for what they share; each provider puts a `BLOCKED` marker in the contexts it does not serve, so a hook reads the nearest provider or throws. Both also give the internal `SelectionDragContext` (`hooks/useSelectionDragTarget.ts`) and `SongTempoContext` (the tempos an edit of a beat-based annotation counts with), which are not among the 35.

Rendered by both `WebAudioProvider` and `MediaElementProvider` (11 public, plus the internal `AnnouncerContext`, `SelectedRowContext`, `PlaybackPhaseContext` and `AnnotationTabStopContext`):

1. **IsPlayingContext** (`useIsPlaying()`) - Changes on play, pause and stop, and at the first ready (`canPlay`)

2. **PlaybackRefsContext** (`usePlaybackRefs()`) - `currentTimeRef`, `visualTimeRef` and the frame-callback registry
   - The value never changes, so reading it never causes a re-render

3. **SelectionContext** (`useSelection()`) - The selected time range
   - Changes on every pointer move of a selection drag
   - Only components that show or use the selection subscribe

4. **CurrentTimeContext** (`useCurrentTime()`) - The resting cursor position
   - Changes on a seek, a pause, a stop and a selection whose start moves; does not advance during playback
   - Only components that show the resting position subscribe (playhead, clip progress, position readout)

5. **ActiveAnnotationContext** (`useActiveAnnotation()`) - The selected annotation and the playing one
   - `activeAnnotationId`: the selection, written by the user and the app, never by playback or Stop
   - `playingAnnotationId`: the annotation the playhead is in while playing; changes at every annotation boundary during playback

6. **AnnotationsContext** (`useAnnotations()`) - The annotations

7. **AnnotationOptionsContext** (`useAnnotationOptions()`) - `editable`, `linkEndpoints`, `continuousPlay`, `shortcuts`
   - State that follows the provider's `annotationList` prop; set through `usePlaybackControls()`. `shortcuts` is the prop's `annotationList.shortcuts`, read on every render (memoized on its JSON), with no setter

8. **PlaybackControlsContext** (`usePlaybackControls()`) - The actions both providers have
   - The value never changes

9. **AudioSettingsContext** (`useAudioSettings()`) - What the provider was configured with that a view also reads
   - `sampleRate`, `mono` (always false under the MediaElement provider). Row height, bar style and playhead width are `<WaveformViewOptions>`; a root resolves them and publishes them in the `ui` entry's `WaveformViewInfoContext`
   - Changes on a prop change, not on a settings click

10. **DisplaySettingsContext** (`useDisplaySettings()`) - The two settings a user toggles

- `timeFormat`, `isAutomaticScroll`
- Apart from the audio settings value because every clip's progress overlay and the visualization read that one

11. **ZoomContext** (`useZoom()`) - Changes on a zoom (under the MediaElement provider: its `samplesPerPixel` prop). **TimelineAxisContext** (`useTimelineAxis()`), beside it, changes on a tempo change too: where times and beats are drawn

Rendered by `WebAudioProvider` only, blocked by `MediaElementProvider` (18, eight of them internal):

12. **ArrangementContext** (`useArrangement()`) - The arrangement the provider was given; never changes for a mount

13. **EditorControlsContext** (`useEditorControls()`) - The actions only the multitrack editor has; the value never changes

14. **EngineRefsContext** (`useEngineRefs()`) - `playoutRef`, the engine's clock refs and functions; the value never changes

15. **LoopContext** (`useLoop()`) - Loop enabled flag and loop region

16. **SelectedTrackIdContext** (`useSelectedTrackId()`) - The selected track

17. **SelectedClipIdContext** (`useSelectedClipId()`) - The selected clip, always one of the selected track

18. **UndoRedoContext** (`useUndoRedo()`) - Whether undo and redo do something now

19. **TimelineContext** (`useTimeline()`) - Tracks (loaded clips), peaks (with placeholder records), duration (loaded audio), `isReady`
    - Changes on every clip operation (a trim once, on release) and on a zoom (peaks are computed per zoom level)
    - Also when audio or peaks arrive and when `isReady` changes

20. **MixerContext** (`useMixer()`) - Track states (the arrangement's mix, one per track) and master volume
    - Changes on every mute, solo, volume or pan change (each step of a slider drag)
    - Also when tracks are added, removed, renamed or reordered

21. **TrackReorderPreviewContext** (`useTrackReorderPreview()`) - The live track-reorder drag
    - Changes with each new drop place of a track reorder

22. **TrimPreviewContext** (internal, not exported) - The clip trim drag in progress: a source the drag handlers write on every pointer move; only the dragged clip's view and the root (for the width) subscribe. The value never changes

23. **TrimPreviewPeaksContext** (internal, not exported) - The stable function that draws the previewed clip from the provider's latest tracks; the value never changes

24. **PeaksOptionsContext** (internal, not exported) - What the provider draws clips with (the zoom, the rate, `mono`), as it is on the screen; the previewed clip's view draws with it

25. **RecordingTrackContext** (internal, not exported) - The track a take is recorded onto; the controls part gives that track's panel `isRecording`

26. **DragGuardContext** (internal, not exported) - The drags in progress, during which undo and redo do nothing

27. **TrackUseContext** (internal, not exported) - How the use of a control in a track's slot selects the track (`useSelectedTrack`'s `trackUse`); the value never changes

28. **PlayoutAdapterContext** (internal, not exported) - The adapter of the running engine: `useExportWav` renders with it, and an annotation edge drag is told when the adapter leaves; the value never changes

29. **ClipListContext** (internal, not exported) - What the list of clips and the clip panel edit with, and the clip selected last, for the list's Tab stop; the value never changes

Rendered by `MediaElementProvider` only, blocked by `WebAudioProvider` (2):

30. **PlaybackRateContext** (`usePlaybackRate()`) - The playback speed and its setter

31. **MediaElementTrackContext** (`useMediaElementTrack()`) - Duration, `isReady`, peaks (their clip carries the fades) and the player ref of the one track

**Key Files:**

- `packages/react/src/WebAudioProvider.tsx` - Context provider (flexible API)
- `packages/react/src/contexts/providerContexts.ts` - Context objects, value types and hooks of both providers
- `packages/react/src/SpectrogramIntegrationContext.tsx` - Optional spectrogram integration
- `packages/react/src/hooks/` - Reusable business logic
- `packages/react/src/components/` - React components
- `packages/engine/src/EditorEngine.ts` - Stateful timeline engine
- `packages/engine/src/arrangement/` - The arrangement: tracks, mix, undo history
- `packages/engine/src/adapterSync.ts` - Keeps the adapter in step with the arrangement
- `packages/engine/src/heardPosition.ts` - Where a play is heard: latency, look-ahead and loop wraps
- `packages/engine/src/loopRegion.ts` - The loop region, which stays on its beats
- `packages/engine/src/musicalTime.ts` - The tempos and time signatures of an arrangement (`arrangement.musicalTime`), with and without an engine
- `packages/engine/src/latency.ts` - Which latency counts: the app's on the adapter, else the browser's; a take's round trip
- `packages/engine/src/operations/` - Pure clip/timeline/viewport operations
- `packages/react/src/ui/components/WaveformFrame.tsx` - UI container
- `packages/playout/src/TonePlayout.ts` - Audio playback
- `packages/playout/src/songTempo.ts` - Runs Tone's Transport at the song's tempos: where the song is, its events, loop and end

## State Management

### Context Splitting for Performance (2025-01-21)

The providers use **35 separate contexts** (33 served by `WebAudioProvider`, 17 by `MediaElementProvider`, 15 of them by both; twelve of the 35 are internal), one per group of fields that change together, to optimize performance by isolating different update frequencies. This prevents unnecessary re-renders when frequently changing values (the selection during a drag, the cursor position on a seek, the active annotation during playback) update. Per-frame values never go through React state: they are read from refs and frame callbacks.

**Architecture:**

```typescript
// 1. Whether playback is running, and whether a play would start - changes on play, pause and stop, and at the first ready
export interface IsPlayingContextValue {
  isPlaying: boolean;
  /** A press of Play would play: false under WebAudioProvider until the first ready (#1203); always true under MediaElementProvider. */
  canPlay: boolean;
}

// 1b. Refs and functions with a stable identity - the value never changes (both providers)
export interface PlaybackRefsContextValue {
  currentTimeRef: React.RefObject<number>;
  visualTimeRef: React.RefObject<number>;
  registerFrameCallback: (id: string, cb: (data: FrameData) => void) => void;
  unregisterFrameCallback: (id: string) => void;
}

// 1c. Refs and functions of the multitrack engine - the value never changes (WebAudioProvider only)
export interface EngineRefsContextValue {
  playbackStartTimeRef: React.RefObject<number>; // context.currentTime when playback started
  audioStartPositionRef: React.RefObject<number>; // Audio position when playback started
  getPlaybackTime: () => number; // Current time from engine (auto-wraps at loops)
  getAudioContextTime: () => number;
  getLookAhead: () => number;
  getOutputLatency: () => number;
  playoutRef: React.RefObject<EditorEngine | null>;
}

// 2. User interaction state, one context per group that changes together
export interface AnnotationsContextValue {
  // both providers
  annotations: readonly AnnotationData[]; // the annotation store's list
}

export interface AnnotationOptionsContextValue {
  // both providers
  editable: boolean;
  linkEndpoints: boolean;
  continuousPlay: boolean;
  shortcuts: AnnotationShortcutMap | null; // annotationList.shortcuts, the key remap
}

export interface LoopContextValue {
  isLoopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
}

export interface SelectedTrackIdContextValue {
  selectedTrackId: TrackId | null;
}

export interface UndoRedoContextValue {
  canUndo: boolean;
  canRedo: boolean;
}

// 2b. The selection - changes on every pointer move of a selection drag
export interface SelectionContextValue {
  selectionStart: number;
  selectionEnd: number;
}

// 2c. The resting cursor position - changes on seek, pause, stop and a
// leftward selection drag; does not advance during playback
export interface CurrentTimeContextValue {
  currentTime: number;
}

// 2d. The selected annotation and the playing one - the playing one changes at every
//     annotation boundary during playback
export interface ActiveAnnotationContextValue {
  activeAnnotationId: string | null; // the selection: the user and the app write it
  playingAnnotationId: string | null; // the annotation the playhead is in, or the cursor while paused
}

// 3. Control functions - Stable, don't cause re-renders
// 3a. The actions both providers have
export interface PlaybackControlsContextValue {
  play: (startTime?: number, playDuration?: number) => Promise<void>;
  pause: () => void;
  stop: () => void;
  seekTo: (time: number) => void;
  setSelection: (start: number, end: number) => void;
  setTimeFormat: (format: TimeFormat) => void;
  setAutomaticScroll: (enabled: boolean) => void;
  getScrollContainers: () => readonly HTMLElement[]; // every view's scrolling element, in registration order
  registerScrollContainer: (element: HTMLElement | null) => (() => void) | undefined; // a ref callback; returns the removal
  getViewNumber: (element: HTMLElement | null) => number | undefined; // the provider's number for a view
  setContinuousPlay: (enabled: boolean) => void;
  setAnnotationsEditable: (enabled: boolean) => void;
  setLinkEndpoints: (enabled: boolean) => void;
  annotationPreview: AnnotationPreviewHandle;
  annotationStore: AnnotationStore | undefined; // the provider's prop; changes only with it
  setActiveAnnotationId: (id: string | null) => void;
  playAnnotation: (annotation: AnnotationData) => void; // a click on a box or a list row
}

// 3b. The actions only the multitrack editor has (WebAudioProvider only)
export interface EditorControlsContextValue {
  // Track mixer, by track id; each call an undo step (MixerChangeOptions from engine)
  setTrackMute: (trackId: TrackId, muted: boolean, options?: MixerChangeOptions) => void;
  setTrackSolo: (trackId: TrackId, soloed: boolean, options?: MixerChangeOptions) => void;
  setTrackVolume: (trackId: TrackId, volume: number, options?: MixerChangeOptions) => void;
  setTrackPan: (trackId: TrackId, pan: number, options?: MixerChangeOptions) => void;
  reorderTrack: (trackId: TrackId, toIndex: number) => void;
  setTrackDragPreview: React.Dispatch<React.SetStateAction<TrackDragPreview | null>>;
  setSelectedTrackId: (trackId: TrackId | null) => void;
  // Zoom
  zoomIn: () => void;
  zoomOut: () => void;
  // Master volume
  setMasterVolume: (volume: number) => void;
  // Loop
  setLoopEnabled: (enabled: boolean) => void;
  setLoopRegion: (start: number, end: number) => void;
  setLoopRegionFromSelection: () => void;
  clearLoopRegion: () => void;
  // Undo/Redo
  undo: () => void;
  redo: () => void;
}

// 4. View - what the provider was configured with; changes on a prop change
export interface AudioSettingsContextValue {
  sampleRate: number;
  mono: boolean;
}

// 4a. The two settings a user toggles
export interface DisplaySettingsContextValue {
  timeFormat: TimeFormat;
  isAutomaticScroll: boolean;
}

// 4b. Zoom - changes on a zoom
export interface ZoomContextValue {
  samplesPerPixel: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
}

// 4c. Timeline - changes on every clip operation (a trim once, on release), a zoom and audio arriving
export interface TimelineContextValue {
  tracks: readonly ClipTrack[]; // the arrangement's tracks without their loading clips
  peaksDataArray: TrackClipPeaks[]; // one row per track; placeholder records for loading clips
  duration: number; // loaded audio
  isReady: boolean;
}

// 4d. Mixer - changes on every mute, solo, volume or pan change, and when tracks are added, removed or reordered
export interface MixerContextValue {
  // One entry per track, in the order of `tracks`, also while a track loads.
  // Derived from the arrangement's mixer (a map by track id).
  trackStates: TrackState[];
  masterVolume: number;
}

// 4e. Live track-reorder drag - changes with each new drop place
export interface TrackReorderPreviewContextValue {
  trackDragPreview: TrackDragPreview | null;
}

// 5. MediaElementProvider only
export interface PlaybackRateContextValue {
  playbackRate: number;
  setPlaybackRate: (rate: number) => void;
}

export interface MediaElementTrackContextValue {
  duration: number;
  isReady: boolean;
  peaksDataArray: TrackClipPeaks[];
  playoutRef: React.RefObject<MediaElementPlayout | null>;
}
```

**Usage Pattern:**

Components subscribe only to the contexts they need:

```typescript
// Animation component: frame callbacks while playing, the resting position otherwise
export const Playhead = () => {
  const { isPlaying } = useIsPlaying();
  const { registerFrameCallback, unregisterFrameCallback } = usePlaybackRefs(); // never re-renders
  useCurrentTime(); // re-render on seek/pause/stop so the resting position is redrawn
  const { pixelAtSeconds } = useTimelineAxis(); // Changes on a zoom and a tempo change
  // ... move the playhead element from the frame callback / an effect
};

// Control component subscribes to state and controls only
// (`@dawcore/react/annotations`, `components/AnnotationCheckboxes.tsx`)
export const ContinuousPlayCheckbox = () => {
  const { continuousPlay } = useAnnotationOptions(); // User interactions
  const { setContinuousPlay } = usePlaybackControls(); // Stable functions
  // NO re-renders during 60fps animation!
};
```

**Benefits:**

- ✅ **No unnecessary re-renders:** Checkboxes don't re-render during animation
- ✅ **Stable 60fps:** Animation loop runs smoothly without UI thrashing
- ✅ **Better performance:** Each component updates only when relevant data changes
- ✅ **Type-safe:** Full TypeScript support with separate interfaces

**Location:** `packages/react/src/contexts/providerContexts.ts` (contexts, value types, hooks); `packages/react/src/WebAudioProvider.tsx` and `packages/react/src/MediaElementProvider.tsx` (the providers that render them)

### Custom Hooks Architecture

Business logic is extracted into reusable custom hooks that can be used by any component:

**Hooks (in `packages/react/src/hooks/`):**

- `useAnimationFrameLoop` - Shared rAF lifecycle for both playlist providers
- `useCreateArrangement` - Makes the Arrangement (tracks, mix, undo history, audio loading) once per component instance
- `useArrangementTracks` / `useArrangementSources` / `useMusicalTime` - An arrangement's tracks (loading clips included) / where each audio source is / its tempos and time signatures
- `useClipDragHandlers` - Clip drag-to-move and boundary trimming on the provider's arrangement (one call and one undo step each, on release; a trim and the move of a MIDI clip are previewed in the view while dragged)
- `useClipSplitting` - Split clips at playhead; `splitClipAt(clipId, splitTime)` finds the clip by its id (arrangement.splitClip)
- `useSnapFunction` - The snap function of a snap value (core's `SnapTo`, or a function), from the zoom, the rate, the ruler drawn and the tempos of the song; what `ClipInteractionProvider` gives its move modifier and trims
- `useAnnotationDragHandlers` - Annotation edge drag logic (called by `WaveformAnnotationBoxes`; exported for a custom row of boxes)
- `useAnnotationKeyboardControls` - The keys of an annotation widget (the lane and the list call it)
- `useKeyboardShortcuts` - Flexible keyboard shortcut system
- `usePlaybackShortcuts` - Default playback shortcuts (0 = rewind)
- `useDynamicEffects` - Master effects chain with runtime parameter updates
- `useTrackDynamicEffects` - Per-track effects management
- `useAudioEffects` - Audio effects management
- `useExportWav` - WAV export via `renderToneOffline` (a `Tone.Offline` variant, `utils/renderToneOffline.ts`)
- `useSelectionState` - Selection start/end (owned by the hook, handed to the engine)
- `useLoopState` - Loop enabled/start/end (owned by the hook, handed to the engine)
- `useSelectedTrack` - Selected track ID (owned by the hook, handed to the engine), and how the use of a track's controls selects it (`trackUse`)
- `useMasterVolume` - Master volume (owned by the hook, handed to the engine)
- `useZoomControls` - Zoom samplesPerPixel/canZoomIn/Out (owned by the hook, handed to the engine)
- `useTimeFormat` - Time formatting and format selection
- `useOutputMeter` - Master bus output VU metering via AudioWorklet (returns a `MeterSource`, not state)
- `useWaveformDataCache` - Web worker peak generation and cache
- `useDragSensors` - @dnd-kit sensor configuration

Users can:

1. Use hooks to build custom UIs with their own components
2. Compose hooks for specific functionality
3. Maintain full type safety with TypeScript
4. Test hooks independently from UI

See `packages/react/src/hooks/` for hook implementations.

### Component State (React useState)

State lives in `WebAudioProvider` and is distributed across the split contexts:

```typescript
// IsPlayingContext, CurrentTimeContext: core's play state, one per provider (not React state),
// each field read with useSyncExternalStore (providerInternals/usePlayback.ts)
const { isPlaying, isStarting, currentTime, playback } = usePlayback(/* … */);

// ActiveAnnotationContext (providerInternals/useAnnotationState.ts)
const [activeAnnotationId, setActiveAnnotationId] = useState<string | null>(null); // the selection
const [playingAnnotationId, setPlayingAnnotationId] = useState<string | null>(null); // the animation loop; usePausedAnnotationMark while paused

// AnnotationsContext: the annotations are the `annotationStore` prop's (useSyncExternalStore), not state
// AnnotationOptionsContext (providerInternals/useAnnotationState.ts): state that follows the prop
const [editable, setAnnotationsEditable] = useFollowedOption(annotationList?.editable);
const [linkEndpoints, setLinkEndpoints] = useFollowedOption(annotationList?.linkEndpoints);
const [continuousPlay, setContinuousPlay] = useFollowedOption(annotationList?.isContinuousPlay);

// SelectionContext (owned by useSelectionState)
const [selectionStart, setSelectionStart] = useState(0);
const [selectionEnd, setSelectionEnd] = useState(0);

// TimelineContext — derived from `tracks` during render, not state
const duration = useMemo(() => timelineDuration(tracks), [tracks]);
const peaksDataArray = useMemo(/* derivePeaks(...) with a per-clip cache */);
```

Access contexts using specialized hooks:

```typescript
const { isPlaying } = useIsPlaying();
const { currentTimeRef } = usePlaybackRefs();
const { annotations } = useAnnotations();
const { continuousPlay } = useAnnotationOptions();
const { selectionStart, selectionEnd } = useSelection();
const { currentTime } = useCurrentTime();
const { activeAnnotationId, playingAnnotationId } = useActiveAnnotation();
const { play, pause, setContinuousPlay } = usePlaybackControls();
const { duration, tracks } = useTimeline();
```

### Refs for Performance

```typescript
const playoutRef = useRef<EditorEngine | null>(null); // Engine ref (renamed from TonePlayout)
const currentTimeRef = useRef<number>(0); // For animation loop
const isSelectingRef = useRef(false); // For mouse interactions
```

## Build Process

### 1. TypeScript Compilation (tsup)

Each package builds independently:

```bash
pnpm build  # Runs tsup for all packages
```

Output per package:

- `dist/index.js` (CJS)
- `dist/index.mjs` (ESM)
- `dist/index.d.ts` (Types)

### 2. Multi-Entry Packages

All packages build with tsup — no Vite in the package build pipeline (#317; tsup auto-externalizes `dependencies`/`peerDependencies` so no manual `external` list drifts). Two packages emit more than a single `index` bundle:

- **`@dawcore/react`** — `tsup.config.ts` lists nine entries with `splitting: true`: the shared root (`src/index.tsx`), one entry per provider (`web-audio.ts`, `media-element.ts`), the lazy Tone.js `createAdapter` (`tone-adapter.ts`), the `/tone` subpath (Tone-coupled hooks/effects/export), and the folders `ui`, `annotations`, `recording` and `spectrogram`.
- **`@dawcore/spectrogram`** — three tsup entry blocks: main (CJS+ESM+DTS), `worker/spectrogram.worker` (ESM-only, no DTS), and `orchestrator/index` (ESM+DTS) under the `./orchestrator` subpath.

### 3. Docusaurus Website

```bash
pnpm website        # Start dev server (localhost:3000)
pnpm website:build  # Production build
```

Docusaurus webpack aliases resolve workspace packages from source for live development.

## Key Integration Points

### Audio Playback Flow

```
User clicks Play button
    ↓
Check for selection? (core's selectionOrCursorPlay)
    ├─ Yes → play(start, end - start)
    └─ No  → play(cursor)
    ↓
playback.send({ type: 'play', … })          (core's createPlayback, one per provider)
    ↓
Can it start at once?
    ├─ No  → "starting" (isStarting) until the engine is built and the audio context runs
    └─ Yes ↓
"playing" → EditorEngine.play(from, end) → adapter → TonePlayout (Tone.js)
    ↓
Animation loop (requestAnimationFrame): time refs, frame callbacks (playhead, progress)
    ↓
The end of the play, Stop or Pause → playback.send(…) → the cursor rests, currentTime changes
```

### Optional Engine Resolution (`@dawcore/react`)

`WebAudioProvider`/`MediaElementProvider` never statically import an audio engine — `playout`, `media-element-playout`, and `tone` are optional peer dependencies resolved at runtime:

```
WebAudioProvider builds an engine
    ↓
await createAdapter()   (required prop; a new function builds a new engine)
    └─ useToneAdapter's: import('@waveform-playlist/playout').catch(…)
          ├─ Success → configureGlobalContext? → createToneAdapter
          └─ Failure → install-hint error → onError

MediaElementProvider mounts
    ↓
createPlayout prop supplied?
    ├─ Yes → call factory directly
    └─ No  → import('@waveform-playlist/media-element-playout').catch(…)
              (src/playout/resolveMediaElementPlayout.ts)
    ↓
Tone-coupled hooks/effects/export (useDynamicEffects, useExportWav, …)
    are only reachable via the `@dawcore/react/tone` subpath —
    the core entry's static import graph stays engine-free under every bundler
```

### Clip Mutation Flow (Move/Trim/Split)

```
User drags clip
    ↓
useClipDragHandlers → arrangement.moveClip(clipId, delta)   (seconds; a trim: a view-only preview while dragged, then arrangement.trimClip(clipId, boundary, delta) on release)
    ↓
Arrangement:
    ├─ Constrains delta (collision detection among loaded clips)
    ├─ New tracks array (undo step), tracksVersion++
    └─ Tells the engine, if one is attached: adapter.updateTrack() (syncs TonePlayout), 'statechange'
    ↓
Provider (subscribed to the arrangement):
    └─ useArrangementView derives the new tracks and rows; with no engine attached the change is kept for the next one
```

### Effects & Plugin Audio Path (dawcore)

Per-track and master effect chains insert into the native transport's signal path:

```
Clip source (AudioBufferSourceNode)
    ↓
TrackNode input (unity)
    ↓
Per-track EffectsChainController        ← transport.connectTrackEffects(trackId, chain.input, chain.output)
    (ordered entries: native-* | wam)       pre-fader insert
    ↓
TrackNode (volume → pan → mute)
    ↓
Master gain
    ↓
Master EffectsChainController           ← transport.connectMasterOutput(chain)
    ↓
audioContext.destination
```

**WAM plugin lifecycle:**

```
editor.addWamPlugin(url)  /  editor.addFaustEffect(dspCode)
    ↓
dynamic import @dawcore/wam (and @dawcore/faust for compilation)
    ↓
ensureWamHost(audioContext)             # idempotent per context
    ↓
createWamInstance(url, …)               # or compileFaustToWam → createWamInstanceFromFactory
    ↓
EffectsChainController entry { kind: 'wam' }   # input = output = plugin audioNode
    ↓
WAM transport bridge broadcasts wam-transport events (play/seek/tempo/meter)
```

**Offline export path** (`editor.exportAudio()`):

```
OfflineAudioContext (the content; with an effect and no `duration`, 60 s more)
    ├─ Clips scheduled statically: source.start(when, offset, duration) — no Transport
    ├─ MIDI tracks: one buffer for all, into the master volume (engine's prepareExportMidi, mix():
    │   one track at a time, the adapter's prepareMidiRender() → its chain → volume and pan)
    ├─ Chains rebuilt from persisted state (getEffectsState):
    │   ├─ native entries via the effect registry
    │   └─ WAM entries via ensureWamHost(offlineCtx) + re-instantiation with saved state
    │       (worklets are context-bound; Faust entries recompile from saved DSP)
    └─ startRendering() → AudioBuffer → cut where the tail is quiet (core's exportEndFrame, cutExport) → WAV
```

## Example Page Flow

### Example Components (Docusaurus)

Examples are React components in `website/src/components/examples/`:

1. **Component:** e.g., `AnnotationsExample.tsx`
   - Self-contained React component
   - Uses `WebAudioProvider` pattern
   - Loads audio and annotations

2. **Page Wrapper:** `website/src/pages/examples/annotations.tsx`
   - Uses `createLazyExample()` for SSR compatibility
   - Lazy loads the example component

3. **Component Lifecycle:**
   - Load audio → decode → generate peaks
   - Initialize TonePlayout via context
   - Render waveform canvas

### Multi-Clip Example

**Purpose:** Demonstrates multiple audio clips per track with gaps and different timing.

**Architecture - File-Reference Data Model:**

The multi-clip example uses a **file-reference architecture** to efficiently handle multiple clips that share the same audio file:

```typescript
// Audio files - each loaded and decoded once
// Albert Kader minimal techno stems
const audioFiles = [
  { id: 'kick', src: 'media/audio/AlbertKader_Ubiquitous/01_Kick.opus' },
  { id: 'bass', src: 'media/audio/AlbertKader_Ubiquitous/08_Bass.opus' },
  { id: 'synth', src: 'media/audio/AlbertKader_Whiptails/09_Synth1.opus' },
  { id: 'loop', src: 'media/audio/AlbertKader_Whiptails/01_Loop1.opus' },
];

// Track configuration - clips reference files by ID
const trackConfigs = [
  {
    name: 'Kick',
    clips: [
      { fileId: 'kick', startTime: 0, duration: 8, offset: 0 },
      { fileId: 'kick', startTime: 12, duration: 5, offset: 8 },
    ],
  },
  // ... more tracks
];
```

**Two-Phase Loading:**

1. **Step 1:** Load all audio files once, store in Map by ID

   ```typescript
   const fileBuffers = new Map(loadedFiles.map((f) => [f.id, f.buffer]));
   ```

2. **Step 2:** Create tracks by referencing loaded buffers via `fileId`
   ```typescript
   const audioBuffer = fileBuffers.get(clipConfig.fileId);
   ```

**Benefits:**

- ✅ Each audio file loaded only once
- ✅ Multiple clips can reference the same file without reloading
- ✅ Easy to copy/paste clip configurations
- ✅ Efficient memory usage

**Location:** `website/src/components/examples/MultiClipExample.tsx`

## Development Workflow

### Local Development

```bash
# Terminal 1: Docusaurus dev server (hot reload)
pnpm website

# Terminal 2: Build packages after changes (if needed)
pnpm build
```

### Testing Changes

1. Edit code in `packages/`
2. Docusaurus hot reloads automatically (webpack aliases resolve from source)
3. For dist changes, run `pnpm build` then hard refresh browser (Cmd+Shift+R)
4. Check `http://localhost:3000/waveform-playlist/examples/`

## Important Files

### Configuration

- `pnpm-workspace.yaml` - Workspace configuration
- `package.json` - Root package, scripts
- `tsconfig.json` - TypeScript base config
- `packages/*/tsup.config.ts` - Build configs
- `website/docusaurus.config.ts` - Docusaurus config with webpack aliases

### Entry Points

- `packages/react/src/index.tsx` - Main bundle entry
- `packages/react/src/ui/index.tsx` - Component library exports
- `website/src/components/examples/` - Example components

### Documentation

- `CLAUDE.md` - AI development notes and architectural decisions
- `packages/*/CLAUDE.md` - notes of one package, loaded when a file of that package is read
- `packages/react/notes/`, `packages/dawcore/notes/` - the notes of those two packages, one file per topic; the package's `CLAUDE.md` is the index that says which file to read before changing which part
- `.claude/skills/<name>/SKILL.md` - project skills: task-specific notes loaded when a task matches the skill's description (unit tests, e2e, browser probes, when browsers let audio start, mutation checks, React patterns, dnd-kit, design proposals, review rounds, dependency updates, releasing, state ownership, translatable strings). The root `CLAUDE.md` has the table
- `PROJECT_STRUCTURE.md` - This file

## Flexible/Headless API Architecture

The playlist now provides a **flexible/headless API** using React Context and primitive components, allowing complete customization of layout and controls.

### Architecture Pattern

**Hybrid Approach:** Provider + Primitives + Composed Parts

- `WebAudioProvider` wraps your app and provides state via context
- Primitive components (PlayPauseButton, ZoomInButton, etc.) work anywhere inside the provider
- The view is composed from parts inside `WaveformRoot`. The children of `WaveformTrackControls` are the control panel of one track, rendered once per track inside that track's context (`useTrack()`); the default panel and its pieces are exported. `Waveform` is the ready-made composition
- Split context hooks (`useTimeline`, `usePlaybackControls`, `useEditorControls`, etc.) provide direct access to state/methods

### Benefits

1. **Maximum Flexibility** - Place controls anywhere in your layout
2. **Customizable Track Controls** - Compose a track's panel from the exported pieces, or write your own with `useTrack()`
3. **Access to State** - Build entirely custom components using the hook
4. **Type Safety** - Full TypeScript support with auto-completion
5. **Good Defaults** - Waveform provides sensible default track controls

### Usage Patterns

**Option 1: Flexible API with Provider (Recommended)**

```typescript
import {
  PlayPauseButton,
  StopButton,
  WaveformTimescale,
  WaveformTracks,
  WaveformSelection,
  WaveformPlayhead,
} from '@dawcore/react';
import {
  WebAudioProvider,
  WaveformRoot,
  WaveformTrackControls,
  MasterVolumeControl,
  useTrack,
} from '@dawcore/react/web-audio';
import { useToneAdapter } from '@dawcore/react/tone-adapter';

// Custom track controls: rendered once per track by WaveformTrackControls,
// and useTrack() is the track this copy is drawn for
const CustomTrackControls = () => {
  const { muted, isRecording, setMuted } = useTrack();
  return (
    <button disabled={isRecording} onClick={() => setMuted(!muted)}>
      {muted ? 'Unmute' : 'Mute'}
    </button>
  );
};

// Your custom layout
function MyEditor() {
  const createAdapter = useToneAdapter();
  return (
    <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter} samplesPerPixel={1024}>
      <div className="my-layout">
        <div className="controls">
          <PlayPauseButton />
          <StopButton />
          <MasterVolumeControl />
        </div>

        <WaveformRoot>
          <WaveformTimescale />
          <WaveformTrackControls>
            <CustomTrackControls />
          </WaveformTrackControls>
          <WaveformTracks />
          <WaveformSelection />
          <WaveformPlayhead />
        </WaveformRoot>
      </div>
    </WebAudioProvider>
  );
}
```

**Option 2: Individual Hooks (Advanced)**

```typescript
import { useTimeFormat } from '@dawcore/react';

const { formatTime } = useTimeFormat();
```

### Example Components

See `website/src/components/examples/` for complete examples covering minimal setup, stem tracks, effects, fades, recording, annotations, spectrogram, Web Components, and more. Standalone Vite apps in `examples/` (`dawcore-native`, `dawcore-tone`, `dawcore-wam`) cover the `@dawcore/*` Web Components stack.

### Documentation

- `website/src/components/examples/FlexibleApiExample.tsx` - Flexible API example

## E2E Testing

**Location:** `e2e/`, **Config:** `playwright.config.ts`

**Commands:** `pnpm test`, `pnpm test:ui`, `pnpm test:headed`, `pnpm test:areas` (checks the area tags; part of CI)

**Environment:** `BASE_PATH` (default: `/waveform-playlist`), `PORT` (default: `3000`), `E2E_AREA` (run part of the suite: one or more area names, comma-separated)

**Areas:** every test carries a surface tag (`@react` or `@webcomponents`) and optional feature tags, named after the GitHub area labels. `e2e/areas.ts` maps each area to the dev servers and the routes it needs; `playwright.config.ts` (test filter, servers) and `e2e/global-setup.ts` (route warm-up) read the selection from it, and `scripts/e2e/check-areas.mjs` checks the tags of the listed suite and the pages the specs open against it.

**Accessibility scan:** `e2e/axe.spec.ts` runs axe-core (`@axe-core/playwright`, WCAG 2.2 AA and best practices) on every Docusaurus example page (the routes of `react` in `e2e/areas.ts`, which `scripts/e2e/areas.test.mjs` keeps equal to the page files; light and dark colour scheme) and every dawcore-native page (`examples/dawcore-native/*.html`, fixtures left out). The examples on other dev servers (dawcore-tone, dawcore-wam, react-starter, media-element-player) are not scanned. `e2e/axe-known.ts` lists the violations that wait for a fix, each against its open issue (none when the list is empty); a violation no entry matches, or an entry (or one of its selectors or colour pairs) that matches nothing on a page it names, fails the page's test.

### Data Attributes

| Attribute               | Purpose                                                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `data-clip-id`          | Draggable clip headers                                                                                                         |
| `data-boundary-edge`    | Trim handles (left/right)                                                                                                      |
| `data-clip-container`   | Clip wrapper                                                                                                                   |
| `data-scroll-container` | Playhead click target                                                                                                          |
| `data-focus-ring`       | An element that is the focus ring of the scroll area (both editors) or of an annotation box (React; dawcore's is an `::after`) |
| `data-clip-name`        | The name in a clip's header                                                                                                    |

### pointer-events Architecture

Enables click-through for playhead positioning while keeping clips interactive:

- `ClickOverlay`: `pointer-events: auto` (catches timeline clicks)
- `ClipContainer`: `pointer-events: none` (passes clicks through)
- `ClipHeader`, `ClipBoundary`: `pointer-events: auto` (re-enabled for drag/trim)

## Future Improvements

See `TODO.md` for roadmap and progress tracking.

Architectural patterns and conventions documented in `CLAUDE.md`.
