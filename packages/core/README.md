# @waveform-playlist/core

Core types, interfaces and utilities for waveform-playlist — pure functions and TypeScript types with zero runtime dependencies.

Used by nearly every `@waveform-playlist/*` and `@dawcore/*` package (`engine`, `playout`, `media-element-playout`, `browser`, `ui-components`, `recording`, `annotations`, `spectrogram`, `midi`, `transport`, `dawcore`, `dawcore-spectrogram`, `dawcore-midi`, `webaudio-peaks`, `loaders`, and more). Most consumers get it transitively — install it directly only if you're building on the clip model, timeline math, or fade curves yourself.

## Features

- **Clip & track types** — `AudioClip`, `ClipTrack`, `Fade`/`FadeType`, `Peaks`/`Bits`/`PeakData`, `WaveformDataObject`
- **Clip times in seconds** — a clip's `start`, `duration`, `offset` and `sourceDuration` are seconds and do not depend on a sample rate. `createClipFromSeconds`/`createClipFromTicks` build clips; `clipTimeUnits`/`clipEndUnits` compare clip times exactly on one grid; `clipTimelineSamples`/`clipSourceSamples` give the sample counts at a rate you name
- **Fade curves** — linear, exponential, logarithmic, and S-curve generators for native Web Audio `AudioParam` (no Tone.js dependency)
- **Decibel utilities** — gain ↔ dB ↔ normalized-0-1 conversions for meters and volume controls
- **Peaks generation** — real-time min/max peak extraction during recording
- **Musical time** — PPQN tick math, bar/beat conversion, time-signature meter detection, grid snapping
- **Keyboard shortcuts** — a framework-agnostic shortcut matcher shared by the React and Web Components layers
- **Annotation store** — `createAnnotationStore`, the one owner of a list of annotations that both React providers take as `annotationStore`: `set` / `update` apply at once, `rename(from, to)` gives an annotation a new id and tells subscribers it was a rename (so the selection follows it), every list is put in time order and checked for finite times, unique ids, one kind (all tick-based or all seconds-based), no annotation ending before it starts and no overlap (a `TypeError` otherwise; `updateAnnotationsIfValid` returns the rule broken instead of throwing; check data where you load it, with `annotationEntryProblem`, before it reaches the store), and an optional `beforeChange` rule can accept, refuse or adjust each change
- **Spectrogram canvas-ID contract** — canonical build/parse helpers for the `${clipId}-ch${n}-chunk${m}` canvas ID format (with `@${viewNumber}` after it for a canvas of a numbered view: the React views number every canvas, so their ids end `@1` even with one view) shared by the worker pool and rendering layers
- **HTTP range support probing** — detect whether an audio host supports byte-range seeking

## Installation

```bash
npm install @waveform-playlist/core
```

Zero dependencies — safe to install anywhere without pulling in Web Audio, React, or Tone.js.

## Usage

```typescript
import { createClipFromSeconds, clipTimelineSamples, gainToDb } from '@waveform-playlist/core';

// Build a clip from a decoded AudioBuffer, positioned at 2.5s on the timeline
const clip = createClipFromSeconds({
  audioBuffer,
  start: 2.5,
  offset: 0,
  fadeIn: { duration: 0.5, type: 'linear' },
});

clip.start; // 2.5
clip.duration; // audioBuffer.duration

// Where it lies on a timeline counted at 48000 Hz
clipTimelineSamples(clip, 48000); // { startSample: 120000, durationSamples: … }

// Convert a linear gain value to dB for a Tone.js Volume node
gainToDb(0.5); // ≈ -6.02
```

