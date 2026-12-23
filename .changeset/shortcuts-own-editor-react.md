---
'@waveform-playlist/browser': major
'@waveform-playlist/annotations': major
---

The shortcuts of `<KeyboardShortcuts>` and `usePlaybackShortcuts()` (the app's own, and Stop while playing or recording) go before the keys of a focused annotation box or list row of the same provider only (#1170). With two editors on a page, one playing and focus on a selected annotation of the other, Escape deselects the annotation and the next Escape stops the playing one. Before, the first Escape stopped the playing editor and the annotation stayed selected, and a shortcut of one editor ran in place of an annotation key of the other. The shortcuts still listen on the whole window. A widget built with `useAnnotationKeyboardControls` outside any provider asks no shortcuts: list their combinations in `reservedBindings`.

New prop of `AnnotationText`, and of a component given as `AnnotationText` to `AnnotationIntegrationContext`: `takesKeyFirst?: (event: KeyboardEvent) => boolean`, asked before F2 enters a row. `<AnnotationList>` passes it. An `AnnotationText` used on its own without it enters the row on every F2; before, it asked the checks of the whole page.
