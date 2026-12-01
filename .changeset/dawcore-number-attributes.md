---
'@dawcore/components': patch
---

An invalid number attribute no longer reaches what an element draws or plays (#980). The attribute always keeps the page's text.

- A number that only changes how something is drawn follows the native elements (`<canvas height="abc">` draws its default height): `wave-height`, `bar-width`, `bar-gap`, `clip-header-height`, `samples-per-pixel` and `ticks-per-pixel` on `<daw-editor>`, the first three on `<daw-player>`. An invalid value draws the default, the property reports it, and a warning is logged. The text is read as `<canvas>` and `<meter>` read it (`"64px"` is 64); a height of 0 is invalid. Until now these properties reported `NaN`, a negative number, or `0` for `""`, and `null` after the attribute was removed; `samples-per-pixel` and `ticks-per-pixel` kept the previous zoom without a warning, also after removal.
- `<daw-player playback-rate>`: text that is no number plays at 1, with a warning (`""` played at 0.25); a number outside 0.25–4 is still clamped.
- A number that places, mixes or shapes something is refused with a warning and keeps its value, so a typo moves nothing: `<daw-annotation>` `start`, `end`, `start-tick`, `end-tick`; `<daw-clip>` `start`, `duration`, `offset`, `gain`, `fade-in`, `fade-out`, `midi-channel`, `midi-program`; `<daw-track>` `volume` (0 or more) and `pan` (-1 to 1); `<daw-editor>` `bpm` and `ppqn` (a whole number; a tempo change moves the clips). These take only text that is all a number, as `<input type=range>` does: `"12o"`, `"2,5"`, `" 96"`, `"0x60"` and `""` are refused, and `"480.5"` or `"1e2"` for a tick, a MIDI value or `ppqn`. `undefined` set from code is refused too (`clipEl.start = undefined` moved a clip to 0); `null` is the same as removing the attribute. On a track or clip in the arrangement a refused value sends nothing and makes no undo step; until now `volume="abc"` put `NaN` into the mix and `start="abc"` into the clip.
- `editor.addTrack`, `updateTrack`, `addClip` and `updateClip` check the same numbers: a field that is invalid is left out with a warning, and the other fields apply. Until now `updateTrack(id, { volume: 'abc' })` wrote `'abc'` into the mix.
- Removing any of these attributes goes back to its default (`bpm` to 120, which is a tempo change). Removing `duration` asks for the source's length, which a clip takes when it enters; a clip already in the arrangement keeps its length.
- `<daw-annotation>` `start` and `end` write every set from code, also one that leaves the value as it was (after a refused `start="abc"`, `start = 5` writes `"5"`). The adapter's `ppqn` replaces the editor's only when it is a whole number of 1 or more.

The table is in `COMPONENTS.md`, "Number Attributes", and the upgrade entry in the README.