```typescript
import { buildSpectrogramCanvasId, parseSpectrogramCanvasId } from '@waveform-playlist/core';

const id = buildSpectrogramCanvasId({ clipId: 'clip-1', channelIndex: 0, chunkIndex: 3 });
// "clip-1-ch0-chunk3"

parseSpectrogramCanvasId(id);
// { clipId: 'clip-1', channelIndex: 0, chunkIndex: 3 }

// A canvas of the second view under one provider
buildSpectrogramCanvasId({ clipId: 'clip-1', channelIndex: 0, chunkIndex: 3, viewNumber: 2 });
// "clip-1-ch0-chunk3@2" (a viewNumber that is not a safe integer of 1 or more throws a TypeError)

parseSpectrogramCanvasId('clip-1-ch0-chunk3@2');
// { clipId: 'clip-1', channelIndex: 0, chunkIndex: 3, viewNumber: 2 }
```

## API

| Module                           | Key exports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types/`                         | `AudioClip`, `ClipTrack`, `Track`, `Fade`, `FadeType`, `Peaks`, `Bits`, `PeakData`, `WaveformDataObject`, `SpectrogramConfig`, `RenderMode`, `ColorMapValue`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `clipTimeHelpers`                | `clipPixelWidth`, `trackChannelCount`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `clipTime`                       | `CLIP_TIME_UNITS_PER_SECOND`, `MIN_CLIP_DURATION_SECONDS`, `CLIP_TIME_LIMIT_SECONDS` and `CLIP_TIME_LIMIT_UNITS` (clip times are below 2^22 s), `clipTimeOverLimit`, `clipTimeLimitMessage`, `clipRunsPastSource` and `clipPastSourceMessage` (a clip's end in the source past the end of its source), `clipTimeUnits`, `clipTimeSeconds`, `clipEndUnits`, `clipDurationUnits`, `clipSourceEndUnits` (compare clip times on the grid: a clip's end is the unit of `start + duration`, its length the units from its start to its end, its end in the source the unit of its offset plus that length), `fitClipToSource(clip, sourceSeconds)` (a duration fitted to a source: cut at its end, to within one grid unit, with the overrun in units; null when the offset is at or past it), `clipTimelineSamples(clip, rate)`, `clipSourceSamples(clip, rate)` (sample counts at a stated rate) |
| clip constructors (`types/clip`) | `createClipFromSeconds`, `createClipFromTicks`, `createTrack`, `isLoadingClip`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `fades`                          | `applyFadeIn`, `applyFadeOut`, `generateCurve`, `linearCurve`, `exponentialCurve`, `logarithmicCurve`, `sCurveCurve`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `clipFades`                      | `scheduleClipFades`, `scheduleLiveClipFades`, `ClipFadeSchedule`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `panStage`                       | `createPanStage`, `panMatrix`, `PAN_LAW_RAMP_SECONDS`, `PanStage`, `PanMatrix`, `PanStageContext`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `panLaw`                         | `PanLaw`, `DecidedPanLaw`, `DEFAULT_PAN_LAW`, `isDecidedPanLaw`, `audioPanLaw`, `trackPanLaw`, `TrackPanLawSource`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `utils/dBUtils`                  | `gainToDb`, `dBToNormalized`, `normalizedToDb`, `gainToNormalized`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `utils/conversions`              | `samplesToSeconds`, `secondsToSamples`, `samplesToPixels`, `pixelsToSamples`, `pixelsToSeconds`, `secondsToPixels`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `utils/beatsAndBars`             | `PPQN`, `ticksPerBeat`, `ticksPerBar`, `ticksToSamples`, `samplesToTicks`, `snapToGrid`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `utils/musicalTicks`             | `computeMusicalTicks`, `snapToTicks`, `snapTickToGrid`, `SnapTo`, `MusicalTick`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `utils/meterDetection`           | `MeterEntry`, `detectMeterChanges`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `utils/peaksGenerator`           | `generatePeaks`, `appendPeaks`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `utils/audioBufferUtils`         | `concatenateAudioData`, `createAudioBuffer`, `appendToAudioBuffer`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `utils/latency`                  | `resolveRecordingOffsetSamples` — override-vs-auto recording latency compensation (shared by React + dawcore)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `utils/carveClipRange`           | `carveClipRange` — punch-in replace: carve a range of the timeline (seconds) out of a clip list (trim/remove/split); `carveTrackClipRange` — the same over loaded and loading clips (a loading clip in seconds), returning `{ clips, dropped }` (`dropped`: loading tails with less than a grid unit of their peaks left)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `loadingClipSpan`                | `loadingClipSpan`, `LoadingClipSpan` — where a clip still loading lies, in seconds (its length from `duration` or peaks, or unknown)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `keyboard`                       | `KeyboardShortcut`, `KeyBinding`, `handleKeyboardEvent`, `matchesKeyBinding`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `shortcuts`                      | `DEFAULT_PLAYBACK_SHORTCUTS`, `DEFAULT_SPLITTING_SHORTCUTS`, `DEFAULT_UNDO_SHORTCUTS`, `bindShortcuts`, `keyBindingOf`, `remapBindings`, `remapUndoBindings` (the built-in key bindings of both editors, and a remap of them); types `PlaybackShortcutMap`, `SplittingShortcutMap`, `UndoShortcutMap`, `ShortcutBindings`, `ShortcutHandler`, `PlaybackShortcutAction`, `SplittingShortcutAction`, `UndoShortcutAction`                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `annotations/store`              | `createAnnotationStore`, `updateAnnotationsIfValid`, `AnnotationStore`, `AnnotationStoreOptions`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `annotations/listRules`          | `isTickBasedAnnotation`, `compareAnnotationOrder`, `annotationEntryProblem`, `annotationProblemMessage`, `changedTickBasedAnnotation`, `AnnotationProblem` — the rules a list of annotations follows, shared by the store and dawcore's `<daw-annotation-track>`; `changedTickBasedAnnotation` is the React editor's check that an edit leaves tick-based times alone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `annotations/bounds`             | `applyAnnotationBounds`, `AnnotationBoundsChange` — write `start`/`end` onto annotations by id                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `annotations/lookup`             | `createAnnotationLookup`, `AnnotationLookup` — per-frame lookups for a playback loop: the annotation the playhead is in (`start <= time < end`, the first in list order) and an annotation by id, cached against the array's identity                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `spectrogramCanvasId`            | `buildSpectrogramCanvasId`, `parseSpectrogramCanvasId`, `SpectrogramCanvasIdParts`, `SpectrogramCanvasRegistration`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `probeRangeSupport`              | `probeRangeSupport`, `RangeSupport`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `enumerateMicrophones`           | `enumerateMicrophones`, `watchMicrophoneDevices`, `MicrophoneEnumeration` — permission-free device listing with `supported`/`hasLabels` flags (labels are browser-redacted pre-permission)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `constants`                      | `MAX_CANVAS_WIDTH`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

## Examples & Documentation

- Guides: [naomiaro.github.io/waveform-playlist](https://naomiaro.github.io/waveform-playlist/)

## License

MIT

## Pan stage

`createPanStage(audioContext, pan, panLaw)` builds a track's pan stage from plain gain, splitter and merger nodes. Every renderer in this project pans with it — the native transport, the Tone.js adapter and both offline exports — instead of a Web Audio `StereoPannerNode` or a Tone.js `Panner`.

```typescript
import { createPanStage, trackPanLaw } from '@waveform-playlist/core';

