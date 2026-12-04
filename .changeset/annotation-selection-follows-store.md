---
'@waveform-playlist/browser': patch
---

The annotation selection names an annotation the store holds (#1083). When the selected annotation leaves the annotation store (removed by `set` or `update`, its id changed, or another `annotationStore` given), `useActiveAnnotation().activeAnnotationId` becomes `null`, under both providers; before, it kept the old id, nothing was drawn as selected, the boundary keys and Enter did nothing, and an annotation added later with that id appeared selected. `setActiveAnnotationId(id)` with an id the store does not hold now changes nothing and warns in development, as `<daw-annotation-track>` ignores an unknown id; the store is read at the call, so a call right after the `set` that adds the annotation is taken.
