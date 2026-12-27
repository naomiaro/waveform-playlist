---
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

A drag ends where the pointer is let go, in React and in `<daw-editor>`: the release is one last move, with its snap, limits and linked neighbours, for a clip, a clip's edge, an annotation's edge and a track, and in `<daw-editor>` for a selection too (React's selection did so already).

React lost what the pointer did after the last frame: `@dnd-kit` drops the move that waits when the button is released. In a fast drag of 60 px in Playwright's WebKit 12 px of it were stored. Both editors left out the position of the release itself, when the browser had sent no move there. A drag let go before React had drawn its start was lost whole, and now ends where it was let go.

A release past the drag threshold (3 px) with no move before it is a drag; up to the threshold it is a click, as before. Escape, a `pointercancel` and a change that cancels a drag take no position. `useDragSensors` brings this to a `DragDropProvider` of your own.

A React track is moved to the release too, and `@dnd-kit` gives it its place there: one dragged past another in one or two jumps with no pause can still go back, as before (seen in Playwright's Firefox, and in its WebKit also in a slower drag).

In React a clip drag also ends at once when an `Activity` hides the `ClipInteractionProvider` around it. Before, it lasted until the provider was shown again, with the grabbing cursor over the page.

A test that dispatches its own `pointerup` gives it the position of the release: `new PointerEvent('pointerup')` without one is at 0, 0, and the drag now ends there.
