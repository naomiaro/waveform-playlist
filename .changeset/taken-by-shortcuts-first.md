---
'@waveform-playlist/core': major
'@waveform-playlist/annotations': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

Core's `takenBeforeAnnotationKeys` is renamed to `takenByShortcutsFirst`: the keys of the clip list ask the same question as the annotation keys (#1113). Its answer is the same; its first argument is the editor (#1170).
