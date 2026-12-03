---
'@waveform-playlist/core': minor
'@dawcore/transport': patch
'@dawcore/components': patch
---

Clip fades on the native path play and export with their curve type, at the clip's own start and end (#1049). These are the fades of the arrangement's clips (`fadeIn` / `fadeOut`, a `duration` in seconds and an optional `type`); the `<daw-clip>` fade attributes are still not carried into the arrangement (#489).

- transport: `NativePlayoutAdapter` plays a fade with its curve type (`linear`, `logarithmic`, `sCurve`, `exponential`). Before, every fade was a linear ramp, so an arrangement with an `sCurve` or `logarithmic` fade sounded different from the same arrangement under the Tone adapter.
- transport: playback that starts inside a fade-in (play from a position inside the clip, a seek, a loop wrap, the end of a count-in) continues the fade from where it had got to. Before, it started at the clip's full gain.
- transport: a clip that the loop end cuts short keeps its fade-out at the clip's own end, as under the Tone adapter. Before, the fade-out was moved to the last part of what the loop let play.
- transport: `ClipEvent` has four new optional fields: `fadeInType`, `fadeOutType`, `clipElapsedSamples` (how far into the clip the source starts, timeline samples) and `clipDurationSamples` (the clip's whole length, buffer samples). An event without them gets the fades it got before: linear, against the event's own duration (an envelope whose start time is already past now starts with the source, at the current time).
- transport: a fade schedule the browser refuses does not stop the clip: `ClipPlayer.consume()` schedules it once more with the current time read again, and if that is refused too it warns and plays the clip at its gain without fades.
- dawcore: `editor.exportAudio()` renders clip fades. Before, a clip with a fade played with it and was exported without it. A window (`startTime`, `duration`) that starts inside a fade continues it, and one that ends before the clip does not move the fade-out. Requires `@waveform-playlist/core` 13.0.0-next.17 or later (the peer floor is raised).
- core: `scheduleClipFades(param, { startTime, clipDuration, gain, elapsed?, now?, fadeIn?, fadeOut? })` and its type `ClipFadeSchedule`: a clip's fade envelope on a gain `AudioParam` for one start of its source. It is the function the native player and the dawcore export call. Fades that together are longer than the clip are shortened in proportion; a clip of gain 0 stays at 0; an exponential fade of a clip with a gain of 0.001 or less is a line (the library's exponential ramp runs down to 0.001, not to 0, so it would raise a quieter clip); with `now` (the context's `currentTime`) a start time already past starts the envelope now, as the source does.
