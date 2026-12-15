# Lit mechanics

Lit behaviour that the element design in `SKILL.md` does not cover. Read it before writing an `updated()` or `willUpdate()`, a reactive controller, a frame loop, a link to another element by id, a readiness event, or a test that drives frames.

Already written elsewhere, not repeated here:

- `SKILL.md`, "Lit mechanics for such an attribute": getter-backed reflected properties, `useDefault`, `hasChanged` and property replay before the upgrade; "Redraws and layout": finding an editor that is not defined yet.
- `packages/dawcore/CLAUDE.md`: the tsconfig decorator settings, light-DOM elements (`createRenderRoot`), `sideEffects: true`, connected events deferred with `setTimeout(0)`, and why `--daw-*` overrides go on the host.
- `packages/dawcore/notes/interactions.md`: every pointer drag needs a `pointercancel` terminal.
- `packages/dawcore/notes/testing.md`: happy-dom stubs (layout, canvas, `isConnected`, registration), and synthetic pointer events.

## Declaring an element

- **Module-level helpers go above the `@customElement` decorator.** Nothing may stand between the decorator and the element class: a class there takes the decorator and gives a confusing `TS1238` ("Unable to resolve signature of class decorator"), a `const` gives `TS1206` ("Decorators are not valid here"); both at compile time, neither at runtime.
- **`closest()` does not cross a shadow boundary.** An element rendered inside `<daw-editor>`'s shadow root (`<daw-spectrogram>`, `<daw-waveform>`, `<daw-piano-roll>`) gets `null` from `this.closest('daw-editor')`; it finds the editor with `(this.getRootNode() as ShadowRoot).host`, falling back to `host.closest('daw-editor')` for deeper nesting (`<daw-spectrogram>`'s `_findHostEditor()`). A light-DOM child of the editor (`<daw-keyboard-shortcuts>`) can use `closest()`.

## Updates

- **Never set reactive state synchronously in `updated()`.** Lit warns in development ("scheduled an update … after an update completed") and it can loop. Defer the write with `queueMicrotask(() => …)`, but set any dedupe guard synchronously first: a guard set inside the microtask lets a second update queue a second write. `willUpdate()` is the sanctioned place for derived state: its writes join the same update, with no warning.
- **A plain reflected field writes its initial value onto every element.** With `useDefineForClassFields: false` an initializer is a constructor assignment through Lit's accessor, so `@property({ reflect: true }) poll = 20` writes `poll="20"` (and `src = ''` writes `src=""`) at the first update; a `false` boolean writes nothing. Add `useDefault: true` (`SKILL.md` says what it changes).
- **The stock `type: Number` converter is `Number(text)`**, not HTML's number parsing: `""` is 0, `"abc"` and `"40px"` are `NaN`, `"1e2"` is 100, `"0x20"` is 32 (a native `canvas.height` reads `"40px"` as 40 and `"1e2"` as 1). Do not cite a native element's parsing for a stock converter; use the attribute rules in `SKILL.md`.
- **A rejected change to a native input needs a manual revert.** When a `@change` handler refuses a user's toggle and leaves the state as it was, the next render does not reset the control: the `.checked` / `.value` binding did not change, so Lit's dirty check writes nothing and the input keeps the refused value. Set it back in the handler (`input.checked = false`) before showing why.

## Connection, moves and readiness

- **An event dispatched in `disconnectedCallback()` reaches no ancestor:** the element has already left the tree. A container learns of removals with a `MutationObserver` on itself; gate any late dispatch on `this.isConnected`.
- **A resource stopped on disconnect stays stopped after a move.** A reparent (`appendChild` into another parent) disconnects and reconnects with no property change, so nothing rebuilds it. Rebuild in `connectedCallback`, guarded by `this.hasUpdated` (the first connect comes before the first update), and request an update. A resource the element owns is rebuilt; one the page handed in (an adapter, a context) cannot be: mark it disposed and fail loudly on its next use until the page hands in a new one, because silent reuse half works (a decode can succeed into a closed audio graph).
- **A link to another element by id (`for`) is resolved again, never once.** A target that is defined or added later, or a changed `for` attribute, otherwise never gets its listeners. Write one idempotent `_ensureTarget()` (compare with the stored target, detach from the old, attach to the new) and call it on connect and in `updated()`. When the target changes from one live element to another, reset the state observed from the old one (the new one never sends the event that would clear it); when the stored target is null (this element reconnecting to the same target), keep it.
- **A readiness event gated on several async inputs re-arms on every input that starts a new load**, not only on the first. Its stale-request guard (`if (this.src !== requested) return;`) also covers the `catch` path, or the late rejection of a superseded load settles readiness for the load in flight.

