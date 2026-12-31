---
name: accessibility
description: Use when building, changing or reviewing anything a user operates or perceives in packages/ or website/src - a button, toggle, slider, select, dialog, tooltip, menu, focus ring, theme colour, drag interaction, keyboard shortcut, live announcement, time readout or canvas - when writing a PR that touches one, when asked whether something meets WCAG, when filing or reviewing an accessibility issue, or when planning accessibility tests (screen reader, keyboard, zoom, voice control, forced colours, axe).
---

# Accessibility

The target is **WCAG 2.2 AA**, the level the GOV.UK Design System aims to
meet. The sources are the GOV.UK Design System, the USWDS accessibility tests,
the WCAG Understanding pages and the WAI-ARIA Authoring Practices (APG); their
addresses are in [References](#references). Quote a criterion from its
Understanding page, with the URL, not from memory.

Before filing or reporting a finding, search the open issues:
`gh issue list --label accessibility --state open`. A finding on a subject
that has an issue goes into that issue's body.

Neither design system covers toggle buttons, canvas, drag alternatives or
keyboard shortcuts (USWDS's range slider does cover a spoken value). For those, use the APG
pattern and the WCAG Understanding page.

## When a finding contradicts a recorded decision

Before reporting a finding, or building a fix for it, search the decisions:
`packages/*/notes/`, the package `CLAUDE.md` files, `packages/dawcore/COMPONENTS.md`,
`docs/specs/web-components-migration.md` ("Accessibility"), and the open issue
the behaviour belongs to. If the behaviour you would change is written there
as a decision, the finding is **a question to the maintainer**, not a defect
and not a fix. Put it as: the decision (file and line), the source that argues
against it (its URL, with the criterion), and what a user
experiences. Example: Space on a focused clip plays
(`packages/react/notes/selection-and-shortcuts.md`); the APG listbox pattern
gives Space to selection. That goes to the maintainer as a question. A decision recorded in an open issue body counts too: #726 decided
how the transport buttons hold focus.

## Rules for this editor

| Part                                             | Rule                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | WCAG                  | Source                                                     |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ---------------------------------------------------------- |
| Toggle (mute, solo, loop, arm)                   | A native `<button>` with `aria-pressed`. The name does not change with the state. The other pattern is a label that names what pressing does, with no `aria-pressed`: the Play/Pause button #726 decided (`PlayPauseButton`, `<daw-play-pause-button>`; unavailable, `aria-disabled`, while a press would not play: `canPlay`, before the first ready, #1203, and during a take, which only Stop ends; `<daw-record-button>` too, except during a take). Do not mix the two on one button.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 4.1.2                 | APG button pattern                                         |
| Unavailable button                               | `aria-disabled="true"`, not `disabled`, for a button unavailable because of state or because of the app's own `disabled` prop. It ignores activation, its click does not bubble, focus stays on it, and Space and Enter on it go to the shortcuts (core's `activates()` treats it like `disabled`). A press that began while it was unavailable does nothing either, also when it is available before the release (maintainer, 2026-12-24). Decided in #726: core's `stopUnavailablePresses` stops it, in React through the `ui` entry's `stopUnavailableClicks` ref, in dawcore through `ignoreUnavailablePresses` in the element's constructor; a dawcore host also gets `:state(unavailable)`. Saying why a button is unavailable is open: #1105 (needs a design). Native `disabled` stays on selects and checkboxes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | 2.4.3, 4.1.2          | GOV.UK button, USWDS button                                |
| Per-track control                                | The name includes the track and starts with the visible word: `Mute, Vocals`. dawcore's naming order is in `packages/dawcore/COMPONENTS.md`. Ten controls all named "Mute" cannot be told apart in a screen reader's list.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | 2.4.6, 2.5.3          | WCAG label-in-name                                         |
| Icon-only button                                 | The name comes from an `aria-label` prop with an English default (skill `translatable-strings`). The icon gets `aria-hidden="true"`. `title` is only a last-resort name (used when nothing else names the element) and does not appear on keyboard focus or touch. A `title` prop (skill `translatable-strings`) is fine as an extra hint; text a user needs goes in the name or a real tooltip (next row).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 1.1.1, 4.1.2          | USWDS icon tests                                           |
| Tooltip                                          | Appears on hover AND focus. Dismissible: Escape closes it without moving hover or focus. Hoverable: the pointer can move onto it without it closing. Persistent: it stays until hover or focus leaves, the user dismisses it, or its information is no longer valid. Nothing essential only in a tooltip.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 1.4.13                | USWDS tooltip tests                                        |
| Slider (volume, pan, rate)                       | A native `<input type="range">`. Give it `aria-valuetext` when the raw number is not what a person says ("75%", "Left 30", "Centre", "1:05 of 3:20"). `min`/`max` match the visible limits. One drag or one held key is one undo step (`createMixerGesture`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 4.1.2, 1.3.1          | APG slider, USWDS range-slider tests                       |
| Focus ring                                       | One ring in both editors (maintainer, 2026-12-29): a solid `outline` 3 px wide (core's `FOCUS_RING_WIDTH`) in the theme's text colour, on `:focus-visible`; never the browser's own, which WebKit paints at 1.5 to 1.8:1 on dark controls and on clips. No theme key for the ring. React: `focusRing()` / `insetFocusRing`; dawcore: the rings in `styles/track-button-look.ts`; a control of the `annotations` or `spectrogram` entry writes the outline with core's numbers. Outside the control, 2 px off it (`TOGGLE_FOCUS_RING_OFFSET`), since a fill can be the ring's colour; inside (`INSET_FOCUS_RING_OFFSET`) where a parent with `overflow: hidden` would clip it. A dawcore control with a fill of its own that a page places anywhere (transport buttons, `<daw-time-format>`, `<daw-clip-controls>`) has it inside, in `currentColor` without its alpha (a hover and an unavailable button dim the word through it): nothing ties `--daw-controls-text` to the page. On the timeline (clip, annotation box, scroll area) it has a 1 px black or white edge on each side (maintainer, 2026-12-29; core's `edgedFocusRingCss`), in a box over the content, which would cover an outline of the element itself; an item can be narrower than its ring, so the ring is then wider than the item and is not clipped by it, and a focused clip's name moves off the ring. In forced colours `FORCED_SYSTEM_COLORS.focusRing`, and `CanvasText` on a button at the strip's edge, beside the selected track's mark of the same colour; `!important` on a control an app can restyle. A button that is unavailable for now (`aria-disabled`, it keeps focus) is dimmed through its colours, never an `opacity` on itself, which fades the ring too; the page's content in it (React children, dawcore `::slotted(*)`) gets an opacity of its own at the same share, in the button's full colour so `currentColor` content is not dimmed twice (maintainer, 2026-12-14); in forced colours `GrayText` is the dimming and that opacity is 1. The track buttons and track sliders of both editors take core's `UNAVAILABLE_TRACK_BUTTON_SHARE` (the track buttons that can be unavailable: React's Mute, while a take records onto its track, and the reorder rail's move buttons, as Solo and the remove button have no unavailable state; dawcore's Mute, Solo, remove, move and grip), the transport buttons `UNAVAILABLE_TRANSPORT_BUTTON_SHARE`. Never a `box-shadow` alone, which forced colours remove. A focused control is not hidden under a sticky header or panel. | 2.4.7, 1.4.11, 2.4.11 | GOV.UK focus states, modern-web-guidance (`accessibility`) |
| Colour and state                                 | Text at least 4.5:1, control borders, thumbs and pressed fills at least 3:1, in BOTH themes. Colours come from the theme (`wfpl-theme.ts`, dawcore's `--daw-*` properties), never a literal in a component (#818). State shown by more than colour: a muted button and an armed button both red differ by text or fill shape, and the difference survives forced colours. A toggle that is on is a solid fill with the word in another colour (Mute, Solo, dawcore's Record during a take, `LoopButton`: `BaseControlButton` with `aria-pressed` outlines the one that is off). Its rules for a state are written `&:where([aria-pressed='false'])`, so they weigh what the button's own rules do: an app's class still wins, and the forced-colours grey of an unavailable one does too.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | 1.4.3, 1.4.11, 1.4.1  | GOV.UK colour                                              |
| Target size                                      | Each pointer target at least 24×24 CSS px, or a 24 px circle centred on it intersects no other target and no other undersized target's circle. The track controls of both editors take core's `MIN_TARGET_SIZE` as their own box, not as a `::before` around a smaller one, and `e2e/target-size.spec.ts` measures the box, what a press hits over it and what the panel cuts: axe passes a small target with free space around it. The clip header is one target high in both editors (core's `DEFAULT_CLIP_HEADER_HEIGHT`). An annotation box's edge handles are core's `annotationHandleWidth`: 24 px in a box with room for two and a body between them, narrower in a shorter one. A clip's trim handles are 8 px for a mouse, and the clip panel's buttons do the same: 2.5.8 accepts an equivalent control on the page.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | 2.5.8                 | WCAG target-size-minimum                                   |
| Drag (clip move/trim, reorder, scrub, selection) | Another way with a single pointer that is not a drag: buttons, a click, or a time field. A keyboard path alone does not meet 2.5.7. Track reorder (grip + "Move track up/down") and the clip panel (`<ClipControls>`, `<daw-clip-controls>`) are the precedents. A dnd-kit activator must not announce keyboard instructions that no sensor supports.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 2.5.7, 2.1.1          | WCAG dragging-movements                                    |
| Keyboard shortcut                                | A built-in key that is a printable character (`s`, `0`, `[`) is off until the app turns its group on, and remappable through core's `DEFAULT_*_SHORTCUTS` and the `<KeyboardShortcuts>` / `<daw-keyboard-shortcuts>` remap props, so an app can give its users a way to turn the key off or remap it (2.1.4 asks for a mechanism the user has; the props alone are the developer's). Otherwise the key works only while its widget has focus: the annotation keys (arrows, Home, End, Enter, Escape, `[` `]` `{` `}`) act only while focus is in the annotation lane (a `listbox`) or list (a `grid`), in both editors, and each widget handles its own key presses (core's `annotationWidgetAction`). Shortcuts yield to the focused control (`keyBelongsToFocusedControl`).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | 2.1.4                 | WCAG character-key-shortcuts                               |
| Focus after a removal                            | The focus of a removed item goes to the next item, else the previous one, else the widget or the timeline, never to `<body>` (2.4.3); only when it was in the removed item. Core's `focusAfterRemoval`; for rows of controls `createRowFocus`, which finds the same control by its spoken name. The arrival selects nothing, and a key still held from the removal does nothing there. A button whose repeat does harm (it removes, adds, exports, downloads, starts something or flips a toggle) passes its `keydown` to `ignoreHeldEnter`, on the button or on a container of such buttons; a step (zoom, skip, move) goes on repeating. A menu or popup that closes on Escape or after a choice gives the focus back to the button that opened it, before it leaves the page; one closed by a press outside does not take it from what was pressed.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Announcement                                     | A result the user did not move focus to (export done, split, load failed) goes to a live region. The region is in the DOM before the message arrives: one polite and one assertive region per editor. No "Loading…" and nothing per frame. A time readout that changes during playback is `role="timer"` or `aria-live="off"`, read when the user asks. `assertive` only for failures. Both editors have this: a new message is an entry of core's `AnnouncementText` said through its announcer, never a live region of a component's own. A message is held 150 ms so that a focus change does not cut it off, and nothing is said into the microphone of a running take.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | 4.1.3                 | WCAG status-messages, APG alert                            |
| Canvas (waveform, ruler, piano roll)             | `aria-hidden`. Information only the canvas shows (clip bounds, selection, position) also exists as text or a control.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | 1.1.1, 1.3.1          | —                                                          |
| Motion                                           | Animated reorder and scroll follow `prefers-reduced-motion`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | 2.3.3                 | —                                                          |
| Scroll area                                      | `role="region"` with a name the app can supply, and a name of its own for each view on a page (axe `landmark-unique`; an `aria-label` with no role is `aria-prohibited-attr`). `tabindex="0"` only while it overflows on an axis it scrolls (core's `timelineTabIndex`; React's area counts the width only, its `overflow-y` is hidden), else `-1`, so focus kept by a shrinking area is not lost. Browsers differ without it: Chromium stops on a scroller only while nothing in it is focusable, Firefox on every overflowing one, WebKit on none; `tabindex="0"` never adds a second stop. The ring is a box beside the area, over the tracks (row "Focus ring").                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Shadow DOM (dawcore)                             | A native control inside the shadow root, with `delegatesFocus` on the host; an element with a text field and buttons gets a `focus()` of its own instead (WebKit gives a pressed button no focus and would give it to the field, whose `blur` then never comes). Check names and states in the accessibility tree, which shows what crosses the shadow boundary.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | 4.1.2                 | modern-web-guidance                                        |

## Acceptance criteria go in the PR text

Every PR that adds or changes something a user operates or perceives has an
acceptance-criteria table in its description. That is the checklist for the
review, and it stays for the next change to the same part (GOV.UK asks the
same of its contributors). For each row, give the criterion and the status:

- **run**: checked with the named tool, and what it showed.
- **read**: checked in the source only.
- **app**: can only be checked in an app that renders the part (USWDS calls
  these "conditional"); the docs say what the app must do.
- **not run**: needed but not done, with the reason (for example, no Windows
  machine for NVDA).

The table has one row per line below. A line that does not apply says why.

```markdown
| Check                                                                                              | WCAG                           | Status |
| -------------------------------------------------------------------------------------------------- | ------------------------------ | ------ |
| General: text contrast ≥ 4.5:1, both themes                                                        | 1.4.3                          |        |
| General: borders, thumbs, pressed fills, focus ring ≥ 3:1                                          | 1.4.11                         |        |
| General: state not shown by colour alone                                                           | 1.4.1                          |        |
| General: every pointer target ≥ 24×24 px or spaced                                                 | 2.5.8                          |        |
| Zoom: usable at 200% text size and at 400% zoom (1280 px wide)                                     | 1.4.4, 1.4.10                  |        |
| Keyboard: every action reachable and operable, no trap                                             | 2.1.1, 2.1.2                   |        |
| Keyboard: focus visible, in a sensible order, not hidden under other content                       | 2.4.7, 2.4.3, 2.4.11           |        |
| Keyboard: shortcuts yield to the focused control; new character keys off by default and remappable | 2.1.4                          |        |
| Screen reader: role, name and state or value announced                                             | 4.1.2                          |        |
| Screen reader: changes announced without moving focus                                              | 4.1.3                          |        |
| Voice control: the visible word is in the name ("click Mute")                                      | 2.5.3                          |        |
| Pointer: a single-pointer way that is not a drag                                                   | 2.5.7                          |        |
| Forced colours: focus ring and states still visible                                                | — (GOV.UK tests display modes) |        |
```

## Tools

- **Playwright** (`@playwright/test` 1.65): `getByRole(role, { name, exact: true })`,
  `toMatchAriaSnapshot` for roles and names, `boundingBox()` for target size,
  `emulateMedia({ forcedColors: 'active' })`, and `reducedMotion`. In headless
  Chromium the forced-colours emulation also applies the forced palette:
  `box-shadow` reads `none` and the author's background is replaced. Add the
  feature tag `@accessibility` next to the test's one surface tag
  (`{ tag: ['@react', '@accessibility'] }`); `accessibility` already lists
  every React route, because the axe spec opens them all (skill
  `e2e-playwright`).
- **A thin mark gets lost in forced colours.** A 2 px `Highlight` line beside
  the `CanvasText` borders the palette draws is hard to tell from them: make
  the mark wider there (the selected track's bar is 6 px, 4 px otherwise), and
  look at a screenshot.
- **`aria-current` is in neither `ariaSnapshot()` nor the DevTools protocol's
  accessibility tree.** A test reads the attribute; to see it in the tree, open
  `chrome://accessibility` in a full Chromium (`channel: 'chromium'`).
- **A canvas is not changed by forced colours:** it keeps the author's
  colours on the forced background. Draw in system colours (`CanvasText`)
  while `matchMedia(FORCED_COLORS_QUERY)` (core) matches, and redraw on its
  `change`: the waveform, piano-roll and ruler canvases of both editors and
  dawcore's grid do, with the colour from core's `FORCED_SYSTEM_COLORS` (one
  entry per part, shared by both editors). The spectrogram's canvases and
  `SpectrogramLabels` keep their colours: the colours are the data. In
  Chromium a canvas `fillStyle` of `CanvasText` or `GrayText` resolves to the
  forced palette (`AccentColor` does not). Measure it by sampling the
  canvas's pixels under `emulateMedia({ forcedColors: 'active' })`.
- **A decoration drawn as a `background-image` that is not a `url()`** (a
  gradient, such as `BaseSelect`'s arrow) is dropped in forced colours: its
  computed value is `none`. An SVG data-URL image is kept, but it is a
  document of its own, where `var()` and `currentColor` do not resolve, so it
  cannot follow a theme written in CSS variables. `BaseSelect` draws its arrow
  with gradients and opts out in forced colours, redrawing the arrow in
  `CanvasText`. Inside such an opt-out block, restate every state the base
  rule styles. `:focus` colours the border: a plain declaration in the block
  loses to the base `:focus` rule's higher specificity, and with
  `forced-color-adjust: none` the theme's colour then shows. The same for a
  variant class: a forced `.line` rule loses to the base `.line.major` rule,
  so the forced block restates each variant (`.line.major` with its own
  `border-left`). `:disabled` dims
  with `opacity`, where forced colours want `GrayText` at full opacity. Check each state
  under `emulateMedia({ forcedColors: 'active' })` (`e2e/forced-colors.spec.ts`,
  "Forced colours: React select").
- **An element whose background is the mark** (a playhead line, a selection
  or loop shade) disappears in forced colours: the browser gives its
  background the page colour and keeps only the author's alpha. Opt it out
  with `forced-color-adjust: none` and a system colour from
  `FORCED_SYSTEM_COLORS` in an `@media ${FORCED_COLORS_QUERY}` rule
  (`unsafeCSS` around it in Lit); a colour in an inline style wins over that
  rule, so keep it in the stylesheet. On a control an app can give colours of
  its own (a class, `::part()`) the forced colours are `!important`: after the
  opt-out the app's rule shows, and no selector weight is safe from a longer
  one. The `GrayText` of an unavailable button too, which opts out of nothing:
  the browser forces the app's colour to that of an available one. Not the
  rules for the app's own content (`> *`, `::slotted()`). One test in each
  editor's package holds this (`forcedColorsOutweighApp`,
  `forced-colors-outweigh-page`): a new control goes into its list. Chromium does not force the `fill` of
  an SVG `path` (its computed `fill` keeps the author colour); a stylesheet
  rule wins over the `fill` attribute, so both editors' fade drawings set
  `fill: GrayText` with `fill-opacity` core's `FORCED_FADE_FILL_OPACITY`
  there, plus a second path along the curve stroked 1 px `GrayText`. The
  line's `vector-effect: non-scaling-stroke` goes in the normal rule, not only
  the forced one: in a viewBox stretched with `preserveAspectRatio="none"` a
  stroke without it is scaled with the box and is not 1 px. A see-through fill of a system colour is under 3:1 against the
  page (30 % `Highlight`: 1.6 to 1.75), so the edges carry the contrast, and
  two marks of one colour differ by shape (the selection's edges solid, the
  loop region's dashed). Chromium's emulation paints `Highlight` at 0.8
  alpha: measure rendered pixels, not the computed colour. The pixel it
  leaves depends on what is under it (a ring over a `CanvasText` thumb is
  not the pixel of `Highlight` over the page), so count against a reference
  element painted the same way: a `Highlight` border over a `CanvasText`
  background for a slider thumb's focus ring (`e2e/forced-colors.spec.ts`,
  "focused slider thumbs"). A computed style read of a
  `::-webkit-slider-thumb` does not follow `:focus`, so a ring is measured
  on a screenshot too.
- **A pressed toggle (Mute, Solo) is a fill in forced colours too**, or it
  looks like an unpressed one: opt it out and give it
  `FORCED_SYSTEM_COLORS.pressedFill` / `pressedText`, also in its `:hover`
  state. The forced block also sets
  `outline: 2px solid` `focusRing` with an `outline-offset` (1 px): the ring
  is the fill's colour, and only the gap of page colour between them tells
  them apart. An outside ring reaches offset + width past the button, so two
  buttons closer than that (React's touching Mute and Solo) get a ring over
  the neighbour's edge. Without `forced-color-adjust: none` Chromium keeps
  the computed system colours (a style read looks right) but paints its
  forced-colours backplate (`Canvas`) behind the text, so a `HighlightText`
  word vanishes on its own colour (white on white, black on black). Test the
  word on a screenshot of its own box: the share of glyph pixels and of fill
  pixels in it (`e2e/track-button-pressed-contrast.spec.ts`, `wordPixels`);
  a box that is all backplate has no fill.
- **A focus ring at `outline-offset: 0` is drawn on the control's edge, over
  its fill,** which can be close to the ring's colour (a pressed toggle, a
  hover that is a solid fill). Off the fill it borders what is around the
  control: measure each filled state, pressed and under the pointer.
- **Measure a ring in WebKit too, on a screenshot.** The computed
  `outline-color` of an `auto` ring is not the colour the browser paints, and
  the engines paint different ones: a ring that passes in Chromium can be under
  2:1 in WebKit. `e2e/focus-ring.spec.ts` runs in Chromium, so it also refuses
  an `auto` outline on a control.
- **"No ring in Safari or Firefox" can be the way the focus got there.** After a
  click on a button and then any key, Chromium matches `:focus-visible` and
  Firefox does not; WebKit gives a clicked button no focus at all (run in
  Playwright's engines). Tab passes over buttons in WebKit, and Option+Tab
  reaches them (run there too); Safari's setting "Press Tab to highlight each
  item on a webpage" changes that (from Safari's settings, not run). Ask which
  keys were pressed and which address was open, before reading the CSS.
- **A hover never lowers the control's `opacity`.** An opacity on the
  element fades its outline too, so a focused control under the pointer (a
  hover at 0.8) loses its ring. Change the colour or the fill instead
  (`color-mix(in srgb, X 80%, transparent)`). A control faded at rest by an
  opacity (`TrackMenu`'s button) returns to 1 on `:focus-visible`; dimming
  it through its colour is better (`CloseButton` is a solid
  `textColorMuted`).
- **A mark drawn over the waveform (a trim handle's line) is drawn alone,
  with no see-through band beside it, and measured against every colour a
  clip draws on its inner side (the outer side borders the row, the grid or
  the next clip, and is not held to 3:1):** both waveform colours, selected or not, the played part (`waveProgressColor` over the bars), the
  clip header over its row and over a piano roll, the piano roll's
  background and notes. One colour reaches 3:1 against a dark and a light
  colour only when they are about 9:1 apart or more, and in luminance on
  opposite sides of it; when they are not, the theme's colours are moved
  apart (the `ui` entry's `themeContrast.test.tsx`, dawcore
  `clip-boundary-colours.test.ts`). Data-driven shades cannot be covered: a
  spectrogram's colour map, and piano-roll notes faded by velocity (an
  opacity from 0.3), run through every value between their ends.
- **The playhead is the mark that has an edge:** it crosses everything a view
  draws, so no single colour serves, and it has a solid 1 px black or white
  edge on each side (core's `playheadLook.ts`; `playheadEdgeColor`,
  `--daw-playhead-edge-color`). Judge such a pair by the better of its two
  tones against each background. The pair is 3:1 against every colour only
  when line and edge are 9:1 apart; the default line colours are kept
  (maintainer, 2026-12-24, #1342) and are 4.8:1 to 7:1 from black, so a
  selection in `<daw-editor>` (2.65:1 and up) and some spectrogram shades stay
  under 3:1. Measure a thin line on a whole device pixel: between two it has
  about half its contrast. For a zoom of 1.25 or 1.5 start Chromium with
  `--force-device-scale-factor` and `viewport: null`: Playwright's
  `deviceScaleFactor` blurs edges that a real zoom draws sharp. Check Firefox
  too (the `layout.css.devPixelsPerPx` preference, in the real editor and at
  many positions): it blurs one side of an outline that Chromium draws sharp.
- **A quieter text is a solid colour, never an `opacity`.** An opacity mixes
  with whatever colour the text inherits, so a control placed on a page takes
  the page's text colour and its ratio with it. A muted colour computed from
  the theme (`color-mix(in srgb, text 70%, background)`) keeps 4.5:1 only
  while the text has enough to spare: on a light ground a text under about
  11:1 can give a mix under 4.5:1, so the docs tell such a page to check the
  muted property and set it. Compute the ratio of the mix for the palettes
  you document, light and dark.
- **chrome-devtools MCP**: the accessibility tree (`take_snapshot`) and
  `lighthouse_audit` (skill `browser-probes`).
- **Measuring a rendered control** (contrast, ring, size):
  - Read computed styles after the transition: the React buttons animate
    their colours over 0.15 s, so a read straight after focusing or hovering
    gives the colour halfway. Wait for every `CSSTransition` in
    `document.getAnimations()` to finish (a parent's `:focus-within`
    opacity fades in too).
  - Measure a focus ring as the pixels it changes: a screenshot with the
    ring, then the same after a rule that hides it (the outline, and on the
    timeline the box that holds the ring) injected into the focused element's root (the document, or the
    shadow root for a dawcore control), and count the pixels whose contrast
    between the two shots is 3:1 or more. Require them to cover a share of
    the control's perimeter (one and a half px of ring per px of it in `e2e/focus-ring.spec.ts`),
    and report the median of those pixels; a median over every changed
    pixel mixes in the antialiased edge. This counts what is visible against
    whatever is under the ring (a fill, a halo, the page) with no reference
    colour, in forced colours too.
  - Composite a translucent ring or fill over the colour behind it before
    computing the ratio. When several layers are stacked (a tint over a
    translucent header over a row), sample the rendered pixel instead: take
    a `page.screenshot()`, draw it into a canvas in the page and read
    `getImageData` (no PNG decoder is installed), at a point inside the
    viewport and off any text or waveform.
  - Measure on an example page or a Storybook story (Storybook's decorator
    supplies the theme). A component mounted with no `ThemeProvider` (a bare
    test mount) renders `undefined33` as an invalid colour.
  - dawcore controls are inside shadow roots: walk `shadowRoot` to reach the
    native `<button>` or `<input>`.
  - A role or landmark is read from the accessibility tree
    (`locator.ariaSnapshot()`), not from the markup: a `<header>` inside
    `<main>` is not a banner.
- **axe** (`@axe-core/playwright`): `e2e/axe.spec.ts` runs it on the
  example pages, as GOV.UK does on every example of every component and USWDS
  on every Storybook story: every Docusaurus example page (`react`'s routes
  in `e2e/areas.ts`, which a unit test keeps equal to the page files), in the
  light and the dark colour scheme, and every `examples/dawcore-native` page.
  The examples on other dev servers (dawcore-tone, dawcore-wam, react-starter,
  media-element-player) are not scanned.
  `e2e/axe-known.ts` holds the violations the pages still have, if any, each against
  its open issue, matched by rule, page and, where given, CSS selectors and
  (for contrast) the colour pairs axe reports. The test fails on a violation
  no entry matches, and on an entry, or one of its selectors or pairs, that
  matches nothing on a page it names: a PR that fixes an issue removes what
  it fixed, and a new page with an old violation is added to that entry's
  `pages`. Add an entry only for an issue that describes the violation
  (search the open issues first), with selectors as narrow as the defect.
  An entry covers a kind of failure on a page, not each element: another
  instance of a listed defect on a listed page passes. Only violations fail;
  the results axe asks a person to review (`aria-label` on a span, the
  scroll area on several pages) do not.
  axe judges the page it gets: Playwright's Desktop Chrome device reports
  Windows, so the docs search hint reads `ctrl`, which axe judges, where macOS
  shows `⌘`, which axe puts under review. It judges the state on load only:
  scan an opened dialog, a bypassed effect or an error line by hand, or in
  the page's own spec (`e2e/effects.spec.ts`, the FX dialog). Text over any
  gradient goes under review, one of zero width too, and hides both its
  contrast and `link-in-text-block`: the spec takes the site's link gradient
  off first. It does not find a faint or
  missing focus ring, state shown by colour alone, drag without an
  alternative, missing announcements, focus lost after a removal, or ten
  controls with one name. A known entry that stops reporting after a change
  to the page's content is not a fix: axe skips `scrollable-region-focusable`
  for a scroll area whose only content is empty elements, so an empty editor
  whose scroll area held canvases (which axe counts as content) and now holds
  only the timeline grid's empty line elements passes while nothing in it is
  focusable. Take the page out of the entry and
  write in the issue that the defect is still there. Automated tools find about 30% of issues (GDS
  study, cited in GOV.UK's accessibility strategy): a clean axe run is never
  the whole table.
- **Not available to an agent**: speech output, voice control, Windows High
  Contrast and NVDA. VoiceOver with Safari is on the maintainer's Mac. Write
  those rows as `not run` or as a step for the maintainer, never as passed.

## Common mistakes

- Building a control and checking only its ARIA. The visual rows (contrast,
  focus ring, target size, forced colours) are left out unless the table is
  filled in.
- Copying an existing control's styles as the convention. Today they fail:
  theme colours (#818). Build
  the new control to the rules and leave the old ones to their issues.
- An ARIA state on a role that does not take it: `aria-selected` is allowed
  on `gridcell`, `option`, `row`, `tab` and the roles that inherit it
  (`columnheader`, `rowheader`, `treeitem`), not on `group` or `listitem`;
  and `aria-pressed` makes any button a toggle. Check both "Used in Roles"
  and "Inherits into Roles" in WAI-ARIA 1.2 (References) before writing it.
- A test plan with keyboard and screen reader but no zoom, voice control or
  forced colours.
- Reporting a recorded decision as a bug and offering a fix (section above).
- `title` used as the only name, or the only place for text a user needs.
- An `aria-live` region added at the moment of the message: screen readers miss
  it. `role="alert"` is the exception: draw it only while it has a text, since
  VoiceOver's cursor stops at an empty one.
- The same text again in one live region: in Chrome, VoiceOver does not say it
  when it is the last text the region had, also when the region was empty in
  between (heard 2026-12-25; in Safari it does). Core's announcer ends a repeat
  in a no-break space; a component's own alert is a new element each time.
- "Not spoken" after one silent step: skill `voiceover-checks` says how to
  listen from a terminal and what else can look like silence.
- Announcing the playhead every frame, or "Loading…".
- A keyboard path offered as the answer to 2.5.7.
- A literal English `aria-label`: skill `translatable-strings`. Changing an
  existing English default breaks e2e `getByRole` names.
- A fix in one editor only: skill `shared-code`. dawcore's track controls are
  the more complete side (names with the track, `aria-pressed`, `aria-valuetext`).
- A focus rule tested only with `element.focus()`. After a real Tab or click
  the browser runs the microtasks between `blur` and the new focus, with the
  focus on `<body>`; `element.focus()` never shows that state. Code that reads
  the focus after a `blur` looks at `relatedTarget` too, and its e2e test moves
  the focus with `page.keyboard.press('Tab')` and with a click (#1115).

## References

### WCAG 2.2

- [WCAG 2.2](https://www.w3.org/TR/WCAG22/), the normative text.
- [Understanding WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/): one page per criterion; its Intent section says what passes, what fails and the exceptions.

| Criterion                           | Understanding page                                                                                        |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 1.4.1 Use of Color                  | [use-of-color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)                             |
| 1.4.3 Contrast (Minimum)            | [contrast-minimum](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)                     |
| 1.4.11 Non-text Contrast            | [non-text-contrast](https://www.w3.org/WAI/WCAG22/Understanding/non-text-contrast.html)                   |
| 1.4.13 Content on Hover or Focus    | [content-on-hover-or-focus](https://www.w3.org/WAI/WCAG22/Understanding/content-on-hover-or-focus.html)   |
| 2.1.4 Character Key Shortcuts       | [character-key-shortcuts](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html)       |
| 2.4.7 Focus Visible                 | [focus-visible](https://www.w3.org/WAI/WCAG22/Understanding/focus-visible.html)                           |
| 2.4.11 Focus Not Obscured (Minimum) | [focus-not-obscured-minimum](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) |
| 2.5.3 Label in Name                 | [label-in-name](https://www.w3.org/WAI/WCAG22/Understanding/label-in-name.html)                           |
| 2.5.7 Dragging Movements            | [dragging-movements](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements.html)                 |
| 2.5.8 Target Size (Minimum)         | [target-size-minimum](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html)               |
| 4.1.2 Name, Role, Value             | [name-role-value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html)                       |
| 4.1.3 Status Messages               | [status-messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)                       |

Any other criterion: the same address with its page name.

### WAI-ARIA

- [WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/): each role's allowed states and properties, and each attribute's "Used in Roles" and "Inherits into Roles".
- [Accessible Name and Description Computation 1.2](https://www.w3.org/TR/accname-1.2/): where a name comes from, in order (`title` last).

### WAI-ARIA Authoring Practices (APG)

- [APG home](https://www.w3.org/WAI/ARIA/apg/)
- Patterns: [button](https://www.w3.org/WAI/ARIA/apg/patterns/button/) (toggle buttons, `aria-pressed`), [slider](https://www.w3.org/WAI/ARIA/apg/patterns/slider/) (keys, `aria-valuetext`, the media seek example), [toolbar](https://www.w3.org/WAI/ARIA/apg/patterns/toolbar/) (one tab stop, arrow keys), [tooltip](https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/), [alert](https://www.w3.org/WAI/ARIA/apg/patterns/alert/)
- [Developing a keyboard interface](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/): roving tabindex, choosing shortcut keys, what a shortcut does with focus.

### GOV.UK Design System

- [Accessibility](https://design-system.service.gov.uk/accessibility/) and the [accessibility strategy](https://design-system.service.gov.uk/accessibility/accessibility-strategy/): WCAG 2.2 AA, how they test (assistive technologies, automated tools).
- [Focus states](https://design-system.service.gov.uk/get-started/focus-states/), [colour](https://design-system.service.gov.uk/styles/colour/), [button](https://design-system.service.gov.uk/components/button/) (disabled buttons, colour alone).
- [Accessibility acceptance criteria](https://github.com/alphagov/govuk-frontend/blob/main/docs/contributing/test-components-using-accessibility-acceptance-criteria.md) (GOV.UK Frontend): the criteria every component meets, and custom criteria in the PR description.
- [What we found when we tested tools on the world's least-accessible webpage](https://accessibility.blog.gov.uk/2017/02/24/what-we-found-when-we-tested-tools-on-the-worlds-least-accessible-webpage/) (GDS, 2017): the study behind "automated tools find about 30% of issues".

### U.S. Web Design System (USWDS)

- [Accessibility](https://designsystem.digital.gov/documentation/accessibility/): their testing method and "We test our work. You need to test yours."
- Component checklists at `https://designsystem.digital.gov/components/<name>/accessibility-tests/`, for example [button](https://designsystem.digital.gov/components/button/accessibility-tests/), [range slider](https://designsystem.digital.gov/components/range-slider/accessibility-tests/), [tooltip](https://designsystem.digital.gov/components/tooltip/accessibility-tests/), [modal](https://designsystem.digital.gov/components/modal/accessibility-tests/), [icon](https://designsystem.digital.gov/components/icon/accessibility-tests/). Each check names its criterion and whether it passed or is "conditional" (only testable in your own app).

### Modern web guidance

- [GoogleChrome/modern-web-guidance](https://github.com/GoogleChrome/modern-web-guidance), the `modern-web-guidance` skill: the `accessibility`, `color` and `interest-triggered-tooltips` guides (forced colours, live regions, `title`).

### In this repository

- `packages/react/notes/selection-and-shortcuts.md`, "Shortcuts Yield to the Focused Control": which keys a focused control keeps.
- `packages/dawcore/COMPONENTS.md`: the spoken names and values of dawcore's track controls, focus delegation.
- `docs/specs/web-components-migration.md`, "Accessibility": the plan for dawcore (roles, live announcements, keyboard navigation), epic #456. Check each attribute it plans against WAI-ARIA before building it.
- Open issues: `gh issue list --label accessibility --state open`.
