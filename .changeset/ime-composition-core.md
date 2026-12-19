---
'@waveform-playlist/core': minor
---

`isComposingKey(event)` tells whether a key press belongs to an input method's composition (Japanese, Chinese, Korean and others): `isComposing` is set, the key is `'Process'` or the `keyCode` is 229 (#1292). `handleKeyboardEvent`, `annotationWidgetAction` and `annotationRowKey` ignore such a key. Ask it in your own handler of Enter or Escape in a text field; in React pass `event.nativeEvent`.
