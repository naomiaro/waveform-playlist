/**
 * No element writes a `--daw-*` property into an inline style (#1239). An
 * inline value on the editor, or on an element inside it, wins over the value
 * the element would inherit, as the editor's old `:host` declarations did: a
 * page's `:root`, wrapper or `<body>` value would stop there. This runs the
 * elements, so it sees a name however the source builds it (a template
 * literal, a variable, a loop over the theme table, a `styleMap` key);
 * `theme-defaults.test.ts` scans the stylesheets and the source text.
 */
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import {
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

/** Every element of the tree under `root`, through each shadow root. */
function walk(root: Element | ShadowRoot, out: Element[] = []): Element[] {
  for (const el of root.children) {
    out.push(el);
    if (el.shadowRoot) walk(el.shadowRoot, out);
    walk(el, out);
  }
  return out;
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
        stubPeakPipeline(e);
      },
      html: '<daw-track name="A"><daw-clip src="/a.wav"></daw-clip></daw-track>',
    })) as DawEditorElement;
    page.insertAdjacentHTML(
      'beforeend',
      `<daw-transport for="ed">
         <daw-play-pause-button></daw-play-pause-button>
         <daw-stop-button></daw-stop-button>
         <daw-time-display></daw-time-display>
       </daw-transport>`
    );
    await settle(editor);
    // Let every element that has drawn draw once more, inside shadow roots too.
    for (let round = 0; round < 3; round++) {
      await Promise.all(walk(page).map((el) => (el as Drawn).updateComplete));
    }

    const elements = [page, ...walk(page)];
    // The scan reached the drawn parts (a scan of nothing passes for nothing).
    const tags = new Set(elements.map((el) => el.localName));
    for (const tag of [
      'daw-editor',
      'daw-waveform',
      'daw-track-controls',
      'daw-play-pause-button',
    ]) {
      expect(tags, tag).toContain(tag);
    }

    const inline = elements.flatMap((el) => {
      const style = (el as HTMLElement).style;
      if (!style) return [];
      // happy-dom's declaration is not iterable: read it by index.
      const names = Array.from({ length: style.length }, (_, i) => style.item(i));
      return names
        .filter((name) => name.startsWith('--daw-'))
        .map((name) => `${el.localName}: ${name}`);
    });
    expect(inline).toEqual([]);
  });
});
