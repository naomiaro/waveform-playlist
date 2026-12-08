---
'@waveform-playlist/ui-components': major
---

The waveform bars are drawn with core's bar helpers, which `<daw-waveform>` uses too (#819):

- **`WaveformDrawMode` is imported from `@waveform-playlist/core`.** ui-components no longer exports it. The theme's `waveformDrawMode` key takes the same two values.
- **A fractional `barWidth + barGap` steps by whole pixels.** The step is rounded up, and at least 1, so with a gap of 0 or more the bars never overlap: `barWidth` 1.5 or 1.25 with no gap draws a bar every 2 px. Before, `Channel` stepped by the fraction, so a bar at a fractional position read its peaks from the middle of a min/max pair: it read a max as its min, or got no peak and was not drawn (at a step of 1.25, the bars at 1.25 and 3.75). The bar keeps its `barWidth`.
- **A bar whose peaks share a sign stays on its side of the centre line.** When you zoom in on low-frequency audio, a bar's min and max can both be positive (or both negative). That bar was drawn mirrored across the centre line, from −|min| to +|max|; it now covers its real range. Bars that cross the centre line are drawn exactly as before.
- **`PianoRollChannel` draws its notes with square corners on a canvas without `roundRect`** (Safari before 16, Firefox before 112). It used to throw there.
- **`TimeScale` and `SmartScale` without a `ThemeProvider` draw in the default theme's `timeColor`** (ticks, border and labels). They used to throw on the missing theme.
