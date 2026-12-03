---
'@dawcore/components': patch
---

dawcore: an editor with no tracks in beats mode no longer keeps a vertical scroll after an annotation lane grows past the scroll area and shrinks again within one frame (#1054). The empty beats grid was sized from the scroll area's height as read at render, while the editor decided whether to render again from the height its resize observer last reported; a render that came before the observer's report drew from a height the editor never heard of, and the grid stayed too tall (100 px of scroll for a lane set to 300 and back to 32). The grid is now sized from the reported height.
