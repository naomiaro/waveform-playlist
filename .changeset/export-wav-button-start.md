---
'@waveform-playlist/browser': minor
---

`<ExportWavButton>` takes an `onExportStart` callback, called when an export starts, before it renders, so a page can clear the outcome of the previous export (#1037). A throw from it is not passed to `onExportError`, and no export starts. The Effects example clears its last failure there, not only when the next export succeeds.
