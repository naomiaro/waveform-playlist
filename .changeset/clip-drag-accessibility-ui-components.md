---
'@waveform-playlist/ui-components': minor
---

A clip says only what it can do (#1112). No sensor drags a clip with the keyboard, and dnd-kit's attributes said otherwise:

- `ClipBoundary` (a trim handle) is for the pointer only: `tabIndex={-1}`, `role="none"`, `aria-hidden="true"`, written before dnd-kit reads the element. It was a Tab stop and a nameless `role="button"` with dnd-kit's role description "draggable" and its keyboard instructions ("press the space bar… use the arrow keys"), so two of every three Tab stops of a clip were blank buttons that did nothing.
- The draggable `ClipHeader` is for the pointer only too: `tabIndex={-1}` and `role="none"`, and `aria-hidden="true"` where the clip is an option of a list (the `option` prop), whose box has the focus and the name (#1113).
- `Clip` hands its container to dnd-kit only while the header is the drag handle. A header that does not drag (clip interaction off), a clip without a header, or one still loading made the container itself dnd-kit's activator: a nameless `role="button"` (`aria-disabled`) holding the header and the trim handles, which kept those attributes after the clip loaded. The container now has no role and no `tabindex`.
- A header that does not drag (clip interaction off, a clip still loading, or the take being recorded) is part of the timeline, as on `<daw-editor>`: `WaveformFrame` hands a press or click that starts on it to `onTracksMouseDown` / `onTracksClick`, as if it were on the click overlay (the tracks area, the overlay's box, is the event's `currentTarget`), and focus goes to the scroll area. It focused the clip container.
- `Clip` hands its parts to dnd-kit only under a `DragDropProvider`. Under `ClipInteractionOptions enabled` with none, the draggable header and the trim handles registered with dnd-kit's module default manager, which keeps every default plugin and wrote its keyboard instructions on them.
- New export `useProviderGatedDragRefs()`: `gate(ref)` wraps a ref from `useDraggable` or `useSortable` so the element reaches dnd-kit only once a `DragDropProvider` is above it. `Clip` and browser's track reorder grip use it; a custom draggable part can too.

Under an app's own `DragDropProvider` that keeps dnd-kit's default plugins, the header and the trim handles still get `aria-grabbed` and `aria-disabled`, and each drag is announced in English; leave its `Accessibility` plugin out as the custom drag setup guide shows.
