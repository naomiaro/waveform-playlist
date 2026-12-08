---
'@waveform-playlist/ui-components': major
---

`WaveformViewInfoContext`'s value with no root above has `timeScaleHeight` 30 (core's `DEFAULT_TIMESCALE_HEIGHT`, the strip's height in both editors), was 15: a `TimeScale` or `SmartScale` drawn on its own is 30 px tall (#1165). Inside a root of `@waveform-playlist/browser` nothing changes.

`BeatsAndBarsProvider`'s warning names a refused `bpm` with core's `shownValue` (`got the string "120"`, was `got 120`) (#1156).
