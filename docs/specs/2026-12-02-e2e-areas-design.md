# Running the Playwright suite by area (#779)

## Why

After the first full e2e run of a PR, a follow-up commit confined to one area should need only that area's tests, and the partial run should skip the servers and route warm-ups it does not use. The full suite stays the rule for the last run before a merge.

## Goals

- `E2E_AREA=<name> pnpm test` runs one area; `E2E_AREA=a,b` runs the union; no `E2E_AREA` is today's full run, unchanged.
- Area names are the GitHub area labels, so the label on an issue names the run for its fix.
- One table says, per area, which dev servers and which routes it needs. The config and the warm-up both read it.

## Non-goals

- A changed-files helper (option 4 of the issue). The path-to-area table is written down instead.
- e2e in CI (#862).
- Splitting or moving spec files.

## Anti-goal

A partial run that quietly runs fewer tests than its name says: a misspelt area, or a test with no tag, must fail loudly.

## Approaches considered

1. **Projects per area** (`--project=`). Rejected: Playwright has no per-project `webServer` (it is top-level only, 1.65 types), which was the reason the issue gave for it; and a test in two areas would run twice in a full run.
2. **Areas as lists of spec files.** Rejected: several specs span areas (`composed-view`, `view-options`, `keyboard-focus`, `dawcore-arrangement`).
3. **Tags on `test.describe` / `test`, selected through one env var.** Chosen (maintainer picked the cross-cutting variant, with label names).

## Design

### Areas

Every test carries exactly one **surface** tag, which says which server it needs:

| Tag              | Label           | Server                      |
| ---------------- | --------------- | --------------------------- |
| `@react`         | `react`         | Docusaurus                  |
| `@webcomponents` | `webcomponents` | dawcore-native Vite example |

and any number of **feature** tags, each a label name: `@annotations`, `@recording`, `@spectrogram`, `@midi`, `@effects`, `@export`, `@peaks`, `@accessibility` (keyboard and focus specs).

**One tag has no label (my call): `@media-element`.** It is the case the issue was filed for, and the `playout` label cannot stand for it: `playout` covers all three backends, so it reaches every page.

Labels with no area, on purpose: `engine` and `playout` reach every page (run the full suite); `examples`, `website`, `i18n`, `testing`, `infrastructure` are not parts of the suite. There is no `@mobile`: the mobile specs are `@react` (plus `@annotations` for the annotations one).

A feature area spans both surfaces: `E2E_AREA=annotations` runs the React and the dawcore annotation tests and starts both servers.

### `e2e/areas.ts` (the one table)

```ts
export const AREAS = {
  react: { servers: ['website'], routes: [/* all 20 example routes */] },
  webcomponents: { servers: ['dawcore-native'], routes: [] },
  annotations: { servers: ['website', 'dawcore-native'], routes: ['/examples/annotations', …] },
  // …
} as const;

export function selectAreas(env: string | undefined): Selection;
// undefined/'' → everything (no grep, both servers, every route)
// 'a,b' → { grep: /@a\b|@b\b/, servers: union, routes: union }
// unknown name → throws, listing the valid names
```

- `playwright.config.ts` calls it once: sets `grep`, and keeps only the selected entries of `webServer`.
- `e2e/global-setup.ts` warms the selection's routes (its `ROUTES` list moves into the table as `react`'s; `/examples/minimal`, opened by `view-options.spec.ts` and missing today, is added).

### The guard

`scripts/check-e2e-areas.mjs` reads `playwright test --list --reporter=json` (starts no server, no browser) and fails when a test has no surface tag or two, or carries a tag that is not in `AREAS`. Root script `pnpm test:areas`; added to the CI job next to lint (my call: it is the only thing that keeps an untagged new spec out of every partial run).

### Scripts

No per-area scripts (my call): `E2E_AREA=annotations pnpm test` reads like the `PORT=3077 pnpm test` already in use and works with `test:ui` and `test:headed`; eleven `test:<area>` scripts would be a second list of the names.

### Docs

- `.claude/skills/e2e-playwright/SKILL.md`: the table of package paths to areas, and which run a follow-up commit needs (confined to one area: that area; shared code, either provider's common code, `engine`, `core`, `playout`: full; last run before a merge: full).
- Root `CLAUDE.md`, E2E section: one line naming `E2E_AREA` and the skill.
- No changeset (nothing under `packages/*/src`).

## Left to the builder

- Which feature tags each `describe` or single test gets (read the test, not the file name).
- Whether `selectAreas` gets a small unit test or is covered by the guard plus one recorded run per area.
- The route list of each feature area (from the `goto` calls of its tagged tests).
