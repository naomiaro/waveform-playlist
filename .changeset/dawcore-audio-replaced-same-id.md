---
'@dawcore/components': patch
---

`<daw-editor>` draws a clip again when its `audioBuffer` is replaced under the same clip id: a `setTracks` on the editor's arrangement with a new buffer, or an `updateTrack` that replaces it, and its undo and redo (#1003). Its waveform peaks are made from the new audio, and a spectrogram track hands the new audio to the spectrogram, which redraws the clip. Before, the clip kept showing the old audio's waveform and spectrogram. Three more fixes on the way, so that the editor matches the React one:

- A take recorded on a spectrogram track is drawn in the spectrogram. Before, its audio never reached the spectrogram, which stayed empty where the take was.
- A clip without audio is no longer drawn from the buffer of another clip on its track.
- A clip whose buffer an `updateTrack` takes away no longer keeps the waveform of its old audio, and its audio is released from the spectrogram; an undo draws it again.

Which clips have new audio is `@dawcore/spectrogram`'s `clipAudioChanges`, the rule the React provider follows too.
