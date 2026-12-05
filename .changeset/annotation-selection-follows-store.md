---
'@waveform-playlist/browser': patch
'@waveform-playlist/core': patch
'@waveform-playlist/annotations': patch
---

The annotation selection names an annotation the store holds (#1083).

- browser: when the selected annotation leaves the annotation store (removed by `set` or `update`, its id changed that way, or another `annotationStore` given), `useActiveAnnotation().activeAnnotationId` becomes `null`, under both providers. Before, also in the last stable release (with `annotationList.annotations`), it kept the old id, nothing was drawn as selected, the boundary keys and Enter did nothing, and an annotation added later with that id appeared selected. `setActiveAnnotationId(id)` is judged when the provider renders: a call in the same batch as the change that adds the id is taken, and an id the store does not hold then is ignored, as if the call had not been made, with a warning in development, as `<daw-annotation-track>` ignores one. Before, any id was stored and an annotation added later with it became selected.
- core: `AnnotationStore` has a `rename(from, to)` method, which gives one annotation a new id and tells subscribers it was a rename: the listener of `subscribe` gets `{ renamed }`, a map of old id to new id (empty for `set` and `update`). It refuses an unknown `from`, an empty `to`, `to === from` and a `to` another annotation has, and goes through `beforeChange`. `rename` and the listener's argument are optional on the interface, so a store of the app's own still fits; `createAnnotationStore` returns `Required<AnnotationStore>`. The selection follows a rename made with it.
- annotations: the editable list's id edit (`AnnotationText`) renames with `store.rename`, so the selected annotation stays selected under its new id; with a store of the app's own that has no `rename`, it renames with `update` as before.
