---
'@waveform-playlist/browser': major
---

A clip header (`<WaveformClipHeaders />`) shows the clip's name, else its track's name, else `Untitled`, as `<daw-editor clip-headers>` does (#1168). Before, it showed the track's name for every clip, and a blank one for a track with an empty name. A clip from `audioTrack()` or `loadMidiTracks` is named after its track, so its header changes only after a split (the halves are named `<name> (1)` and `<name> (2)`) or a track rename (the clip keeps its name).

- New option `<WaveformViewOptions untitledTrack>`: the word for a track whose name is empty or only whitespace, in its track controls and in the header of a clip with no name of its own. Default `Untitled`. An empty or blank word keeps the default; a word that is not a string keeps it with a development warning; `null` counts as not given.
- Under `MediaElementProvider`, a track with no `name` shows `Untitled` in the clip header (before: `Track`).
- `ClipPeaks` has a new optional field `clipName`, the clip's own name.
