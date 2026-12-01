---
'@dawcore/components': patch
---

An invalid number attribute no longer reaches what an element draws or plays (#980). The attribute always keeps the page's text.

- A number that only changes how something is drawn follows the native elements (`<canvas height="abc">` draws its default height): `wave-height`, `bar-width`, `bar-gap`, `clip-header-height`, `samples-per-pixel` and `ticks-per-pixel` on `<daw-editor>`, the first three on `<daw-player>`, and `fade-in` / `fade-out` on `<daw-clip>`. An invalid value draws the default, the property reports it, and a warning is logged. The text is read as `<canvas>` and `<meter>` read it (`"64px"` is 64). Until now these properties reported `NaN`, a negative number, or `0` for `""`, and `null` after the attribute was removed; `samples-per-pixel` and `ticks-per-pixel` kept the previous zoom without a warning, also after removal.
- `<daw-player playback-rate>`: text that is no number plays at 1, with a warning (`""` played at 0.25); a number outside 0.25–4 is still clamped.
- A number that places or mixes something is refused with a warning and keeps its value, so a typo moves nothing: `<daw-annotation>` `start`, `end`, `start-tick`, `end-tick`; `<daw-clip>` `start`, `duration`, `offset`, `gain`, `midi-channel`, `midi-program`; `<daw-track>` `volume` (0 or more) and `pan` (-1 to 1); `<daw-editor>` `bpm` and `ppqn` (a tempo change moves the clips). These take only text that is all a number, as `<input type=range>` does: `"12o"`, `"2,5"`, `" 96"`, `"0x60"` and `""` are refused, and `"480.5"` for a tick or MIDI value. On a track or clip in the arrangement a refused value sends nothing and makes no undo step; until now `volume="abc"` put `NaN` into the mix and `start="abc"` into the clip.
- Removing any of these attributes goes back to its default (`bpm` to 120, which is a tempo change).

The table is in `COMPONENTS.md`, "Number Attributes", and the upgrade entry in the README.
