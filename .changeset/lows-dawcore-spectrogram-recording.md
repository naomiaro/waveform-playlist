---
'@dawcore/components': patch
'@waveform-playlist/spectrogram': patch
'@waveform-playlist/recording': patch
---

Small fixes from the tracker of minor findings (#934).

- `@dawcore/components`: `<daw-editor>` lets go of its engine when the engine's `dispose()` throws during a disconnect (an adapter whose `onPlaybackEnded(null)` throws). Before, the disposed engine stayed, and no adapter set afterwards built a new one. The disconnect still warns `[dawcore] Error disposing engine: …`.
- `@waveform-playlist/spectrogram`: in `<SpectrogramSettingsModal>`, a field set back to what the dialog showed for it is no edit, also when `config` does not have the field and the dialog showed the default: a checkbox toggled away and back, an FFT size changed and set back, a Max Frequency typed back to half the sample rate. Apply then only closes (no `onApply`), and with another edit `onApply` gets the config without that default written into it.
- `@waveform-playlist/recording`: `useMicrophoneAccess` (and `useIntegratedRecording`, which uses it) keeps the device list of the read made last: a list read at mount or on `devicechange` that answers after the one read after a grant no longer replaces it, and an older read's failure sets no `error`. When a track of the open stream ends, every track of that stream is stopped before the stream is cleared.
