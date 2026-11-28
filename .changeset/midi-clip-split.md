---
'@waveform-playlist/engine': patch
'@waveform-playlist/core': patch
'@dawcore/components': patch
---

Splitting a MIDI clip keeps its notes (#838). `splitClip` (the operation, the arrangement's and the engine's) gave both halves of a MIDI clip no `midiNotes`, `midiChannel` or `midiProgram`, so after a split a MIDI track held two audio clips and the next `setTracks` or `updateTrack` with that track threw. Both halves now keep the clip's whole `midiNotes` array, its channel and its program. As with audio, each half is a window on that source (`offsetSamples` and `durationSamples`), and playback and the piano roll use the notes inside it; a note that crosses the split is cut there. `useClipSplitting()` in React reaches this through the arrangement.

`<daw-editor>`'s `splitAtPlayhead()` now splits a MIDI clip too (before: it returned `false` and did nothing for one). Trim handles on a MIDI clip stay inert.

The error for a clip of the wrong kind reads "is a midi track" (before: "is an midi track").
