---
'@waveform-playlist/engine': patch
---

The arrangement's default loader reads a URL through core's `fetchArrayBuffer` (#1074): the same stall limit, messages and `TimeoutError` as before, now shared with the peaks, MIDI, SoundFont and WAM loaders. The engine needs a core with `fetchArrayBuffer` (its peer range on core starts at 14.0.0-next.3).
