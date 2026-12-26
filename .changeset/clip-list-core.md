---
'@waveform-playlist/core': minor
---

The rules for editing clips without a drag, shared by both editors (#1113): the keys of a focused clip (`DEFAULT_CLIP_SHORTCUTS`, `ClipShortcutMap`, `ClipShortcutAction`, `clipWidgetAction`), how far a step goes (`clipStepOf`, `nextSnapPosition`), the order and the focus of the list of clips (`clipAfter`, `clipTabStop`, `clipFocusAfterChange`), how far the timeline scrolls with a clip that a held key moves (`holdClipInView`), the spoken names (`clipBoxName`, `DEFAULT_CLIP_LIST_LABEL`), the words of the clip panel (`ClipControlsText`, `DEFAULT_CLIP_CONTROLS_TEXT`, `clipControlsText`) and its time fields (`readTypedTime`).

`AnnouncementText` has a new message, `clipAtLimit`: a clip that could not be moved or trimmed any further ("Kick cannot be moved further"). Its argument is the new type `ClipLimitAnnouncement`.

`annotationWidgetAction` and `clipWidgetAction` prevent the default of a held key that they answer `null` to: a held arrow would go on to scroll. `isElementShown` says whether an element is in the page and drawn; the editors ask it when a held key ends.

`readableText` takes any value (`unknown`; it took `string | undefined`): one that is not a string gives nothing to read.
