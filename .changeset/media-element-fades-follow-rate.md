---
'@waveform-playlist/media-element-playout': patch
'@waveform-playlist/core': minor
'@waveform-playlist/browser': patch
---

Fades follow the playback rate (#1060). A fade's `duration` is seconds of the media, so at any `playbackRate` a fade covers the part of the media that `<WaveformFades />` draws: at a rate of 2 a 2 s fade-out is heard for 1 s and ends with the media. Before, the fades were placed in listening seconds: at a rate of 2 a 2 s fade-out on a 10 s file played from the start was not heard at all, and at 0.5 the media fell silent half-way through what was left to play. A rate changed during playback, by `setPlaybackRate()` or by a page that sets `playbackRate` on an audio element it gave the track, schedules the fades again from the media's position; at a rate of 0 or below (WebKit takes negative rates) the gain holds the envelope's value where the media stands. A pause a page makes on the element it gave the track stops the envelope too.

core: `ClipFadeSchedule` has an optional `rate` (clip seconds per second of the context's clock, default 1), which `scheduleClipFades` and `scheduleLiveClipFades` apply to the clip's times; a rate that is not a finite number above 0 holds the gain at the envelope's value at `elapsed`.

media-element-playout: a bounded `MediaElementPlayout.play(when, offset, duration)` stops at its end position also when the rate changes while it plays (by `setPlaybackRate()` or on the element), and its stop is timed from the moment the play starts, so a start that waits for the AudioContext to resume no longer counts the wait; a pause a page makes on the element holds the stop until the element plays again, and a seek during it times the stop from the new position (one past the end stops it). Before, the stop came a fixed time after the call, so a rate change, a seek, a pause the page made or a wait for the AudioContext moved the media position it stopped at. Its stop no longer acts on a later play or another track: before, the timer of a bounded play that was stopped or paused still paused whatever was playing when it ran out, and so did one whose track was replaced or removed. `MediaElementPlayout.playbackRate` follows a rate a page sets on the element it gave.

browser: the `fadeIn` and `fadeOut` comments of `MediaElementTrackConfig` say their duration is seconds of the media.
