---
'@waveform-playlist/core': major
---

- The keys of the two annotation widgets, the lane (a `listbox`) and the list (a `grid`), which both editors now use (#723): `annotationWidgetAction(event, bindings, state)` (the action a key press in a widget means, or `null`: a held key, a key the focused field owns, an action that does not apply now; the boundary keys need `editable`), `annotationIndexAfter(action, count, index, selected)` (with nothing selected, Next and Previous select the annotation at the Tab stop, as the first ArrowDown in a native listbox selects the focused option), `annotationRowKey(event, entered)` (F2 into a row of the list, Escape back out), `annotationBoxName(label, start, end)` (a box's accessible name), `DEFAULT_ANNOTATION_WIDGET_LABEL` (`'Annotations'`) and the type `AnnotationWidgetState`.
- `registerShortcutsFirst(check)` and `takenBeforeAnnotationKeys(event)`, with the type `TakesKeyFirst`: the page-wide list of key checks that run before the annotation keys (an app's own shortcuts, Stop while playing). The list is on `globalThis`, so two copies of core on one page share it.
- `FORCED_SYSTEM_COLORS.focusRing` (`'Highlight'`), the colour of an annotation widget's focus ring in forced colours.
- `RenderAnnotationItemProps` gains `fieldTabIndex` (`0` once focus has moved into the row with F2, else `-1`): a custom row of the list gives it to each of its buttons and fields.
- Removed: the types `AnnotationListOptions` and `AnnotationEventMap`. Nothing in the library read them; the providers' `annotationList` prop has its own type in `@waveform-playlist/browser`.
