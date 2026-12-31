---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@dawcore/react': patch
---

In `<daw-editor>` a track that is dragged near the top or the bottom edge scrolls what is shown, the editor first and then the page, as it does in the React editor: a place outside the window can be reached without the wheel. It does so for the grip in the track's row, not for a `<daw-track-grip>` elsewhere on the page. New in `@waveform-playlist/core`: `createEdgeScroll`, with `EDGE_SCROLL_ZONE` and `EDGE_SCROLL_STEP`. `@dawcore/react` gives dnd-kit these two numbers, which are its defaults, so nothing changes there. `scrollInNearestContainer` now scrolls a `<body>` that scrolls by itself (on a page whose `<html>` has an `overflow` of its own) instead of leaving it to the browser. `@dawcore/components` needs that version of core.
