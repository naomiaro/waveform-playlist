---
'@dawcore/components': patch
---

`<daw-ruler>` draws minor ticks at half the ruler's height and the finest ticks at a quarter (earlier prereleases drew a quarter and an eighth), from core's `rulerTickHeight`, the heights the React `TimeScale` draws, so they are easier to see. The 60 % opacity of the minor tiers is core's `RULER_MINOR_TICK_ALPHA`.
