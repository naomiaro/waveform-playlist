---
'@dawcore/components': patch
---

The "is invalid" warnings of the number attributes and properties, and of `<daw-spectrogram>`'s `samplesPerPixel` and `sampleRate`, name the refused value with `@waveform-playlist/core`'s `shownValue`, as the engine's and React's messages do: `<daw-editor> bar-gap the string "abc" is invalid` (was `"abc"`), an object `a value of type object` (was `[object Object]`), a string set on `<daw-spectrogram>` as a string (was its text, which read as a valid number). So do `loadMidi`'s `startTime` error (`got the string "2"`, was `got 2`), `exportAudio`'s `sampleRate` error and the `timeSignature` warnings (an array by its parts: `[4, the string "6"]`) (#1156). The ruler band and `<daw-ruler>`'s `rulerHeight` default are core's `DEFAULT_TIMESCALE_HEIGHT` (30, as before) (#1165). The peer range on `@waveform-playlist/core` starts at 14.0.0-next.15, the first version with both.
