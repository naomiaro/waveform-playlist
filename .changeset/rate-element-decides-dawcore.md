---
'@dawcore/components': patch
---

`<daw-player>` clamps no playback rate (#1185): `playback-rate`, `playbackRate` and `setPlaybackRate()` hand any finite number to the audio element, which decides which rates play. A refused rate keeps the rate that plays, with a warning, and `playbackRate` reads the rate that plays (before: a rate outside 0.25–4 was clamped there, with a warning). Text that is not a number, `NaN` and the infinities still play at 1, with a warning. The rate rule is core's `PLAYBACK_RATE_RULE`.
