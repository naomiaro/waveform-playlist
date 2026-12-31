# Website Package (Docusaurus)

## Aesthetic: Berlin Underground

Industrial / electronic-music-culture aesthetic. When adding examples or UI:

- **Dark gradient backgrounds** with high-contrast text
- **Monospace fonts** (Courier New) for timestamps and technical elements
- **Grungy details** — `//` prefixes on timestamps, text shadows
- **Muted palette** with strategic accent colors
- **Minimal, utilitarian** — form follows function

**Dark-mode palette ("Ampelmännchen Traffic Light"** — DDR pedestrian-signal homage):

- 🟢 Green `#63C75F` — buttons / links
- 🟡 Amber — the clip background around the waveform, an incandescent `#ffb15e` around black bars (`darkTheme` is inverted; a selected track `#ffdca8`; the trim handle a burnt-orange `#b44709` line); `#c49a6c` for body text
- 🔴 Red `#d08070` — headings, accents

**Colours of text and links are variables (`src/css/custom.css`), checked at 4.5:1 in both themes:**

- The brand colour `--ifm-color-primary` is a fill, a border or an icon. Text in it is `--wfpl-primary-text` (a darker red of the same hue in the light theme, the primary itself in the dark one), and text on it is `--wfpl-on-primary`: white on the coral is under 3:1.
- Error and warning text, and the fill of a remove button, are `--wfpl-danger-text`, `--wfpl-warning-text` and `--wfpl-danger-fill`, never `red` or the Infima colour.
- Quieter text is a solid colour (`--ifm-font-color-secondary`), never an `opacity`.
- A link in text (one with no class) keeps a thin underline at rest: its colour is about 3:1 or less against the text around it. A link that is a card or a button has a class.
- A heading takes the level the page's outline needs. `heading-as-h3` draws an `h2` at the size of an `h3`, `heading-plain` leaves the dark theme's heading colours off.
- axe checks every example page in both themes (`e2e/axe.spec.ts`), and nothing else of the site: check the home page, the examples index and a docs page by hand after a colour change.

Reference: the Flexible API example showcases full customization (custom playheads, grungy timestamps, monospace clip headers).

## CSS Pitfalls

### `backdrop-filter` breaks `position: fixed` children

`backdrop-filter` on an ancestor creates a new containing block for `position: fixed` descendants. The mobile navbar sidebar (`position: fixed; top: 0; bottom: 0`) becomes constrained to the ancestor's height instead of the viewport.

**Fix:** Scope `backdrop-filter` with `:not(.navbar-sidebar--show)` so it only applies when the mobile sidebar is closed.

### Absolute-positioned elements inside flex-centered content

When a hero section uses `min-height: 100vh` + `align-items: center` and an element inside the centered content uses `position: absolute; bottom: N`, it positions relative to the content div — not the full-height section. On mobile where text wraps, the content grows and the absolute element overlaps.

**Fix:** Place absolute-positioned indicators (scroll arrows, etc.) as direct children of the viewport-height container, not inside the centered content div.

## Dev Server

- Clear `.docusaurus/` cache after branch switches — stale `@generated` modules cause compilation errors
- CSS calc warnings during build are harmless
- Dev server: `pnpm --filter website start`
- Build: `pnpm --filter website build`
- **Bundler is Rspack** (Docusaurus 3.10.2 + `@docusaurus/faster`; the `future: { v4: true }` flag selects it). The `configureWebpack` hook — `babel-loader` source-transpilation + `resolve.alias` (incl. `'@dawcore/faust': false`) — works verbatim under Rspack; no config changes. Storybook (`packages/react`, `@storybook/react-webpack5`) still uses webpack — two bundlers in the monorepo, so webpack can't be removed.
- Explicit heading ids (`## Heading {#custom-id}`) do not compile here: the root `CLAUDE.md`, "Heading ids". Renamed headings change their auto-slugs: update in-file anchor links; the build's broken-anchor check catches misses.
- An id that a released runtime message links is kept when its heading is renamed: a `<span id="old-id" />` on a line of its own above the new heading, with the heading's `scroll-margin-top` as its `style` so the navbar does not cover the heading (`docs/react/guides/composing-the-view.md` keeps `a-view-built-from-ui-components`, which the v19 spectrogram warning links). No comment beside it: prettier turns an MDX comment (`{/* … */}`) into emphasis.
- Stopping a harness background task kills the pnpm wrapper but can orphan the docusaurus node child holding port 3000 — check `lsof -nP -iTCP:3000 -sTCP:LISTEN`, verify the PID's command path is this repo, kill it, then restart.

