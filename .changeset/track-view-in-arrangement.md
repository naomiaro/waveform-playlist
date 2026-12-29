---
'@waveform-playlist/core': minor
'@waveform-playlist/engine': patch
'@waveform-playlist/spectrogram': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

`<daw-editor>` keeps how a track is drawn (`renderMode`, `spectrogramConfig`, `spectrogramColorMap`) on the arrangement's track, as the React editor does. A change of it on a track that has entered is an undo step: `editor.updateTrack()`, and a set of these properties of a `<daw-track>`, from the page's own code too. What the page gives in the markup, in `editor.addTrack()` or before the track enters is no step.

- An arrangement handed in with `editor.arrangement = …` is drawn with the settings of its tracks. Before, every track was drawn as a waveform.
- An Undo of `editor.removeTrack()` brings the settings back, also for a track without a `<daw-track>`, and a new track that reuses an id starts without those of the old one.
- `renderMode`, `spectrogramConfig` and `spectrogramColorMap` of a `<daw-track>` are live, as `volume` is: they read what the track has now, and a set while the arrangement played does not hold the track changes nothing, with a warning.

In the React editor, `setTrackSpectrogramConfig()` with the settings the track already has makes no undo step.

`@waveform-playlist/core`: `changeTrackView(track, change)`, the rule both editors call (the same track back when it has that already), with the types `TrackViewChange` and `TrackView`, `isSameTrackView(a, b)` and `isSameSpectrogramConfig(a, b)`.

Peer ranges: `@waveform-playlist/engine` and `@dawcore/components` ask for `@waveform-playlist/core` `>=15.0.0-next.59`.

A transaction that changes how a track is drawn and changes it back makes no undo step. `<daw-editor>` ends its spectrogram workers and listeners when the last spectrogram goes, and starts none while it is out of the page.
