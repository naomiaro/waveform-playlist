---
'@dawcore/components': patch
---

`<daw-editor>` is a `role="group"` named `Audio editor` (#481), by default semantics: the page's own `role`, `aria-label` or `aria-labelledby` wins. The canvases of `<daw-waveform>`, `<daw-piano-roll>` and `<daw-spectrogram>` are hidden from assistive technology.

`<daw-record-button>` has `aria-pressed`, `true` during a take, and shows the take as a solid fill, in forced colours too: it was told by the colour of the word, the border and a faint tint, and in forced colours by nothing. The fill is the new `--daw-controls-record-color` (default: `--daw-controls-mute-color`), the word `--daw-controls-pressed-text`. The inner button's `data-recording` is gone: read `aria-pressed`. A button that is added to the page during a take shows the take.

The edge handles of an annotation's box are 24 px wide and as high as the box (#1111; they were 6 px), in a box of 72 px or more, and shrink in a shorter one, to 8 px at 40 px. A click on one that drags nothing selects and plays the annotation; it did nothing. The release of an edge drag that Escape cancelled no longer does. The box is as wide as its annotation: its border made it 2 px wider, over the start of the next one.

In forced colours a page's `::part()` colours no longer replace the system's where those tell the state of Mute, Solo, Record, the sliders or an unavailable button: they hid that Mute was pressed, and made an unavailable button look available. Outside forced colours nothing changes.

The peer range on `@waveform-playlist/core` is `>=15.0.0-next.29 <16.0.0-0`, the first core with `annotationHandleWidth` and `DEFAULT_EDITOR_LABEL`.
