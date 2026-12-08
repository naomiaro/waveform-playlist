---
'@waveform-playlist/core': minor
---

New exports: `DEFAULT_TIMESCALE_HEIGHT` (30), the height of the timescale strip in both editors (React's `<WaveformTimescale>`, `<daw-editor>`'s ruler band), and `shownValue(value)`, how a message names a value it refuses: a number as itself, a string as a string (`the string "0"`), `null` and `undefined` as themselves, an array by its parts (the first 10, then `… N more`; a nested array, or one that cannot be read, by its type; the call never throws), anything else by its type (`a value of type object`) (#1165, #1156).

Core's own messages use it: `createFetchQueue`'s concurrency, `assertTimeLimit` (a `stallTimeout` that is not a number), `buildSpectrogramCanvasId`'s view number, `audioTrack`'s `sourceDuration`, the clip time errors and the pan stage's `panLaw` (`got the string "auto"`, was `got "auto"`; an object was its JSON, now `a value of type object`). The ppqn and meter messages already named values this way.
