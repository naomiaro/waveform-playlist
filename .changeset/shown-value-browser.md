---
'@waveform-playlist/browser': major
---

`<WaveformTimescale height>` is cut to whole pixels, as `waveHeight` and `<WaveformAnnotationBoxes height>` are: 44.8 draws a 44 px strip; one below 1 once cut (0.5), above 2147483647, or `Infinity` draws the default, 30, with a development warning (before, any number above 0 was drawn as given) (#1165). The default is core's `DEFAULT_TIMESCALE_HEIGHT`, also the height of `<daw-editor>`'s ruler band.

`setMasterVolume` names a refused value with core's `shownValue`: `setMasterVolume('0.5')` throws `got the string "0.5"` (was `got 0.5`); the warnings of the `samplesPerPixel` and `playbackRate` props (`the string "wide"`, was `"wide"`), of `<WaveformViewOptions>`, `<WaveformAnnotationBoxes height>`, `<WaveformTimescale height>` and `<WaveformTrackControls width>` and `useSnapFunction` (`the string "nope" is not a snap value`) name it the same way (#1156).
