---
'@waveform-playlist/annotations': major
---

- The annotation boxes are the `option`s of the lane's `listbox` (#723): `role="option"`, `aria-selected`, an accessible name of the label and the time range, a roving `tabIndex` and an outline focus ring (`Highlight` in forced colours). The edge handles take no focus and are out of the accessibility tree; the edges are moved with the boundary keys.
- `AnnotationText` (the list) is a `grid`: each annotation is a `row` holding one `gridcell`, the element that takes focus, with `aria-selected`, `data-annotation-id` and, while it plays, `aria-current="true"` (it was on the row's own element). CSS of yours that selected the row as a direct child of the list now finds the `row` wrapper. A row's fields and buttons have `tabIndex={-1}` until F2 moves focus into the row; Enter in a field commits it and returns focus to the row, as Escape does. A custom row (`renderAnnotationItem`) gets `fieldTabIndex` for its own buttons and fields. New props `gridProps` and `tabStopId` carry the widget's attributes and key handler.
