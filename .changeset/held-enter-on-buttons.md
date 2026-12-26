---
'@waveform-playlist/browser': patch
'@waveform-playlist/annotations': patch
'@dawcore/components': patch
---

A held Enter presses a button once where a repeat did harm. `<PlayPauseButton>` and `<daw-play-pause-button>` started and paused playback again and again while the key was down, `<ExportWavButton>` exported another file after each short export, `<DownloadAnnotationsButton>` downloaded a file per repeat, and `<ClearAllButton>` called `onClearAll` each time. A held Enter on a button whose repeat is a step (the zoom and skip buttons, `<daw-move-track-button>`) still repeats.
