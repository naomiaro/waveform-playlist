---
name: web-component-design
description: Use when designing or changing a custom element in packages/ (dawcore's <daw-editor>, <daw-track>, <daw-clip> and the others) - an attribute, a property, what its children mean, connect/disconnect/move behaviour, what an undo or a swap does to the page, cancellation with AbortSignal, or a test of any of these.
---

# Web component design

The rule for this codebase's data elements is in `packages/dawcore/CLAUDE.md` ("As close to the native DOM as possible"); the full lifecycle table is `docs/specs/web-components-migration.md`, "Element Lifecycle: Declaration and Live State". This skill is how to design the next one. Read the modern-web-guidance `custom-elements` guide too.

## Declaration and live state

- **The markup is the page's declaration; live state is read through properties.** The library writes no attribute and moves no element; an element's position is declaration like its attributes. A page action (a property set, an attribute change, a DOM move) is a request; what happens after it (an Undo, a Redo, a refusal, a swap) shows in the live state, never in the DOM. On #919 an element put-back and an element that followed Undo were built and withdrawn for breaking this; a framework that renders the children would fight either.
- **Pick the native precedent before the behaviour, and check where precedents disagree.** `<input value>` / `input.value` (attribute is the default, property is live), `<option>.index` (position as a property), `<video>` + `<source>` + `srcObject` (children declare, a handed-in object replaces them while set), `<track>` (removing or moving the element removes or moves what it declared). `<source>` and `<track>` disagree on removal (a removed `<source>` keeps playing): say which one you follow and why (#919 followed `<track>`: a clip element lasts as long as its clip).
- **Link a child to its data by id, not by parent.** After an Undo of a move the element sits in another parent; linked by parent it reads "detached" while its data plays.
- **A warning about a half-given pair of properties is given after the property batch.** `trackId` without `editor`: a page sets one, connects the element and sets the other in one task, so a warning given where the link is resolved (on connect) is false. Record it where the link is resolved and give it in `updated()`; request an update when recording one, since a link that stays null asks for no render (#972: a control moved into a track after its first render never warned).

## Attributes the editor draws

- **The editor does not observe a data element's attributes: the element asks for the redraw.** `<daw-annotation-track>`'s `updated()` calls `closest('daw-editor')?.requestUpdate()` when `height`, `name`, `box-label` or `editable` changes (#975; until then a change after connecting showed only at the editor's next render for another reason, never on an idle page). Test it on an editor that is rendering for nothing else: on #975 the first e2e version passed against `dev`, because a render left from loading drew the change (`waitForQuietEditor` in `e2e/dawcore-annotation-lane-height.spec.ts`).
- **A reflected attribute with a default gets `useDefault: true`** (Lit 3.3), or Lit writes the default onto the page's markup at the first update (five elements already do: #976). With it the INITIAL default is not written and removing the attribute goes back to it; an explicit set to the default does write it (Lit's `requestUpdate`), as `canvas.height = 150` does. Say "the initial default is not written", not "never".
- **A native precedent has a setter, a getter and a parser: say which parts you follow.** #975 cited `canvas.height` for "setting the property writes the attribute". `canvas.height` also returns the value it uses (150 for an invalid attribute) and parses as a non-negative integer (`"40px"` → 40); Lit's `type: Number` gives `track.height` = `NaN` for `"abc"` and `"40px"`, `100` for `"1e2"`, `32` for `"0x20"` (a reviewer's run). Write the parts that differ into the design, as a question when a consumer can see them.
- **List every reader of a layout value, the empty state included.** The lane height was read by the lane, the controls-column spacer and the beats-grid offset; a reviewer found a fourth, `_emptyGridHeight`, which sized the empty grid to the whole scroll area below the lanes (the empty editor scrolled by the lanes' height; 32 px on `dev`). Grep the constant AND the places that size the area the value pushes down. A size read from layout during render (`clientHeight`) is the PREVIOUS layout's: re-render when it changes, or a shrink is followed late (the second review of #975: a lane grown to 300 and set back to 32 left 100 px of scroll, until `ViewportController`'s `ResizeObserver` asked for a render on a height change too).
- **Registration by a composed event and lookup by `closest()` disagree inside a shadow root.** A data element inside a child component's shadow root reaches the editor with its `composed` connected event and is registered, but its `closest('daw-editor')` is null, so it cannot ask for a redraw (a reviewer's run in happy-dom on #975), nor play or edit (read), and the editor's subtree `MutationObserver` does not see its removal (read; #978). When adding a path from a child to its editor, use the same reach as the path that registered it, or say which children it does not cover.

## Ask these before building (each was a separate ruling on #919)

For each state an element can be in (pending, live, detached, the container swapped out), what happens when the page: adds a child; removes it; moves it to another parent, to a parent that is not live yet, to one of the wrong kind; moves the parent out and back; and what an Undo and a Redo of each do to the page. Put the whole matrix to the maintainer at once; a ruling on one operation is a question about its siblings (the same situation for every other call).

## Moves

- **`connectedMoveCallback` must announce the new place.** With it defined, `Node.moveBefore()` runs it instead of disconnect + connect. If the container learns of children from their connected events (and of removals from a MutationObserver, which still sees the move), an empty hook makes a move into another parent, or back into the container, invisible. Share one `_announceConnected()` between both callbacks:

  ```ts
  connectedCallback() {
    super.connectedCallback();
    this._announceConnected();
  }
  connectedMoveCallback(): void {
    this._announceConnected();
  }
  ```

- happy-dom has no `moveBefore`: test the real API in Chromium.

## Cancellation (AbortSignal)

- **One AbortController per lifetime** (a connection, a gesture, a target, the resource the container currently plays), every listener of it registered with `{ signal }`, one `abort()` where the lifetime ends. A reconnect makes a new controller: an aborted signal cannot be reused. Keep `capture`/`passive` in the options.
- **Per resource, not per container:** key the controller by the thing that can be swapped out, so a swap ends only the waits of the one leaving.
- **Reject with `signal.reason` as it is** (as `fetch()` does), and never tell success from failure by truthiness: `abort('')`, `abort(0)`, `abort(null)` are reasons. Use a marker for success.
- A signal already aborted rejects at once and changes nothing; combine a caller's signal with your own with `AbortSignal.any`. Say what an aborted call leaves behind (here: nothing, no undo step; a Redo list its arrival cleared stays cleared).

## Testing elements

- **happy-dom 21 is loose with `{ signal }`:** it adds a listener for an already aborted signal and removes it without the capture flag, so a forgotten controller renewal passes behaviour tests. Count listeners (`packages/dawcore/src/__tests__/helpers/listener-probe.ts`) and check a reparent in Chromium. It has no `attachInternals` (stub it for `:state()`).
- **Run each lifecycle row in every link mode the element has.** On #966 "Undo brings the track back" was run with `trackId` + `editor` only; a `for` control stayed disabled after the Undo (the track came back with no element). A row whose result differs from the design goes to the maintainer, not into reworded docs.
- **Run lifecycle claims in a real browser before writing them:** reparent the container (remove, append, a new adapter), move children with `moveBefore()`, and use the controls afterwards. An ad-hoc Playwright script against an example server is enough (skill `browser-probes`).
- **An e2e assertion must be able to see the bug.** A custom state that is refreshed only when the data changes does not move on a refused request; read a live property instead (move the data first so the property and the attribute differ). Break the guarded line under the dev server and see the test fail before trusting it.
