---
'@waveform-playlist/browser': major
---

A snap value the app chooses decides alone whether a clip move or trim snaps, and to what (#1139).

- `snap` on `ClipInteractionProvider` and `ClipInteractionOptions` is `SnapTo | SnapFunction`: a value of core's `SnapTo`, or your own function. `'off'` (the default at the top, where `false` was) does not snap. `'smart'` snaps to the smallest step the ruler on screen draws at the zoom: the time ruler's, or the beats ruler's under a `BeatsAndBarsProvider` in beats mode. A musical value (`'bar'`, `'beat'`, `'1/2'` to `'1/128'`, the triplets `'1/2T'` to `'1/64T'`) snaps to the beats grid of the `BeatsAndBarsProvider` above, in either of its scale modes; without one it does not snap, with a development warning. A time value (`'second'`, `'decisecond'`, `'centisecond'`, `'millisecond'`, `'sample'`) snaps to that step whatever the ruler shows. `null`, as a left-out `snap`, inherits the value from above (both prop types accept it).
- Before, `snap` was a boolean: `true` snapped to the beats grid in beats mode when `BeatsAndBarsProvider`'s `snapTo` was `'bar'` or `'beat'`, and to the timescale grid otherwise (`'temporal'` mode, `snapTo: 'off'`, or no provider). Write `snap="smart"` for the ruler's step and `snap="beat"` or `snap="bar"` for the beats grid. A value that is not a `SnapTo`, a leftover boolean from JavaScript included, does not snap, with a development warning and silently in production.
- A musical value converts the position to ticks without rounding to a whole tick, so a clip within half a tick of a line's midpoint now lands on the nearer line, where v17 could land on the farther one.
- An unusable tempo (`bpm` 0, `NaN` or `Infinity`, a time signature with a denominator of 0) gives no snap, never a `NaN` position.
- New: `useSnapFunction(snap)` returns the snap function `ClipInteractionProvider` builds for a value (or the function given), for `SnapToGridModifier` and `useClipDragHandlers` in a drag setup of one's own; `undefined` is no snap. It works under either provider and throws outside one.

See the upgrade guide.
