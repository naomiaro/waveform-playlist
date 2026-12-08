---
'@dawcore/midi': patch
---

`loadMidiTracks` names a refused `start` or `duration` with `@waveform-playlist/core`'s `shownValue`: `{ start: '2' }` rejects with `start must be a finite number >= 0, got the string "2"` (was `got 2`) (#1156).
