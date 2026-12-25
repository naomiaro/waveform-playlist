---
'@waveform-playlist/ui-components': major
'@waveform-playlist/browser': major
---

`TimeInput` and `SelectionTimeInputs` keep the focus on Enter, and say when a text is not a time. Enter takes the time and the focus stays in the input; before, it went to the page. Escape puts the old time back. Text that is not a time stays, with `aria-invalid` and a message that is shown and spoken, until it is changed, or the value or the format is; before, the old time came back and nothing said why. As before, Enter does not submit a form around the input. Each input is now in a `<span>` with its label and its message; `className` stays on the input. `onChange` and `onSelectionChange` are not called for a time that reads the same as the one shown.

New optional prop `notATime`, on both and on browser's own `SelectionTimeInputs`: the message, for a translated app. Default: `Not a time. Write it like 00:01:23.500`, with the example in the format shown.
