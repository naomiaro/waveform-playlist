---
'@waveform-playlist/ui-components': patch
---

`WaveformViewInfoContext`'s value with no root above has a `progressBarWidth` of 1, core's `DEFAULT_PLAYHEAD_WIDTH` (#1164). It was `barWidth + barGap` of the default bars, also 1, so nothing drawn changes.
