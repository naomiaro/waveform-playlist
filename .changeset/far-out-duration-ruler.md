---
'@dawcore/components': patch
'@waveform-playlist/ui-components': patch
---

A temporal ruler (`<daw-ruler>`, `SmartScale`) that would need more than a million tick steps (over 27 hours at the finest, 100 ms step) is now empty, so a duration far out of range, such as 1e300 seconds, no longer hangs it (#1018).
