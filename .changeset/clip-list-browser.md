---
'@waveform-playlist/browser': major
---

Clips can be moved, trimmed and removed without a drag (#1113). While clips can be dragged they are one list for the keyboard and for a screen reader, with one Tab stop: the arrow keys select a clip, `Shift` with an arrow moves it, `[` `]` `{` `}` trim it, Delete removes it. New: `<ClipControls>`, the panel of the selected clip, which `<WaveformEditor>` draws below the tracks; `useSelectedClipId()` and `useEditorControls().setSelectedClipId`; `shortcuts` on `ClipInteractionProvider` and `ClipInteractionOptions`; `<WaveformTracks clipLabel>`. The view scrolls with a clip that a held key moves or trims, and automatic scroll waits meanwhile; a zoom, or a tempo change that moves the clip, puts it back. A click on a clip selects it.
