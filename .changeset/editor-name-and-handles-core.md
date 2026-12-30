---
'@waveform-playlist/core': minor
---

New: `DEFAULT_EDITOR_LABEL` (`'Audio editor'`), the name of the `role="group"` that both multitrack editors are when the page gives none (#481), and `annotationHandleWidth(box?)` with `ANNOTATION_HANDLE_STRIP_WIDTH`, the CSS width of the edge handles of an annotation box in both editors (#1111): 24 px (`MIN_TARGET_SIZE`, WCAG 2.5.8) in a box of 72 px or more, less in a shorter one: 24 px stay between the two down to a box of 40 px, where they are 8 px, and they never pass the box's middle.
