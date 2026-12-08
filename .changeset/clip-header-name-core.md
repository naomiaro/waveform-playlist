---
'@waveform-playlist/core': minor
---

New `shownClipName(clipName, trackName, untitled)`: the name both editors draw in a clip's header (#1168). It is the clip's name, trimmed, else its track's name (`shownTrackName`), else `untitled`. A clip name that is empty, only whitespace or not a string counts as no name.
