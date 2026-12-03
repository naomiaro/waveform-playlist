---
'@waveform-playlist/core': minor
'@dawcore/transport': patch
'@dawcore/components': patch
---

Clip fades on the native path play and export as declared (#1049). These are the fades of the arrangement's clips (`fadeIn` / `fadeOut`, a `duration` in seconds and an optional `type`); the `<daw-clip>` fade attributes are still not carried into the arrangement (#489).

- transport: `NativePlayoutAdapter` plays a fade with its curve type (`linear`, `logarithmic`, `sCurve`, `exponential`). Before, every fade was a linear ramp, so an arrangement with an `sCurve` or `logarithmic` fade sounded different from the same arrangement under the Tone adapter.
- transport: a seek or a loop wrap that lands inside a fade-in continues the fade from where it had got to. Before, playback jumped to the clip's full gain.
- transport: a clip that the loop end cuts short no longer fades out at the loop end. The fade-out is placed at the clip's own end, as under the Tone adapter; before, it was moved to the last part of what the loop let play.
- transport: `ClipEvent` has four new optional fields: `fadeInType`, `fadeOutType`, `clipElapsedSamples` (how far into the clip the source starts, timeline samples) and `clipDurationSamples` (the clip's whole length, buffer samples). An event without them plays as before: linear fades against the event's own duration.
- dawcore: `editor.exportAudio()` renders clip fades. Before, a clip with a fade played with it and was exported without it. A window (`startTime`, `duration`) that starts inside a fade continues it, and one that ends before the clip does not move the fade-out. Requires `@waveform-playlist/core` 13.0.0-next.17 or later (the peer floor is raised).
- core: `scheduleClipFades(param, { startTime, clipDuration, gain, elapsed?, fadeIn?, fadeOut? })` and its type `ClipFadeSchedule`: a clip's fade envelope on a gain `AudioParam` for one start of its source. It is the one function the native player and the dawcore export call. Fades that together are longer than the clip are shortened in proportion; a clip of gain 0 stays at 0.
