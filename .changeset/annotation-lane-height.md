---
'@dawcore/components': patch
'@waveform-playlist/browser': patch
---

The height of an annotation lane can be set in the web components, as it can in React (#975).

- dawcore: `<daw-annotation-track height>` sets the height in pixels of that track's lane in `<daw-editor>` and of its row in the controls column (default 32, as before). Each lane has its own height; the beats grid starts below the sum of the lanes. It reads its value as `<canvas height>` does: the text by HTML's integer rules (`"40px"` is 40, `"12.5"` is 12, `"1e2"` is 1), a number set from JavaScript cut to whole pixels. A value that gives no whole pixels from 1 to 2147483647 (`0`, `-5`, `abc`, `""`, `99999999999`) draws 32 and warns once per element; `track.height` reports the height drawn (32), and the attribute keeps the page's text (as `canvas.height` reports 150 for `height="abc"`). Every `track.height` set writes the drawn value to the attribute, as `canvas.height` does (`null` draws and writes 32); the default is not written onto the markup until then, and removing the attribute goes back to 32. Unlike canvas, 0 is refused, and a string set from JavaScript is read as the attribute is (`"50px"` is 50).
- dawcore: a change to a `<daw-annotation-track>`'s `height`, `name`, `box-label` or `editable` after it connected now redraws its lane and its controls-column row at once. Before, the editor showed it only at its next render for another reason (playback, a zoom).
- dawcore: an editor with no tracks in beats mode no longer scrolls by the height of its annotation lanes. The empty beats grid took the scroll area's whole height while starting below the lanes (32 px of scroll with one default lane), and after a lane grew past the area and shrank again it kept the extra height until the next render; the editor now renders again when its scroll area changes height while the empty beats grid is drawn.
- browser: a `<WaveformAnnotationBoxes height>` that is not a finite number above 0 is replaced by the default, 30, with a development warning (once per value). Before, it reached the row as given.
