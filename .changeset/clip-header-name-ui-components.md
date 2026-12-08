---
'@waveform-playlist/ui-components': major
---

`Clip`, `ClipHeader` and `ClipHeaderPresentational` take the header's text as `name`, not `trackName` (#1168). The browser package passes the clip's name, else its track's name, else the untitled word.
