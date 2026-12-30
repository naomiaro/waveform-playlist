---
'@dawcore/components': patch
---

`<daw-editor>`: a clip added with `addClip({ peaksSrc })` asks for its peaks file again after the editor is taken off the page and put back with a new adapter while the file was still loading. Before, it had no preview until its audio was decoded (#1316).
