---
'@waveform-playlist/browser': minor
---

New `<WaveformViewOptions timelineLabel>` (#1122): the spoken name of each view's scroll area, which is now a `role="region"` and a Tab stop while it has something to scroll (`tabindex="0"`; `-1` while everything fits), under both providers and in `<Waveform />`, `<WaveformEditor />` and `<MediaElementWaveform />`. Default `Timeline`; an empty or blank text keeps it, one that is not a string keeps it with a development warning; inherited from the `<WaveformViewOptions>` above, like the other options. A keyboard user can now Tab to the timeline and scroll it with the arrow keys in every browser (WebKit never stopped on it). On a view whose timeline holds focusable content (clip headers, annotation boxes) the area is one more Tab stop, before that content. A page with several views gives each its own name with a `<WaveformViewOptions timelineLabel>` around its root, so a screen reader's list of landmarks can tell them apart.
