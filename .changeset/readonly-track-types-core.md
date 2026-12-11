---
'@waveform-playlist/core': major
---

Tracks, clips and what they hold are read-only types (#846). The arrangement and the engine share them with the undo history, and TypeScript now refuses a write to them as the development freeze does:

- Every field of `ClipTrack`, `AudioClip` and `LoadingClip` is `readonly`, and so are their arrays: `ClipTrack.clips` is `readonly AudioClip[]`, `ArrangementTrack.clips` is `readonly (AudioClip | LoadingClip)[]` and `AudioClip.midiNotes` is `readonly MidiNoteData[]`.
- Every field of `Fade`, `MidiNoteData` and `SpectrogramConfig` is `readonly`. `ColorMapValue` is `ColorMapName | readonly ColorMapEntry[]`, and a `ColorMapEntry` is a `readonly` tuple.
- `CreateTrackOptions.clips` and the `midiNotes` of `createClipFromSeconds` and `createClipFromTicks` take read-only arrays, so a value read from a track can be passed back.

Code that builds a track or a clip by assignment (`track.clips.push(clip)`, `clip.fadeIn = …`, `delete clip.startTick`) builds a new object with a spread. A cast of an object that lacks a required field and holds a mutable array (`{ id, name, clips } as ClipTrack` with `clips: AudioClip[]`) can no longer compile. Nothing changes at run time. See the upgrade guide.
