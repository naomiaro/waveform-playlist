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

## Attributes: values, defaults, invalid input, redraws

### An invalid value follows the native rule (maintainer, 2026-11-30, #975)

What the native elements do (run in Chromium, 2026-11-30):

| Page or call                                                             | Native result                                                                               |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| `<canvas height="abc">`, `"-5"`, `""`                                    | `canvas.height` is 150, the DEFAULT (not the previous value); `getAttribute` keeps the text |
| `<meter value="abc">` / `<textarea rows="0">`                            | `meter.value` 0 / `textarea.rows` 2                                                         |
| `<canvas height="40px">`, `"12.5"`, `"1e2"`, `"4e1"`, `"0x20"`, `" +40"` | 40, 12, 1, 4, 0, 40: HTML's integer rules (whitespace, a sign, the leading digits)          |
| `canvas.height = NaN` / `= -1`                                           | 0 / 150 (converted, written to the attribute)                                               |
| `input.size = 0` / `meter.value = NaN`                                   | throws `IndexSizeError` / `TypeError`                                                       |

So: the attribute is never refused, the element draws the default, and the property reports what is drawn. That is the rule for a number that only changes how something is drawn; `<daw-annotation-track height>` is the worked case of the reflected shape below (whole pixels, the text read by `parseHtmlInteger` in `utils/html-numbers.ts`; we also refuse 0, which canvas accepts, and warn once per element). The other number attributes went through `drawnNumber` / `requestedNumber` in that file in #980 (non-reflected accessors with the `ATTRIBUTE_TEXT` converter; `COMPONENTS.md`, "Number Attributes").

