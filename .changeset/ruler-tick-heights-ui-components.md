---
'@waveform-playlist/ui-components': patch
---

`TimeScale` draws minor ticks at half the timescale's height and minorMinor ticks at a quarter (earlier prereleases drew a quarter and an eighth), from core's `rulerTickHeight`, so they are easier to see. The 60 % opacity of the minor tiers is core's `RULER_MINOR_TICK_ALPHA`.
