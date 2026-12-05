# #726 transport buttons and focus: implementation plan

Rulings: the top of issue #726 (1-6), plus 7 (2026-12-05): an unavailable button stops its click from
bubbling (`stopPropagation`), in both editors. Measured: a native `disabled` button's click reaches no
wrapper listener in Chromium 158, Firefox 159, WebKit 27.2; an `aria-disabled` one's does (mouse,
Space, Enter); `pointerdown` reaches the document from both. Playwright's `click()` waits forever on an
`aria-disabled` button (not "enabled"): e2e presses of one need `force: true`.

## Steps

1. core `keyboard.ts` `activates()`: a button with `aria-disabled="true"` activates on no key (rule 3).
2. ui-components styles: `:disabled` rules also match `[aria-disabled='true']` (BaseControlButton,
   BaseButton, TrackControls/Button, ReorderRail chevrons); ReorderRail gives `aria-disabled` for
   `upDisabled` / `downDisabled`, ignores and stops the click.
3. browser:
   - `providerInternals/usePlaybackPhase.ts`: one value `stopped | playing | paused` per provider;
     `isPlaying` derived; `pause()` moves only `playing` to `paused`.
   - internal `PlaybackPhaseContext` (not exported from the entry), provided by both providers.
   - `PlayPauseButton` (`playLabel`, `pauseLabel`) replaces `PlayButton` / `PauseButton`.
   - `StopButton` off only while stopped (rule 4). `SetLoopRegionButton`, `ZoomIn/OutButton`
     (state or prop, rule 6), `ExportWavButton`, `TrackMuteButton`: `aria-disabled`, press ignored,
     click stopped.
4. annotations `DownloadAnnotationsButton`: same (rule 6).
5. dawcore:
   - `<daw-play-pause-button>` (slots `play` / `pause`) replaces `<daw-play-button>` /
     `<daw-pause-button>`; during a recording the press is `togglePauseRecording()`; a paused take
     shows "Play" (rule 5).
   - `<daw-stop-button>` follows `daw-play` / `daw-pause` / `daw-stop` and the recording events; off
     only while stopped and not recording; `daw-pause` while stopped stays stopped.
   - `<daw-record-button>`, the track buttons, action buttons, grip, sliders: `aria-disabled`; press
     ignored, click stopped; a slider blocks its keys and puts the thumb back.
   - transport button styles: `[aria-disabled='true']`.
6. Tests per step (unit; e2e: click Play, focus stays, Space pauses, in both editors; Stop then Space
   plays).
7. Changesets; docs and examples (React upgrade guide, llm-reference, llms.txt, API pages, guides,
   examples; dawcore COMPONENTS.md, CLAUDE.md, README "Upgrading", migration spec tables, web-components
   docs, example pages; root README if it names the buttons).
8. Remove this plan before the merge.
