---
'@dawcore/components': patch
---

dawcore: track control elements usable anywhere on the page, every word of the track controls from the app, and a writable `selectedTrackId` (#485, #910, #808).

**New**

- `<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>` (`DawMuteButtonElement`, `DawSoloButtonElement`, `DawVolumeSliderElement`, `DawPanSliderElement`): one track's control anywhere on the page, also before the editor in the HTML. `for="<daw-track id>"` links one to a `<daw-track>`; `trackId` + `editor` (JS properties) to a track with no element. The link is looked up again whenever it can change (a `<daw-track>` replaced by one with the same id, or moved to another editor, is followed). A change is a call of `editor.updateTrack`; the element draws the arrangement's mix, so it follows Undo and Redo. One slider drag or key press is one undo step, each click one. Unavailable while it has no track (`aria-disabled="true"` on its inner control, `:state(unavailable)` and `:state(unlinked)` on the host); `:state(pressed)` on a pressed button; parts `control`, and `label` and `value` on the sliders. `element.focus()` and a click on a slider's word focus its inner control.
- Their words, in order: the element's own (text content for the visible word, `label` for the spoken name, `formatValue` / `formatValueText` for a slider's readout and spoken value), then `editor.trackControlStrings`, then English. The spoken name contains the track's name: `Mute, Vocals`, `Volume, Vocals`. Sliders speak their value in words (`aria-valuetext`: `Left 30`, shown `L30`).
- `editor.trackControlStrings` (`DawTrackControlStrings`, exported type): every word the strip and the linked elements draw or speak (`volume`, `pan`, `mute`, `solo`; `muteLabel`, `soloLabel`, `volumeLabel`, `panLabel`; `formatVolume`, `formatPan`, `formatVolumeText`, `formatPanText`; `removeTrack`, `moveTrackUp`, `moveTrackDown`, `dragToReorder`; `untitledTrack`, #484), English for each key left out. A function that throws falls back to English with a warning.
- `editor.selectedTrackId` is writable: an id `editor.tracks` lists selects it and fires one `daw-track-select`; `null` clears it (no event); another id is refused with a warning. The editor owns it: a selection made before the adapter is set, or before a reparent, is kept (it was lost). It no longer follows a call of `editor.engine.selectTrack()`, and neither does `splitAtPlayhead()`, which splits on the track `editor.selectedTrackId` names (#971): set `editor.selectedTrackId`.
- `editor.updateTrack(trackId, partial, options?)`: `options.gesture` (`UpdateTrackOptions`, exported type) makes the mix changes of every call that shares it one undo step.
- A control linked by `for` remembers the track it last found: after an Undo of `removeTrack()` (the track comes back with no element) or while the editor is out of the page, it follows that track through its editor.
- The strip's parts are forwarded by the editor: `daw-editor::part(track-controls-volume-label)`, and `-volume-value`, `-volume-control`, `-pan-label`, `-pan-value`, `-pan-control`, `-mute-control`, `-solo-control`.

**Changed** (`<daw-track-controls>`, the strip in the editor)

- It is made of eight elements: the four above, and `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-move-track-button>` and `<daw-track-grip>` (#484). Words: `Vol` is now `Volume`, and no word is in capitals (add them with `::part` and `text-transform`). The label column is wider (about 63px with the English words and macOS's system font, up to 96px with an ellipsis) and the sliders narrower.
- Spoken names: `M` is now `Mute, <name>`, `S` is `Solo, <name>`, the sliders (unnamed before) are `Volume, <name>` and `Pan, <name>`, the remove button (named by its `×` before, with the tooltip `Remove track`) is `Remove track <name>`, and the grip and move buttons (`Drag to reorder track`, `Move track up`, `Move track down`) get the track's name too. The `title` of Mute and Solo is the spoken name (was `Mute` / `Solo`), and they now expose their state with `aria-pressed` (a class only before).
- A pointerdown or a focus anywhere in a strip selects its track (`daw-track-select`), also on its remove, grip and move buttons and with `Tab`; before, only a change of the mix selected.
- A click on a slider's word or readout focuses the slider, so `Space` and Undo then go to it until focus moves (before, it focused nothing).
- A change made in the strip while the track waits for the adapter reaches the track's declaration (it was dropped).

**Changed** (`<daw-editor>`)

- With a handed-in arrangement that holds the ids of page tracks (one built from `editor.arrangement.getTracks()`), a page `<daw-track>` or `<daw-clip>` removal acts on the editor's own arrangement, which the page declares, and the handed-in one keeps its track; `removeTrack()`, `removeClip()` and the strip's remove button act on the handed-in arrangement alone: they remove its track or clip and leave a page element of that id, and an id `editor.tracks` does not list (a page track, or a track of the editor's own arrangement) is refused with a warning (before, the page element was removed); a track added through the editor as an undo step (a drop, `loadFiles()`, `loadMidi()`, `addTrack(…, { undoable: true })`) that the handed-in arrangement's Undo took out is still removed for good by `removeTrack()`, as on the own arrangement, and such a track is refused while another arrangement is played. Before, a page removal took the track out of the arrangement the editor had been handed. Such a copy is best avoided: COMPONENTS.md ("The Arrangement") shows how to copy with new ids.

**Removed**

- The `daw-track-control` event and its `DawTrackControlDetail` type: change the mix with `editor.updateTrack(trackId, { volume })` (with `{ gesture }` for a drag), follow it with `editor.arrangement.subscribe`.
- `<daw-track-controls>`'s `volume`, `pan`, `muted` and `soloed` properties (and `recording`, added in 0.0.39-next.4 and never in a stable release): the strip reads the mix from its editor (a strip with no `trackId` + `editor` and no `<daw-track>` around it draws no name and its controls unavailable).
