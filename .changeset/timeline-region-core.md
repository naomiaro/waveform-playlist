---
'@waveform-playlist/core': minor
---

New: `DEFAULT_TIMELINE_LABEL` (`'Timeline'`), `timelineLabel(given)` and `timelineTabIndex(area)` (#1122), the rule of both editors' timeline scroll area. `timelineLabel` gives the page's text, trimmed, else `Timeline` (empty, blank or not a string is no text). `timelineTabIndex` gives `0` while the area's content is wider or taller than the area (`scrollWidth > clientWidth` or `scrollHeight > clientHeight`), else `-1`, and takes any object with those four numbers (`ScrollAreaBox`).
