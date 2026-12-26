---
'@waveform-playlist/core': patch
'@waveform-playlist/ui-components': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

**An announcement that comes again is said again,** a second "Stopped at 0 seconds" for example. In Chrome, VoiceOver does not say a text that is the last one its live region had, so core's announcer ends such a repeat in a no-break space, which is neither seen nor heard.

**`TimeInput` draws its `role="alert"` only while it has a message,** so VoiceOver's cursor does not stop at an empty one, and the message is said again when a second text in the same field is refused.
