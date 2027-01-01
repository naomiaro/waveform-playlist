---
'@dawcore/components': patch
'@dawcore/spectrogram': patch
---

`<daw-editor>` draws the parts of spectrograms on screen first, those of every track before anything off screen, also after a clip has moved. Before, the tracks were drawn one after the other with their parts off screen, and the order was that of a clip's place when it was first drawn, so a part brought on screen by a move waited until all that was off screen had been drawn. What lies up to one and a half screens beside the view is drawn after it, no longer together with it, as in the React editor.

A scroll keeps what is drawn. Before, each 100 px of a scroll stopped the computation under way and drew everything again, so with a fine hop size most of the screen stayed blank until the scroll ended. Now a computation is stopped only when it holds up the screen, and then at the first pixel of a scroll. A clip that is added on screen stops one too. Neither it nor a new config or colour map waits for an idle page any more.

`daw-spectrogram-ready` comes for a track as soon as its part on screen is drawn and the browser has the pixels. Before, it could come while clips of the track on screen were still blank, after a zoom or when the spectrogram was switched on. With nothing of the track on screen it waits for the part beside the view, as before. A scroll of less than 100 px brings no event.

`SpectrogramOrchestrator` keeps the registration of a canvas and the state given to `setViewport` and reads them again, so `globalPixelOffset` and the visible bounds can be getters; give every canvas a registration object of its own, and call `setViewport` after a move. `setViewport` draws every canvas again only for another zoom or rate. With another range it keeps what is drawn and sends `viewport-ready` again; its `generation` goes up only when a computation is stopped. When one clip fails, the other clips of its track are drawn, and `viewport-error` comes once per track and pass, as before. A subclass no longer finds the protected `clipOrigins`, `renderTier` and `renderRemainingViaIdle`: the order of a pass is in `nextGroup`.

New in `@dawcore/spectrogram`: `drawHoldsUpScreen`, the rule by which both editors stop a computation for the screen.
