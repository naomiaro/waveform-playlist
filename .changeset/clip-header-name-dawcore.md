---
'@dawcore/components': patch
---

The clip header's name comes from core's `shownClipName`, the rule the React editor uses too (#1168). For a clip name that is a string that is not blank, or none, what is drawn is unchanged; a clip name that is not a string (from plain JavaScript) draws the track's name, where 0.0.39 drew a truthy one as text (`7`). Peer floor on `@waveform-playlist/core` raised to `>=14.0.0-next.14`.

- `editor.loadMidi()` names each track's clip after the track, as `loadMidiTracks` does (before: no name). The header reads the same; a split now names the halves `<name> (1)` and `<name> (2)`, as in the React editor.
- `trackControlStrings`: a `null` word, function or `untitledTrack` counts as not given: the default, with no warning (before: a warning that it is not a string or not a function), as in the React editor.
- The clip header's name has the whole name as its tooltip (`title`), as in the React editor: a long one is cut with an ellipsis.
