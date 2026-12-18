---
'@waveform-playlist/browser': patch
'@waveform-playlist/annotations': patch
---

`WebAudioProvider`: a new selection or a `seekTo` while a play waits for the audio context, or for an engine being rebuilt, is where that play then starts (#1270). Before, the cursor and the highlight moved, and the audio played from the old position (a new selection already moved a play that waited for an engine).

`setSelection`, under either provider, is ignored with a warning unless both times are finite numbers. Before, a `NaN` was ignored with no warning, `WebAudioProvider` stored an infinite time, and `MediaElementProvider` held it at an end of the audio.

A click on the waveform while stopped whose release is under 0.1 s from the press goes to the press and leaves no range. Before, the cursor went to the left one of the two places, and a range that short could stay highlighted.

Ctrl+click on an annotation box or list row on a Mac opens the context menu and plays nothing. Before, Safari and Firefox also played the annotation.
