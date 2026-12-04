---
'@dawcore/components': patch
---

A MIDI `<daw-clip>` whose start or end is at or past the limit of clip times (2^22 s, about 48 days; #1066), or with no `duration` and an `offset` past its notes, is refused and reported with `daw-clip-error`, as an overlap is; the track enters with its other clips. A change to a `<daw-clip>` the engine refuses for its times (a `start` set to the limit) changes nothing and is reported the same way. A `bpm` at which a clip would start or end at the limit or later is ignored with a warning, and the tempo stays as it was. A MIDI clip without a `duration` plays the rest of its notes after its `offset` (#1065); before, it played the whole span from the offset.
