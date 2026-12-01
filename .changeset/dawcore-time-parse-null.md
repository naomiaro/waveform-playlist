---
'@dawcore/components': patch
---

`<daw-annotation-list>` carries milliseconds that round up to 1000 into the seconds (`1:00.000` for 59.9996 s, where it printed `0:59.1000`), and prints a negative or `NaN` time as `0:00.000` (it printed `0:-1.500` for -0.5).
