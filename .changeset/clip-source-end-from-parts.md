---
'@waveform-playlist/core': patch
'@waveform-playlist/engine': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

**A clip's end in its source is counted from its parts, on the clip-time grid, everywhere a source end is counted in grid units (#1064).** The end in the source is the unit of the clip's `offset` plus its length on the clip-time grid (from its start's unit to its end's), as every edit (a trim, a split, a recording's carve) and the past-the-source check count it. New in core: `clipSourceEndUnits(clip)`, that count. `clipSourceSamples(clip, rate)` ends there, and takes the clip's `start` with its `offset` and `duration`: before, it read the end as the unit of `offset + duration`, which for an offset between two grid units can be one unit (about 3.5 ns) off and pick the sample next to it (a few dozen clips in a million random doubles at 48000 Hz, in checks outside the repository). Times that are whole samples at 44100, 48000 or 96000 Hz, or whole milliseconds, give the same end as before (the same check: a million random clips each, compared exactly in units). The parts of an edited clip now meet in their source at every rate. playout's MIDI note window, which compares seconds (`offset + duration`) and counts no grid units, is unchanged.

The same count is used where a clip's end in the source is compared with its audio or turned into a source length: `audioTrack()` and the arrangement (when a loading clip's audio arrives) cut a duration that runs past the audio by the clip's length on the grid, not by the unit of `duration` alone, and the "duration is shorter than one sample" check of a loading clip counts that length too; a loaded clip without `sourceDuration` gets its end in the source as its source length. browser: a clip's waveform is cut from its peaks up to that end. dawcore: a MIDI clip's source covers its window up to that end, and a recorded take is cut from its buffer up to it. `<daw-editor>`'s `reextractClipPeaks` method is removed: it served the editor's own trim drag, which redraws as before, and no documentation named it (the README's "Upgrading" has the entry).

For code written against `@next`: `clipSourceSamples` needs `start` in its first argument (`clipSourceSamples({ start, offset, duration }, rate)`; pass the clip itself), and `<daw-editor>` has no `reextractClipPeaks` method (nothing replaces it).
