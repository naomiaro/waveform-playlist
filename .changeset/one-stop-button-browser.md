---
'@waveform-playlist/browser': patch
---

`<PlayPauseButton>` reads "Pause" and is unavailable (`aria-disabled`) while a take is recorded: a take cannot be paused. `<StopButton>`, Space and Escape end and save the take.
