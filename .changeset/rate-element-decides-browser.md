---
'@waveform-playlist/browser': major
---

The audio element decides which playback rates play, under `MediaElementProvider` (#1185). `setPlaybackRate` from `usePlaybackRate()` no longer clamps to 0.5–2, and the `playbackRate` prop is any finite number (core's `PLAYBACK_RATE_RULE`; text by HTML's float rules): both are handed to the player, a rate the audio element refuses keeps the speed that plays, with a warning, and `usePlaybackRate().playbackRate` is the speed that plays. In v17, `setPlaybackRate(3)` played at 2 and `setPlaybackRate(Infinity)` at 2; a prop at 0 or below played at 1 with a warning; a prop the element refuses (above 16 in Chromium) reached the element unchecked while the player was built. With no player yet, a rate that is not a finite number is ignored with a warning (v17 ignored `NaN` silently).
