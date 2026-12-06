---
'@waveform-playlist/browser': patch
---

Keep the provider's context values stable across renders. The control values (`usePlaybackControls()`, `useEditorControls()`) are no longer a new object on every provider render (`formatTime` from `useTimeFormat` is now memoized, and `seekTo` / `setSelection` / the track setters no longer change identity with playback or mixer state), and the styled-components theme object is merged once per `theme` prop instead of per render. A `theme` passed as an inline object literal is compared shallowly, so a parent re-render with equal contents no longer invalidates it either. Applies to `MediaElementProvider` too.

Also fixes dropped updates: two of `setTrackMute` / `setTrackSolo` / `setTrackVolume` / `setTrackPan` (on `useEditorControls()`, taking a track id: see the track-control pieces entry) called in the same batch previously kept only the last one.

The volume and pan sliders of the default track controls gain `aria-label`s ("Volume", "Pan") and the Mute/Solo buttons expose `aria-pressed`.
