/**
 * axe-core on every example page (WCAG 2.2 AA and axe's best practices).
 *
 * Every React example page (the routes of `react` in `e2e/areas.ts`) in the
 * light and the dark colour scheme, and every page of the dawcore-native
 * example (its `*.html` files, fixtures left out; one scheme: those pages do
 * not follow it). A test fails on a violation that no entry of
 * `e2e/axe-known.ts` matches, and on an entry that matches nothing on a page
 * it names, so the list shrinks with each fixed issue.
 *
 * Only violations count. Results axe cannot decide ("needs review": colour
 * over an image, `aria-grabbed`) are for a person. A clean run is not an
 * accessible page: axe finds no faint focus ring, no state shown by colour
 * alone, no drag without an alternative and no missing announcement (skill
 * `accessibility`).
 *
 * The pages come from lists, so `scripts/e2e/check-areas.mjs` does not see
 * which routes this spec opens; the `accessibility` area does not list them,
 * and an `E2E_AREA=accessibility` run pays each page's first compile here.
 */
import AxeBuilder from '@axe-core/playwright';
import { test, expect, type Page } from '@playwright/test';
import { readdirSync } from 'fs';
import { join } from 'path';
import { AREAS } from './areas';
import { KNOWN, type KnownViolation, type PageName } from './axe-known';

const REACT_TAGS = { tag: ['@react', '@accessibility'] };
const WEBCOMPONENTS_TAGS = { tag: ['@webcomponents', '@accessibility'] };

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** WCAG 2.0, 2.1 and 2.2 at A and AA, and axe's best practices. */
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Time for what loading leaves behind (fonts, the last layout) before axe reads the page. */
const SETTLE_MS = 1500;
const READY_TIMEOUT_MS = 60_000;
const PAGE_TEST_TIMEOUT_MS = 180_000;

const REACT_PAGES = AREAS.react.routes as readonly PageName[];
/** React pages that start with no track, so no waveform reports "ready". */
const EMPTY_ON_LOAD: readonly PageName[] = ['/examples/newtracks'];

const DAWCORE_PAGES = readdirSync(join(__dirname, '..', 'examples', 'dawcore-native'))
  .filter((file) => file.endsWith('.html') && !file.endsWith('-fixture.html'))
  .sort() as PageName[];

const surfaceOf = (page: PageName) => (page.endsWith('.html') ? 'webcomponents' : 'react');

// `'all' in` and not `Array.isArray`: TypeScript does not narrow a readonly array with the latter.
const onPage = (entry: KnownViolation, page: PageName) =>
  'all' in entry.pages ? entry.pages.all === surfaceOf(page) : entry.pages.includes(page);

// A page name the list holds that is not an example page is a typo: stop the listing (CI runs it).
for (const entry of KNOWN) {
  const unknown =
    'all' in entry.pages
      ? []
      : entry.pages.filter((page) => !REACT_PAGES.includes(page) && !DAWCORE_PAGES.includes(page));
  if (unknown.length > 0) {
    throw new Error(
      `e2e/axe-known.ts: ${entry.rule} (#${entry.issue}) names pages that do not exist: ${unknown.join(', ')}`
    );
  }
}

/** One failing node of one scan, with the entries of its rule on this page it matches. */
interface Finding {
  rule: string;
  help: string;
  target: string;
  html: string;
  summary: string;
  matches: number[];
}

/**
 * Runs axe and matches each failing node against the entries of its rule
 * that name this page. The element is found again from axe's target (a path
 * through shadow roots for a shadow-DOM node) to test the selector.
 */
