---
'@waveform-playlist/ui-components': patch
---

`TimeScale` draws major ticks at the timescale's full height, minor ticks at half and minorMinor ticks at a quarter (v17 drew the full height, a half and a fifth), from core's `rulerTickHeight`, so they are easier to see. The 60 % opacity of the minor tiers is core's `RULER_MINOR_TICK_ALPHA`.

`TimeScale`'s container clips vertically (`overflow-y: clip`, horizontally still visible), as `<daw-ruler>`'s does: its canvases start 1 px above it, and that row is cut where no ancestor clips it, as in a view built from the exported parts without `WaveformFrame`. So is anything a `renderTick` label or `renderChunkLabels` draws above or below the timescale's height, which `WaveformFrame` already cut.
