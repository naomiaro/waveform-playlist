---
'@waveform-playlist/browser': minor
---

`WaveformPlayhead` draws the playhead at rest and paused also while a range is selected, under both providers and with a custom `renderPlayhead`, as `<daw-editor>` does. Before, it was hidden until playback started, so pausing inside the range left no mark of where it stopped. A custom playhead stays mounted.