## Controllers

- **`hostConnected()` runs inside `connectedCallback()`, before the first `willUpdate()` and the first render.** A `@property` from markup is already set there in a browser (`attributeChangedCallback` runs before `connectedCallback`), but what the host derives in `willUpdate()` is not, nor is its shadow DOM, and happy-dom runs no `attributeChangedCallback` at an upgrade. A controller that reads either defers the work with `requestAnimationFrame`: `AudioResumeController` reads the `target` the editor sets from `eagerResume` in `willUpdate()`, `ViewportController` queries the shadow DOM.
- **A frame loop checks that it is still running before it schedules the next frame.** In `const loop = () => { this._cb?.(); this._id = requestAnimationFrame(loop); }`, a callback that calls `stop()` cancels the id of the frame already running (nothing) and clears the callback, and the loop schedules again anyway: a loop that never ends. Test `if (this._cb !== null)` before `requestAnimationFrame`. Stops from inside a frame are the common case (an auto-stop, the end of the media).
- **A controller that changes outside state for a while (a mute, a lock, a subscription) restores it through one idempotent helper,** which clears the saved value after restoring, called from every way out: normal completion, the error path and `hostDisconnected()`. Type its host as a small structural interface of only the members it uses, and check those names against the real class.
- **An attribute a controller writes is static in the template, never bound.** Write the starting value once (`tabindex="-1"`) and let the controller set the attribute after it measures (`TimelineFocusController`): a binding writes the template's value again whenever that value changes (Lit compares with the value it last committed, not with the DOM), over the controller's. A controller that needs no handle from the host is created in the constructor with `new X(this)` (it registers itself with `addController`); a private field that holds it and is never read fails `noUnusedLocals` (`TS6133`).
- **An element that wraps stateful I/O (media, a socket) keeps its decisions in a pure reducer** `(snapshot, event, config) => { state, actions }`: the element feeds observations in and runs the actions. The table is unit-tested without a DOM, and races are rows of it (an event that arrives in a state that ignores it), so no sequence tokens are needed.

## Customization by callback

- **A repeated region a page can replace takes a callback, not a named slot:** a named slot projects into one place, so it cannot repeat per row. The callback returns `TemplateResult | Node`, which Lit renders as a child value as it is. Never accept an HTML string: rendering one needs `unsafeHTML`, an XSS path. Keep `::part()` styling as the default without script.
- **A reactive `@property` and a method cannot share a name.** Name the public callback (`renderItem`) and the internal renderer (`renderRow`) apart.

## Testing

- **Drive frames by hand for deterministic tests.** Replace `requestAnimationFrame` only after the element is set up (`connectedCallback` and controllers schedule real frames; replacing it earlier stalls the setup). Keep an id-to-callback map so `cancelAnimationFrame` works, and step one frame at a time: `const stepFrame = () => { const cbs = [...pending.values()]; pending.clear(); cbs.forEach((cb) => cb(performance.now())); }`.
- **Playwright's CSS and role locators reach into open shadow roots** (`getByRole`, `getByLabel`, label-wrapped inputs included); XPath does not. Prefer role and label locators to structural CSS.
- **Lit's development warnings rarely fail anything.** The change-in-update warning ("scheduled an update … after an update completed") goes to `console.warn` in vitest (Lit's development build loads there) and in a page's console. No typecheck or lint sees it, and a test fails on it only when it asserts on `console.warn`. Lit prints each warning text once per page or test file, and the text names the element, so the same element name does not warn a second time. Read the output after changing an `updated()`.
