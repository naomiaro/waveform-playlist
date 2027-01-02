# What each browser does, and what of ours rests on it

Run 2027-01-02 with `scripts/matrix.mjs`, headless, on a Mac, in Playwright's Chromium 158, Firefox 159 and WebKit 27.2, unless a line says **read** (in the source or a page that is linked, not run) or **by hand** (run, but not by the script). The names in `code` in the first column are parts of the script's row names, for `--row=` (in section 4 of the names of its browser settings).

"Starts" is an `AudioContext` that runs after `resume()`; "plays" is a new audio element with its sound on. Where a cell says only yes or no, both do the same.

Every table is followed by what rests on it. **Workaround**: code that can go when the browser changes. **Known gap**: a browser could close it; until then it stays.

## 1. What counts as a press

| Row                                                       | Chromium | Firefox | WebKit                                         |
| --------------------------------------------------------- | -------- | ------- | ---------------------------------------------- |
| `nothing pressed`                                         | no       | no      | no                                             |
| `mouse`: `pointerdown`, `mousedown`, `pointerup`, `click` | yes      | yes     | yes                                            |
| `finger: pointerdown`, `finger: touchstart`               | **no**   | **no**  | yes                                            |
| `finger`: `pointerup`, `touchend`, `click`                | yes      | yes     | yes                                            |
| `pen`: `pointerdown`, `click`                             | yes      | not run | not run                                        |
| `key`: Enter, Space, a letter, an arrow, Tab (`keydown`)  | yes      | yes     | yes                                            |
| `key: Shift`, `key: Control` alone                        | no       | no      | yes                                            |
| `key: Escape`                                             | no       | no      | **an element plays, a context does not start** |
| `button.click() by the page`                              | no       | no      | no                                             |

The HTML standard lists `keydown` (not Escape, and not a key the browser keeps for itself), `mousedown`, `pointerdown` of a mouse, `pointerup` of anything else, and `touchend`. So for a finger the lift counts, not the landing.

- **Rests on it:** both adapters ask in the task in which `init()` is called, which is the press of Play. `AudioResumeController` (`packages/dawcore/src/controllers/audio-resume-controller.ts`, `eager-resume`) resumes at the events of the standard's list only (`letsAudioStart`): a `resume()` at a finger's `pointerdown` stays pending for good in Chromium and Firefox (`finger: resume()`). It listens until the context runs or the element leaves the page, so an input that did not start it ends nothing.
- **When it changes:** a browser that stops counting an event we start from breaks Play at that event; the row goes to "no" in both `context` and `askToStart`.
- **Known gap, WebKit, Escape:** `askToStart` says yes and the play waits. WebKit gives an element that plays while any key is being handled its permission, and a context only after a press that counts (read: `mediaUserGestureReason` in `Document.cpp`, `userGestureTypeForPlatformEvent` in `EventHandler.cpp`). A page that plays on Escape in WebKit has no way round but another key. Closed when the row shows `element=refused` or `context=starts`. The [web platform test](https://github.com/web-platform-tests/wpt/blob/master/html/user-activation/no-activation-thru-escape-key.html) for Escape.

## 2. How long a press counts

| Row                                                     | Chromium | Firefox | WebKit                                             |
| ------------------------------------------------------- | -------- | ------- | -------------------------------------------------- |
| `click, 1 s later`, `click, 4 s later`                  | yes      | yes     | yes                                                |
| `click, 6 s later`, `click, 15 s later`                 | yes      | yes     | **no**                                             |
| `context ran, 7 s`: it is resumed again                 | starts   | starts  | **starts**, and a new element is refused           |
| `context suspended before any audio, 7 s`               | starts   | starts  | **starts**, and a new element is refused           |
| `element played in the click, 7 s`                      | plays    | plays   | **that one plays**, a new one and a context do not |
| `another context sounds`, `another element sounds`, 7 s | yes      | yes     | no, but an element with a stream plays             |
| `page loaded again`, `next page` of the site            | **yes**  | no      | no                                                 |

Chromium and Firefox keep a press for the visit (sticky activation, which is what the Web Audio standard names). WebKit's lasts 5 s (read: `defaultTransientActivationDuration` in `LocalDOMWindow.cpp`), since [bug 247614](https://bugs.webkit.org/show_bug.cgi?id=247614); what has been allowed once in that time, this context or this element, stays allowed.

- **Rests on it:**
  - The order in `askToStart` (`mayStart`, `packages/core/src/askToStart.ts`): after Firefox's own answer, and before any element is asked, comes `currentTime > 0`. Such a context has run, so WebKit lets it run again, where a new element would say no. In Firefox that is not enough (section 6).
  - `StartQuestion.ask` (`packages/media-element-playout/src/startQuestion.ts`) asks the player's own element after a new one is refused (core's `askToPlay`): WebKit may allow that one alone. **Workaround:** the second question, the pair of `play` and `pause` events it causes and the whole bookkeeping that hides them (`takes`, `handleLoad`) can go when WebKit's permission belongs to the page, as in the other two: `click, 6 s later` shows `element=plays`.
  - A control that first loads something for longer than 5 s and then plays is refused in WebKit: it has to be pressed again.
