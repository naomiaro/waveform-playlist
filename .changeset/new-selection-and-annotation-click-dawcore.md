---
'@waveform-playlist/core': minor
'@dawcore/components': patch
---

`storedSelection(start, end)` with its type `StoredSelection`, and `newSelectionPlayEnd(selection, isLooping)` (core): the selection two times give (in order, at 0 or later, `null` for one that is none), and where a running play ends after a new selection. Both editors use them.

`<daw-editor>`: a new selection (`setSelection()`, or the release of a selection drag) moves the cursor to its start, and a play that is running, or still starting, starts again there, as in the React editor (#1270). A range plays to its end (with no end while looping), two equal times go on with no end, and any end the play had is gone. A Stop, or the range's end, returns the cursor to the selection's start. The page gets `daw-selection` and no other playback event. Before, neither the cursor nor the playback changed.

`<daw-editor>`: during playback a selection drag only draws its range, and `editor.selection` keeps the old one until the release. While nothing plays the cursor follows the start of the range, and a cancelled drag puts it back.

`<daw-editor>.setSelection()` holds its times at 0 or later and ignores one that is not a number, with a warning. Before, it stored them.

A click on an annotation's box or on its row in `<daw-annotation-list>` selects and plays it, as Enter does and as in the React editor (#1272). Before, it selected it and sought to its start. In a list whose texts can be edited, a click in a text only places the caret. Before the editor can play (`canPlay`), a click or Enter on an annotation does nothing, the selection included.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.10 <16.0.0-0`, the first core with `storedSelection` and `newSelectionPlayEnd`.