const stage = createPanStage(audioContext, track.pan, trackPanLaw(track)); // 'mono' | 'stereo'
faderNode.connect(stage.input);
stage.output.connect(muteNode);

stage.setPan(-0.5);
stage.setPanLaw('stereo'); // the four gains ramp over 10 ms
stage.dispose();
```

Why not the built-in nodes:

- **`StereoPannerNode`** chooses its pan law from the signal it receives: equal-power for mono input (−3 dB per side at centre), the stereo law for stereo input (unity at centre). Track effects are pre-fader inserts, so the panner would be fed by the effects chain and the law would follow the chain's output: a mono track would jump about 3 dB at centre as soon as a stereo effect was added.
- **Tone.js `Panner`** wraps a `StereoPannerNode` with a fixed channel count. On Tone's default context (standardized-audio-context) that setting cannot be changed, so a mono track's panner is locked to one channel and a stereo effect on the track is summed to mono before it is panned.

The stage implements the same two laws as `StereoPannerNode` (`panMatrix(pan, panLaw)` is the pure math) but takes the law from the caller and always passes stereo through. The law is `'mono'` or `'stereo'`: `createPanStage`, `panMatrix` and the stage's `setPanLaw` throw a `TypeError` for any other value (`'auto'` included: decide it first with `trackPanLaw(track)`). It works on any `AudioContext` or `OfflineAudioContext`, and on the raw context behind Tone.js.

### A track's pan law

`PanLaw` is `'auto' | 'mono' | 'stereo'`. `'mono'` is equal power (−3 dB per side at centre, the channels never mixed); `'stereo'` is unity at centre with fold-over; `'auto'` means not decided yet. `ClipTrack.panLaw` is the law a track enters an arrangement with (default `'auto'`), and `audioTrack({ panLaw })` sets it.

`trackPanLaw(track)` is the law a renderer pans a track with: the track's own when it is `'mono'` or `'stereo'`, else the law of its clips (`audioPanLaw(track)`: `'stereo'` if a clip's buffer has two or more channels, `'mono'` if a clip has a buffer), else `'mono'`. In an arrangement (`@waveform-playlist/engine`) the law is a mixer value that the track's first decoded audio decides and its clips never change afterwards. The law converts no audio.

## Effect registry

`registerEffect(type, definition)` makes a custom effect (an `AudioWorkletNode`, or any chain of native nodes) available by id to both hosts in this project: `<daw-editor>` (`editor.addEffect(type)`) and the React effects hooks (`addEffect(type)` from `useDynamicEffects()`). Both render it in their offline exports.

```typescript
import { registerEffect } from '@waveform-playlist/core';

