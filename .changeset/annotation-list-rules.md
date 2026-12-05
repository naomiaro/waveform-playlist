---
'@waveform-playlist/core': minor
'@waveform-playlist/browser': patch
'@waveform-playlist/annotations': patch
---

A list of annotations follows three rules, and the annotation store keeps it in time order (#960).

core: the store refuses (a `TypeError`, every build, on the initial list, `set`, `update`'s result and `beforeChange`'s result) a list that mixes tick-based annotations (both `startTick` and `endTick`) with seconds-based ones, an annotation that ends before it starts (equal is allowed), two annotations that overlap (touching is fine), and a `startTick` or `endTick` that is given and not a finite number. A tick-based list is judged on its ticks, a seconds-based one on the clip-time grid, so annotations laid end to end in decimal seconds touch. Every list is stored in time order (by `startTick` in a tick-based list, else by `start`; annotations that start together keep the given order), so `getAnnotations()` no longer returns the app's own order; `beforeChange` gets the proposed list in time order. New: `updateAnnotationsIfValid(store, fn)`, one `update` unless the list `fn` returns breaks a rule, which it then returns (nothing changes, nothing throws); `isTickBasedAnnotation`, `annotationOrderKey`, `annotationEntryProblem`, `annotationProblemMessage` and the type `AnnotationProblem`.

browser: an edge drag's Escape (without the preview) and its release (with it) whose list would break a rule, because the app added an annotation where the drag's bounds go, change nothing and warn (`[waveform-playlist] … The change is refused.`), instead of throwing the store's `TypeError`.

annotations: an `AnnotationText` action button whose result breaks a rule changes nothing and warns, instead of throwing out of the click.

See the upgrade guide.
