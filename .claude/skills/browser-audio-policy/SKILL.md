---
name: browser-audio-policy
description: Use when a browser update may have changed when audio is allowed to start, when a report says that audio, a play or a recording does not start (or starts by itself), and before changing askToStart, askToPlay, isNewElementAllowed, needsResume, StartQuestion, AudioResumeController or any AudioContext resume() - what counts as a click and for how long, muted elements, frames and popups, what an open microphone allows, microphone names before a permission, mediaSession.playbackState, per browser, with a script that runs it all again and prints only what changed.
---

# When a browser lets audio start

Without a click or a key press the browsers let no audio start. They agree on little else: what a click is, how long it counts, what an open microphone changes, and how a page finds out. Our code asks before it starts, and how it asks rests on the behaviour of today's browsers.

- **[behaviours.md](behaviours.md)**: what each browser does, which code of ours rests on it, and what to do when it changes. Workarounds that can go one day are marked **Workaround**, gaps that a browser could close **Known gap**.
- **[scripts/matrix.mjs](scripts/matrix.mjs)**: runs the same questions in Playwright's Chromium, Firefox and WebKit and compares the answers with [scripts/expected.txt](scripts/expected.txt).

## The three facts behind everything

1. **`AudioContext.resume()` without permission stays pending.** It never rejects, and a later click does not make it go on: somebody has to call `resume()` again. The Web Audio standard says so.
2. **An element's `play()` without permission rejects at once** with `NotAllowedError`, and `paused` is still `true` in the same task. So a start that waits for a context asks an element first (core's `askToStart`).
3. **The two do not follow one rule in WebKit.** Where the element and the context are judged differently, our question has a gap or needs a second question.

## Run it again

```bash
pnpm build   # core's dist, for the answers of askToStart
node .claude/skills/browser-audio-policy/scripts/matrix.mjs                       # about 6 minutes, 3 browsers
node .claude/skills/browser-audio-policy/scripts/matrix.mjs --browser=webkit --row=microphone --all
node .claude/skills/browser-audio-policy/scripts/matrix.mjs --update              # write what was seen
```

It starts its own server on a free port of `127.0.0.1` and needs no other. It prints only the rows that differ, each with the old and the new answer, and ends with code 1 when one does. Run it after `@playwright/test` was updated (that is what brings new browsers), and after a change of `askToStart`.

One row, `webkit | key: Escape, keydown | context=waits; askToStart=yes; element=plays; muted=plays; stream=plays`, reads:

- `context`: a context whose `resume()` was called with no question before it `starts` or `waits` (for 3 s).
- `askToStart`: what core answers about a second context at the same moment.
- `element`, `muted`, `stream`: whether a new, empty audio element plays; one that is muted; one with `srcObject = new MediaStream()`. `own element`: one that the click has played.
- `policy` (Firefox): `getAutoplayPolicy()` for this context / `'audiocontext'` / `'mediaelement'`.

**`context` and `askToStart` have to agree.** `starts` with `no`: a play that would work is refused. `waits` with `yes`: a play hangs, with Pause shown and no sound.

### Reading a difference

1. Run the row alone (`--row=`). The script has run it again already, alone; `?` in front means that the answers were not the same each time.
2. `context` and `askToStart` still agree, and only an `element` or `stream` changed: find the row in `behaviours.md`; a question or a workaround may be able to go.
3. They no longer agree: our code is wrong in that browser. Find the code in `behaviours.md`, and reproduce it with an adapter or a player before fixing it.
4. They agree now and did not before: a known gap is closed. Say so where it is documented (`git grep` for the words of the gap in `packages`, `website/docs` and `.changeset`).
5. Then `--update`, and correct `behaviours.md` with the version and the date.

### Traps

- **Any evaluation by Playwright counts as a click,** in all three browsers: `evaluate`, `isVisible()`, `waitForSelector()`, `textContent()`. The page has to run by itself and tell the result on its console; only input (`mouse`, `keyboard`, `touchscreen`) comes from outside.
- **Firefox does not count a fake microphone as an open one** unless `media.navigator.permission.fake` is `true`. Without that setting a run says that an open microphone allows nothing in Firefox, which is not so for a real one (read in `MediaManager.cpp`, `DeviceListener::CapturingAudio`).
- **Firefox's fake microphone needs a permission setting too:** `media.navigator.permission.disabled` grants without a prompt and stores nothing; `permissions.default.microphone: 1` is a stored permission, and then audio starts with no click and no microphone open. Firefox does not know Playwright's permission `microphone`; Chromium and WebKit need it.
- **"Did not start" has to wait long enough.** With several pages at once a context that may start can take more than a second. Too short a wait turned a slow start into a gap that did not exist. The script waits 3 s, and runs a changed row again alone.
- **An `await` at the top of a module, or the order of a script, can hide the `load` event.** The row with the empty stream is only worth something beside its comparison row.
- **The pages of one browser share the microphone and the media session:** those rows run one after another.

## How sure it is

Everything in `expected.txt` was run, headless, in Playwright's own builds on a Mac (versions in its first lines). That WebKit is not a release Safari, and nothing was run on iOS, on Android or on Windows. To be sure, these need the real thing:

