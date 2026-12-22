---
'@waveform-playlist/browser': patch
---

`WebAudioProvider`: an app that pauses the engine itself (`useEngineRefs().playoutRef.current.pause()`) pauses the provider, as its own `pause()` does (#1297). `isPlaying` becomes `false`, the cursor rests where the engine paused, the next Play goes on from there (to the annotation's end in a play of an annotation), and Stop returns to where the play began. Before, `isPlaying` stayed `true` (the Play/Pause button still said Pause), `currentTime` was not written, and the next Play of a paused annotation ran on past its end.