## Versions of the Site

One GitHub Pages deployment holds two builds (`.github/workflows/deploy-website.yml`), and the navbar dropdown (`versionDropdown` in `docusaurus.config.ts`) switches between them: **stable**, the branch `main` (what npm `latest` ships), at `/waveform-playlist/`, and **next**, the branch `dev` (the current work), at `/waveform-playlist/next/`.

- **The stable version's number is the release number,** `version` in the root `package.json` of `main` (the project skill `release`, "The release number").
- **Three environment variables, read in `docusaurus.config.ts`:** `DOCS_CHANNEL` (`stable` or `next`: the dropdown's label, the announcement bar, `noIndex` for next), `DOCS_BASE_URL` (default `/waveform-playlist/`) and `DOCS_STABLE_VERSION` (default: this checkout's release number, which must be three numbers like `16.0.1`). `pnpm start` and the e2e run set none, so a local site says "Next" at the stable base URL.
- **Never write `/waveform-playlist/` into a path.** A file the page fetches or an `<a href>` is `sitePath('/media/audio/x.opus')` (`src/utils/sitePath.ts`, usable at module scope); a navbar or footer link is built from `baseUrl`; a Markdown link is the plain route. A path with the base in it still works in the next build, by loading the STABLE site's file, so it fails only when the two differ. Check: `git grep -n "/waveform-playlist/" -- website/src website/docs | grep -v "github"` lists only the three comment lines of `src/utils/sitePath.ts` (what it filters out are absolute `https://naomiaro.github.io` URLs: social images, canonical links).
- **Install commands get `@next` in the next build only** (`src/remark/nextInstallTag.ts`, registered in `docusaurus.config.ts` when `DOCS_CHANNEL` is `next`). Write install commands in the docs plain, without a tag.
  - **Tagged:** on an `npm install`/`npm i`/`npm add`/`pnpm add`/`pnpm install`/`pnpm i`/`yarn add`/`bun add` line in a code block or inline code, every `@waveform-playlist/*` and `@dawcore/*` name without a version, also on the lines the command is continued on with a `\` at the end of a line (Windows line endings included).
  - **Left alone:** prose, imports and shell comments (a `#` at the start of the line or after whitespace); what stands before the install command on its line (`import x from '…'; // npm install …`, `cd … &&`); a line after a comment that ends with a `\`; a name that is part of something else (a subpath, a URL's path, a `#ref`, what follows an `=`, so also any `--opt=value`, quoted or not); and the value of an option that takes a workspace name or a path, in each way of writing it (after a space, quoted, after `=`, on the next line of a continued command): pnpm's `--filter` / `-F` / `--filter-prod` / `-C` / `--dir`, npm's `-w` / `--workspace` / `--prefix` / `-C`, yarn's `--cwd`, bun's `--cwd` / `--filter` / `-F`. pnpm's `-w` is the switch `--workspace-root`, so the name after it is tagged.
  - **Two commands on a line** (`npm install … && pnpm add …`) are each read with their own manager's options: a command starts at a manager's name followed by one of its install verbs, the name alone or glued to `;`, `&`, `|`, `(` or a path, so `npm install pnpm -w <workspace>` is still read as npm's.
  - **Not seen as an install command:** a `pnpm --filter <pkg> add …` line, with the option before the verb.
  - **Test:** `node --test website/src/remark/nextInstallTag.test.ts`, which is also `website`'s `test` script (`node --test "src/remark/*.test.ts"`, Node's own runner: it reads the `.ts` files directly, so it needs a Node that strips types without a flag: Node's release notes for v22.18.0 say type stripping is enabled by default; it runs on the Node 24 line here, and CI runs 24). The root script for it is `pnpm test:website`, a step of its own in `ci.yml`'s unit job. It is not part of `pnpm test:unit`, which the publish workflow runs: the website must not be able to stop a publish (maintainer, 2026-12-02).