- **Known gap, WebKit, refused although it could start:** a context that a click resumed and that was suspended before any audio ran (`currentTime` is still 0), more than 5 s later. Nothing about the context says that it is allowed. The way round: let it run for a moment before suspending it. Chromium with `--autoplay-policy=user-gesture-required` does the same.
- **Known gap, WebKit, waits:** a play more than 5 s after the last press while something else on the page sounds. The element with a stream plays because the page is audible (read: `playbackStateChangePermitted`), which says nothing of a context. The way round: play in a press. Closed when `another context sounds` shows `stream=refused` or `context=starts`.

## 3. A context and an element

| Row                                                   | Chromium                      | Firefox                   | WebKit                    |
| ----------------------------------------------------- | ----------------------------- | ------------------------- | ------------------------- |
| `the promises`: `resume()` with no press              | stays pending                 | stays pending             | stays pending             |
| ... `play()` of an element with sound                 | rejects `NotAllowedError`     | rejects `NotAllowedError` | rejects `NotAllowedError` |
| ... `play()` of a muted `<audio>`                     | **rejects `NotAllowedError`** | plays                     | plays                     |
| `resume() waits, then a click` (no second `resume()`) | still waits                   | still waits               | still waits               |
| `a new context`: its `state` with no press            | `suspended`                   | `suspended`               | `suspended`               |
| `a source is started`: its `state` then               | `suspended`                   | `suspended`               | **`interrupted`**         |

