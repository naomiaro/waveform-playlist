---
'@dawcore/components': patch
---

In a text field of `<daw-annotation-list>`, Enter and Escape that belong to an input method's composition (Japanese, Chinese, Korean and others) are left to the input method (#1292): Enter confirms the text being composed, Escape cancels it, and the edit goes on. Before, either key also ended the edit.

The peer range on `@waveform-playlist/core` is now `>=15.0.0-next.15 <16.0.0-0`, the first core with `isComposingKey`.
