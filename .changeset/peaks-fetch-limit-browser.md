---
'@waveform-playlist/browser': patch
---

`loadWaveformData`, `loadPeaksFromWaveformData` and `getWaveformDataMetadata` fetch through core's `fetchPeaksFile`, which now fetches at most two peaks files at once on the page (#1151): a call beyond that waits for one to end, and its stall limit starts when its fetch does. A call with `stallTimeout: Infinity` does not wait and is not counted. The JSDoc says so.
