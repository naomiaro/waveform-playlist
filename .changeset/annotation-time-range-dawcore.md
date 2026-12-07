---
'@dawcore/components': patch
---

Annotation times follow `@waveform-playlist/core`'s range rule (#1141). A `<daw-annotation>` with a `start` or `end` at 2^22 seconds or past it does not enter, and a page set of one is refused at the end of the task, with a warning, as an overlap is; before, the track took it. In an editor, a tick-based annotation whose ticks give such a time at the editor's tempo keeps the seconds it had, with the warning `tick-to-seconds gave <value> — seconds left as they are`, and the other annotations of the track still get theirs (the sweep now asks core's `isAnnotationTime`). `<daw-annotation-list>` prints its times with core's `formatAnnotationTime`, as the React list does: `h:mm:ss.mmm` from an hour (`3725.25` is `1:02:05.250`; it was `62:05.250`), and a time written with exactly half a millisecond in decimal can round the other way (`1.0085` is `0:01.009`; it was `0:01.008`). The peer range on `@waveform-playlist/core` is now `>=14.0.0-next.6 <15.0.0-0`.
