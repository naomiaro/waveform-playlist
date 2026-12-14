---
'@dawcore/components': patch
---

`<daw-ruler>` draws major ticks at the ruler's full height, minor ticks at half and the finest ticks at a quarter (0.0.39 drew a beats-mode ruler's ticks at 60 %, 35 % and 15 % of its height, the minor tiers at 50 % opacity, and a time-mode ruler's at the full height, a half and a fifth), from core's `rulerTickHeight`, the heights the React `TimeScale` draws, so they are easier to see. The 60 % opacity of the minor tiers is core's `RULER_MINOR_TICK_ALPHA`.
