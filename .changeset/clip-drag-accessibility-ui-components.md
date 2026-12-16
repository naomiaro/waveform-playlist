---
'@waveform-playlist/ui-components': patch
---

A clip says only what it can do (#1112). No sensor drags a clip with the keyboard, and dnd-kit's attributes said otherwise:

- `ClipBoundary` (a trim handle) is for the pointer only until trimming has a keyboard way (#1113): `tabIndex={-1}`, `role="none"`, `aria-hidden="true"`, written before dnd-kit reads the element. It was a Tab stop and a nameless `role="button"` with dnd-kit's role description "draggable" and its keyboard instructions ("press the space bar… use the arrow keys"), so two of every three Tab stops of a clip were blank buttons that did nothing. A press on it leaves focus where it was, as on `<daw-editor>`'s handles (it took focus).
- The draggable `ClipHeader` writes `role="button"` and `tabIndex={0}` itself: it stays the clip's Tab stop, named by its text, and under the library's drag providers it no longer gets `aria-pressed` (which made it a toggle), dnd-kit's role description or its keyboard instructions.
- `Clip` hands its container to dnd-kit only while the header is the drag handle. A clip without a header, or still loading, made the container itself dnd-kit's activator: a nameless `role="button"` (`aria-disabled`) holding the header and the trim handles, which kept those attributes after the clip loaded. The container now has no role.

Under an app's own `DragDropProvider` that keeps dnd-kit's default plugins, the header still gets the plugin's attributes; leave its `Accessibility` plugin out as the custom drag setup guide shows.
