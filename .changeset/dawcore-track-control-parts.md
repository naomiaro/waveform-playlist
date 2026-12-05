---
'@dawcore/components': patch
---

dawcore: the strip's name, remove, move and grip as elements usable anywhere on the page, the strip's three request events removed, and the `untitledTrack` word (#484).

**New**

- `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button direction="up|down">` and `<daw-track-grip>` (`DawTrackNameElement`, `DawRemoveTrackButtonElement`, `DawMoveTrackButtonElement`, `DawTrackGripElement`): the strip's last parts, linked like the mix controls (`for="<daw-track id>"`, or `trackId` + `editor`), anywhere on the page. `<daw-track-name>` draws the track's name: text, not a control (it takes no focus, and has no `label`), part `name`, nothing while unlinked. The remove button calls `editor.removeTrack`, a move button `editor.reorderTrack` one place up or down, and a pointerdown on the grip starts the editor's reorder drag of the track (one undo step on release). The position and the reorder flag are read from the editor when the button is drawn and again at the click, so two quick clicks move a track two places, never past the end.
- The three buttons draw their content (an `<svg>` icon, a word), else `×`, `▲` / `▼`, `⠿`. They are named and titled by `trackControlStrings.removeTrack`, `moveTrackUp`, `moveTrackDown` and `dragToReorder` with the track's name, or by `label`; their content does not change the spoken name. Part `control`, `:state(unlinked)`, focus delegated to the inner `<button>`. A `direction` other than `up` or `down` is `up`, with one warning.
- Unavailable (`aria-disabled="true"` on the inner button, `:state(unavailable)` on the host): each button while unlinked or with no editor (a `<daw-track>` in no editor); the move buttons and the grip also while `track-reordering` is off and for a track waiting to enter; the move buttons at the first (up) and last (down) place; the grip while its editor is out of the page (the remove and move buttons work there). An unavailable grip or move button is dimmed. An editor in the page with no layout (`display: none`, a closed `<details>`) leaves the grip available, and a press on it starts no drag.
- A grip anywhere on the page drags its track's row in the controls column by the pointer's movement. A grip removed or moved while its drag is in progress (a framework re-render) cancels that drag, and so does a grip whose link changes then (to another track, editor or `<daw-track>` element, or to none: a change of `for`, `trackId` or `editor`, or the linked `<daw-track>` replaced or removed); the next one starts as usual.
- `editor.trackReordering` (the `track-reordering` attribute) redraws the linked grips and move buttons when it changes, and turning it off cancels a reorder drag in progress. Any value set is read as a boolean (`1` is `true`).
- `trackControlStrings.untitledTrack` (default `Untitled`): what the track name, the spoken names and the clip header show for a track with an empty name. An empty or whitespace word keeps the default; a value that is not a string keeps it, with one warning.
- The strip's new parts are forwarded by the editor: `daw-editor::part(track-controls-name)`, and `-remove-control`, `-grip-control`, `-move-up-control`, `-move-down-control`.

**Changed**

- A track declared with no `name` (`<daw-track>`), added with none (`addTrack()`) or renamed to `''` (`trackEl.name`, `updateTrack`) stores an empty name: `editor.tracks[i].name` reads `''` (it read `Untitled`), as `trackEl.name` does. A name that is not a string (`0`, `false`) is stored as `''` too. The strip and the clip header show `Untitled` for it (`untitledTrack`); error and warning messages keep the English `Untitled`.
- A mix control of a track with an empty name speaks `Mute, Untitled` (with `untitledTrack`), and an app's label function is called with that word.

**Removed**

- The `daw-track-remove`, `daw-track-reorder` and `daw-track-reorder-grab` events and the `DawTrackRemoveDetail` type: the strip no longer dispatches them and the editor no longer acts on them. Remove a track with `editor.removeTrack(trackId)` or a `<daw-remove-track-button>`, move one with `editor.reorderTrack(trackId, toIndex)` or a `<daw-move-track-button>`, and start the reorder drag from a `<daw-track-grip>` (its content can be any markup). To learn that a track was removed, listen for `daw-track-removed`.
- `<daw-track-controls>`'s `trackName`, `trackIndex` and `trackCount` properties: its elements read the name and the position from the editor.
