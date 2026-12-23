---
'@waveform-playlist/core': minor
'@dawcore/components': patch
---

Core, rules both editors use:

- `storedSelection(start, end)` with its type `StoredSelection`: the selection two times give, in order and at 0 or later (`null` unless both are finite numbers); `newSelectionPlayEnd(selection, isLooping)`: where a running play ends after a new selection.
- `selectionOrCursorPlay(request)` with its type `SelectionOrCursorRequest`: what the Play button and Space play: the highlighted selection with looping off, from the cursor when that is inside it, else from the cursor with no end.
- `isClickRange(range)`: a drag's range under 0.1 s is a click; `isContextMenuClick(event)`: a Mac's Ctrl+click.

`<daw-editor>`: `<daw-play-pause-button>`, Space (`<daw-keyboard-shortcuts playback>`) and `togglePlayPause()` play the highlighted selection to its end by that rule, as the React editor does. Before, they played from the cursor with no end. `play()` with no arguments still does. The button calls its target's `togglePlayPause()`, or `play()` for a target without it.

`<daw-editor>`: a new selection (`setSelection()`, or the release of a selection drag) moves the cursor to its start, and a play that is running, or still starting, goes on from there, as in the React editor (#1270). A range plays to its end (with no end while looping), two equal times go on with no end, and any end the play had is gone. A Stop, or the range's end, returns the cursor to the selection's start. The page gets `daw-selection` and no other playback event; when the adapter refuses to play there, `daw-stop` and `daw-error` (`operation: 'play'`) come before it. Before, neither the cursor nor the playback changed.

`<daw-editor>`: during playback a selection drag only draws its range, and `editor.selection` keeps the old one until the release. While nothing plays the cursor follows the start of the range. A cancelled drag changes nothing, and the window losing the focus now cancels it too, as in the React editor: a release after that sets no selection and seeks nowhere. A selection the page sets during the drag stays (before, the cancel took it back to the one from before the press). A drag past the start of the timeline draws from 0; before, `editor.selection.start` was negative, also after the release. `pause()` during such a drag, while nothing plays, leaves the cursor where it is drawn. A drag whose range is shorter than 0.1 s is a click where it was pressed, as in the React editor; before, it set a selection.

`<daw-editor>`: `seekTo()` and a click on the timeline while a play is still starting move that play, as a new selection does. `play()` with no arguments while playing goes on from the playhead, as in the React editor; before, it started again where the running play had begun.

`<daw-editor>.setSelection()` holds its times at 0 or later, and a call is ignored with a warning unless both times are finite numbers. Before, it stored them. A number given as text (an input's `value`) was converted; now it is ignored: pass `Number(value)`.

A click on an annotation's box or on its row in `<daw-annotation-list>` selects and plays it, as Enter does and as in the React editor (#1272). Before, it selected it and sought to its start. A click is the browser's: a right, middle or second-finger press, a release outside the box, and Ctrl+click on a Mac play nothing. In a list whose texts can be edited, a click in a text only places the caret. Before the editor can play (`canPlay`), a click or Enter on an annotation does nothing, the selection included.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.11 <16.0.0-0`, the first core with these exports.
