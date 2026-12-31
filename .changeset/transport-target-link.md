---
'@dawcore/components': patch
---

The controls in a `<daw-transport>` show their target at once when it comes later than they do, is replaced, or gets its id later, and when `for` changes. They kept what they showed until the pointer or the focus reached them: a `<daw-time-format>` could show another format than its editor's, and `<daw-stop-button>` could be unavailable while the editor played.

- `<daw-time-format>` shows the format of its target, read from `target.timeFormat` and no longer from the event's `detail.format`, as `<daw-time-display>` does (the README's "Upgrading" has the entry for a target element of your own). A pick the target does not take goes back.
- `<daw-time-display>` shows `--:--:--` once its target has left the page, and no longer says "has no target" about a target that only lacks `currentTime`. It redraws only when its text changes.
- A press on `<daw-stop-button>` with no target warns, as on the other controls, and every control warns once.
