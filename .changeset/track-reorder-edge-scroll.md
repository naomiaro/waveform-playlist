---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@dawcore/react': patch
---

In `<daw-editor>` a track that is dragged near the top or the bottom edge scrolls what is shown, the editor first and then the page, as it does in the React editor: a place outside the window can be reached without the wheel. New in `@waveform-playlist/core`: `scrollNearEdge`, with `EDGE_SCROLL_ZONE` and `EDGE_SCROLL_MAX_STEP`. `@dawcore/react` gives dnd-kit these two numbers, which are its defaults, so nothing changes there. `@dawcore/components` needs that version of core.
