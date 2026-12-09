---
'@waveform-playlist/media-element-playout': major
---

The audio element decides which playback rates play (#1185). `MediaElementTrack.setPlaybackRate` and `MediaElementPlayout.setPlaybackRate` no longer clamp to 0.25–4: the rate is handed to `HTMLMediaElement.playbackRate`, and one the element refuses keeps the rate that plays, with a warning and the rate read back from the element is kept (before: `setPlaybackRate(8)` played at 4, `setPlaybackRate(NaN)` threw `TypeError` and left `playbackRate` at `NaN`, and a refused `playbackRate` option threw from the constructor). `MediaElementPlayout.playbackRate` reports the track's rate once a track exists; before one, a finite rate is kept for it and one that is not finite is ignored with a warning. A bounded `play(when, offset, duration)` schedules no stop at a rate of 0 or below (before: a stop at once). `MediaElementPlayout.sampleRate` without peaks is core's `DEFAULT_SAMPLE_RATE`, 48000 (was 44100).
