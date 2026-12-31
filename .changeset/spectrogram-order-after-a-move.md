---
'@dawcore/components': patch
'@dawcore/spectrogram': patch
---

`<daw-editor>` draws the part of a spectrogram on screen first, also after its clip has moved. Before, the order was that of the clip's place when it was first drawn, and a part brought on screen by a move waited until all that was off screen had been drawn. What lies up to one and a half screens beside the view is drawn after it, no longer together with it, as in the React editor: `daw-spectrogram-ready` comes as soon as the part on screen is there.

`SpectrogramOrchestrator` reads `globalPixelOffset` of a registered canvas each time it puts the canvases in order, so it can be a getter for a clip that moves. `setViewport` with an unchanged range begins again when a move has brought a canvas on screen that was still waiting.
