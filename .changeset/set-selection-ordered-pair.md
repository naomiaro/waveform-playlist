---
'@waveform-playlist/browser': patch
---

`setSelection(start, end)` under `WaveformPlaylistProvider` uses the range it stores, in order, for everything it does (#825). The highlight was already ordered, but the cursor, the position Stop returns to and the play restarted during playback were taken from the two arguments as given: with a reversed pair (a start typed in `SelectionTimeInputs` after the end) the cursor sat at the far end of the highlight, and a running or queued play went on open-ended from there instead of playing the range. A time before 0 is now held at 0, in the highlight, the cursor and the engine; a time past the end of the audio is kept, as a drag in a view that fills its container can already select there.
