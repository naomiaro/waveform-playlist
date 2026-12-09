---
'@dawcore/transport': patch
---

An `accentFrequency` or `normalFrequency` option that is not a finite number above 0 (`0`, a negative number, `NaN`, an infinity, a string such as `'1000'`) makes the default click, 1000 Hz or 800 Hz, with a warning that names the option and the value: `[waveform-playlist] Transport: options.accentFrequency must be a finite number above 0 (Hz), got 0 — 1000 Hz is used` (#1184). Before, a value of 0 or less warned and was used (0 made a silent click), `NaN`, `Infinity` or text that is not a number filled the click with `NaN` samples, with no warning (`-Infinity` warned, and filled it with `NaN` samples too), and a numeric string was used as its number. `null` and leaving it out give the default without a warning, as before. The check is `@waveform-playlist/core`'s `isPositiveFinite`, which also checks the options' and the context's `sampleRate`, in the Transport and its clock (the same values are refused as before).
