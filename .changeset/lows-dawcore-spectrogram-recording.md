---
'@dawcore/components': patch
'@waveform-playlist/spectrogram': patch
'@waveform-playlist/recording': patch
---

Small fixes from the tracker of minor findings (#934).

- `@dawcore/components`: `<daw-editor>` lets go of its engine when the engine's `dispose()` throws during a disconnect (an adapter whose `onPlaybackEnded(null)` throws). Before, the disposed engine stayed, and no adapter set afterwards built a new one. The disconnect still warns `[dawcore] Error disposing engine: …`.
- `@waveform-playlist/spectrogram`: in `<SpectrogramSettingsModal>`, a field set back to what the dialog showed for it is no edit, also when `config` does not have the field and the dialog showed the default: a checkbox toggled away and back, an FFT size changed and set back, a Max Frequency typed back to half the sample rate. Apply then only closes (no `onApply`), and with another edit `onApply` gets the config without that default written into it.
- `@waveform-playlist/spectrogram`: in `<SpectrogramSettingsModal>`, an emptied Min Frequency, Gain or Range means unset, as an emptied Max Frequency does: the field stays empty while typing, and Apply leaves it out of the config `onApply` gets, so the default draws. Before, the field showed 0 at once and Apply wrote 0. An emptied field is left out of the config (no `maxFrequency: undefined` key either). A `hopSize` in `config` that is none of the dialog's four overlap steps is shown as an option of its own ("300 (custom)"); before, the select showed its first option for it.
- `@waveform-playlist/recording`: `useMicrophoneAccess` (and `useIntegratedRecording`, which uses it) keeps the newest device list when several reads answer out of order: a list read at mount or on `devicechange` that answers after the one read after a grant no longer replaces it, and a list is not dropped because a newer read failed. The `error` of a device list that could not be read is the newest read's alone (an older read's failure sets none), and the newest read clears it when it succeeds; before, that error stayed until the next `requestAccess()`. An `error` from a refused request or a microphone that went away is left as it is. When a track of the open stream ends, every track of that stream is stopped before the stream is cleared.
