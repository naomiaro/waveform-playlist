---
'@waveform-playlist/core': major
'@waveform-playlist/ui-components': major
'@waveform-playlist/browser': major
'@waveform-playlist/annotations': patch
'@dawcore/components': patch
---

The React editor draws and snaps on the real tempos of the song (#1234): the beats ruler, the grid and the musical `snap` values follow every tempo and time signature, ramps included, as in `<daw-editor>`. They went by one `bpm` of the `BeatsAndBarsProvider`.

The ruler chooses its subdivisions once for each time signature, from the middle one of the song's tempos. Where two neighbouring lines would be closer than 12 pixels only the bar lines are drawn, and fewer of those where they are too close as well. `'smart'` snaps to the lines that are drawn.

A musical `snap` value goes to the line that is nearest on the timeline drawn, in both editors. `<daw-editor>` went to the nearest in beats, also on its time scale: with a tempo change between two bar lines a clip could jump to the farther one.

**Breaking (`@waveform-playlist/ui-components`):** `BeatsAndBarsProvider` has no `bpm` and no `timeSignature`, only `scaleMode`. `useBeatsAndBars()` returns `{ scaleMode, musicalTime }`, also without the provider, where it was `null`; `bpm`, `timeSignature`, `ticksPerBeat`, `ticksPerBar` and `hasTempo` are gone from it. New: `MusicalTimeContext`, the tempos and time signatures of the song for a view built from ui-components alone.

**`@waveform-playlist/browser`:** `WebAudioProvider` gives the view the tempos of its arrangement. `MediaElementProvider` has the new prop `musicalTime`. With it, beat-based annotations can be edited there and their seconds follow their beats; without it such an edit is still refused, and the warning names the prop. A musical `snap` value works without a `BeatsAndBarsProvider`; it did nothing, with a warning.

**Breaking (`@waveform-playlist/core`):** `isGridDrawn` is removed. New: `songGrid` (type `SongGrid`), which gives `computeMusicalTicks`, `beatStripeRanges` and `snapSample` what they take for a song, `meterUnits`, and the type `TickAxis` with the optional `axis` of those three functions and of `snapTick` and `snapTickLine`. `snapTickToGrid` returns the tick unchanged for a time signature that gives no grid (a denominator of 0), where it gave `NaN`.

`@dawcore/components` needs core 15.0.0-next.55.
