---
'@waveform-playlist/core': minor
'@waveform-playlist/playout': patch
'@waveform-playlist/browser': patch
'@waveform-playlist/media-element-playout': patch
'@dawcore/transport': patch
'@dawcore/components': patch
---

One function places a clip's fades everywhere: both adapters, the media element player and both exports (#1058). Until now the Tone adapter, the React WAV export and `MediaElementTrack` each had code of their own, which differed from the native adapter's.

- playout: playback that starts inside a `logarithmic`, `sCurve` or `exponential` fade (a play from inside the clip, a seek, a loop wrap, a clip changed during playback) continues the same curve. Before, it started from a straight-line estimate of the level and played the whole curve over the time that was left: a quarter of the way into an `sCurve` fade-in it started at 0.25 of the clip's gain, where the curve is at about 0.146.
- playout: a fade-in and a fade-out that together are longer than the clip are both shortened in proportion, as under the native adapter. Before, they were scheduled as given and overlapped, and the browser refused the fade-out with a `NotSupportedError` when it landed inside a `logarithmic` or `sCurve` fade-in, or when it was a `logarithmic` or `sCurve` fade-out and the fade-in ended inside it (the schedules, written by hand, in Chromium 158).
- playout and browser: an `exponential` fade of a clip whose `gain` is 0.001 or less is a straight line, as under the native adapter. Before, an exponential ramp cannot go below 0.001, so the fade left a quieter clip at 0.001 (from its fade-in on, or from the start of its fade-out), a clip of `gain` 0 included; at exactly 0.001 the fade did nothing.
- playout: a fade schedule the browser refuses does not stop playback: it is made once more with the current time read again, and if that is refused too the clip plays at its gain without fades, with a warning.
- browser: `useExportWav` / `ExportWavButton` render fades as playback places them. Fades that together are longer than the clip are shortened in proportion (before, they overlapped), and a fade-in whose `duration` is 0 is no fade (before, it left the clip silent up to its fade-out, or for its whole length).
- media-element-playout: `MediaElementTrack`'s fades are the same envelope, for a clip as long as the media. Fades that together are longer than the media are shortened in proportion; a play that starts inside an `exponential` fade continues the exponential ramp (before, the rest of a different curve); a play from inside a `logarithmic` or `sCurve` fade uses the 10000-point curve a whole fade uses (before, 1000 points). A refused fade schedule no longer throws out of `play()`: the media plays without fades, with a warning. A play from the end of the media, which the browser plays from the start again, gets the fades of a play from the start (before, no fades). Media with no known end (a stream, or a file with no waveform data whose length has not loaded yet) gets its fade-in and no fade-out, as before.
- transport: no change in what plays. `ClipPlayer` calls core's new `scheduleLiveClipFades`; the warning for a refused fade no longer starts with `ClipPlayer.consume:`.
- core: `scheduleLiveClipFades(param, context, schedule, clipLabel)` is `scheduleClipFades` for a player on a live context: it cancels what is scheduled on the param, takes `now` from `context.currentTime`, makes a refused schedule once more, and after a second refusal leaves the param at the clip's gain (when that is a finite number) and warns, naming `clipLabel`.
- core: `scheduleClipFades` takes a `clipDuration` of `Infinity` as a clip with no end: its fade-in plays and it has no fade-out. Before, such a clip got no fades.
- core: `applyFadeIn` and `applyFadeOut` schedule what they did (a throwaway comparison with the previous code, 200 random calls of each, found no difference).
- dawcore: a source comment about the Tone adapter's fades is corrected; no behaviour changes.
