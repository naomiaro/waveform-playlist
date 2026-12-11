---
'@waveform-playlist/browser': major
---

`useIsPlaying()` has a new required field, `canPlay` (#1203): a press of Play would play. Under `WebAudioProvider` it is `false` until the first ready, when `play()` does nothing, and `true` from then on, also while a later engine is being built. Under `MediaElementProvider` it is always `true`. Code that builds an `IsPlayingContextValue` (a test's mock) adds the field.

`<PlayPauseButton />` is unavailable (`aria-disabled="true"`, focus kept, a press does nothing and its click stops at it) while it is not playing and `canPlay` is `false`. Before, it looked available during the first load and a press did nothing. See the upgrade guide, "`useIsPlaying()` has `canPlay`".

Ready is the arrangement's first ready (engine's `arrangement.canPlay`), and `onReady` and the `webaudio-provider:ready` event fire once per mount for each arrangement the provider plays, as `<daw-editor>` fires `daw-ready` once for each (#1203). Before, they fired once per mount, and after a change of the `arrangement` prop the provider was ready again as soon as the new engine was attached, whatever was loading. Now a change of the prop to an arrangement that has not had its first ready makes the provider not ready (Play does nothing) until it has, and `onReady` fires then; a change back to an arrangement this mount announced fires nothing. A mount on an arrangement that was ready already is ready, and calls `onReady`, as soon as its engine is attached, also while a source added later is loading (before, a new mount waited for every source). See the upgrade guide, "`onReady` comes once for each arrangement".
