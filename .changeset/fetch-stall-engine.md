---
'@waveform-playlist/engine': patch
---

The arrangement's default loader reads a URL through core's `fetchArrayBuffer` (#1074): the same stall limit, messages and `TimeoutError` as before, now shared with the peaks, MIDI, SoundFont and WAM loaders. One message changed: a response that is not ok with an empty status text (as on HTTP/2) reads `Failed to fetch a.mp3: 404`, without the trailing space it had. The engine needs a core with `fetchArrayBuffer` (its peer range on core starts at 14.0.0-next.3).

`createArrangement(null)` makes an arrangement with the defaults, as `createArrangement()` does: `null` options are options not given, as in the loaders. Before, also in the stable release, it threw a `TypeError`.
