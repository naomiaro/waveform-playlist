---
'@waveform-playlist/ui-components': major
'@waveform-playlist/browser': major
---

`TimeInput` and `SelectionTimeInputs` keep the focus on Enter, and say when a text is not a time. Enter takes the time and the focus stays in the input; before, it went to the page. Escape puts the old time back. Text that is not a time stays, with `aria-invalid` and a message that is shown and spoken, until it is changed, or the value or the format is; before, the old time came back and nothing said why. As before, Enter does not submit a form around the input. Each input is now in a `<span>` with its label and the space of its message, which is always kept, so that nothing moves when the message appears; `className` stays on the input. `onChange` and `onSelectionChange` are not called for an edit that ends on the text that was shown, or on a time that is the value already; `1.0` over a `1` that stands for 1.4 sets exactly 1, as before. The browser's completion and spelling check are off in the inputs.

New optional prop `notATime`, on both and on browser's own `SelectionTimeInputs`: the message, for a translated app. Default: `Not a time. Write it like 00:01:23.500`, with the example in the format shown.

`TrackMenu` stays open on an Escape that a field in it has used, for example to put a time back.
