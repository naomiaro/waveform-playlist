---
'@dawcore/components': patch
---

A `peaks-src` file no longer limits the zoom of `<daw-editor>`, while its clip loads or after (#1280). A file at 512 samples per pixel kept 256 out of reach, also after the audio had loaded. What is drawn at a zoom finer than the file reaches is the page's choice, `regenerate-peaks` (#1262).
