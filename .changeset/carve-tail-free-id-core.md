---
'@waveform-playlist/core': minor
---

A punch-in carve gives the tail of a clip it splits an id that is free (#1119), and adding a take is one function both editors call.

- `carveClipRange` and `carveTrackClipRange` take a new optional last argument, `CarveOptions` (`{ takenIds }`, exported): the clip ids the tail must not take besides those of the clips given. The tail is `<id>-carve-<range end in grid units>` as before, followed by `-2`, `-3`, … while a clip given or an id of `takenIds` holds that id. A `takenIds` that is not an iterable of strings, or that is a string alone (its characters would be read as ids), is a `TypeError`; `null` and `undefined` are none. Before, the tail always took `<id>-carve-<units>`, also when the track or another track held a clip of that id.
- New `withTake(track, take, tracks)` and `TrackWithTake`: the take added to the track it was recorded onto, the carve given every clip id of `tracks` and the take's own, the take last, and the loading tails the carve dropped as `removedClips` for the arrangement's `updateTrack`. Pass the arrangement's `getTracks()`. React's `useIntegratedRecording` and dawcore's `<daw-editor>` both use it.
