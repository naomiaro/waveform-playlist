---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@dawcore/react': patch
---

In `<daw-editor>` a track that is dragged near the top or the bottom edge scrolls what is shown, the editor first and then the page, as it does in the React editor: a place outside the window can be reached without the wheel. It does so for a grip that is level with its track's row, not for a `<daw-track-grip>` above or below it. New in `@waveform-playlist/core`: `createEdgeScroll`, with `EDGE_SCROLL_ZONE` and `EDGE_SCROLL_STEP`. `@dawcore/react` gives dnd-kit these two numbers, which are its defaults. In the React editor a drag near an edge now also scrolls at full speed on a page with `scroll-behavior: smooth`, where it crept in Chromium and Firefox. `@dawcore/components` needs that version of core.
