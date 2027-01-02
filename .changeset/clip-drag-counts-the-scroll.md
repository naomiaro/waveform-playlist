---
'@dawcore/react': patch
---

A clip that is dragged while the timeline scrolls is dropped where it is drawn. Near the left or right edge of the view the drag scrolls the timeline, and a wheel can do so too: the clip then landed short by as much as had been scrolled, more than a thousand pixels after a second at the edge. The same holds under a `DragDropProvider` of your own with `useClipDragHandlers()`. A clip that is held near an edge thus goes farther than the pointer: 40 px of the pointer can be 300 px on the timeline.

- The snap and the clips beside it count the scroll. A dragged clip could be drawn over its neighbour, before the start of the timeline or off the grid.
- It keeps its waveform after a long scroll, where it was blank until the drop. A MIDI clip stays under the pointer.
- When a clip beside it is edited during the drag, it is drawn where it will land at once, and not only at the next move of the pointer.
- It stays in its row when the page scrolls. With `touchOptimized`, a clip that playback moves on while a finger holds it is dragged by the point that was pressed.
- In an editor that the page draws larger or smaller (`zoom`, `transform: scale`) a clip that is moved or trimmed goes as far as the pointer, as in `<daw-editor>`. At twice the size it went twice as far, and an audio clip was drawn at another size or place while it was dragged.
- A MIDI clip that is let go in a quick move lands where it is let go, and not at the last place it was drawn.
- A track that is dragged scrolls up and down only. It scrolled the timeline sideways as well, near its left and right edges.
- A snap that is changed while a clip is held counts from the next move, as in `<daw-editor>`; one that was off when the drag began was not used by that drag. One that is switched on after the page has mounted comes before the collision: a clip stopped on the grid line nearest to its neighbour, short of it or drawn over it.
- With a snap on, a MIDI clip that starts off the grid goes from line to line, and on even bars an audio clip too. At every other move it was drawn and dropped off the grid.
- `SnapToGridModifier` leaves a clip exactly where it is when `snap` returns the place it was given. In a drag setup of your own, give it such a function for "off" and keep the modifier in the list (Custom Drag Setup guide).
