---
'@waveform-playlist/core': patch
---

A focused `<button aria-disabled="true">` no longer keeps Space and Enter from the keyboard shortcuts (#726): it uses no keys, so after clicking a Stop button that is then unavailable, Space plays. Both editors' shortcuts read this through `activates()`.
