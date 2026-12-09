---
'@waveform-playlist/ui-components': minor
---

New: `SmartGrid`, the timeline grid, drawn from the same ticks as `SmartScale`: a 1 px line at every tick of the time ruler, or under a `BeatsAndBarsProvider` in beats mode (with a tempo) at every tick of the beats ruler, with a stripe on every other beat where a beat is 12 px or more and under 512 px. Props: `durationMs`, `width`, `height`. Each line is an element 1 CSS px wide and each stripe an element under the lines, for the visible part of the timeline only (no canvas). Its box carries `data-waveform-grid`, is `aria-hidden` and takes no pointer events; in forced colours its lines are `GrayText`, the minor ones dashed, and it draws no stripes. `@waveform-playlist/browser` draws it for `<WaveformGrid />`.

- Theme keys, optional in `WaveformTheme` and set in `defaultTheme` and `darkTheme`: `gridMajorLineColor`, `gridMinorLineColor`, `gridHighlightColor` (the stripes) and `gridSelectedTrackBackground` (a selected row over the grid). A theme without one gets `defaultTheme`'s value; `transparent` turns that part off.
- `Track` takes `selectedBackgroundColor`, the background of a selected row instead of `theme.selectedTrackBackground`, and `Clip` takes `backgroundColor`, a fill for the whole clip box, so a clip can stay solid over a grid.

`SmartScale` draws as before; its ticks now come from a hook it shares with `SmartGrid`.
