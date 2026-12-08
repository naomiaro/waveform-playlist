---
'@waveform-playlist/annotations': major
---

`AnnotationText` prints its times with `@waveform-playlist/core`'s `formatAnnotationTime` (#1141), as `<daw-annotation-list>` does, and hands it to a custom row as `formatTime`: `m:ss.mmm` below an hour, as before, and `h:mm:ss.mmm` from an hour, with hours that keep counting (`3725.25` is `1:02:05.250`; it was `62:05.250`). The milliseconds are rounded from the time in seconds, so a time written with exactly half a millisecond in decimal can round the other way (`0.0075` is `0:00.008`; it was `0:00.007`).
