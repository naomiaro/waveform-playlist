---
'@dawcore/components': patch
---

The HTML number parsers, `numberUnder` and the rules of the drawn sizes are `@waveform-playlist/core`'s, so React's size options read a string as these attributes do (#1183); the default zoom, zoom levels and fallback sample rate of `<daw-editor>`, `<daw-piano-roll>`, `<daw-ruler>`, `<daw-spectrogram>` and `<daw-player>` are core's `DEFAULT_SAMPLES_PER_PIXEL`, `DEFAULT_ZOOM_LEVELS` and `DEFAULT_SAMPLE_RATE` (#1181). `<daw-spectrogram>`'s `samplesPerPixel` and `sampleRate` read text by HTML's float rules, as the editor's `samples-per-pixel` does (`'512'` is 512; before, any text was ignored with a warning). The grid's stripes, the time display, the editor's zoom scale, `exportAudio`'s rate and length and a MIDI note's duration are tested with core's `isPositiveFinite`. Otherwise what the elements take and draw is unchanged. The peer range on `@waveform-playlist/core` starts at 14.0.0-next.16, the first version with these names.
