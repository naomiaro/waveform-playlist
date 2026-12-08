---
'@waveform-playlist/browser': major
---

The view options and the annotation row follow the rules `<daw-editor>` draws with, from core (#1161, #1162):

- **A negative `barGap` is replaced by 0**, with a development warning, as `<daw-editor bar-gap>` does. Before, a negative gap whose `barWidth + barGap` stayed at 1 or more (`barWidth={3} barGap={-1.5}`) was drawn as given: the bars overlapped, and the playhead's default width was 1.5 (it is now 3, `barWidth + barGap` with the gap of 0).
- **A gap is no longer raised to put the next bar one pixel on.** A `barWidth + barGap` under 1 (`barWidth={0.5}`) is drawn with a step of one pixel, core's `barStep`, as before; the gap stays as given, and the playhead's default width is `barWidth + barGap` with a minimum of 1, so it is still 1 there.
- **`waveHeight` is cut to whole pixels** (80.9 draws 80). One that is then below 1 or above 2147483647 is replaced by 80, with a warning (0.5 was drawn 0.5 px high).
- **`Infinity` is refused** for `waveHeight`, `barWidth`, `barGap` and `progressBarWidth`, each replaced by its default with a warning.
- **`<WaveformAnnotationBoxes>` draws a 32 px row by default** (it was 30), the default of `<daw-annotation-track height>`. Its `height` is cut to whole pixels, and one that is then below 1 or above 2147483647 is replaced by 32 with a warning (0.5 was drawn 0.5 px high).
