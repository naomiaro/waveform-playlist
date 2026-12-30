---
'@waveform-playlist/browser': patch
---

The view does not scroll while the pointer holds a clip's trim handle or an annotation's edge. Automatic scroll waits, and follows playback again after the release; and the view no longer scrolls when the edge is dragged near its border, playing or not. Both took the edge away from the pointer. A clip that is moved still scrolls the view at its border. In a view in another window (a pop-out or an iframe), a drag now ends where the pointer is let go, as in the page. A drag setup of your own gets all of this with `useDragSensors()`, called below the provider; dnd-kit's own `PointerSensor` does none of it.
