---
'@waveform-playlist/browser': major
---

Snapping is one option, and its timescale grid is the ruler's.

- `snap?: boolean | SnapFunction` is an option of `ClipInteractionOptions` and of `ClipInteractionProvider`, inherited the way `touchOptimized` is: left out, it is the value from a `ClipInteractionOptions` or `ClipInteractionProvider` above (`false` at the top). `true` is the built-in snap: the beats grid when a `BeatsAndBarsProvider` is in beats mode with `snapTo` `'bar'` or `'beat'`, else the timescale grid. In beats mode with `snapTo: 'off'`, `true` no longer snaps: it snapped to the timescale grid, which the beats ruler does not draw. A function is unaffected. A function is your own snap, for clip moves and trims alike: it gets an absolute timeline position in samples of the view and returns the snapped one; keep its identity stable, as the drag modifiers are rebuilt when it changes. Before, `snap` was a boolean of `ClipInteractionProvider` alone, `false` when left out, so a provider nested in a snapping one did not snap. The `SnapFunction` type is exported.
- `SnapToGridModifier` takes `{ snap: (samplePosition: number) => number, samplesPerPixel }`. Its `mode` and `gridSamples` options and its beats options (`snapTo`, `bpm`, `timeSignature`, `sampleRate`) are removed: pass core's `snapSampleToBeats` or `snapSampleToStep` inside `snap`, or a function of your own.
- The timescale snap goes to the smallest tick step the ruler draws at the current zoom, the `minorMinor` of core's `timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)`: at 48000 Hz, 0.5 s at 256 and 512 samples per pixel (it was 0.1 s), 1 s at 1024 (it was 0.2 s), 5 s from 2048 to 8192 (it was 0.5 s or 1 s). The step now depends on the sample rate too. It lands exactly on the ruler's ticks, through the tick's index (core's `snapSampleToStep`), also where a step is not a whole number of samples (1/200 s at 44100 Hz is 220.5 samples): a step rounded to whole samples and multiplied would move away from the ticks along the timeline. The step is never under one sample: zoomed in further, the ruler and the snap keep the finest step of one sample or more. The beats snap lands where it did.

New: `WaveformTimescale` takes `labelCharWidth`, the width of one label character in pixels, and passes it to `SmartScale`, which spaces the labels with it: set it when `renderTick` draws labels in another size than the default ones (default: 0.625 × the default labels' font size, 0.75rem, at the page's root font size).

See the upgrade guide.
