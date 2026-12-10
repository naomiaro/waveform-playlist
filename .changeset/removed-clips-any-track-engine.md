---
'@waveform-playlist/engine': major
---

`arrangement.updateTrack(trackId, track, { removedClips })` throws an `Error` for an id that any track still holds, before anything changes (#1119). Before, it refused only an id the updated track still held: an id that another track holds was accepted, and the change listed that track's live clip as removed. The check runs in every form of the call, also one that changes nothing (a function given a track id no track has, or a function that returns the track it was given). The message is the one an id held by the updated track already had: `[waveform-playlist] updateTrack: removedClips names clip "…", which track "…" still holds`. See the upgrade guide.
