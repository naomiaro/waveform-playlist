---
'@waveform-playlist/core': minor
'@waveform-playlist/spectrogram': major
'@waveform-playlist/browser': major
'@dawcore/spectrogram': patch
'@dawcore/components': patch
---

Each spectrogram track is drawn with its own settings, in both editors by the same rule: a track's `spectrogramConfig` counts for the fields it gives, and the shared config (the `config` of `<SpectrogramProvider>`, `editor.spectrogramConfig`) for the rest. A track that gives an `fftSize` and no `hopSize` does not take the shared `hopSize`: it is a quarter of the track's FFT size.

In the React editor a track with a config of its own took none of the provider's fields before; what it left out was the default. The settings dialog stores on the track only what differs from the provider's settings, so the track follows the provider for the rest, and an Apply that changes nothing is no undo step. A number field emptied there goes back to the provider's value, or to the default without one.

In `<daw-editor>` all spectrogram tracks were drawn with one track's config. A config was also lost when it was set on a `<daw-track>` before it entered, when the track was added while a spectrogram was already drawn, when it was given before the first spectrogram was drawn, and after the editor was removed from the page and put back. The hop size without one given was 512 with every FFT size, and is a quarter of the FFT size now, as documented.

New: `spectrogramColorMap` on `<daw-track>`, in `editor.addTrack()` and `editor.updateTrack()`, a colour map for one track, as React tracks have. `null` goes back to `editor.spectrogramColorMap`.

`@dawcore/spectrogram`: new method `SpectrogramOrchestrator.setTrackSettings(trackId, { config, colorMap } | null)` with the type `SpectrogramTrackSettings`. `@waveform-playlist/core`: `trackSpectrogramConfig(shared, own)`, the rule both editors call, and its inverse `ownSpectrogramConfig(shared, config)`, what a track has to give to be drawn with a config.
