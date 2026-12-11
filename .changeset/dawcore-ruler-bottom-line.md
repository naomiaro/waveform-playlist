---
'@dawcore/components': patch
---

`<daw-ruler>` draws a 1 px line along its bottom edge in `--daw-ruler-color`, as the React `TimeScale` does with its `timeColor`. The line is inside the ruler's height, so the ruler stays as tall as before, and the ticks end on it, as React's do: the canvases are anchored to the ruler's bottom edge.
