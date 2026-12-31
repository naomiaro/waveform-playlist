---
'@waveform-playlist/core': minor
'@dawcore/components': patch
'@dawcore/react': patch
---

A track that is dragged to another place follows the page: when the page or the editor scrolls during the drag, the place it would be dropped at and the preview change with it, also while the pointer is held still. In `<daw-editor>` the dragged row stays under the pointer, and a row that changes its height during the drag no longer leaves the preview out of step. In `@dawcore/react` a quick drag reorders the tracks; one made of a single pointer move left them as they were.

Both editors use one rule for the place, new in `@waveform-playlist/core`: the dragged track takes the place of the furthest row whose middle the pointer has reached (`trackDropIndex`, `trackDragAnchorOffset`, and the layout of the preview, `applyTrackOrderPreview` and `computeTrackLayout`). `@dawcore/components` needs that version of core.