The [Web Audio standard](https://webaudio.github.io/web-audio-api/) puts the promise of a `resume()` that is not allowed on a list and returns it; nothing rejects it. Chromium lets muted _video_ play, not muted `<audio>` (read: `IsOrWillBeAutoplayingMutedInternal`).

- **Rests on it:** `askToStart` as a whole, called right before the resume in `NativePlayoutAdapter.init` (`packages/transport/src/adapter.ts`), `TonePlayout.init` (`packages/playout/src/TonePlayout.ts`), playout's `resumeGlobalAudioContext()` (`packages/playout/src/audioContext.ts`) and the start of a take in dawcore's `recording-controller.ts`; `isNewElementAllowed` and `mayElementPlay` (`packages/core/src`), which read `paused` right after `play()`.
- `needsResume` (`packages/core/src/needsResume.ts`) tests for "not running, not closed": a test for `'suspended'` misses WebKit's `interrupted`.
- `askToPlay` and `StartQuestion` ask with the sound on, because a muted element says nothing of a context in Firefox and WebKit.
- **When it changes:** if a browser makes `resume()` reject, `the promises` shows it, and a play would be told of by the browser itself. `askToStart` can go only when all three do. If Chromium lets muted `<audio>` play, a muted player needs nothing new: the context decides there.

## 4. Settings and switches

Firefox, `policy` = `getAutoplayPolicy(context)` / `('audiocontext')` / `('mediaelement')`:

| Setting                                                              | With nothing pressed: context | Element | Muted   | `policy`                                 |
| -------------------------------------------------------------------- | ----------------------------- | ------- | ------- | ---------------------------------------- |
| as installed (`media.autoplay.default` is 1)                         | waits                         | refused | plays   | disallowed / disallowed / allowed-muted  |
| `media.autoplay.default=0` (allowed)                                 | starts                        | plays   | plays   | allowed / allowed / allowed              |
| `media.autoplay.default=5` (audio and video blocked)                 | waits                         | refused | refused | disallowed / disallowed / disallowed     |
| `media.autoplay.blocking_policy=1` (a press counts for some seconds) | **starts**                    | refused | plays   | allowed / **disallowed** / allowed-muted |
| `media.autoplay.blocking_policy=2` (only in the press)               | **starts**                    | refused | plays   | allowed / **disallowed** / allowed-muted |
| `microphone permission stored`                                       | starts                        | plays   | plays   | allowed / allowed / allowed              |

Under `blocking_policy` 1 and 2 Firefox asks nothing of a context: [bug 2042862](https://bugzilla.mozilla.org/show_bug.cgi?id=2042862) (open) calls that a fault. Neither is the default.

Chromium, `--autoplay-policy=`:

| Switch                     | A context                                       | An element                               |
| -------------------------- | ----------------------------------------------- | ---------------------------------------- |
| none (document activation) | as in the tables here                           | the same                                 |
| `user-gesture-required`    | starts with nothing pressed, in the page itself | needs a press, and only for some seconds |
| `no-user-gesture-required` | starts                                          | plays                                    |

- **Rests on it:** `policyOf` in `askToStart.ts`. It asks with the context, never with `'audiocontext'`, whose answer is wrong under `blocking_policy` 1 and 2; the [standard](https://w3c.github.io/autoplay/) says to believe the answer for the object.
- **Tone.js's context:** Firefox throws for a context it did not make, and Tone's `rawContext` is a wrapper around the browser's. `askToStart` looks inside it (`browserContextOf`, the private field `_nativeAudioContext`), for every step of the question. `toneInternals.test.ts` in playout fails when an update of Tone no longer has the field. playout's own `browserContext` is for the output latency only.
- **`Tone.getContext()` itself is not unwrapped,** only its `rawContext`. Given that object, `askToStart` gets no answer from Firefox and goes on as in a browser without `getAutoplayPolicy`: a context that has run counts as allowed. One that ran with the microphone, which is closed since, then passes, and its `resume()` stays pending (by hand). Give it `Tone.getContext().rawContext`.
- **When it changes:** when Chromium or WebKit get `getAutoplayPolicy`, `policyOf` uses it there by itself, before any element is asked. Run the matrix then: the `policy` column appears for that browser, and its first answer has to agree with `context` in every row. When all three have it and agree, `isNewElementAllowed`, the element with a stream and most of section 7 can go.

## 5. Frames, windows, headers

| Row                                                               | Chromium            | Firefox             | WebKit                                         |
| ----------------------------------------------------------------- | ------------------- | ------------------- | ---------------------------------------------- |
| `frame, same site: click outside`                                 | yes                 | yes                 | yes                                            |
| `frame, other site: click inside`                                 | yes                 | yes                 | yes                                            |
| `frame, other site: click outside`, told by a message             | no                  | yes                 | **an element plays, a context does not start** |
| ... `2 s` after that click                                        | no                  | yes                 | no                                             |
| the same with `allow="autoplay"`                                  | **yes**             | yes                 | as without it                                  |
| `popup that a click opened`                                       | yes                 | **no**              | yes                                            |
| `popup, 7 s`                                                      | yes                 | no                  | no                                             |
| `opener, 7 s, just after a click in its popup`, told by a message | yes (its own click) | yes (its own click) | **an element plays, a context does not start** |
| `Permissions-Policy: autoplay=()`, and a click                    | yes                 | yes                 | yes                                            |

- **Rests on it:** `isNotOfThisPage` in `askToStart.ts` (a context of another window is not asked about: a press counts for the window it was made in), and `audioElementOf`, which makes the element in the document that plays.
- **Known gap, WebKit, a message from a press elsewhere:** in the task of the message every element may play, and a context may not start. The way round: a control inside the frame or window that plays. Closed when `frame, other site: click outside` shows `element=refused` or `context=starts`.
- In Chromium a player in a frame from another site needs `allow="autoplay"` only to start from a press outside it.

## 6. The microphone

| Row                                                             | Chromium                       | Firefox                   | WebKit                                                                  |
| --------------------------------------------------------------- | ------------------------------ | ------------------------- | ----------------------------------------------------------------------- |
| `microphone, then context`, `context, then microphone`          | yes                            | yes                       | **a context starts, a new element is refused, one with a stream plays** |
| `track disabled`                                                | the same                       | the same                  | the same                                                                |
| `first stream stopped, a clone open`                            | yes                            | yes                       | as with the first                                                       |
| `microphone, stopped`                                           | no                             | no                        | no                                                                      |
| `then stopped`: a context that ran with it is resumed           | starts                         | **waits**                 | starts                                                                  |
| `resume() waits, then microphone`: the first `resume()`         | still waits                    | still waits               | still waits                                                             |
| ... a second one                                                | starts                         | starts                    | starts                                                                  |
| `microphone of a frame in the page`, or of the page for a frame | no                             | no                        | no                                                                      |
| `stream made by Web Audio` (no device)                          | no                             | no                        | no                                                                      |
| `camera alone`                                                  | yes                            | yes                       | not run (no camera in the headless build)                               |
| `names and permission`: names before the microphone is open     | with the permission given: all | one entry, no name, no id | one entry, no name, no id, also with the permission given               |

An open microphone is as good as a press in all three, for the page that opened it and while it is open: [Firefox](https://bugzilla.mozilla.org/show_bug.cgi?id=1413098) ("trusted" when it captures, or has the permission stored; [also said here](https://bugzilla.mozilla.org/show_bug.cgi?id=1606489)), [WebKit](https://bugs.webkit.org/show_bug.cgi?id=180680), [Chromium](https://groups.google.com/g/discuss-webrtc/c/BwJOWloyS34). With a stored permission Firefox needs no open microphone (section 4). The Firefox column was run with a fake microphone that is made to count (see the traps in `SKILL.md`), not with a real one.

- **Rests on it:**
  - `isStreamAllowed` in `askToStart.ts`: a second question with an element that has an empty stream, asked where a new element is refused. **Workaround** for WebKit: it can go when `microphone, then context` shows `element=plays` there.
  - The order of a take: open the microphone first, then ask, then resume. A `resume()` from before stays pending, so it has to be called again after. dawcore's `recording-controller.ts` asks and resumes itself; `useRecording.ts` and `useIntegratedRecording.ts` in `@dawcore/react` call playout's `resumeGlobalAudioContext()`, which does both.
  - Opening a microphone asks nothing: `requestMicAccess()` and `changeDevice()` of `useIntegratedRecording` neither ask, resume nor wait for the context. The level meter (`useMicrophoneLevel.ts`) resumes it for each stream and does not ask, so it waits where the browser refuses and moves once the audio runs.
  - A take from a stream that the app made itself needs a press in every browser.
  - The order in `askToStart` in Firefox: a context that ran with the microphone open and is resumed after it was stopped may not start, although its `currentTime` is above 0, and `getAutoplayPolicy(context)` says so. So that is asked before `currentTime` is looked at. `askToStart=yes` in that row means that the order is lost: a play or a take hangs.
  - `enumerateMicrophones` and its `hasLabels` (`packages/core/src/enumerateMicrophones.ts`): before a stream was open a list without names is normal outside Chromium. The [standard](https://w3c.github.io/mediacapture-main/) shows the names while the page has a microphone open and after it has opened one; in the row all three still show them after the stream was stopped.

## 7. What the question itself leaves behind

| Row                                                        | Chromium        | Firefox         | WebKit                                         |
| ---------------------------------------------------------- | --------------- | --------------- | ---------------------------------------------- |
| `mediaSession: question in a click`: `playbackState` later | `none`          | `none`          | **`playing`, and stays so**                    |
| `mediaSession: context alone`                              | `none`          | `none`          | `none`                                         |
| `set at once after the question`, by the app               | the app's stays | the app's stays | **`playing` replaces it**                      |
| `set 50 ms after the question`, by the app                 | the app's stays | the app's stays | the app's stays                                |
| `element left with an empty stream`: the `load` event      | **never comes** | comes           | comes                                          |
| many questions in one press                                | not run         | not run         | after about 1000 the page is refused (by hand) |
| a muted element that is connected to a context             | not run         | not run         | sounds on for 2 to 4 s (by hand)               |

- **Rests on it:** `isStreamAllowed` takes the stream away again (`srcObject = null`), for Chromium's `load` event. The guides tell an app to set `playbackState` once the play runs, for WebKit. A take that had to start the audio leaves `playing` there too; a microphone that is only opened does not, for nothing is asked then (by hand). `applyGain` in `MediaElementTrack.ts` silences a muted player at its output as well: a **workaround** for WebKit.
- **Why nothing of ours takes `playing` back in WebKit** (by hand): it comes about 10 ms after the element was paused again. A second `pause()` before it comes changes nothing, and the first event after it is the context's start, by when `playing` may be the app's own. No element that the page may play avoids it (one with a stream, with `disableRemotePlayback`, a source, `preload = 'none'`, a `<video>`). A value that the app sets 5 ms later, or when `resume()` has resolved, stays.
- **When it changes:** `mediaSession: question in a click` shows `none` in WebKit: the sentences about `playbackState` can go (`git grep playbackState`): the guides on playback controls, recording and the engine, both upgrade guides, `useMicrophoneLevel.ts` and the recording notes.

## 8. In the newest sources, not in the browsers above

Read on 2027-01-02 in the main branches, **not run**; which release has them was not looked up. Look at these first when a new version behaves differently:

- **Firefox: audio that the system has interrupted.** `AutoplayPolicy::IsAllowedToPlay` refuses a context and an element while the platform holds the tab's audio. [Bug 2050309](https://bugzilla.mozilla.org/show_bug.cgi?id=2050309) (open) is about `getAutoplayPolicy()` saying so too. `askToStart` would then refuse a play during a call, which is right, and its message says "usually it needs a click or a key press first", which is not the reason then.
- **WebKit: a page that is hidden.** `startingAudiblePlaybackWhileHiddenRequiresUserGesture`: an element with sound may not start in a hidden page without a press, unless the page sounds already. `isNewElementAllowed` would say no where a context might start.
- **Chromium: a page restored with the session.** `ShouldBlockForInitialAutoplayRestriction`: after a restore nothing starts before a press in the page, also where the site was allowed.
- **WebKit: a second after media that the user started has ended** an element may still play (`MediaFinishedGrace` in `Document.cpp`); a context has no such second.

Other reports that describe something here: WebKit [240646](https://bugs.webkit.org/show_bug.cgi?id=240646) (`resume()` in a WKWebView, open), [291892](https://bugs.webkit.org/show_bug.cgi?id=291892) (silent after an installed app comes back, open), [180522](https://bugs.webkit.org/show_bug.cgi?id=180522) (a context with no output should need no press on iOS, open).
