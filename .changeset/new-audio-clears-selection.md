---
'@waveform-playlist/browser': patch
---

`MediaElementProvider`: new audio (another `source` or `waveformData`) clears the selection, as it already put the cursor at 0 (#1298). Before, a range selected in the old audio stayed, also when it lay outside the new audio. The same audio in a new player keeps it, and so does a `setSelection` that a component below the provider calls in its own effect for the new audio.
