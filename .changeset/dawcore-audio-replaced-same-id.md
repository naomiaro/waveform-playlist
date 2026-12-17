---
'@dawcore/components': patch
---

`<daw-editor>` draws a clip again when its `audioBuffer` is replaced under the same clip id: a `setTracks` on the editor's arrangement with a new buffer, or an `updateTrack` that replaces it, and its undo and redo (#1003). Its waveform peaks are made from the new audio, and a spectrogram track hands the new audio to the spectrogram, which redraws the clip. Before, its spectrogram kept the old audio, and so did its waveform when the new buffer had the same sample rate (at another rate the clip's part in samples changed, and new peaks were made). More fixes on the way, so that the editor matches the React one:

- A take recorded on a spectrogram track is drawn in the spectrogram. Before, its audio never reached the spectrogram, which stayed empty where the take was.
- A clip without audio is no longer drawn from the buffer of another clip on its track.
- A clip whose buffer an `updateTrack` takes away no longer keeps the waveform of its old audio, and its audio is released from the spectrogram; an undo draws it again.
- A clip that an `updateTrack` or a `setTracks` takes off a spectrogram track, or moves to a track that draws no spectrogram, has its audio released from the spectrogram. Before, it was released only when the editor itself took the clip or its track out (`removeClip`, `removeTrack`, or the page removing the `<daw-clip>` or `<daw-track>`).
- A clip moved onto a spectrogram track from another track (by `setTracks`, by `updateTrack`, or by moving its `<daw-clip>` element), or between two spectrogram tracks, is drawn there. Before, a move in one change left its spectrogram empty, or kept it registered with its old track.
- A trim, a slip or a split draws the spectrogram of the part the clip now plays. Before, the spectrogram kept the part the clip played when its audio was first handed over.
- An editor taken out of the page and put back without a new adapter draws its spectrograms again. Before, they stayed empty until a new adapter was set.

Which clips have new audio is `@dawcore/spectrogram`'s `clipAudioChanges`, the rule the React provider follows too.
