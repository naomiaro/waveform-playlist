---
'@waveform-playlist/core': patch
'@dawcore/components': patch
---

`<daw-player>` tells a screen reader what React's `MediaElementProvider` does: that its audio loaded or could not be loaded, Pause, Stop and the end of playback. It has the `announcementText` and `announce(message, { assertive? })` of `<daw-editor>`, and live regions of its own. The player has no name for its track, so the messages about its audio say "Untitled"; `player.announcementText = { untitledTrack: 'Episode 12' }` names it. A new `src` during playback says nothing of the play it ends. A live region of your own for one of these is now read besides the announcement: remove its `role="alert"` or `aria-live`.

Core: the description of `AnnouncementText.playbackEnded` names the player; nothing else changes.
