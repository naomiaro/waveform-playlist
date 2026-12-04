---
'@waveform-playlist/browser': patch
---

Show an indeterminate label while exporting WAV instead of treating the offline render milestone as a live percentage. The hook and its progress callbacks still report the same milestones. The busy text is the new `exportingLabel` prop of `ExportWavButton` (default `'Exporting WAV…'`), so an app can supply its own.
