---
'@waveform-playlist/engine': minor
---

New `canPlayArrangement(state)` and its type `CanPlayArrangementState`: the first-ready rule of both editors (#1203). A play starts from the first time an engine is attached and no source of the arrangement is pending, and from then on (`hasBeenReady || (engineAttached && pendingSources === 0)`). `WebAudioProvider` and `<daw-editor>` both read it.
