---
'@dawcore/react': patch
---

The parts of spectrograms on screen are drawn first: those of every track before anything off screen, and in the right order while a clip's left edge is dragged far. Before, the tracks were drawn one after the other with their parts off screen, and a trimmed clip was ordered by its place before the drag, so part of what came into view stayed blank until parts off screen had been drawn. A clip moved or scrolled onto the screen while others are drawn is next, and a computation for a part off screen is stopped for it.

A scroll keeps what is drawn. Before, each part that came near the view or left it stopped the computation under way and drew the others again, so with a fine hop size part of the screen stayed blank during a fast scroll. Now a computation is stopped only when it holds up the screen, as in `<daw-editor>`. A track's new config or colour map no longer restarts the computation of another track.
