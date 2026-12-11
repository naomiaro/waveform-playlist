---
'@waveform-playlist/browser': major
---

`useIsPlaying()` has a new required field, `canPlay` (#1203): a press of Play would play. Under `WebAudioProvider` it is `false` until the first ready, when `play()` does nothing, and `true` from then on, also while a later engine is being built. Under `MediaElementProvider` it is always `true`. Code that builds an `IsPlayingContextValue` (a test's mock) adds the field.

`<PlayPauseButton />` is unavailable (`aria-disabled="true"`, focus kept, a press does nothing and its click stops at it) while it is not playing and `canPlay` is `false`. Before, it looked available during the first load and a press did nothing. See the upgrade guide, "`useIsPlaying()` has `canPlay`".
