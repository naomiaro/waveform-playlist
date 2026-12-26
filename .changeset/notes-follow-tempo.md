---
'@waveform-playlist/core': minor
'@dawcore/spectrogram': patch
'@dawcore/components': patch
'@waveform-playlist/ui-components': patch
---

`<daw-editor>`: the notes of a MIDI clip, and a spectrogram, follow a tempo that changes inside the clip. In beats mode with `secondsToTicks` and `ticksToSeconds` they were drawn at one tempo, `editor.bpm`, so after a change they were away from the playhead that plays them, and where the tempo falls the last ones were outside the clip's box. They are placed with the same stretches of even tempo as the waveform now, also in a glide.

New in core: the type `ClipSegment` (a stretch of a clip and the pixels it fills), and `segmentPixel` and `segmentPosition`, which map a position in a clip to its pixel and back. `placeNotes(notes, view)(from, to)` gives the notes of a MIDI clip on a stretch of its pixels, the one rule of both editors' piano rolls. The peer range of `@dawcore/components` on `@waveform-playlist/core` is now `>=15.0.0-next.41 <16.0.0-0`.

`<daw-piano-roll>` and `<daw-spectrogram>` have a property `segments`, counted in seconds from the clip's start. **Breaking (`@dawcore/components`):** `<daw-waveform>.segments` is a `readonly ClipSegment[]`, with `start` and `end` in place of `peakStart` and `peakEnd`, and the type `WaveformSegment` is removed (`packages/dawcore/README.md`, "Upgrading").

`<daw-piano-roll>` and React's `PianoRollChannel` draw a note that is under 2 px wide on both canvases where it crosses from one to the next; the part on the second was missing.

In beats mode with the two callbacks, `<daw-editor>` kept what it had cut for the waveform of a clip for as long as the undo history held the clip as it was before an edit: about 1 MB per move of a 10-minute clip. It keeps the last cut of each clip now.

`@dawcore/spectrogram`: optional `segments` for `CanvasRegistration` and `computePaddedFftRange`, and optional `columnSamples` (the sample of the audio each pixel column shows) for the worker's `renderChunks`. Without them nothing changes.
