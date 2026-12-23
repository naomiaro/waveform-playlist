---
'@waveform-playlist/browser': patch
---

`<AudioPosition />` and the mark of the annotation that plays (`playingAnnotationId`) follow what is heard under `WebAudioProvider`, as the playhead does and as `<daw-editor>` does. Before, they ran about 0.1 s in front of it on the Tone.js adapter. Paused and stopped, the readout still shows where Play goes on. Nothing changes under `MediaElementProvider`. `usePlaybackRefs().currentTimeRef`, the position to give to `play()` and `seekTo()`, is the same as before; show `visualTimeRef` in a readout of your own.
