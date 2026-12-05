---
'@waveform-playlist/engine': major
---

`EditorEngine.seek()` while stopped or paused moves where `stop()` returns the cursor (#726): after a pause and a seek, `stop()` leaves the cursor at the seek instead of at the play's start. A seek while playing keeps the play's start.
