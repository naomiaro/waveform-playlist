---
'@waveform-playlist/playout': patch
---

`TonePlayout.removeTrack()` now recalculates solo muting when the removed track was soloed. Before, removing the only soloed track left all remaining tracks muted until another solo or mute change ran.
