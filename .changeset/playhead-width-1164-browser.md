---
'@waveform-playlist/browser': major
---

The playhead is 1 px wide by default, as `<daw-playhead>` draws it (#1164). Without `<WaveformViewOptions progressBarWidth>` it was as wide as a bar and its gap (`barWidth + barGap`, at least 1), so `barWidth={3} barGap={1}` drew a 4 px playhead. A `progressBarWidth` that cannot be drawn is now replaced by 1, not by the bar and its gap. A width you give is drawn as before. To keep a playhead as wide as the bars, pass `progressBarWidth` (the React upgrade guide, "The playhead is 1 px wide by default").
