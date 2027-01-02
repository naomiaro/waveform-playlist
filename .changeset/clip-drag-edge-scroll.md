---
'@waveform-playlist/core': minor
'@dawcore/components': patch
---

In `<daw-editor>` a clip that is moved and held near an edge scrolls what is shown, as in the React editor: the timeline sideways, the editor and then the page up and down. The clip stays at the pointer, also when the timeline is scrolled in another way during the move, and lands where it is drawn. A trim scrolls nothing. In an editor drawn larger or smaller (`zoom`, `transform: scale`) a clip that is moved or trimmed now goes as far as the pointer.

`createEdgeScroll` in `@waveform-playlist/core` scrolls both ways, and in a corner goes on the way it is going. `axis: 'x'` or `axis: 'y'` keeps it to one way; `<daw-editor>` gives `'y'` for a dragged track. New in core: `drawnScaleX(element)`, how many pixels of the viewport a CSS pixel of an element's width is. `@dawcore/components` needs that version of core.
