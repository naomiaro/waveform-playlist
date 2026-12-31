---
'@dawcore/components': patch
---

The controls in a `<daw-transport>` show their target at once when it comes later than they do, is replaced, or gets its id later, and when `for` changes. Before, the buttons kept what they showed until the pointer or the focus reached them (`<daw-stop-button>` could be unavailable while the new target played), `<daw-time-format>` kept the old target's format until the new one sent `daw-time-format-change`, and `<daw-time-display>` kept the old time until the next `daw-timeupdate`, and showed that one in the old format.

- `<daw-time-format>` shows the format of its target, read from `target.timeFormat` and no longer from the event's `detail.format`, as `<daw-time-display>` does (the README's "Upgrading" has the entry for a target element of your own). A pick the target does not take goes back.
- `<daw-time-display>` shows `--:--:--` once its target has left the page, and no longer says "has no target" about a target that only lacks `currentTime`. It redraws only when its text changes.
- A press on any control with no target warns once per control, also on an unavailable `<daw-stop-button>`, and in one sentence for all of them. `<daw-play-pause-button>` warned at every click.
