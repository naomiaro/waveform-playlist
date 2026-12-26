---
'@dawcore/spectrogram': patch
---

A spectrogram drawn a second time no longer goes blank in Firefox 159. The worker asked each canvas for its drawing context at every draw, and that Firefox throws when a canvas that was handed to a worker is asked a second time: the first canvas of the redraw stayed empty and the ones after it kept their old picture, for example after changing the colour map or splitting a clip. In `<daw-editor>` a stereo clip could be blank from the start. The worker now asks once and keeps the context until the canvas is released. This holds for `<daw-editor>` and for the React editor, which draw with the same worker. Seen in the Firefox 159.0 that Playwright ships; Firefox 160.0.1 did not have the problem.
