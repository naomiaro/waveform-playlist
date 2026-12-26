---
name: voiceover-checks
description: Use when a change has to be heard with VoiceOver on a Mac - a live region, an alert, a label, a focus move - when a session in a terminal has to find out what VoiceOver really says in Chrome or Safari, when a message is on the page but seems not to be spoken, or when `last phrase` over AppleScript hangs or is refused.
---

# VoiceOver checks

A test shows that a message is on the page. Only VoiceOver shows that it is spoken, and it can skip a message that every test finds. The scripts here turn it on, read its **caption panel** (the words it says, drawn at the bottom left of the screen) from screen pictures, and turn it off.

AppleScript's `last phrase` needs "Allow VoiceOver to be controlled with AppleScript" in VoiceOver Utility, which is off by default; the call can hang without it. The caption panel needs no change of a setting.

## Before you start

- **The owner of the Mac has said yes to this session, and is away from it.** VoiceOver talks aloud and takes over the keyboard. A yes to an earlier session is not one to this one.
- **One session at a time.** Nothing else may open a window meanwhile: VoiceOver reads the window in front. A dev server that starts meanwhile can open a tab: `docusaurus start` needs `--no-open`, a Vite example `BROWSER=none` (`pnpm test` has both). VoiceOver also reads the pages of headless browsers on the same Mac, and their names and messages then stand in your captions: no headless browser, no e2e run and no `--headless` trial of the steps while a session runs. Before a pass, check that no process has `ms-playwright` in its path (`ps -axo pid,command | grep '[m]s-playwright'` prints nothing). Tell your other agents. The owner's open browsers can stay open.
- The terminal has the Screen Recording and Accessibility permissions, for Safari also Automation of Safari, and `swiftc` is installed. If something is missing, say which: do not switch on a permission or a setting yourself.

## A pass

Every command runs from the repository's root (`@playwright/test` is found from there), with `V=.claude/skills/voiceover-checks/scripts`. Steps and output go in a scratch folder. The options are described at the top of each script.

1. Write the steps with the words you expect. `writes` is the message the page has to write in that step; without it an Enter that hits nothing passes.

   ```js
   const V = process.cwd() + '/.claude/skills/voiceover-checks/scripts';
   const { listenTo } = require(V + '/chrome.cjs');
   const focus = (name) => (page) => page.getByRole('button', { name, exact: true }).focus();
   const enter = (page) => page.keyboard.press('Enter');
   listenTo('http://localhost:5173/page.html', [
     ['focus Save: "Save, button"', focus('Save')],
     ['press it: "Saved"', enter, { writes: 'Saved' }],
     ['focus Cancel: another caption', focus('Cancel')],
     ['focus Save', focus('Save')],
     ['press it again: "Saved" a second time', enter, { writes: 'Saved' }],
   ]);
   ```

2. Try them, before the listening and never beside it, until it exits with 0: `node steps.cjs --headless`.
3. Listen, in the background: `bash $V/listen.sh <empty folder> node steps.cjs`. It does not start when the Mac is in use, a microphone is on or VoiceOver is on already. It stops within seconds when someone touches the Mac, and after 9 minutes. To stop it yourself use TERM or Ctrl-C, never `kill -9`. A touch in the 2 s after a system key of yours is not seen, so do not send such keys without a pause.
4. Read: `python3 $V/heard.py <folder>`. No `HEARD` line with text: look at one of the pictures. If the panel is elsewhere, listen again with `REGION=x,y,width,height`.
5. Check that `pgrep -x VoiceOver` prints nothing, and tell the owner that the Mac is free.

**Safari** runs the steps itself, from the page:

```js
// steps.js
await voStep('focus Save', () => document.querySelector('#save').focus());
await voStep('press it: "Saved"', () => voPress(36), { writes: 'Saved' });
```

- Try: `node $V/safari-proxy.mjs 5173 5298 steps.js`, then `http://localhost:5298/page.html?vo` in a headless browser. No `FAILED` line may come before `done`.
- Listen: `bash $V/listen.sh <empty folder> bash $V/safari.sh http://localhost:5173/page.html 5298 steps.js`
- `voPress` sends a real key, and throws when our page is not in front. A `click()` from a script is no user gesture, and playing audio can be refused after it.
- A step must not leave the page: the steps run in it, and the pass then ends after 60 s without a word from them.

## When is a message "not spoken"?

Silence in the captions has five other causes. Rule out each before you write "not spoken":

| Cause                                                                         | How to tell                                                                           |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| The same words were the last caption: a repeat changes nothing in the picture | Let another caption come in between (move the focus)                                  |
| The page did not write the message                                            | No `wrote` line                                                                       |
| The page did not have the focus                                               | A `front` line with another app or another pid; in Safari also `(PAGE NOT FOCUSED)`   |
| VoiceOver was still saying something else, or was cut off                     | A longer pause before and after the step                                              |
| The Mac was too busy to take pictures, so what was said has no caption        | A `GAP` line at the step: over 2.5 s with no picture, where a few a second are normal |

Then add a control: straight after the silent step, a message with new words in the same region. If that one is not heard either, the result is "not known". So it is for a step in a `GAP`: pause builds and test runs, and repeat the pass. Do all of it three times, and compare with the other browser. For a repeated message, one round is the message, the message again, then the control: the control has to come last, since after it the message is no repeat.

Report per step: expected, heard, browser and its version. Say that the captions show the words, not the sound.

## What VoiceOver does (heard on macOS 27)

- **In Chrome it does not say a live region's text again when it equals the last text that region had,** also when the region was empty in between. Safari says it. A no-break space at the end, or a new `role="alert"` element, makes it spoken.
- **Its cursor stops at an empty `role="alert"`** and says "alert". Draw the element only while it has a message.
- **A message can come late:** 0.2 to 3.5 s after the page wrote it, since VoiceOver first ends the sentence it is in ("You are currently on a button…").
- **At a first start the "VoiceOver Quickstart" window opens,** and VoiceOver comes about 10 s later. Do not press Command-F5 again meanwhile: it is a toggle.

## Common mistakes

- `pkill VoiceOver`, or `tell application "VoiceOver"` once it is off, which can start it again.
- Closing or reusing a window of the owner's. Close only your own.
- A system key of your own taken for the owner's return: `voKey(page, code)` and `voPress(code)` mark theirs, a bare `osascript` key does not.
- "Works with VoiceOver" after Chrome alone.
