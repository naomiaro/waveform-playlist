---
'@waveform-playlist/playout': patch
---

The kick, tom and cymbal voices now get the settings written in `MidiToneTrack`: they were nested one level too deep and the voices played with Tone's defaults (#1306).
