---
'@waveform-playlist/ui-components': patch
'@dawcore/components': patch
'@waveform-playlist/core': patch
'@waveform-playlist/browser': patch
---

Small fixes from the tracker of review findings (#934).

- **The time rulers return for a width that is not finite.** `SmartScale` (`<WaveformTimescale />`) and `<daw-ruler>` draw an empty ruler for an endless duration, an endless sample rate or a zoom of 0 samples per pixel. Before, an endless duration ran the tick loop without end; in `SmartScale` the other two never finished counting canvas chunks (a `RangeError: Invalid array length` without a scroll viewport), and `<daw-ruler>` threw the same error while rendering.
- **A loading clip with `start: null` or `offset: null` (plain JavaScript, JSON) is placed as the engine loads it, at 0.** core's `loadingClipSpan` read a null start as a start that cannot be used and a null offset as an unknown length, so the React placeholder of such a clip was not drawn and the engine's moves and trims did not collide with it. `null` is now a time that was not given, as it already was for `duration`.
- browser: nothing a consumer can observe changed (a comparison that was always true and `?? 0` fallbacks on refs that are never empty were removed). `PlayheadWithMarker` (ui-components) and the built-in playhead and progress overlays read `visualTimeRef.current` alone; they used to fall back to `currentTimeRef.current` when it was `null` or `undefined`, which its type (`RefObject<number>`) does not allow.
