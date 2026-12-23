---
'@waveform-playlist/ui-components': minor
---

`ClipHeader` and `ReorderRail` take `touchOptimized` (default false), and `ClipBoundary` uses its own for this too: with it a swipe that starts on the part scrolls, for sensors that wait for a hold (#1264). Without it their `touch-action` stays `none`. `Clip` hands its own to the header and the handles.

The loop region and its markers follow the main mouse button only: a right press moved or cleared the region, as did a left one while the right button was held.
