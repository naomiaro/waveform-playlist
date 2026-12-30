---
'@waveform-playlist/browser': patch
---

A frame callback (`registerFrameCallback` of `usePlaybackRefs()`) can pause, stop, start or move playback, under `WebAudioProvider` and `MediaElementProvider`. Before, the loop went on from the frame the callback ran in:

- After a `pause()` or a `stop()` there, the loop ran on while nothing played. It wrote the player's time over the cursor on every frame, so that a `seekTo()` was undone and the next Play started at the old place under `WebAudioProvider`.
- Under `WebAudioProvider` a `seekTo()` or `setSelection()` in the same tick as a `pause()` or a `stop()`, in a frame callback or an event handler, could start the audio again (after a `setSelection()` with the view showing paused or stopped). It now moves the cursor only, as under `MediaElementProvider`.
- A `play(start, duration)` started there, or a selection set there, was stopped at once when the time of that frame was past the new play's end.
