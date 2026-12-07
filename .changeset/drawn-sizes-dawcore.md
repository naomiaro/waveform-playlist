---
'@dawcore/components': patch
---

`wave-height` on `<daw-editor>` and `<daw-player>` defaults to 80, as `<WaveformViewOptions waveHeight>` does in the React editor (#1161). It was 128. An invalid value draws 80 too. Set `wave-height="128"` to keep the old rows. The `waveHeight` property of `<daw-waveform>`, `<daw-piano-roll>` and `<daw-spectrogram>` defaults to 80 too (the editor and the player always set it). `wave-height`, `bar-width`, `bar-gap` and `<daw-annotation-track height>` take their defaults and valid ranges from core (`DEFAULT_*`, `MAX_PIXELS`, `isValidBarWidth`, `isValidBarGap`, and `drawnPixels` for the lane height); the ranges are unchanged.

The peer range on `@waveform-playlist/core` starts at 14.0.0-next.8, the first version with these names.
