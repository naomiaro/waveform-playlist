---
'@waveform-playlist/engine': major
---

`engine.setTempo(bpm, atTick?)` throws for a `bpm` that cannot be played, before anything changes (#1027): a `TypeError` for a value that is not a finite number (`NaN`, an infinity, a numeric string, `undefined`, `null`), a `RangeError` for 0 or less, with the message `[waveform-playlist] setTempo: bpm must be …`. Before, it warned in the console and changed nothing. The `bpm` is checked first, before `atTick`, also on a disposed engine, as the `atTick` check already was. The rule is `@waveform-playlist/core`'s `isValidTempo`, which the engine's constructor now uses for its `bpm` option too (the same values are refused as before, with the same error classes; the message reads `must be a finite number above 0` or `must be above 0`). `WebAudioProvider` does not call `setTempo`, and `<daw-editor>` refuses an invalid `bpm` before the engine sees it.
