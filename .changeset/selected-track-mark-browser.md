---
'@waveform-playlist/browser': major
---

The selected track can be seen and heard (#1116), and the keyboard selects a track. Major: focus, and a click that a control stops, change the selection where they did not.

- The selected track has a mark beside its tint: a bar 4 px wide at the start of its controls and a 2 px line above and below the whole track, in the theme's `selectedTrackIndicatorColor`; in forced colours `Highlight`, with a 6 px bar. It is drawn over the content and takes no pointer events. The MediaElement view, whose one track is always the selected one, has none.
- The controls of each track are level with its timeline row: with a timescale they were 1 px lower.
- Each track's slot in the controls column is a `role="group"` named with the track's shown name, and the selected one has `aria-current="true"`.
- Focus in a track's controls selects the track, and so does a click on any control in them or a new value of a slider (a finger on one gives no click and no focus), as in `<daw-editor>`. Tabbing from track to track moves the selection, and with it the track that a split cuts and that an app records onto when it follows `useSelectedTrackId()`. A press on the remove, menu, grip and move buttons and on an unavailable Mute selects too, also in a browser that does not focus a pressed button (Safari). `event.stopPropagation()` in a control's click handler no longer keeps the track from being selected. One use of a control selects once.
- The row beside a MIDI clip takes the piano roll's selected background (#1191), and over the grid the clip's box does.
