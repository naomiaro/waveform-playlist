---
'@waveform-playlist/core': patch
'@waveform-playlist/ui-components': patch
'@waveform-playlist/browser': patch
'@dawcore/components': patch
---

**The same message is said again when it comes again.** Chrome does not tell a screen reader about a text that is the last one its live region had. With VoiceOver, a second "Stopped at 0 seconds" or a second failed file was silent, in the React providers and in `<daw-editor>`. Core's announcer now ends such a repeat in a no-break space, which is neither seen nor heard.

**`TimeInput` draws its `role="alert"` only while it has a message.** VoiceOver's cursor stopped at the empty alert under each time field, and the message was silent when a second text in the same field was refused. A test that looks for the alert before a text is refused finds none now.
