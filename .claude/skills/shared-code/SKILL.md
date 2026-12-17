---
name: shared-code
description: Use when writing, changing or fixing a rule in ANY package - a validation, a limit, a default, a formula, a parser, a fetch or timeout policy, a mapping of states to colours, a key binding, a table of names, an error message's condition, not a literal that only styles one view - before writing it, to put it in core (or engine, or the @dawcore/<feature> package of a feature that has one) from the first line and to find every existing copy; when adding or fixing behaviour in one of the two editors (React in packages/browser, ui-components, annotations, recording, spectrogram; web components in packages/dawcore) that the other also has; when a bug is fixed on one side only; when a review or an issue says the two editors behave differently; before asking the maintainer anything about how one editor should behave (the two always match, and the skill says which behaviour both get without asking); when a design is about to offer "a copy in each package" as an option; and when a test file copies another package's tests.
---

# Shared code: one implementation, in core by default

**Logic that both editors need exists once, in the lowest package both can
reach, and both read it.** (Maintainer, 2026-12-03: "make react and dawcore
share code".) A second copy is a second owner of a rule: a fix lands in one
editor, the other keeps the bug, and the copies drift until the editors
disagree.

**Core is the default home of a rule, not an option to offer** (maintainer,
2026-12-07: "the app no longer gets duplicated code everywhere and shared code
in core happens by default"). See "Core by default" below.

**React and dawcore always behave the same** (maintainer, 2026-12-07: "React
and daw-core should always match behaviour"). Whether they should match is
never a question for the maintainer, and "keep the difference" is never an
option. See "The two editors always match" below.

This is the code-level sibling of the skill `state-ownership` (one owner per
piece of state) and of root `CLAUDE.md`, "One Owner per Exported Name".

## The two editors always match

- **A difference between the editors is a bug in one of them.** For every
  input a user or an app can give both (an attribute and its prop, a key, a
  pointer gesture, a value out of range, a missing theme or option), both
  editors take it or both refuse it, with the same result. Found in a design,
  a build, a review or an issue, the difference is fixed in the PR that found
  it; when it is outside that PR's subject, it is reported in the same message
  and filed as an issue of its own (root `CLAUDE.md`, "A bug found on the
  way"). It is never put to the maintainer as "should React do what dawcore
  does?". This is about React against dawcore; the two React providers follow
  the skill `design-proposals` ("One part for both providers").
- **Which behaviour both get is decided without asking, in this order:**
  1. a ruling of the maintainer on that question, on either side (grep the
     notes, skills and issue bodies for "(maintainer" and the input's name in
     both spellings, `barGap` and `bar-gap`, and search PR bodies for "The
     maintainer's choices"): the other side follows it. A ruling made before
     2026-12-07 that kept the two editors different is superseded by this
     rule (#977's "keep 30 (React) and 32 (dawcore)" is one): skip it, go on
     to step 2, and say in the report which ruling the change replaces. A
     ruling about how one editor corrects or reports a bad value (React's
     "clamp and warn" in `useResolvedViewOptions`; dawcore's "an invalid
     number draws its default", after the native elements) is not a ruling
     on which values are valid: where the two editors' correction rulings
     differ, steps 2 to 4 decide the valid range, and the correction of the
     editor whose range is chosen goes to both;
  2. the project's rules (root `CLAUDE.md`, the skills): refusing an input at
     the door rather than keeping a state that needs its own exceptions, the
     platform's guidance, WCAG and the ARIA patterns;
  3. the side that refuses an input it cannot draw or play correctly: dawcore
     refuses a negative `bar-gap` (it warns and draws the default, 0), so a
     negative `barGap` in React warns and draws 0 too, rather than drawing
     overlapping bars;
  4. otherwise (a default, a key, a gesture where neither side refuses): the
     behaviour already in core, else the one that follows a native element or
     the platform's guidance, else dawcore's, whose inputs follow the native
     elements (the maintainer's rule from #975, applied to every number
     attribute in #980). For the annotation lane height (dawcore 32, React
     30; #977's "keep both" is superseded), that is 32.

  Write the rule once, in core (below), and have both editors call it.

- **Only two things go to the maintainer:** a choice steps 1 to 4 do not
  decide (two rulings that answer the same question differently, or a new
  behaviour neither editor has), made for both editors at once; and the report
  afterwards of what changed in which editor ("Before telling the maintainer
  the two sides now share", below). Root `CLAUDE.md`'s rules for asking
  ("What goes to the maintainer, and how") do not make an alignment a
  question; a new shape of a public value that an alignment needs still goes
  to the maintainer before it is built, as that section says.
- **A question about one editor's behaviour is asked about both.** When a
  behaviour choice does go to the maintainer, the question states what each
  editor does now and offers only options that apply to both.

## Core by default

- **A rule is written in core from its first line, also when only one package
  needs it today.** A rule is anything that decides an answer without a
  framework: a validation (`ppqn` is a whole number from 1 to 2^53 - 1), a
  limit and its default (an annotation's minimum length, core's
  `MIN_ANNOTATION_DURATION`), a formula, a parser, a fetch policy, a media
  query and the system colours drawn under it, an error message's condition.
  Kept in a hook, a Lit element or an adapter, it is the copy the next package
  writes again. About tracks, clips, undo or loading, it goes in engine. The
  framework-free half of a feature that has its own `@dawcore/<feature>`
  package goes there, whether or not it needs a library: the spectrogram's FFT,
  colour maps and frequency scales in `@dawcore/spectrogram`, the MIDI parser
  in `@dawcore/midi` (root `CLAUDE.md`, "`@dawcore/*` Framework Split"; "Where
  the one implementation goes" below).
- **It is not a question for the maintainer.** A design message names the new
  export and its signature as part of the design. It does not offer "matching
  literals in each package", "keep it local for now" or "a separate PR to share
  it later" as an option: those are the weaker shape and are not offered
  (maintainer, 2026-12-07; the same principle as root `CLAUDE.md`'s "a weaker
  shape as the non-breaking option"). The maintainer rules on the name and the
  shape, not on whether it goes to core.
- **Every package, not only the two editors.** Copies can be in any package:
  transport, engine, playout, media-element-playout, `@dawcore/midi`,
  `@dawcore/wam`, as well as browser, ui-components and dawcore. Search all
  of `packages` ("How to find the twin" below) for the rule's condition, its
  message text and its literal.
- **Copies found are moved in the same PR.** When a change touches a rule and
  the search finds other copies of it, all of them move onto the core one in
  that PR; the rule's own tests move to core, and each package keeps a test
  through its own surface ("Moving code down changes its tests' home" below). A
  behaviour that differed between copies is made the same by "The two editors
  always match" above, and reported ("Before telling the maintainer" below). Not a follow-up issue, unless the move is too
  large for the PR (root `CLAUDE.md`, "Lows are fixed, not left"): then it goes
  to the maintainer with the reason, and into an issue of its own.
- **What stays out of core:** code that needs a framework, a component's own
  DOM, an audio engine or a runtime dependency (core has none:
  `packages/core/CLAUDE.md`), and a literal that only styles one view ("What
  stays separate" below). Split such code: the decision goes to core (or to
  the feature's `@dawcore/<feature>` package, above), the drawing or the wiring
  stays.
- **Parallel PRs that add core exports merge one at a time.** They all edit
  core's `src/index.ts` (or `src/utils/index.ts`), core's README export table
  and `CLAUDE.md`, `llm-reference.md`, `llms.txt` and the hand-written core
  peer floors of the packages that import the new names, and every merge
  publishes a new core prerelease. Between two such merges, merge `dev` into
  the next branch, resolve those files, and re-read the floors (skill
  `release`, "Hand-written peer floors").

## When to look

Before writing, and again in review of the final diff:

- **Any new or changed rule in any package.** Search all of `packages` for
  copies of it, then write it in core (above), before the first line of the
  change.
- **Any change to what a user or an app can observe in one editor.** Ask
  "does the other editor do this too?" before the first line. If it does, the
  change is to the shared code, or it creates the shared code.
- **A bug fix on one side.** Find the twin (table below) and run the same
  reproduction there. A twin that does not have the bug usually has the fix
  written inline: that inline fix is what to move down.
- **A shared rule over data each editor builds itself.** One function for both
  editors gives one result only when both hand it the same fields: list what
  each editor's loaders and builders write into the fields the rule reads
  (`editor.loadMidi()` and `loadMidiTracks` both name a track's clip after the
  track, or a split names the halves in one editor only).
  Compare the loaders, not only the call sites of the rule.
- **A literal that states a rule:** a key name, a default (`30`, `0.1`,
  `1024`), a threshold, a list of accepted values, an error message's
  condition. Rules are shared; a literal that only styles one view is not.
  A look both editors draw for the same state is a rule: how far an
  unavailable control is dimmed (core's `UNAVAILABLE_TRACK_BUTTON_SHARE`,
  `UNAVAILABLE_TRANSPORT_BUTTON_SHARE`) and where a ring sits
  (`TOGGLE_FOCUS_RING_OFFSET`) are numbers in core that both read; two
  literals for one state drift apart, and the editors stop matching.
- **A default restated in a destructuring or a property initializer**
  (`waveHeight = 80` in a component's props, `waveHeight = 128` on a Lit
  element's property): a public low-level part (ui-components' `Channel`, a
  dawcore inner element such as `<daw-waveform>`) keeps its own copy of a
  default the editors resolve elsewhere. Grep the value next to the prop
  name in every package, and import core's constant there too.
- **A message that names a refused value** (`got ${…}`, `' is invalid'`): core's `shownValue(value)`, never `String(value)` or a local helper. `String('0')` prints `0`, which reads as a valid number being refused, and `String({})` prints `[object Object]`. After adding or converting messages, sweep every package with a script, not a grep: collect the text of every `throw new …Error(…)` and `console.warn(…)` whose message refuses something (`got`, `must be`, `invalid`, `non-finite`, `is not a`) and list each interpolated or concatenated name that is not wrapped in `shownValue` (a grep for `got ${String(` misses `' values (' + start + ', '`, `JSON.stringify(value)` and a value quoted by hand, `'"' + String(kind) + '"'`). Two kinds stay as they are: a lookup that found nothing (an unknown id, which has the right type) and a message that echoes an attribute as written (`<daw-track kind="x">`). A file bundled on its own without core, such as `@dawcore/spectrogram`'s worker entry, keeps its message: a value import there adds a runtime import of core to the worker file. A test per site passes a STRING the site refuses: a numeric string can be valid (`drawnPixels('40')` is 40), and a number prints the same through both functions, so neither kills the mutant.
- **A function with no framework in its body** inside a React hook or a Lit
  element: no hook call, no `this`, no DOM of the component. It goes to core,
  or to its feature's `@dawcore/<feature>` package ("Core by default"),
  whether or not the twin has it yet.
- **A test file that imports only another package's function.** It is a copy
  of that package's tests: delete it, and keep in this package the tests of
  what this package adds (the list it builds, the order, the wiring).

## How to find the twin

| React                                                                                                                                                                                                                                             | dawcore                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `packages/browser/src/components/KeyboardShortcuts.tsx`, `hooks/usePlaybackShortcuts.ts`                                                                                                                                                          | `packages/dawcore/src/elements/daw-keyboard-shortcuts.ts`                                                            |
| `packages/browser/src/hooks/useAnnotationKeyboardControls.ts` (the keys of `WaveformAnnotationBoxes` and `AnnotationList`), `useAnnotationDragHandlers`; both editors' widget keys are core's `annotations/widgetKeys.ts` and `shortcutsFirst.ts` | `packages/dawcore/src/elements/daw-annotation-track.ts`, `daw-annotation-list.ts`, `interactions/annotation-drag.ts` |
| `packages/browser/src/hooks/useClipSplitting.ts`                                                                                                                                                                                                  | `packages/dawcore/src/interactions/split-handler.ts`                                                                 |
| `packages/browser/src/hooks/useClipDragHandlers.ts`                                                                                                                                                                                               | `packages/dawcore/src/interactions/clip-pointer-handler.ts`                                                          |
| `packages/browser/src/hooks/useExportWav.ts`                                                                                                                                                                                                      | `packages/dawcore/src/interactions/export-audio.ts`                                                                  |
| `packages/browser/src/components/TrackControlPieces.tsx`                                                                                                                                                                                          | `packages/dawcore/src/elements/daw-track-controls.ts` and the track control elements                                 |
| `packages/recording/src/hooks/`                                                                                                                                                                                                                   | `packages/dawcore/src/controllers/recording-controller.ts`, `interactions/recording-clip.ts`                         |
| `packages/spectrogram/src/` (React)                                                                                                                                                                                                               | `packages/dawcore/src/controllers/spectrogram-controller.ts`; both over `@dawcore/spectrogram`                       |

The table is a start, not the search. Search by what the code DOES, because
the two sides name things differently:

- the literal: `git grep -n -F "'Escape'" -- packages` (quote globs; root
  `CLAUDE.md`, "Searching");
- the user-facing word, in both spellings: `clipSplitting` / `splitting`,
  `additionalShortcuts` / `customShortcuts`, `linkEndpoints` / `link-endpoints`;
- the core helper one side already calls, and its wrapper: `git grep -n -w -e
matchesKeyBinding -e handleKeyboardEvent -- packages` lists every caller,
  and a side that calls neither has its own copy;
- for a rule, its condition and its message, across every package, not only
  the editors:
  - `git grep -n -F "isSafeInteger(ppqn" -- packages`
  - `git grep -n -F "forced-colors: active" -- packages`
  - `git grep -n -w clampToFullScale -- packages` (one helper copied into
    dawcore's and ui-components' peak rendering)

  A copy is often written another way (engine's `validPpqn` is
  `Number.isSafeInteger(value) && value >= 1`, which the first search misses;
  dawcore's is a number spec with a `rule`), so also grep the value's name next
  to `throw`, `warn` and `return null`.

- for a validity rule, the looser checks of the same value and the functions
  with none: a copy is often weaker than the rule, not a rewording of it
  (`positive(ppqn)`, `ppqn <= 0`, `isPositiveFinite(ppqn)` beside
  `isValidPpqn`), and a function that only computes with the value has no
  check at all (`snapToTicks` made a grid size from a fractional ppqn). Grep
  the value's name next to the generic checks, case-insensitive so that
  `isPositiveFinite(` matches too:
  `git grep -niE '(positive|finite)[a-z]*\(ppqn|ppqn *(<=|>=|<|>) *0' -- packages`.
  Copies are also negated (`!(sampleRate > 0)`) and split over lines
  (`Number.isFinite(data.duration) &&` with `data.duration >= 0` on the
  next): grep the value's name next to `> 0` and `>= 0` and read each hit's
  whole condition.
  Then RUN every public function that takes the value with an input only the
  rule refuses (ppqn 1.5): one that still gives a result (a grid, a line, a
  size) has a copy of its own, written or missing.

An empty result for something both editors plainly do means the search is
wrong, not that the twin is missing.

## Where the one implementation goes

| The logic is                               | It goes in                                                  | Examples there now                                                                                                                                                                                  |
| ------------------------------------------ | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| framework-free and needs no audio engine   | `@waveform-playlist/core`                                   | `keyboard.ts`, `shortcuts.ts` (the built-in keys and `bindShortcuts`), `annotations/boundaries.ts`, `mixerGesture.ts`, `clipFades.ts`, `panStage.ts`, `utils/meterLevels.ts`, `effects/registry.ts` |
| about tracks, clips, undo or loading       | `@waveform-playlist/engine` (the arrangement)               | move, trim, split, the mixer setters                                                                                                                                                                |
| a framework-free half of a feature package | `@dawcore/<feature>` with the React wrapper depending on it | `@dawcore/spectrogram` (`@dawcore/midi` is framework-free with no wrapper)                                                                                                                          |

- **A shared formula takes the unit each editor keeps its state in.** Write it
  unit-free and let each side pass its own: core's `endlessTimelineEnd` gets
  seconds from React, whose zoom is anchored in seconds, and pixels from
  `<daw-editor>`, whose zoom keeps the scroll position in pixels. A width
  computed in seconds can land a hair under its pixel (2399.9999…) and a
  floor drops a pixel: snap the result to whole pixels on the side that
  computes in seconds.
- **Data plus one small function, not a framework.** Shared keys are a
  set of bindings per action (`ShortcutBindings<action>`) and `bindShortcuts(bindings, handlers)`; each
  editor still owns its handlers and its listener. The remap is shared too
  (`remapBindings`): both editors take the same maps under the same names.
- **No re-export to save an import** (root `CLAUDE.md`, "No Cross-Package
  Re-Exports"): both editors import the name from the package that owns it.
- **A new export is public API.** Name it in the design message, check the
  name is free in every package (`oneOwnerPerExport.test.ts` scans them), and
  add it to `website/docs/llm-reference.md` and the owner package's notes.
- **Moving code down changes its tests' home.** The rule's tests go with it
  (core); each editor keeps a test that presses or calls through its own
  surface, so a copy written back inline fails there.
- **What is drawn and what is heard read one formula, not two that agree.**
  A default shared as a constant still drifts when the view draws its own
  curve: the fade overlay drew `log10(1 + 9p)` and `x²` while the players
  scheduled `ln(1 + 10x) / ln(11)` and a ramp from 0.001. Core's
  `fadeGainAt` is the gain the players schedule, at the clip's gain, and
  the drawing, every exported curve generator and the scheduler's own rules
  (one predicate for "an exponential fade plays as a line") read it.
- **A drift test fails when either side holds a literal.** Tests that mean
  "the default" assert the constant (`DEFAULT_FADE_TYPE`), never its value:
  with the value written out, changing the constant fails them whether or
  not a side follows, which hides the side that does not. Check it two-sided:
  set the constant to another value, rebuild, then put the old literal on
  one side at a time; each side must fail its own test, and only the test
  that pins the ruling may fail with the constant changed alone.

## What stays separate

- Rendering and lifecycle: a React component and a Lit element that draw the
  same thing are two implementations by design. Share what they compute, not
  what they render.
- Nothing a user or an app can observe stays separate: two defaults that
  differ are made one by "The two editors always match" above (the
  annotation lane height, dawcore's 32 and React's 30, became core's
  `DEFAULT_ANNOTATION_LANE_HEIGHT`).
- Descriptions and other drawn text: each editor passes its own (skill
  `translatable-strings`).

## Before telling the maintainer the two sides now share

Merging two copies picks one behaviour for both, by "The two editors always
match" above. List where the copies differed (each input, what each side did,
and which step of that list chose the result) in the report to the
maintainer: it is a report, not a question. Every difference is a behaviour
change for one editor, and it needs a line in that editor's upgrade notes
(`website/docs/react/upgrading.md`, or "Upgrading" in
`packages/dawcore/README.md`) and in the changeset.
