---
'@waveform-playlist/core': minor
---

`parseClockTime(text)` reads a time written as `s`, `m:s` or `h:m:s`, and gives `null` for other text. `parseTime` of `@waveform-playlist/ui-components` uses it, with no change in what it accepts.
