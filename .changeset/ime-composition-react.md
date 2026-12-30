---
'@waveform-playlist/annotations': patch
'@waveform-playlist/ui-components': patch
---

Enter and Escape that belong to an input method's composition (Japanese, Chinese, Korean and others) are left to the input method (#1292). In a text or id field of the annotation list, Enter confirms the text being composed and Escape cancels it, and the edit goes on; before, either key also ended the edit. The same for Enter in `TimeInput` (the selection's time fields), and for Escape in a text field an app puts in a `TrackMenu`, which closed the menu.
