/**
 * No element writes a `--daw-*` property into an inline style (#1239). An
 * inline value on the editor, or on an element inside it, wins over the value
 * the element would inherit, as the editor's old `:host` declarations did: a
 * page's `:root`, wrapper or `<body>` value would stop there. This runs the
 * elements, so it sees a name however the source builds it (a template
 * literal, a variable, a loop over the theme table, a `styleMap` key): it is
 * the complete check; `theme-defaults.test.ts`'s text scan sees literal names
 * only.
 *
 * Two parts: an editor with an audio clip, a MIDI clip, a timescale and a
 * transport, drawn as a page has it; and every element the package defines
 * (read from its `@customElement(…)` and `customElements.define(…)` calls,
 * so a new element is covered without editing this test), each connected on
 * its own and drawn. Not reached past their first render: the parts drawn
 * only with data or a link the standalone element lacks (`<daw-player>` with
 * no `src`, `<daw-spectrogram>` with no data, `<daw-annotation-track>`,
 * `<daw-annotation>` and `<daw-annotation-list>` with no annotations or
 * editor, `<daw-grid>` with no grid, `<daw-selection>` with no width, which
 * draws nothing, the track-control elements with no track), and the parts of
 * the editor drawn only in a state the mount does not reach (a selection, a
 * recording preview, a loading or failed clip, annotations).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import {
  appendTrackElement,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
} from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

beforeAll(async () => {
  // Every element defined before the editor clones its templates (happy-dom
  // upgrades a cloned element only when its class is already defined).
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  restoreFetch();
  vi.restoreAllMocks();
});

type Drawn = Element & { updateComplete?: Promise<unknown> };

const srcDir = join(__dirname, '..');

/** The text of every source file of the package (tests left out). */
function sourceTexts(dir: string = srcDir): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return entry === '__tests__' ? [] : sourceTexts(path);
    return path.endsWith('.ts') ? [readFileSync(path, 'utf8')] : [];
  });
}

/**
 * Every tag the package defines, from its `@customElement(…)` and
 * `customElements.define(…)` calls (any quotes, any whitespace), and the
 * number of those calls, counted with a looser pattern: a call whose tag the
 * first pattern cannot read makes the two differ.
 */
function definedTags(): { tags: string[]; calls: number } {
  const texts = sourceTexts();
  const tags = texts.flatMap((text) =>
    [...text.matchAll(/(?:@customElement|customElements\.define)\(\s*['"`]([a-z0-9-]+)['"`]/g)].map(
      (m) => m[1]
    )
  );
  const calls = texts.reduce(
    (n, text) => n + [...text.matchAll(/@customElement\s*\(|customElements\.define\s*\(/g)].length,
    0
  );
  return { tags, calls };
}

/** Every element of the tree under `root`, through each shadow root. */
function walk(root: Element | ShadowRoot, out: Element[] = []): Element[] {
  for (const el of root.children) {
    out.push(el);
    if (el.shadowRoot) walk(el.shadowRoot, out);
    walk(el, out);
  }
  return out;
}

/** Let every element under `root` that draws finish drawing, inside shadow roots too. */
async function drawAll(root: Element, rounds = 3): Promise<void> {
  for (let round = 0; round < rounds; round++) {
    await Promise.all(walk(root).map((el) => (el as Drawn).updateComplete));
  }
}

/** `element: --daw-name` for each `--daw-*` property in the inline style of these elements. */
function inlineThemeProperties(elements: Element[]): string[] {
  return elements.flatMap((el) => {
    const style = (el as HTMLElement).style;
    if (!style) return [];
    // happy-dom's declaration is not iterable: read it by index.
    const names = Array.from({ length: style.length }, (_, i) => style.item(i));
    return names
      .filter((name) => name.startsWith('--daw-'))
      .map((name) => `${el.localName}: ${name}`);
  });
}

describe('inline theme properties', () => {
  it('no element inside or beside an editor sets a --daw-* property in its inline style', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const page = document.createElement('div');
    document.body.appendChild(page);
    const editor = (await mountEditor({
      adapter: makeFakeAdapter().adapter,
      parent: page,
      before: (e) => {
        e.id = 'ed';
        e.setAttribute('timescale', '');
        stubPeakPipeline(e);
      },
      html: '<daw-track name="A"><daw-clip src="/a.wav"></daw-clip></daw-track>',
    })) as DawEditorElement;
    await appendTrackElement(editor, {
      name: 'M',
      midi: { notes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }] },
    });
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'ed');
    for (const tag of ['daw-play-pause-button', 'daw-stop-button', 'daw-time-display']) {
      transport.appendChild(document.createElement(tag));
    }
    page.appendChild(transport);
    await settle(editor);
    await drawAll(page);

    const elements = [page, ...walk(page)];
    // The scan reached the drawn parts (a scan of nothing passes for nothing).
    const tags = new Set(elements.map((el) => el.localName));
    for (const tag of [
      'daw-editor',
      'daw-waveform',
      'daw-piano-roll',
      'daw-ruler',
      'daw-track-controls',
      'daw-play-pause-button',
    ]) {
      expect(tags, tag).toContain(tag);
    }
    expect(inlineThemeProperties(elements)).toEqual([]);
  });

  it('no element the package defines sets a --daw-* property in its inline style', async () => {
    const { tags, calls } = definedTags();
    // Every definition in the source was read: one the tag pattern misses
    // (another quote, a call spread over lines) leaves the counts unequal.
    expect(tags.length).toBe(calls);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags.length).toBeGreaterThanOrEqual(30);
    const notUpgraded: string[] = [];
    const found: string[] = [];
    for (const tag of tags) {
      const ctor = customElements.get(tag);
      const host = document.createElement('div');
      document.body.appendChild(host);
      const el = document.createElement(tag);
      host.appendChild(el);
      await drawAll(host);
      // The tag has a registered class (the package's entry imported its file), so the
      // element was upgraded and drawn, not left an unknown tag.
      if (!ctor || !(el instanceof ctor)) notUpgraded.push(tag);
      found.push(...inlineThemeProperties(walk(host)));
      host.remove();
    }
    expect(notUpgraded).toEqual([]);
    expect(found).toEqual([]);
  });
});
