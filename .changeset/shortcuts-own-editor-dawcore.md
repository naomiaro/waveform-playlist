---
'@dawcore/components': patch
---

The shortcuts of a `<daw-keyboard-shortcuts>` (its `customShortcuts`, and Stop while the editor plays) go before the annotation keys of the `<daw-editor>` around it only: its lanes, and the `<daw-annotation-list>`s of its tracks (#1170). With two editors on a page, one playing and focus on a selected annotation of the other, Escape deselects the annotation and the next Escape stops the playing one. Before, the first Escape stopped the playing editor and the annotation stayed selected. An element outside any editor goes before no annotation keys; its `customShortcuts` run on a key that no focused annotation uses. The shortcuts still listen on the whole page.

Escape in the text field of a `<daw-annotation-list>` row, which cancels the edit, now has its default prevented, as in the React list; before, only its propagation was stopped. In an open modal `<dialog>` that Escape no longer closes the dialog; the next one does.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.12 <16.0.0-0`, the first core whose `registerShortcutsFirst` and `takenBeforeAnnotationKeys` take the editor.
