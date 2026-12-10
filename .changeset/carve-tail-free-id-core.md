---
'@waveform-playlist/core': minor
---

A punch-in carve gives the tail of a clip it splits an id that is free (#1119). `carveClipRange` and `carveTrackClipRange` take a new optional last argument, `CarveOptions` (`{ takenIds }`, exported): the clip ids the tail must not take besides those of the clips given. The tail is `<id>-carve-<range end in grid units>` as before, followed by `-2`, `-3`, … while a clip given, a tail of the same carve or an id of `takenIds` holds that id. Clip ids are unique in an arrangement, so a caller that carves one track passes every clip id the arrangement holds and the id of the clip it is about to add. Before, a tail could take an id the track or another track already held, and the arrangement then refused the track. `takenIds` that is not an iterable of strings is a `TypeError`.
