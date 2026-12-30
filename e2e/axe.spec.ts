/**
 * axe-core on the example pages (WCAG 2.2 AA and axe's best practices).
 *
 * Every Docusaurus example page listed in `react`'s routes of `e2e/areas.ts`,
 * in the light and the dark colour scheme, and every page of the
 * dawcore-native example (its `*.html` files, fixtures left out; one scheme:
 * those pages do not follow it). The examples on other dev servers
 * (dawcore-tone, dawcore-wam, react-starter, media-element-player) are not
 * scanned. A test fails on a violation that no entry of `e2e/axe-known.ts`
 * matches, and on an entry, or one of its selectors or colour pairs, that
 * matches nothing on a page it names, so the list shrinks with each fix.
 *
 * Only violations count. Results axe cannot decide ("needs review": colour
 * over an image) are for a person. A clean run is not an
 * accessible page: axe finds no faint focus ring, no state shown by colour
 * alone, no drag without an alternative and no missing announcement (skill
 * `accessibility`).
 *
 * The page axe reads depends on the browser: Playwright's Desktop Chrome
 * device reports Windows, which decides what the docs search hint shows.
 */
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { readdirSync } from 'fs';
import { join } from 'path';
import { AREAS } from './areas';
import { KNOWN, type KnownViolation, type PageName, type Surface } from './axe-known';

const REACT_TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** WCAG 2.0, 2.1 and 2.2 at A and AA, and axe's best practices. */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/**
 * The site underlines a link with a gradient that has no width until hover
 * (website/src/css/custom.css), and axe puts text over any gradient under
 * "needs review". Without it axe judges every link's colour.
 */
const JUDGE_LINKS = 'a { background-image: none !important; }';

/** Time for what loading leaves behind (fonts, the last layout) before axe reads the page. */
const SETTLE_MS = 1500;
/** As long as global-setup's warm-up: a page this run did not warm compiles on first request. */
const READY_TIMEOUT_MS = 180_000;
const PAGE_TEST_TIMEOUT_MS = 420_000;

const REACT_PAGES = AREAS.react.routes as readonly PageName[];
/** React pages that draw no waveform, editor or player until the user adds a track. */
const EMPTY_ON_LOAD: readonly PageName[] = ['/examples/newtracks'];

const DAWCORE_PAGES = readdirSync(join(__dirname, '..', 'examples', 'dawcore-native'))
  .filter((file) => file.endsWith('.html') && !file.endsWith('-fixture.html'))
  .sort() as PageName[];

const surfaceOf = (page: PageName): Surface => (page.endsWith('.html') ? 'webcomponents' : 'react');

const onPage = (entry: KnownViolation, page: PageName) =>
  'all' in entry.pages
    ? entry.pages.all === surfaceOf(page) && !(entry.pages.except ?? []).includes(page)
    : entry.pages.includes(page);

