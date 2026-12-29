---
'@dawcore/components': patch
---

`<daw-play-pause-button>` reads "Pause" and is unavailable (`aria-disabled`, `:state(unavailable)`) while a take is recorded: a take cannot be paused. `<daw-stop-button>`, Space and Escape end and save the take.

The transport buttons read `isRecording` of a target of your own that has no `arrangement` again before each render and press, as they read `canPlay`.