registerEffect('my-tremolo', {
  label: 'Tremolo',
  category: 'modulation',
  defaults: { rate: 6, depth: 0.8 },
  params: {
    rate: { min: 0.1, max: 20, step: 0.1, unit: 'Hz' },
    depth: { min: 0, max: 1, step: 0.01 },
  },
  // Optional. Runs once per audio context, the offline one of an export included.
  prepare: (audioContext) => audioContext.audioWorklet.addModule('/worklets/tremolo.js'),
  create: (audioContext) => {
    const node = new AudioWorkletNode(audioContext, 'my-tremolo');
    return {
      input: node,
      output: node,
      applyParams: (params) => {
        for (const name of ['rate', 'depth']) {
          const param = node.parameters.get(name); // AudioParam | undefined
          const value = params[name];
          if (param && value !== undefined) param.value = value;
        }
      },
      // Tell the processor to stop (it returns false from process() once it
      // has received this message), then disconnect.
      dispose: () => {
        node.port.postMessage('dispose');
        node.disconnect();
      },
    };
  },
});
```

The two hosts await `prepare` differently. The React `addEffect(type)` is async and awaits it itself. `<daw-editor>`'s `addEffect(type)` is synchronous, so for a definition with `prepare` call `await editor.prepareEffect(type)` first. Both await it for their offline exports.

The host owns every connection out of the instance's `output` and disconnects all of them when it rewires the chain, so do not connect `output` to anything inside the effect (take a feedback tap from a node before it).

For an AudioWorklet effect, let `dispose` stop the processor with a port message, as above; a processor that always returns `true` from `process()` runs until the page closes. Do not have the processor return `false` whenever it is idle: in Chrome, a processor that returned `false` while nothing was connected to it (the effect bypassed by disconnection) did not run again when reconnected.

A definition with a `wetParam` is bypassed by setting that parameter to 0; one without is disconnected while bypassed. Also exported: `unregisterEffect`, `getEffectDefinitions`, `prepareEffect`, `ensureEffectPrepared`, `needsPrepare`, `createEffectInstance`, and the types `NativeEffectDefinition`, `NativeEffectInstance` and `EffectParamDef`.

The registry is stored on `globalThis`, so an effect registered through one installed copy of this package is visible to a host that uses another copy.