- **To try the next build locally:** `cd website && DOCS_CHANNEL=next DOCS_BASE_URL=/waveform-playlist/next/ pnpm exec docusaurus build --out-dir <dir>/waveform-playlist/next`, then serve `<dir>` with any static server. Count the requests that leave `/waveform-playlist/next/`: there should be none.
- **A link from one build to the other is a full page load to a path outside the base URL:** `href: 'pathname://…'` with `autoAddBaseUrl: false` and `target: '_self'`. Without `autoAddBaseUrl: false` Docusaurus puts the base in front of it.
- **Each branch's copy of `deploy-website.yml` has to build both checkouts,** since a push runs the copy on the pushed branch and every run builds both. `dev`'s copy can be ahead of `main`'s between releases (a release moves `main` to the release commit on `dev`): while `main` lacks a change, a push there runs the copy without it, so a change `main`'s copy needs before the next release is committed to `main` too and merged back into `dev`.
- **Docs of earlier releases are not kept** (maintainer, 2026-11-23: stable and next for now, to be revisited). Archiving each major under `/waveform-playlist/v<major>/` does not fit: a built site is about 210 MB (Storybook 83 MB, media 66 MB) against GitHub Pages' roughly 1 GB, and committing built sites to a branch adds that much history per run unless the branch is rewritten with a forced push.

## Custom Pages

- Examples index: `website/src/pages/examples/index.tsx` + `examples.module.css`
- Custom styles: `website/src/css/custom.css`
- Example components: `website/src/components/examples/`
- Lazy loading wrapper: `website/src/components/BrowserOnlyWrapper.tsx`

## Social Preview Images

Each example page should have OG/Twitter meta tags with a social image. Pattern:

- Screenshot at 1200x630 viewport, save to `website/static/img/social/example-{name}.png`
- Use `Head` from `@docusaurus/Head` for `og:title`, `og:description`, `og:image`, `twitter:card`, `twitter:title`, `twitter:description`, `twitter:image`
- See `website/src/pages/examples/flexible-api.tsx` for reference

## Type Declarations

- Custom Docusaurus module types live in `src/types/docusaurus.d.ts` (Head, Link, Layout, BrowserOnly, etc.)
- Do NOT add `@docusaurus/module-type-aliases` to `tsconfig.json` `compilerOptions.types` — its `Layout` type only has `children` (no `title`/`description`), overriding our more complete local declarations
- When adding new Docusaurus virtual module imports, add the type declaration to `docusaurus.d.ts`
- `pnpm --filter website typecheck` is NOT in CI (root `typecheck`/`build` cover only `./packages/*`) and does not pass: some 2,400 errors, nearly all `TS2339` on `JSX.IntrinsicElements` and `TS2741` for `children` (the website installs no `@types/react`). Don't chase these. Nothing typechecks `website/src`: a removed or renamed field a page reads is found only by an e2e run.

## Static Media Assets

- A320U.sf2 SoundFont — served from `static/media/soundfont/`. CC-BY 3.0 license. Loaded by the MIDI example with `sitePath('/media/soundfont/A320U.sf2')`.

## Example Component Guidelines

