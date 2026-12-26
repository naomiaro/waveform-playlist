---
'@dawcore/components': patch
---

With `interactive-clips`, clips can be moved, trimmed and removed without a drag (#1113): the clips are one list for the keyboard and for a screen reader, and the new `<daw-clip-controls for="editor-id">` is a panel of buttons and time fields for the selected clip. New on `<daw-editor>`: `selectedClipId`, the event `daw-clip-select`, `clip-label`, `clipShortcuts` and `clipControlsText`. `daw-clip-move` and `daw-clip-trim` are sent for keys and buttons too. The timeline scrolls with a clip that a held key moves or trims; a zoom, or a tempo change that moves the clip or changes its width, puts it back. A click on a clip selects it, and a MIDI clip can be trimmed, as in the React editor. The peer ranges start at `@waveform-playlist/core` 15.0.0-next.42 and `@waveform-playlist/engine` 16.0.0-next.18.
