---
'@waveform-playlist/browser': patch
---

`WebAudioProvider`: an app that pauses or plays the engine itself (`useEngineRefs().playoutRef.current.pause()`, `.play()`) pauses or plays the provider, as its own `pause()` and `play()` do (#1297). After a pause `isPlaying` is `false`, the cursor rests where the engine paused, the next Play goes on from there (to the annotation's end in a play of an annotation), and Stop returns to where the play began. Before, `isPlaying` stayed `true` (the Play/Pause button still said Pause), `currentTime` was not written, and the next Play of a paused annotation ran on past its end. A `play()` on the engine while stopped (initialised by an earlier play, or by its `init()`) plays under a provider that says so; before, `isPlaying` stayed `false` and the cursor did not move. It starts at the cursor: a `seekTo()` or a `setSelection()` while nothing plays now moves the engine too, which stood at its old place until the provider's next play.
