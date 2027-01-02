---
'@dawcore/components': patch
---

`<daw-editor eager-resume>` and `AudioResumeController` resume the audio at a tap too. They listened once to `pointerdown`, and for a finger Chromium and Firefox let no audio start by that event: the first tap did nothing and the audio stayed off. They now take the events that count as a user's gesture: a mouse button or a key that goes down, and a finger or a pen that is lifted. Escape does not count; it used to end the listening. They listen until the audio runs or the element leaves the page, so a press before the editor has its adapter is no longer the last one.
