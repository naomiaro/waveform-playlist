---
'@waveform-playlist/spectrogram': patch
---

`SpectrogramProvider` goes on to the next clip when a clip's FFT is aborted because its audio was replaced or removed while it ran (#1003). The rest of the pass is drawn, as `<daw-editor>`'s spectrogram does; before, every clip after the aborted one stayed undrawn until another pass started (for example a clip removed during the redraw at a new device pixel ratio left the other tracks at the old ratio). A clip whose `audioBuffer` is replaced under the same clip id (a `setTracks` with a new buffer, or an undo of it) is drawn again from the new audio; before, its spectrogram showed the old audio until the next change of its look.