async function scan(page: Page, name: PageName): Promise<Finding[]> {
  const results = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  const candidates = KNOWN.map((entry, index) => ({ entry, index })).filter(({ entry }) =>
    onPage(entry, name)
  );
  const findings: Finding[] = [];
  for (const violation of results.violations) {
    const entries = candidates.filter(({ entry }) => entry.rule === violation.id);
    for (const node of violation.nodes) {
      const data = [...node.any, ...node.all, ...node.none].find((check) => check.data)?.data as
        | { fgColor?: string; bgColor?: string }
        | undefined;
      const selectorHits = await page.evaluate(
        ({ target, selectors }) => {
          // One frame only: a target with several items is inside an iframe.
          if (target.length !== 1) return selectors.map(() => false);
          const path = Array.isArray(target[0]) ? target[0] : [target[0]];
          let root: Document | ShadowRoot | null = document;
          let element: Element | null = null;
          for (const selector of path) {
            element = root?.querySelector(selector) ?? null;
            root = element?.shadowRoot ?? null;
          }
          return selectors.map((selector) => !!element && (!selector || element.matches(selector)));
        },
        {
          target: node.target as unknown as (string | string[])[],
          selectors: entries.map(({ entry }) => entry.selector ?? ''),
        }
      );
      const matches = entries
        .filter(({ entry }, i) => {
          if (entry.selector && !selectorHits[i]) return false;
          if (!entry.colors) return true;
          return entry.colors.some(
            (pair) =>
              pair.fg === data?.fgColor?.toLowerCase() && pair.bg === data?.bgColor?.toLowerCase()
          );
        })
        .map(({ index }) => index);
      findings.push({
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

/** Fails on the findings no entry matches, then on the entries of this page nothing matched. */
function expectOnlyKnown(name: PageName, findings: readonly (Finding & { scheme: string })[]) {
  const unlisted = findings
    .filter((finding) => finding.matches.length === 0)
    .map(
      (f) => `${f.rule} (${f.scheme}) ${f.target}\n    ${f.html}\n    ${f.summary}\n    ${f.help}`
    );
  expect(
    unlisted,
    `${name}: violations no entry of e2e/axe-known.ts matches. Fix them, or list them against their open issue.`
  ).toEqual([]);

  const matched = new Set(findings.flatMap((finding) => finding.matches));
  const gone = KNOWN.map((entry, index) => ({ entry, index }))
    .filter(({ entry, index }) => onPage(entry, name) && !matched.has(index))
    .map(({ entry }) => `${entry.rule} #${entry.issue}: ${entry.what}`);
  expect(
    gone,
    `${name}: entries of e2e/axe-known.ts that match nothing here. If the issue fixed them, take this page out of the entry (or remove the entry).`
  ).toEqual([]);
}

test.describe('axe on the React example pages', REACT_TAGS, () => {
  for (const name of REACT_PAGES) {
    test(`axe: ${name}`, async ({ page, baseURL }) => {
      test.setTimeout(PAGE_TEST_TIMEOUT_MS);
      const findings: (Finding & { scheme: string })[] = [];
      for (const scheme of ['light', 'dark'] as const) {
        // The site follows prefers-color-scheme (respectPrefersColorScheme), read on load.
        await page.emulateMedia({ colorScheme: scheme });
        await page.goto(`${baseURL}${name}`, { timeout: READY_TIMEOUT_MS });
        await page.waitForSelector('h1', { timeout: READY_TIMEOUT_MS });
        if (!EMPTY_ON_LOAD.includes(name)) {
          await page.waitForFunction(
            () => {
              const views = [...document.querySelectorAll('[data-waveform-state]')];
              return (
                views.length > 0 &&
                views.every((view) => view.getAttribute('data-waveform-state') === 'ready')
              );
            },
            null,
            { timeout: READY_TIMEOUT_MS }
          );
        }
        await page.waitForTimeout(SETTLE_MS);
        findings.push(...(await scan(page, name)).map((finding) => ({ ...finding, scheme })));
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
      // Every editor on the page has an engine and has settled its sources.
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('daw-editor')].every((node) => {
            const editor = node as unknown as {
              engine?: unknown;
              _arrangement?: { sources: { getSnapshot(): { isLoading: boolean } } };
            };
            return (
              !!editor.engine && editor._arrangement?.sources.getSnapshot().isLoading === false
            );
          }),
        null,
        { timeout: READY_TIMEOUT_MS }
      );
      await page.waitForTimeout(SETTLE_MS);
      const findings = (await scan(page, name)).map((finding) => ({ ...finding, scheme: 'page' }));
      expectOnlyKnown(name, findings);
    });
  }
});
