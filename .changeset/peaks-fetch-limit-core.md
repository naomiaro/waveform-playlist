---
'@waveform-playlist/core': patch
---

`fetchPeaksFile` fetches at most two peaks files at once on the page (#1151). On a server that speaks HTTP/1.1 a browser opens about six connections to it, and peaks files that never arrive used to take all of them until their stall limit, so the audio queued behind them failed at its own. A call beyond the two waits for one to end; its stall limit starts when its fetch does, and a `signal` that aborts while it waits rejects it without fetching. `<daw-clip peaks-src>` and browser's `loadWaveformData` fetch through it, so both editors get the limit.
