---
'@dawcore/components': patch
---

The selected track has a mark beside its faint tint (#1116), the same as the React editor's: a bar 4 px wide at the start of its row in the controls column and a 2 px line above and below the whole track, in the new `--daw-selected-track-indicator-color` (default `--daw-clip-boundary-color`); in forced colours `Highlight`, with a 6 px bar. It is drawn over the content and takes no pointer events. The tint of its row is the new `--daw-selected-track-background` (default `rgba(99, 199, 95, 0.08)`, as before).

Each track's row in the controls column, a custom `slot="controls"` row included, is a `role="group"` named with the track's shown name, and the selected track's has `aria-current="true"`. In forced colours the strip has 12 px of padding at its start, so a focus ring does not run into the bar; leave as much in a custom row.

A press in a track's controls selects the track on a click or on focus, as in the React editor, and no longer on `pointerdown`: `daw-track-select` comes later, and a press released elsewhere selects nothing unless it gave the control focus. A reorder drag by the grip selects its track when it starts to move. There is one event per press, as before.

A MIDI clip on the selected track changes its background, to the new `--daw-piano-roll-selected-background` (default `#202832`), and its notes keep their colour (#1191): 9.52:1 against it. `--daw-piano-roll-selected-note-color` is removed.

`--daw-clip-boundary-color` is `#ad6020` by default (the previous `next` builds: `#aa611e`), so that the mark, which takes it, is 3:1 against a selected row over a grid stripe as well as against the waveform bars; a trim handle's line and a fade's curve line are that colour too.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.11 <16.0.0-0`: the mark reads `SELECTED_TRACK_BAR_WIDTH`, `FORCED_SELECTED_TRACK_BAR_WIDTH`, `SELECTED_TRACK_LINE_WIDTH` and `FORCED_SYSTEM_COLORS.selectedTrack`, which 15.0.0-next.10 and earlier do not have.
