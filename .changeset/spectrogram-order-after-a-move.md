---
'@dawcore/components': patch
'@dawcore/spectrogram': patch
---

`<daw-editor>` draws the parts of spectrograms on screen first, those of every track before anything off screen, also after a clip has moved. Before, the tracks were drawn one after the other with their parts off screen, and the order was that of a clip's place when it was first drawn, so a part brought on screen by a move waited until all that was off screen had been drawn. What lies up to one and a half screens beside the view is drawn after it, no longer together with it, as in the React editor.

`daw-spectrogram-ready` comes for a track as soon as its part on screen is drawn. With nothing of the track on screen it waits for the part beside the view, as before.

`SpectrogramOrchestrator` looks up what to draw next before each draw. It keeps the registration of a canvas and the state given to `setViewport` and reads them again, so `globalPixelOffset` and the bounds of the view can be getters; give every canvas a registration object of its own. `setViewport` with an unchanged range begins again only when a move has brought a waiting canvas on screen while one off screen is computed, and draws nothing twice. When one clip fails, the other clips of its track are drawn.
