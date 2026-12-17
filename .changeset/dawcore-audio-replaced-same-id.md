---
'@dawcore/components': patch
---

`<daw-editor>` draws a clip again when its `audioBuffer` is replaced under the same clip id (a `setTracks` on the editor's arrangement with a new buffer, or an undo of it; #1003). Its waveform peaks are made from the new audio, and a spectrogram track hands the new audio to the spectrogram, which redraws the clip. Before, the clip kept showing the old audio's waveform and spectrogram.
