/* eslint-disable @typescript-eslint/no-explicit-any */
// #859: a loading clip with nothing of its audio left after its offset is
// removed by the arrangement when its audio arrives (maintainer's choice);
// the editor reports it with daw-clip-error (maintainer, "a"), and addClip()
// rejects with that error.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  restoreFetch();
  vi.restoreAllMocks();
});

async function setup(html: string, fake = makeFakeAdapter()) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const errors: { clipId: string; message: string }[] = [];
  const ed: any = await mountEditor({
    adapter: fake.adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.addEventListener('daw-clip-error', (ev: any) =>
        errors.push({ clipId: ev.detail.clipId, message: String(ev.detail.error?.message) })
      );
    },
    html,
  });
  editors.push(ed);
  return { ed, errors, fake };
}

const REMOVED = /its offset is at or past the end of its audio; the clip is removed/;

describe('a clip with nothing of its audio left is reported (#859)', () => {
  it('a declared <daw-clip> removed when its audio arrives fires daw-clip-error', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-clip src="/a.wav" offset="100"></daw-clip><daw-clip src="/b.wav" start="10"></daw-clip></daw-track>'
    );
    await settle(ed);
    const gone = ed.querySelector('daw-clip') as any;
    expect(ed._arrangement.getTracks()[0].clips.some((c: any) => c.id === gone.clipId)).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0].clipId).toBe(gone.clipId);
    expect(errors[0].message).toMatch(REMOVED);
  });

  it('addClip of such a clip on a loaded source rejects with that error', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-clip src="/a.wav"></daw-clip></daw-track>'
    );
    await settle(ed);
    const trackId = ed._arrangement.getTracks()[0].id;
    await expect(ed.addClip(trackId, { src: '/a.wav', start: 20, offset: 100 })).rejects.toThrow(
      REMOVED
    );
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(REMOVED)]);
  });

  it('a clip an app removes is not reported', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/a.wav');
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-clip src="/a.wav"></daw-clip></daw-track>',
      fake
    );
    const clipEl = ed.querySelector('daw-clip') as any;
    ed.removeClip(ed._arrangement.getTracks()[0].id, clipEl.clipId);
    await new Promise((r) => setTimeout(r, 10));
    expect(errors).toEqual([]);
  });

  it('a clip still loading moved into an entering track is not reported', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/a.wav');
    const { ed, errors } = await setup(
      '<daw-track name="A"><daw-clip src="/a.wav"></daw-clip></daw-track>',
      fake
    );
    await new Promise((r) => setTimeout(r, 10));
    const clipEl = ed.querySelector('daw-clip') as any;
    const late = document.createElement('daw-track') as any;
    late.setAttribute('name', 'Late');
    ed.appendChild(late);
    late.appendChild(clipEl);
    await new Promise((r) => setTimeout(r, 20));
    expect(
      ed._arrangement
        .getTracks()
        .find((t: any) => t.id === late.trackId)
        ?.clips.map((c: any) => c.id)
    ).toEqual([clipEl.clipId]);
    expect(errors).toEqual([]);
  });
});