**Data numbers are refused, and read strictly (maintainer, #980).** A number that places or mixes something (a time, a clip's gain, a track's volume or pan, the tempo, a tick, a MIDI value) does not fall back: a default start would move the clip to 0, a default tempo moves every clip. It is refused with a warning and keeps the previous value, and a live element sends nothing to the arrangement. It takes only text that is all a number, as `<input type=range value>` does (Chromium 158, 2026-11-30: `"-5"`, `"1e2"`, `".5"` taken; `"40px"`, `" 5"`, `"+5"`, `"5."`, `"0x20"` fall back), because the lenient rules read `bpm="12o"` as 12. Two side agents found the gaps in my first table: `bpm` and `ppqn` filed as drawing values (a tempo change moves clips; `ppqn` places tick-based annotations), and the lenient parser on data. For each number, ask what a fallback would MOVE before putting it in the drawing group, and what the parser does with a typo after the digits.

- **A native precedent is a setter, a getter AND a parser: put all three in the first question.** On #975 I asked about the getter alone, with a premise about the sibling attributes ("like the package's other number attributes") that a doc reviewer showed half wrong; the maintainer asked "what do native html elements do?"; and a side agent then found the parser left out (`"40px"` drew 32 here, 40 on a canvas). Run the precedent on the inputs that differ (a table like the one above) and grep every sibling before naming it.

### Lit mechanics for such an attribute

- **Shape:** a getter-backed `@property({ reflect: true, noAccessor: true, useDefault: true, hasChanged: () => true, converter: { fromAttribute: (text) => text, toAttribute: String } })`. The setter keeps the given value privately (`_givenHeight`) and the getter reports the drawn one; the pass-through `fromAttribute` hands the setter the page's own text, so the parse and the warning see `"abc"`, not `NaN`.
- **Every property set writes the drawn value, as `canvas.height` does: `hasChanged: () => true`.** Without it Lit compares the new GETTER value with the old, so a set that leaves the drawn value as it was writes nothing: from `height="abc"`, `track.height = 0` kept `"abc"` (canvas writes the converted value); the doc reviewer of #977 round 4 found it. A set from the attribute is still never reflected back (Lit's `_$attributeToProperty` guard), so removing the attribute leaves it removed. One edge stays (every reflected Lit property has it): a property set and a later `setAttribute` before the next update end with the drawn value written over the page's text (`track.height = 50; track.setAttribute('height', '40px')` leaves `height="40"`: the page's height wins, its text is lost), because Lit reflects the GETTER's value at the update and the attribute set does not cancel the pending reflection (a reviewer's run on #977); only a private Lit field could, and it is mangled in production. Document it rather than reach into Lit. Do not get there by passing a sentinel old value to `requestUpdate`: with `useDefault` the first recorded change stores its old value as the default, and attribute removal would then fall back to the sentinel (read in Lit's `_$changeProperty`, not run).
- **Cap it where the native element does.** `<canvas height>` falls back to its default above 2147483647 (a reflected `unsigned long`); without a cap, `"99999999999"` drew a 100-billion-pixel lane, a 400-digit string parsed to `Infinity` (reported, but drawn at 32), and `track.height = 1e300` reflected `"1e+300"`, which the integer rules read back as 1 (a `cloneNode` or a saved page then drew a 1 px lane; a reviewer's run, #977 round 4).
- **Warn from the setter, not from `updated()`:** only the setter sees the given value (`"abc"`); the update sees the drawn one (32).
- **A getter-backed `@property` with `reflect` is written at the first update without `useDefault`:** Lit's `performUpdate` records a "wrapped" accessor's value as a change (it cannot tell whether there was an initializer) and reflects it, which wrote `height="32"` onto every track and over a page's `height="abc"` (that set changed nothing, so it was not in `changedProperties`). It is how `<daw-track kind>`, `<daw-annotation start>` / `end` and `<daw-editor time-format>` wrote theirs, also over a page's invalid text (`kind="MIDI"` became `"audio"`, `start="abc"` became `"0"`; run in happy-dom and Chromium, #976). With `useDefault` that first call only records the default.
- **What `useDefault` does** (read in `@lit/reactive-element` 2.1.2, run in happy-dom and Chromium): the INITIAL value is not reflected; removing the attribute puts the default back (the converter's `null` falls back to it); an explicit set to the default while no attribute is present DOES write it, as `canvas.height = 150` does. Write "the default is not written until then", never "never written". Since #976 every reflected property whose default would be written has it (a `false` default writes nothing anyway). **Not for a `null` default:** `_$changeProperty` records `initializeValue ?? oldValue ?? this[name]`, so the `??` skips `null` and the first non-null value becomes the default; removing the attribute then goes back to it (`tick="480"`, removed, read 480; a reviewer's probe element with those options, #984). And without it a `null` reflected at the first update is a removal (`<daw-annotation start-tick="abc">` lost its text). The shape that works: no `reflect`; `attributeChangedCallback` sets a `_fromAttribute` flag around `super`, and the setter writes the attribute (`removeAttribute` for `null`) only when the flag is off (`daw-annotation.ts`, #976; a reviewer's design, run in happy-dom and Chromium).
- **Reflect only what a page's own set should write.** `<daw-editor time-format>` stopped reflecting in #976 (maintainer's choice): a pick in `<daw-time-format>` is the user acting through a control, like choosing an `<option>`, and wrote the page's markup (the `<details open>` counter-example). The attribute is the starting format, `timeFormat` is live (`<input value>`).
- **A data element hides its content with a shadow root that has no slot and `:host { display: none }`, never `this.style.display`** (an inline style is an attribute written onto the page's markup; `<daw-annotation-track>` and `<daw-annotation>`, #976). Its children stay light-DOM children.

### Redraws and layout

- **The editor does not observe a data element's attributes: the element asks for the redraw.** `<daw-annotation-track>`'s `updated()` calls `closest('daw-editor')?.requestUpdate()` when `height`, `name`, `box-label` or `editable` changes (#975; until then a change after connecting showed only at the editor's next render for another reason, never on an idle page). Test it on an editor that is rendering for nothing else: on #975 the first e2e version passed against `dev`, because a render left from loading drew the change (`waitForQuietEditor` in `e2e/dawcore-annotation-lane-height.spec.ts`).
- **List every reader of a layout value, the empty state included.** The lane height was read by the lane, the controls-column spacer and the beats-grid offset; a reviewer found a fourth, `_emptyGridHeight`, which sized the empty grid to the whole scroll area below the lanes (the empty editor scrolled by the lanes' height; 32 px on `dev`). Grep the constant AND the places that size the area the value pushes down.
- **A size read from layout during render (`clientHeight`) is the PREVIOUS layout's.** Re-render when it changes, or a shrink is followed late (second review of #975: a lane grown to 300 and set back to 32 left 100 px of scroll). Gate that render on whether anything draws from the size: `ViewportController.rendersOnHeightChange`, which the editor sets to "beats mode with no tracks" (third review: otherwise every height change of the area rendered the whole editor, e.g. once per frame in a window resize).
- **A call from a data element into its editor meets an editor that is not defined yet.** `closest('daw-editor')` finds the element before `<daw-editor>` is registered (a page that imports the annotation elements first, or a unit test that never imports the editor): a plain `HTMLElement` with none of the editor's methods. On #977 the redraw request (`requestUpdate()`) threw inside the track's `updated()`, so its `updateComplete` rejected; every test passed and vitest still exited 1 on 6 unhandled errors, which only CI caught. Check the method exists (`typeof editor?.requestUpdate === 'function'`) or wait for `customElements.whenDefined`. Do not assume the editor catches up when it upgrades: a child that announced itself with an event while the editor was a plain element is never registered (the reviewer's run: 0 tracks, no lane; #981). A container must find the children already inside it when it connects, or say that it needs to be defined first. Test it in a file that never defines `<daw-editor>` (`daw-annotation-track-undefined-editor.test.ts`).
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
