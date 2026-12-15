---
'@dawcore/components': patch
---

`editor.splitAtPlayhead()` (and the S shortcut of `<daw-keyboard-shortcuts splitting>`) no longer reports a split it made as failed when the playout adapter throws (#1227). The arrangement has split the clip by then: the editor sends `daw-error` with `operation: 'adapter'` (and logs the error), then `daw-clip-split`, resumes playback if it was playing, and `splitAtPlayhead()` returns `true`. It used to warn `splitAtPlayhead failed`, send nothing and return `false`. A split the arrangement refuses still warns and returns `false` with no event.
