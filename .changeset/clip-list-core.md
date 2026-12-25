---
'@waveform-playlist/core': minor
---

The rules for editing clips without a drag, shared by both editors (#1113): the keys of a focused clip (`DEFAULT_CLIP_SHORTCUTS`, `ClipShortcutMap`, `ClipShortcutAction`, `clipWidgetAction`), how far a step goes (`clipStepOf`, `nextSnapPosition`), the order and the focus of the list of clips (`clipAfter`, `clipTabStop`, `clipFocusAfterChange`), the spoken names (`clipBoxName`, `DEFAULT_CLIP_LIST_LABEL`), the words of the clip panel (`ClipControlsText`, `DEFAULT_CLIP_CONTROLS_TEXT`, `clipControlsText`) and its time fields (`readTypedTime`).

`parseClockTime(text)` reads a time written as `s`, `m:s` or `h:m:s`.

`AnnouncementText` has a new message, `clipAtLimit`: a clip that could not be moved or trimmed any further ("Kick cannot be moved further").
