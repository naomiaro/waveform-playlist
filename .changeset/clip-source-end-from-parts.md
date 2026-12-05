---
'@waveform-playlist/core': patch
'@waveform-playlist/engine': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

**A clip's end in its source is counted from its parts everywhere (#1064).** The end in the source is the unit of the clip's `offset` plus its length on the clip-time grid (from its start's unit to its end's), as every edit (a trim, a split, a recording's carve) and the past-the-source check count it. New in core: `clipSourceEndUnits(clip)`, that count. `clipSourceSamples(clip, rate)` ends there, and takes the clip's `start` with its `offset` and `duration`: before, it read the end as the unit of `offset + duration`, which for an offset between two grid units can be one unit (about 3.5 ns) off and pick the sample next to it (64 clips in a million random doubles at 48000 Hz, in a check outside the repository). Times that are whole samples at 44100, 48000 or 96000 Hz, or whole milliseconds, give the same end as before (the same check: a million random clips each, compared exactly in units). The parts of an edited clip now meet in their source at every rate.

The same count is used where a clip's end in the source is compared with its audio or turned into a source length: `audioTrack()` and the arrangement (when a loading clip's audio arrives) cut a duration that runs past the audio by the clip's length on the grid, not by the unit of `duration` alone, and the "duration is shorter than one sample" check of a loading clip counts that length too; a loaded clip without `sourceDuration` gets its end in the source as its source length. browser: a clip's waveform is cut from its peaks up to that end. dawcore: a MIDI clip's source covers its window up to that end, a recorded take is cut from its buffer up to it, and `reextractClipPeaks(clipId, { start, offset, duration })` takes the clip's times as one object.

For code written against `@next`: `clipSourceSamples` needs `start` in its first argument (`clipSourceSamples({ start, offset, duration }, rate)`; pass the clip itself), and `<daw-editor>`'s `reextractClipPeaks(clipId, offset, duration)` is now `reextractClipPeaks(clipId, { start, offset, duration })`.
