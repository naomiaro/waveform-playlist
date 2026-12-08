---
'@waveform-playlist/core': patch
---

`fetchPeaksFile` fetches at most two peaks files at once (#1151). A browser opens only a few connections to a server that speaks HTTP/1.1 (Chromium at most six, in our runs), and peaks files that never arrive could take all of them, so the audio queued behind them failed at its own stall limit. A call beyond the two waits for one to end; its stall limit starts when its fetch does, and a `signal` that aborts while it waits rejects it without fetching. A call with no stall limit (`Infinity`, or more than a timer holds: about 24.8 days) does not wait and is not counted: it could hold a place for good. `<daw-clip peaks-src>`, `<daw-player peaks-src>` and browser's `loadWaveformData` fetch through it, so both editors get the limit and share it on a page that loads one copy of core.