- **Loading text on an example page is `LoadingBadge` (`components/examples/LoadingBadge.tsx`): an overlay that takes no layout space** (maintainer, 2026-11-15). Nothing in the flow above the editor may appear, disappear or change size while audio loads: the editor moving under a clip drag detaches the dragged clip (#858), and a taller page moves an e2e drop point into dnd-kit's auto-scroll band. Render the badge unconditionally, outside any `tracks.length > 0 &&` or `peaksSettled &&`: its `role="status"` region must exist before its text does. Guards: "the editor does not move on the page when loading ends" in `e2e/multi-clip.spec.ts` and `e2e/stem-tracks.spec.ts`.
- **An example page owns an arrangement and gives it to the provider** — `useCreateArrangement(() => configs.map((config) => audioTrack(config)))` at the page root, `<WebAudioProvider arrangement={arrangement}>`; the page's tracks are changed through the arrangement's methods; loading state is read with `useArrangementSources(arrangement)`, the tracks with `useTimeline()` below the provider or `useArrangementTracks(arrangement)`. The provider has no `tracks`, `onTracksChange` or `deferEngineRebuild` prop: adding or loading a track never builds a new engine. `EffectsExample.tsx` has the arrangement, the sources, the drop, the load error and the badge.
- **Tone.js in example components must use dynamic import** — `import * as Tone from 'tone'` triggers AudioWorklet errors on page load. Use `import type * as ToneNs from 'tone'` for types, then `const Tone = await import('tone')` inside effects after `AudioContext.state === 'running'`.
- **A file the page declares that fails to load gets `<SourceLoadError arrangement={arrangement} />`** (`components/examples/SourceLoadError.tsx`): the message and a Retry (`arrangement.retry(src)`), for URL sources only.
- **A dropped file is `addUserTracks(arrangement, files.map((file) => audioTrack({ src: file })))`** (`components/examples/addUserTracks.ts`): `addTrack(…, { undoable: true })` for each, in one transaction, so a drop is one undo step (an `addTrack` without the option is none, which is right for the page's own content). The arrangement decodes it; the page decodes nothing. A dropped file that fails is removed again and listed by `useFailedDrops(arrangement)` / `<FailedDropsAlert>` (`components/examples/FailedDrops.tsx`), not offered a Retry.
- **The effects hooks return stable objects and do not re-render the page** — `useDynamicEffects()`/`useTrackDynamicEffects()` return the same object and functions for the life of the component, and the effect lists are sources: call `useActiveEffects(fx.effects)` / `useActiveEffects(trackFx.getTrackEffects(trackId))` in the rack component that draws them (`EffectRack`, `TrackEffectControls`, `MasterRack`/`TrackRack` in the WAM example), never at the page root. Track effects reach the adapter through `useToneAdapter`'s `trackEffects` option (`getTrackEffectsFunction`), never as a field on a track.
- **A custom effect for an example** is registered once at module scope (`registerDemoTremolo()` in `demoTremoloEffect.ts`, worklet module in `static/media/worklets/`) and needs the page in native-context mode, like WAM. Register before the component that shows the picker renders: `availableEffects` is read at render, not subscribed.
- **A message line in an example's controls is always mounted and has a fixed `height`** (with `line-height`, `overflow: hidden`, `white-space: nowrap`, `text-overflow: ellipsis`, and the message as `title`): the `LoadingBadge` rule above, for a line that is in the flow. With `min-height` the line grows when text appears (20 to 23 px) and moves what is below it. Example: `ExportStatus` in `EffectsExample.tsx`.
- **Stopping an AudioWorklet effect: a port message, never `return false` on its own.** `demo-tremolo-processor.js` returns `this.alive` from `process()`; a `'dispose'` message on the port sets it to false, and the definition's `dispose` posts that message and then disconnects the node. Without a stop every removed tremolo keeps processing until the page closes. Returning `false` whenever idle is not an option: in Chrome a processor that returned false while nothing was connected (the effect bypassed by disconnection) does not run again when reconnected (the live-signal test in `e2e/custom-effects.spec.ts` covers it). The guide (`docs/react/guides/effects.md`) carries copies of the processor and the definition; keep them identical to the shipped files apart from the module URL.
- **Effect chains survive a remount** (StrictMode, Fast Refresh, `<Activity>`): the hooks have no cleanup. Add an example's default effects behind a ref guard (`defaultsAddedRef` in `EffectsExample.tsx`), and do not expect a Fast Refresh to reset a rack.
- **`website/src` is inside root `pnpm lint` for ESLint only** — its prettier check does not cover `website/src`, which is not prettier-clean.
- **WAM example pattern:** `configureGlobalContext({ nativeAudioContext: true })` at module scope of the lazy-loaded component, but gate WAM UI on `isNativeGlobalContext()` — not `supportsNativeContextMode()` alone. SPA navigation from any other audio example creates the SAC context first, silently disabling native mode (show a "reload to enable" banner).

## Docusaurus Native Examples

**Webpack aliases** in `website/docusaurus.config.ts` — packages transpiled from source (aliased to `packages/<name>/src`): `@dawcore/react` (`packages/react/src`, so each of its entries is a file or a folder there: `@dawcore/react/ui` is `src/ui`), `core`, `playout`, `engine`. A source change in one of these needs no rebuild for the website. `worklets`, `webaudio-peaks` and the other `@dawcore/*` packages (also `@dawcore/midi`, whose `loadMidiTracks` the MIDI example imports) are NOT aliased: the website uses their built `dist` through node_modules. **Rebuild those after pulling/merging source changes** (`pnpm --filter @waveform-playlist/worklets build`, `pnpm --filter @dawcore/components build`) — a stale `dist` runs old behaviour despite correct source.

**SSR/SSG pattern:** Example components use browser APIs (AudioContext, Canvas, window) that aren't available during static site generation. Use `createLazyExample` from `BrowserOnlyWrapper`:

```typescript
import { createLazyExample } from '../../components/BrowserOnlyWrapper';

const LazyExample = createLazyExample(() =>
  import('../../components/examples/ExampleComponent').then((m) => ({
    default: m.ExampleComponent,
  }))
);
```

`BrowserOnly` alone is insufficient — it prevents rendering, not importing. Some libraries (Radix UI, Tone.js, AudioWorklets) access `window` at import time. `React.lazy()` defers the import until render time in the browser.

**Theme/styling pattern:**

- Use `useDocusaurusTheme()` hook for automatic light/dark theme.
- Export components as functions (no `createRoot()`).
- Styled components use CSS variables: `var(--ifm-background-surface-color, #fallback)`.

**Outside the website** the aliases do not apply: package builds, typecheck and unit tests resolve workspace packages through `dist` (root `CLAUDE.md`, "Type Migration Gotcha").

## Embedding dawcore Web Components

- **Don't set `display` on `<daw-editor>`** — its `:host { display: flex }` is the proper layout (controls-column left, scroll-area right). External `display: block` collapses to a vertical stack.
- **Theme `--daw-*` vars on the host element, not a wrapper** — dawcore's `theme.ts` sets defaults via `:host` on every element, which blocks ancestor inheritance. Set on `<daw-editor>` + `<daw-transport>` directly.
- **Editor uses a locked dark palette in both site themes** — DAW convention + dawcore's `daw-track-controls` Shadow DOM hardcodes `rgba(255,255,255,0.06-0.12)` for M/S buttons + slider tracks (not exposed as vars). See `website/src/components/examples/wc-example.module.css` for the long-form rationale.
- **WC examples must use `createLazyExample`** — `import '@dawcore/components'` registers custom elements at module-evaluation, which can't run during SSG.
- **Pre-computed `.dat` peaks have base scale 256 spp** — at a finer zoom the clip is blank, or drawn from its audio with `regeneratePeaks` / `regenerate-peaks`. Nothing refuses the zoom.

## Sidebar & search plugin gotchas

- **Autogenerated sidebar is filesystem-driven** (`sidebars.ts: [{type: 'autogenerated', dirName: '.'}]`). Add a section by creating a directory + `_category_.json` with `label`, `position`, and `link: { type: 'doc', id: '...' }` for direct-link behavior. No `sidebars.ts` edit needed.
- **`@easyops-cn/docusaurus-search-local` only works in `build && serve`**, not in `start` (dev server). The plugin generates `search-index.json` at build time; the dev server has no index. Click the search bar in dev and you get a "build the site to enable search" notice.
- **The next site's pages carry a robots `noindex`, and the search plugin leaves such a page out of its index** unless `forceIgnoreNoIndex: true` is in its options (`docusaurus.config.ts`): without it the build passes and its search finds nothing. `scripts/check-search-index.mjs`, the second half of the `build` script, fails a build whose index holds no documents. It runs in `deploy-website.yml` and in a local `pnpm --filter website build`; `ci.yml` does not build the site, and `docusaurus build` called directly skips it.
- **A link from a `.md` file to a React page is the plain route: `[Basic](/examples/wc-basic)`.** Docusaurus puts the base URL in front. Never `pathname:///waveform-playlist/examples/...`: it has the base written into it and comes out as `/waveform-playlist/next/waveform-playlist/examples/...` in the build under `/next/`.
- **A renamed or moved doc page gets a redirect** in `docusaurus.config.ts` (`@docusaurus/plugin-client-redirects`; keep its version equal to `@docusaurus/core`'s). `from`/`to` are paths without the base URL; the generated page targets each channel's own base.

## Guide Documentation Drift

Context hooks tables in guide docs (e.g., `media-element-playout.md`) easily drift from source interfaces. Always cross-check guide "Returns" columns against the actual `*ContextValue` interfaces in the provider source file. Use "Key returns" column header (not "Returns") if listing a subset.
