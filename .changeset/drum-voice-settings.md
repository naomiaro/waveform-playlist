---
'@waveform-playlist/playout': patch
---

The kick, tom and cymbal voices now get the settings written in `MidiToneTrack`: they were nested one level too deep and the voices played with Tone's defaults (#1306). MIDI drums sound shorter and tighter for it, in playback and in WAV export: a cymbal's decay is 0.3 s (it was 1.4 s) and its release 0.1 s (it was 0.2 s), a kick's or tom's release is 0.1 s (it was 1.4 s), and the pitch sweep of a kick starts at 6 times its note and of a tom at 4 times (it was 10 times for both). A tom's decay is 0.3 s (it was 0.4 s), and its sweep lasts 0.08 s (it was 0.05 s).
