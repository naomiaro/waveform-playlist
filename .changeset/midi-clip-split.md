---
'@waveform-playlist/engine': patch
'@waveform-playlist/core': patch
'@dawcore/components': patch
'@waveform-playlist/playout': patch
---

Splitting a MIDI clip keeps its notes (#838). `splitClip` (the operation, the arrangement's and the engine's) gave both halves of a MIDI clip no `midiNotes`, `midiChannel` or `midiProgram`, so after a split a MIDI track held two audio clips and the next `setTracks` or `updateTrack` with that track threw. Both halves now keep the clip's whole `midiNotes` array, its channel and its program. As with audio, each half is a window on that source (`offsetSamples` and `durationSamples`), and the Tone adapter and the piano roll use the notes inside it. A note that crosses the split is played by both halves: the left half releases it at the split and the right half strikes it again there (a SoundFont sample that does not loop, such as a piano or a drum, rings for its whole length, also past the split). `useClipSplitting()` in React reaches this through the arrangement.

`<daw-editor>`'s `splitAtPlayhead()` now splits a MIDI clip too (before: it returned `false` and did nothing for one). Trim handles on a MIDI clip stay inert.

Playback that starts inside a MIDI clip (Play from a position in the clip, a loop that wraps into it, a track rebuilt during playback) keeps to the clip's window in `MidiToneTrack` and `SoundFontToneTrack`. Before, it started every note of the clip's list that was sounding at that position counted from the clip's start, with the note's whole length: on a clip with an offset (a trimmed clip, or the right half of a split) that played notes from before the window, and on any clip a note running past the clip's end was not cut there. The notes the track schedules ahead were already kept to the window.

The error for a clip of the wrong kind reads "is a midi track" (before: "is an midi track").