- **A real microphone:** Firefox with a real one that is open and not stored; the prompt itself (does the press on "Allow" count as a click in the page?); a microphone that is unplugged, or muted by the system.
- **A real Safari:** its settings per site ("Auto-Play"), Low Power Mode, a call or another app that takes the audio away (`interrupted`), a page that was in the background, and everything on an iPhone.
- **A real visitor's profile:** Chromium allows a site by itself when it is often used for media, and an installed web app always; Firefox has a permission per site. A test browser has neither.

## What our APIs say

| Where                                                      | A start that the browser refuses                                                                                                                                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| core's `askToStart(context)`                               | throws an `Error` named `NotAllowedError`; changes nothing on the context                                                                                                                          |
| core's `askToPlay(element)`                                | rejects with the browser's `NotAllowedError`                                                                                                                                                       |
| `init()` of `NativePlayoutAdapter` and the Tone.js adapter | rejects with the error of `askToStart`, before the resume                                                                                                                                          |
| `MediaElementPlayout`                                      | the event `playrejected`                                                                                                                                                                           |
| `WebAudioProvider`, `MediaElementProvider`                 | `onPlayRefused(error)`; `isPlaying` is `false`                                                                                                                                                     |
| `<daw-editor>`, `<daw-player>`                             | the event `daw-error` with `operation: 'play'` (`'seek'` for a seek)                                                                                                                               |
| `<daw-editor eager-resume>`                                | asks nothing. It resumes the context at each input that counts as a press, until the context runs: a finger's touch counts when it is lifted, Escape never. A play that was refused before is over |
| playout's `resumeGlobalAudioContext()`                     | rejects with the error of `askToStart`                                                                                                                                                             |
| a take in React (`useRecording`, `useIntegratedRecording`) | `startRecording()` resolves `false`, and `error` is the `NotAllowedError`; the take is over                                                                                                        |
| a take in `<daw-editor>`                                   | the event `daw-recording-error` with that error; the take is over                                                                                                                                  |
| `requestMicAccess()`, `changeDevice()`                     | nothing: they do not touch the context. A `NotAllowedError` in `error` with no `stream` is the microphone that was denied                                                                          |
| the level meter (`useMicrophoneLevel`)                     | nothing: it waits, and moves once the audio runs                                                                                                                                                   |

## Where to look for news

The rules themselves, in the browsers' sources. A change shows here first:

- Chromium: [autoplay_policy.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/html/media/autoplay_policy.cc) (`IsDocumentAllowedToPlay`), [audio_context.cc](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/modules/webaudio/audio_context.cc) (`AreAutoplayRequirementsFulfilled`)
- Firefox: [AutoplayPolicy.cpp](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/autoplay/AutoplayPolicy.cpp) (`IsAllowedToPlay`), [MediaManager.cpp](https://github.com/mozilla-firefox/firefox/blob/main/dom/media/MediaManager.cpp) (`IsActivelyCapturingOrHasAPermission`)
- WebKit: [AudioContext.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/Modules/webaudio/AudioContext.cpp) (`shouldDocumentAllowWebAudioToAutoPlay`), [MediaElementSession.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/MediaElementSession.cpp) (`playbackStateChangePermitted`), [Document.cpp](https://github.com/WebKit/WebKit/blob/main/Source/WebCore/dom/Document.cpp) (`mediaUserGestureReason`)

The vendors' pages:

- Chromium: [Autoplay policy in Chrome](https://developer.chrome.com/blog/autoplay), [Web Audio, autoplay policy and games](https://developer.chrome.com/blog/web-audio-autoplay), [release notes](https://developer.chrome.com/release-notes), [roadmap](https://chromestatus.com/roadmap)
- Firefox: [Autoplay guide](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay) (its default for `media.autoplay.default` is older than Firefox's own list, which says 1, blocked), [`getAutoplayPolicy()`](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/getAutoplayPolicy), [release notes for developers](https://developer.mozilla.org/en-US/docs/Mozilla/Firefox/Releases)
- WebKit: [Auto-play policy changes for macOS](https://webkit.org/blog/7734/auto-play-policy-changes-for-macos/) (permission belongs to the element), [A closer look into WebRTC](https://webkit.org/blog/7763/a-closer-look-into-webrtc/) (media with a stream while the page captures), [Safari release notes](https://developer.apple.com/documentation/safari-release-notes), [WebKit blog](https://webkit.org/blog/)
- [Playwright's release notes](https://playwright.dev/docs/release-notes): which browser versions an update brings

The standards: [user activation](https://html.spec.whatwg.org/multipage/interaction.html) (which events count), [media elements, "allowed to play"](https://html.spec.whatwg.org/multipage/media.html), [Web Audio, "allowed to start"](https://webaudio.github.io/web-audio-api/), [Autoplay Policy Detection](https://w3c.github.io/autoplay/), [features of Permissions-Policy](https://github.com/w3c/webappsec-permissions-policy/blob/main/features.md), [Media Capture](https://w3c.github.io/mediacapture-main/), [Media Session](https://w3c.github.io/mediasession/).

Bug reports about one of these behaviours are beside it in `behaviours.md`.
