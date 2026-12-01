---
'@dawcore/components': patch
'@waveform-playlist/browser': patch
---

The height of an annotation lane can be set in the web components, as it can in React (#975).

- dawcore: `<daw-annotation-track height>` sets the height in pixels of that track's lane in `<daw-editor>` and of its row in the controls column (default 32, as before). Each lane has its own height; the beats grid starts below the sum of the lanes. A value that is not a finite number above 0 (`0`, `-5`, `abc`) draws 32 and warns once per element; `track.height` still returns the value as given (`NaN` for `abc`), like the package's other number attributes. Setting `track.height` writes the attribute, as `canvas.height` does; the initial default is not written onto the markup, and removing the attribute goes back to 32.
- dawcore: a change to a `<daw-annotation-track>`'s `height`, `name`, `box-label` or `editable` after it connected now redraws its lane and its controls-column row at once. Before, the editor showed it only at its next render for another reason (playback, a zoom).
- dawcore: an editor with no tracks in beats mode no longer scrolls by the height of its annotation lanes. The empty beats grid took the scroll area's whole height while starting below the lanes (32 px of scroll with one default lane), and after a lane grew past the area and shrank again it kept the extra height until the next render; the editor now renders again when its scroll area changes height.
- browser: a `<WaveformAnnotationBoxes height>` that is not a finite number above 0 is replaced by the default, 30, with a development warning (once per value). Before, it reached the row as given.
