/* eslint-disable @typescript-eslint/no-explicit-any */
// #1267: `<daw-editor fades>` draws each clip's fades (React's
// `<WaveformFades />`), off by default; loading clips too; the trim preview
// shortens them with the clip.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { DEFAULT_CLIP_HEADER_HEIGHT } from '@waveform-playlist/core';
import {
  makeFakeAdapter,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

let editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  restoreFetch();
  vi.restoreAllMocks();
});

const CLIP =
  '<daw-track name="T"><daw-audio-clip src="/a.wav" start="0" duration="2" fade-in="0.5" ' +
  'fade-out="1"></daw-audio-clip></daw-track>';

async function mount(attributes: string, options: { hold?: boolean } = {}): Promise<any> {
  const fake = makeFakeAdapter();
  stubFetch({ '/a.wav': 'ok' });
  if (options.hold) fake.holdDecode('/a.wav');
  const host = document.createElement('div');
  host.innerHTML = `<daw-editor ${attributes}></daw-editor>`;
  const editor = host.firstElementChild as any;
  stubPeakPipeline(editor);
  editor.adapter = fake.adapter;
  editor.innerHTML = CLIP;
  document.body.appendChild(host);
  editors.push(host);
  await tick(2);
  if (!options.hold) await settle(editor);
  await editor.updateComplete;
  return editor;
}

const drawings = (editor: any): SVGElement[] => [
  ...editor.shadowRoot.querySelectorAll('.clip-container svg.clip-fade'),
];

describe('<daw-editor fades>', () => {
  it('draws no fade by default', async () => {
    const editor = await mount('');
    expect(editor.fades).toBe(false);
    expect(editor.shadowRoot.querySelector('.clip-container')).not.toBeNull();
    expect(drawings(editor)).toHaveLength(0);
  });

  it('with the attribute: one drawing per fade inside the clip, fade-in on the left, fade-out on the right', async () => {
    const editor = await mount('fades');
    expect(editor.fades).toBe(true);
    const [fadeIn, fadeOut] = drawings(editor);
    expect(fadeIn.dataset.fade).toBe('in');
    expect(fadeIn.style.left).toBe('0px');
    expect(fadeOut.dataset.fade).toBe('out');
    expect(fadeOut.style.right).toBe('0px');
    // 1 s of fade-out is twice the 0.5 s fade-in, at the editor's zoom.
    expect(parseFloat(fadeOut.style.width)).toBeGreaterThan(0);
    expect(
      Math.abs(parseFloat(fadeOut.style.width) - 2 * parseFloat(fadeIn.style.width))
    ).toBeLessThanOrEqual(1);
    expect(fadeIn.getAttribute('aria-hidden')).toBe('true');
  });

  it("the clip header's box has the height of clip-header-height, by default core's", async () => {
    const headers = (editor: Awaited<ReturnType<typeof mount>>) =>
      [...editor.shadowRoot.querySelectorAll('.clip-header')].map(
        (header) => (header as HTMLElement).style.height
      );
    expect(headers(await mount('clip-headers'))).toEqual([`${DEFAULT_CLIP_HEADER_HEIGHT}px`]);
    expect(headers(await mount('clip-headers clip-header-height="30"'))).toEqual(['30px']);
  });

  it('starts below the clip header', async () => {
    const editor = await mount('fades clip-headers clip-header-height="30"');
    for (const svg of drawings(editor)) expect(svg.style.top).toBe('30px');
  });

  it('follows the property, which does not write the attribute', async () => {
    const editor = await mount('');
    editor.fades = true;
    await editor.updateComplete;
    expect(drawings(editor)).toHaveLength(2);
    expect(editor.hasAttribute('fades')).toBe(false);
    editor.fades = false;
    await editor.updateComplete;
    expect(drawings(editor)).toHaveLength(0);
  });

  it('draws the fades of a clip still loading inside its dimmed body, as React does', async () => {
    const editor = await mount('fades clip-headers', { hold: true });
    const placeholder = editor.shadowRoot.querySelector('.clip-container.placeholder');
    expect(placeholder).not.toBeNull();
    // the body carries the placeholder opacity; the header above it does not
    const fades = placeholder.querySelectorAll('.placeholder-body > svg.clip-fade');
    expect(fades).toHaveLength(2);
    // the body starts below the header, so the drawings start at its top
    for (const svg of fades) expect((svg as SVGElement).style.top).toBe('0px');
    expect(placeholder.querySelector('.placeholder-body').style.top).toBe(
      `${DEFAULT_CLIP_HEADER_HEIGHT}px`
    );
  });
});
