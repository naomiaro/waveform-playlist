---
'@waveform-playlist/browser': patch
'@waveform-playlist/annotations': patch
---

`WebAudioProvider`: a new selection or a `seekTo` while a play waits for the audio context, or for an engine being rebuilt, is where that play then starts (#1270). Before, the cursor and the highlight moved, and the audio played from the old position (a play waiting for an engine was already moved by a new selection, and by a `seekTo` when playback was running as the rebuild began).

`setSelection`, under either provider, is ignored with a warning unless both times are finite numbers. Before, a `NaN` was ignored with no warning, `WebAudioProvider` stored an infinite time, and `MediaElementProvider` held it at an end of the audio. A number given as text (an input's `value`) was converted; now it is ignored: pass `Number(value)`.

A click on the waveform while stopped whose release is under 0.1 s from the press goes to the press and leaves no range. Before, the cursor went to the left one of the two places, and a range that short could stay highlighted.

A selection drag while a play waits moves that play with its release, not with each move.

A selection drag that ends without a release (the window loses the focus, the release never reaches the page, the view is removed) changes nothing, under both providers. Before, while stopped, the range drawn so far stayed the selection, with the cursor at its start.

Ctrl+click on an annotation box or list row on a Mac opens the context menu and plays nothing. Before, Safari and Firefox also played the annotation.
