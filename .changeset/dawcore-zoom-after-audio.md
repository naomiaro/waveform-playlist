---
'@dawcore/components': patch
---

In `<daw-editor>` a coarse `peaks-src` file limits zoom while the clip loads. Once the worker makes finer peaks from the decoded audio, the editor uses them at zooms the file cannot reach (#1280). For example, a file at 512 samples per pixel used to keep 256 out of reach even after the audio loaded. Now 256 draws from the audio and 512 still draws from the file.
