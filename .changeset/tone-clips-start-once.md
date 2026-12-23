---
'@waveform-playlist/playout': patch
---

Tone.js adapter: every clip and MIDI note plays once from where playback starts. Before, one that began exactly at the position of a Play, a seek or a loop's start was often silent (Tone.js rounds the ticks of an event and of a start in different directions), and a clip put close to the position during playback, a split's second half for example, could play twice at once.

An end moved to less than a tick ahead of the position is reached; before, playback could run on past it.
