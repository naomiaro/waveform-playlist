---
'@waveform-playlist/core': patch
'@dawcore/components': patch
---

`<daw-player>` tells a screen reader what React's `MediaElementProvider` does: that its audio loaded or could not be loaded, Pause, Stop and the end of playback. It has the `announcementText` and `announce(message, { assertive? })` of `<daw-editor>`, and live regions of its own. The new `name` attribute and property say what the audio is called ("Episode 12 loaded"); without one it is "Untitled". A new `src` during playback says nothing of the play it ends. A live region of your own for one of these is now read besides the announcement: remove its `role="alert"` or `aria-live`.

Core: the description of `AnnouncementText.playbackEnded` names the player; nothing else changes.

`<daw-player>` plays by the rules of `<daw-editor>` and `MediaElementProvider` (core's play state):

- `stop()` and the end of the audio put the cursor back where the play began, or where a seek since moved it. Before, `stop()` went to 0 and the end left the cursor there. `stop()` while nothing plays or is paused does nothing. For the start, call `seekTo(0)` after `stop()`.
- The end sends `daw-ended` alone, with no `daw-pause` before it. `daw-play` and `daw-pause` are sent during `play()` and `pause()`; a `daw-timeupdate` with the time the player rests at comes before `daw-pause`, `daw-stop` and `daw-ended`.
- A `play()` and a `stop()` in one task leave the player stopped (`isPaused` was `true`).
- A play the browser refuses sends `daw-play`, `daw-stop`, then `daw-error`. A `src` that fails while it plays ends the play: `daw-stop`, then `daw-error`.
- `play()` in the task of a new `src` plays that `src`, and `seekTo()` before the audio has loaded, or before the player is in the page, is kept. A seek to what is no number is ignored with a warning; it threw a `TypeError`.
- `play()` during playback is a new play: another `daw-play`, and a Stop returns to its start.
- A pause made on the audio element (a media key, or the page) makes `isPlaying` `false`; it stayed `true`.
