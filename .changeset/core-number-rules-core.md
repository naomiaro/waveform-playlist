---
'@waveform-playlist/core': minor
---

New exports, so the rules both editors use exist once (#1181, #1183, #1184):

- `DEFAULT_SAMPLES_PER_PIXEL` (1024), `DEFAULT_ZOOM_LEVELS` (`[256, 512, 1024, 2048, 4096, 8192]`, frozen) and `DEFAULT_SAMPLE_RATE` (48000): the view both editors start with, and the rate assumed until an audio context gives its own.
- `parseHtmlInteger`, `parseHtmlFloat` (HTML's rules, as native elements read their attributes: `"40px"` is 40), `parseStrictInteger`, `parseStrictFloat` (text that is all a number, as `<input type=range>` takes it), `numberUnder(given, rule)` and the type `NumberRule`: how a number given as text is read. They were dawcore's.
- `WHOLE_PIXELS_RULE`, `POSITIVE_RULE`, `BAR_WIDTH_RULE`, `BAR_GAP_RULE`, `PLAYBACK_RATE_RULE`: the rules of the drawn sizes and of a playback rate (any finite number: the audio element decides which rates play), for `numberUnder`.
- `SERVER_WINDOW_WIDTH` (1024): the window width assumed where there is no `window`, by `initialViewportWidth` and ui-components' server render, which must draw the same chunks.
- `isPositiveFinite(value)`: a finite number above 0 (a type guard; a numeric string is not). Core's own finite-and-above-0 tests call it (the rulers, snaps, `isValidTempo`, clip durations, the label width, the time clamps, the visible chunks); which values pass is unchanged.
- `waveformDataSeconds(data)`: the seconds pre-computed peaks cover, or `undefined` when they cannot be used (no peaks, a `sample_rate` that is not a finite number above 0, a `duration` that is not a finite number of 0 or more). It was `loadingClipSpan`'s private rule; browser's placeholder records used a copy of it.

`drawnPixels(value)` takes any value and reads text by HTML's integer rules: `drawnPixels('40px')` is 40, `drawnPixels('abc')` is `null`. Numbers are read as before.
