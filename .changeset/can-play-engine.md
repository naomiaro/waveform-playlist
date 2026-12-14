---
'@waveform-playlist/engine': major
---

The arrangement owns its first ready (#1203). New `arrangement.canPlay`, also in the `sources` value as the new required field `canPlay` (announced there): `false` until the first time an engine is attached, no source is pending and no hold is open, checked in a microtask after each change so tracks added in the same task count; `true` from then on, never `false` again. New `arrangement.holdFirstReady()` returns a function that releases the hold: an app that fetches its tracks after creating the arrangement, and `<daw-editor>` for children that have not registered and for `loadMidi()`, keep the first ready back with it. Both editors read `canPlay`: React's `useIsPlaying().canPlay`, `<daw-editor>`'s `canPlay` and `daw-ready`.

New `takeRefusal(arrangement, trackId)`: why a recorded take cannot start on a track, or `null`. Before the first ready, a track the arrangement does not hold, a MIDI track, a track holding a clip whose audio is not loaded. Both editors refuse a start with it; a nameless track is named "Untitled" in its messages. Code that builds an `ArrangementSourcesValue` or implements `Arrangement` (a test's mock) adds `canPlay` and `holdFirstReady`.