/** Mistakes in the list that would read as "fixed": stop the listing (CI runs it). */
function checkList(): void {
  const pages = new Set<PageName>([...REACT_PAGES, ...DAWCORE_PAGES]);
  for (const entry of KNOWN) {
    const named = 'all' in entry.pages ? (entry.pages.except ?? []) : entry.pages;
    const problems = [
      ...named
        .filter((page) => !pages.has(page))
        .map((page) => `names ${page}, which is not an example page`),
      ...('all' in entry.pages
        ? named
            .filter((page) => surfaceOf(page) !== (entry.pages as { all: Surface }).all)
            .map((page) => `excepts ${page}, which is not a page of that surface`)
        : []),
      ...(entry.selectors?.length === 0
        ? ['has an empty selectors list, which matches nothing']
        : []),
      ...(entry.colors && entry.rule !== 'color-contrast'
        ? ['has colors but is not color-contrast']
        : []),
      ...(entry.colors ?? [])
        .flatMap((pair) => [pair.fg, pair.bg])
        .filter((colour) => !/^#[0-9a-f]{6}$/.test(colour))
        .map((colour) => `has colour ${colour}, which is not lowercase #rrggbb`),
    ];
    if (problems.length > 0) {
      throw new Error(`e2e/axe-known.ts: ${entry.rule} (#${entry.issue}) ${problems.join('; ')}`);
    }
  }
}
checkList();

/** One entry a failing node matched, with the selector alternatives and colour pairs it matched by. */
interface Match {
  entry: number;
  selectors: number[];
  pairs: number[];
}

/** One failing node of one scan. */
interface Finding {
  scheme: string;
  rule: string;
  help: string;
  target: string;
  html: string;
  summary: string;
  matches: Match[];
}

/**
 * For each selector list, which alternatives the element at axe's target
 * matches. The target is a path through shadow roots for a shadow-DOM node;
 * a target inside an iframe (more than one item) matches nothing.
 */
function selectorHits(
  page: Page,
  target: unknown,
  selectorLists: readonly (readonly string[])[]
): Promise<boolean[][]> {
  return page.evaluate(
    ({ target, selectorLists }) => {
      const items = target as (string | string[])[];
      let element: Element | null = null;
      if (items.length === 1) {
        let root: Document | ShadowRoot | null = document;
        for (const selector of Array.isArray(items[0]) ? items[0] : [items[0]]) {
          element = root?.querySelector(selector) ?? null;
          root = element?.shadowRoot ?? null;
        }
      }
      return selectorLists.map((list) =>
        list.map((selector) => !!element && element.matches(selector))
      );
    },
    { target, selectorLists }
  );
}

/** Runs axe and matches each failing node against the entries of its rule that name this page. */
async function scan(page: Page, name: PageName, scheme: string): Promise<Finding[]> {
  await page.addStyleTag({ content: JUDGE_LINKS });
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const onThisPage = KNOWN.map((entry, index) => ({ entry, index })).filter(({ entry }) =>
    onPage(entry, name)
  );
  const findings: Finding[] = [];
  for (const violation of results.violations) {
    const candidates = onThisPage.filter(({ entry }) => entry.rule === violation.id);
    for (const node of violation.nodes) {
      const contrast = node.any.find((check) => check.id === 'color-contrast')?.data as
        | { fgColor?: string; bgColor?: string }
        | undefined;
      const hits = await selectorHits(
        page,
        node.target,
        candidates.map(({ entry }) => entry.selectors ?? [])
      );
      const matches = candidates.flatMap(({ entry, index }, i): Match[] => {
        const selectors = hits[i].flatMap((hit, s) => (hit ? [s] : []));
        const pairs = (entry.colors ?? []).flatMap((pair, p) =>
          pair.fg === contrast?.fgColor?.toLowerCase() &&
          pair.bg === contrast?.bgColor?.toLowerCase()
            ? [p]
            : []
        );
        if (entry.selectors && selectors.length === 0) return [];
        if (entry.colors && pairs.length === 0) return [];
        return [{ entry: index, selectors, pairs }];
      });
      findings.push({
        scheme,
        rule: violation.id,
        help: violation.helpUrl,
        target: JSON.stringify(node.target),
        html: node.html.replace(/\s+/g, ' ').slice(0, 160),
        summary: (node.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 240),
        matches,
      });
    }
  }
  return findings;
}

/** The entries of this page, and the selectors and colour pairs of each, that nothing matched. */
function unmatchedParts(name: PageName, findings: readonly Finding[]): string[] {
  const all = findings.flatMap((finding) => finding.matches);
  return KNOWN.flatMap((entry, index) => {
    if (!onPage(entry, name)) return [];
    const mine = all.filter((match) => match.entry === index);
    const label = `${entry.rule} #${entry.issue}: ${entry.what}`;
    if (mine.length === 0) {
      const how =
        'all' in entry.pages
          ? `add ${name} to the entry's except`
          : 'take this page out of the entry';
      return [`${label} (${how}, or remove the entry)`];
    }
    const selectors = (entry.selectors ?? [])
      .filter((_, s) => !mine.some((match) => match.selectors.includes(s)))
      .map((selector) => `${label}: selector ${selector}`);
    const pairs = (entry.colors ?? [])
      .filter((_, p) => !mine.some((match) => match.pairs.includes(p)))
      .map((pair) => `${label}: colours ${pair.fg} on ${pair.bg}`);
    return [...selectors, ...pairs];
  });
}

/** Reports the findings no entry matches and the parts of this page's entries nothing matched. */
function expectOnlyKnown(name: PageName, findings: readonly Finding[]) {
  const unlisted = findings
    .filter((finding) => finding.matches.length === 0)
    .map(
      (f) => `${f.rule} (${f.scheme}) ${f.target}\n    ${f.html}\n    ${f.summary}\n    ${f.help}`
    );
  expect
    .soft(
      unlisted,
      `${name}: violations no entry of e2e/axe-known.ts matches. Fix them, or list them against their open issue.`
    )
    .toEqual([]);
  expect
    .soft(
      unmatchedParts(name, findings),
      `${name}: entries of e2e/axe-known.ts, or parts of them, that match nothing here. If the issue fixed them, update the list.`
    )
    .toEqual([]);
}

/** What a page must show before it counts as drawn. */
interface DrawnOptions {
  /** A Docusaurus page: its `h1` is there (React has committed the page shell). */
  shell: boolean;
  /** At least one waveform view, editor or player is there. */
  content: boolean;
}

/**
 * The page is drawn: the page shell is committed (Docusaurus pages), no lazy
 * example still shows its fallback, every waveform view is ready, every
 * <daw-editor> holds each of its declared <daw-track>s with its sources
 * settled, and every <daw-player> knows its duration.
 */
async function waitUntilDrawn(page: Page, options: DrawnOptions): Promise<void> {
  await page.waitForFunction(
    ({ shell, content }) => {
      // Before React's first commit the root is empty, and "no fallback" holds too.
      if (shell && !document.querySelector('h1')) return false;
      if (document.querySelector('[data-example-fallback]')) return false;
      const views = [...document.querySelectorAll('[data-waveform-state]')];
      const editors = [...document.querySelectorAll('daw-editor')] as unknown as {
        engine?: unknown;
        arrangement?: {
          getTracks(): { id: string }[];
          sources: { getSnapshot(): { isLoading: boolean } };
        };
        querySelectorAll(selector: string): NodeListOf<Element & { trackId: string }>;
      }[];
      const players = [...document.querySelectorAll('daw-player')] as unknown as {
        duration: number;
      }[];
      if (content && views.length + editors.length + players.length === 0) return false;
      const holdsDeclaredTracks = (editor: (typeof editors)[number]) => {
        const ids = new Set(editor.arrangement!.getTracks().map((track) => track.id));
        return [...editor.querySelectorAll('daw-track')].every((track) => ids.has(track.trackId));
      };
      return (
        views.every((view) => view.getAttribute('data-waveform-state') === 'ready') &&
        editors.every(
          (editor) =>
            !!editor.engine &&
            !!editor.arrangement &&
            holdsDeclaredTracks(editor) &&
            !editor.arrangement.sources.getSnapshot().isLoading
        ) &&
        players.every((player) => player.duration > 0)
      );
    },
    options,
    { timeout: READY_TIMEOUT_MS }
  );
  await page.waitForTimeout(SETTLE_MS);
}

test.describe('axe on the React example pages', REACT_TAGS, () => {
  for (const name of REACT_PAGES) {
    test(`axe: ${name}`, async ({ page, baseURL }) => {
      test.setTimeout(PAGE_TEST_TIMEOUT_MS);
      const findings: Finding[] = [];
      for (const scheme of ['light', 'dark'] as const) {
        // The site follows prefers-color-scheme (respectPrefersColorScheme), read on load.
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(`${baseURL}${name}`, { timeout: READY_TIMEOUT_MS });
        await waitUntilDrawn(page, { shell: true, content: !EMPTY_ON_LOAD.includes(name) });
        findings.push(...(await scan(page, name, scheme)));
      }
      expectOnlyKnown(name, findings);
    });
  }
});

test.describe('axe on the dawcore-native example pages', WEBCOMPONENTS_TAGS, () => {
  for (const name of DAWCORE_PAGES) {
    test(`axe: ${name}`, async ({ page }) => {
      test.setTimeout(PAGE_TEST_TIMEOUT_MS);
      await page.goto(`${DAWCORE_BASE}/${name}`, { timeout: READY_TIMEOUT_MS });
      // Some pages hold no editor or player (index, automation, metronome).
      await waitUntilDrawn(page, { shell: false, content: false });
      expectOnlyKnown(name, await scan(page, name, 'page'));
    });
  }
});
