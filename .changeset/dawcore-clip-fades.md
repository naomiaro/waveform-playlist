---
'@dawcore/components': patch
---

Clip fades reach the arrangement, each with its own curve type (#489). Rename: `<daw-clip>`'s `fade-type` attribute (`fadeType` property), which set one type for both fades, is replaced by `fade-in-type` and `fade-out-type` (`fadeInType`, `fadeOutType`), one per fade; `fadeType` is removed from `ClipConfig` (`addTrack`, `addClip`, `updateClip`) and from the clip descriptors `editor.tracks` lists, which have `fadeInType` and `fadeOutType` (`null` when that fade has no type, or there is no such fade).

- A `<daw-clip>`'s `fade-in` / `fade-out` (seconds, 0 is no fade) and their types, and the same fields of an `addTrack` / `addClip` clip config, become the clip's `fadeIn` / `fadeOut` in the arrangement, on its loading clip and its loaded clip, so they play and export. Before, they were a declaration only and nothing played them.
- `editor.updateClip(clipId, { fadeIn, fadeOut, fadeInType, fadeOutType })` changes them, one undo step, and a set of a live `<daw-clip>` property or attribute asks for the same change. Only the fades named change: a type keeps its fade's length, a length keeps its fade's type, and an edit of anything else (gain, start, name, a drag, a trim, a split) leaves both fades as they are. `null` (or removing the attribute) takes a fade's type off: it plays linear.
- A type needs its fade: one given where that fade has no length (and none is given in the same call, or declared beside it) is ignored, with a warning in development, and nothing keeps it for a fade added later.
- A type that is not one of core's `FADE_TYPES` (`'bogus'`, `''`, `'Linear'`) is ignored with a warning, and the previous value is kept, as a number the rules refuse is; a method leaves the field out and applies the rest.
- `fadeIn`, `fadeOut`, `fadeInType` and `fadeOutType` of a live `<daw-clip>`, and of `editor.tracks`, read the arrangement: a fade changed through `editor.arrangement`, an Undo or a split shows there.
- A MIDI clip's fades are stored with it and changed the same way; neither playback nor the export applies them to its notes.

The peer range on `@waveform-playlist/core` is now `>=14.1.0-next.5 <15.0.0-0 || >=15.0.0-0 <16.0.0-0`: dawcore imports `isFadeType`, which 14.1.0-next.4 and earlier do not have. See the "Upgrading" section of the README.
