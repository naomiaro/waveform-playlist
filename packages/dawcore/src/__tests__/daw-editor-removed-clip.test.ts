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
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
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
const DROPPED =
  /a recording covered the rest of this clip's audio \(its peaks end where the take ends\); the part after the take is removed/;

describe('a clip with nothing of its audio left is reported (#859)', () => {
  it('a declared <daw-audio-clip> removed when its audio arrives fires daw-clip-error', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav" offset="100"></daw-audio-clip><daw-audio-clip src="/b.wav" start="10"></daw-audio-clip></daw-track>'
    );
    await settle(ed);
    const gone = ed.querySelector('daw-audio-clip') as any;
    expect(ed._arrangement.getTracks()[0].clips.some((c: any) => c.id === gone.clipId)).toBe(false);
    expect(errors).toHaveLength(1);
    expect(errors[0].clipId).toBe(gone.clipId);
    expect(errors[0].message).toMatch(REMOVED);
  });

  it('addClip of such a clip on a loaded source rejects with that error', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>'
    );
    await settle(ed);
    const trackId = ed._arrangement.getTracks()[0].id;
    await expect(ed.addClip(trackId, { src: '/a.wav', start: 20, offset: 100 })).rejects.toThrow(
      REMOVED
    );
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(REMOVED)]);
  });

  it("a loading tail the editor's own take dropped fires daw-clip-error with its own message (#1067)", async () => {
    stubFetch({ '/a.wav': 'ok', '/l.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/l.wav');
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav" start="10"></daw-audio-clip></daw-track>',
      fake
    );
    await settle(ed);
    const trackId = ed._arrangement.getTracks()[0].id;
    // A clip still loading whose peaks end one grid unit after 2 s, and a
    // take over [1 s, 2 s): the tail after the take has less than a unit of
    // its peaks left, and the take's carve drops it.
    const loading = {
      id: 'L',
      src: '/l.wav',
      start: 0.5661378698889166,
      offset: 1.0236433413811028,
      waveformData: { sample_rate: 48000, scale: 256, duration: 2.4575054751194543 },
    };
    ed._arrangement.updateTrack(trackId, (t: any) => ({ ...t, clips: [...t.clips, loading] }));
    const buffer = { length: 48000, numberOfChannels: 1, sampleRate: 48000, duration: 1 };
    ed._addRecordedClip(trackId, buffer, 1, 1, 0);
    await vi.waitFor(() => expect(errors).toHaveLength(1));
    expect(errors).toEqual([
      { clipId: 'L-carve-564480000', message: expect.stringMatching(DROPPED) },
    ]);
    expect(errors[0].message).not.toMatch(REMOVED);
  });

  it("an app's own removal requested in removedClips fires no daw-clip-error (#1067 ruling 5)", async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/a.wav');
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>',
      fake
    );
    const trackId = ed._arrangement.getTracks()[0].id;
    ed._arrangement.updateTrack(trackId, (t: any) => ({ ...t, clips: [] }), {
      removedClips: ['tail-carve-1'],
    });
    expect(ed._arrangement.getTracks()[0].clips).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('addClip of a clip an app removes by listing it in removedClips rejects as removed, not with the arrival error', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/b.wav');
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>',
      fake
    );
    await settle(ed);
    const trackId = ed._arrangement.getTracks()[0].id;
    const added = ed.addClip(trackId, { src: '/b.wav', start: 20 });
    added.catch(() => {});
    let clipId = '';
    await vi.waitFor(() => {
      const clip = ed._arrangement.getTracks()[0].clips.find((c: any) => c.src === '/b.wav');
      expect(clip).toBeDefined();
      clipId = clip.id;
    });
    ed._arrangement.updateTrack(
      trackId,
      (t: any) => ({ ...t, clips: t.clips.filter((c: any) => c.id !== clipId) }),
      { removedClips: [clipId] }
    );
    await expect(added).rejects.toThrow('was removed before its audio loaded');
    expect(errors).toEqual([]);
  });

  it("addClip of a clip still loading that the editor's take drops under its own id rejects with the take's message", async () => {
    stubFetch({ '/a.wav': 'ok', '/c.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/c.wav');
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav" start="10"></daw-audio-clip></daw-track>',
      fake
    );
    await settle(ed);
    const trackId = ed._arrangement.getTracks()[0].id;
    const added = ed.addClip(trackId, { src: '/c.wav', start: 3.7301158446027505 });
    added.catch(() => {});
    let clipId = '';
    await vi.waitFor(() => {
      const clip = ed._arrangement.getTracks()[0].clips.find((c: any) => c.src === '/c.wav');
      expect(clip).toBeDefined();
      clipId = clip.id;
    });
    // Peaks that end less than a grid unit after the take [3 s, 4 s): the
    // clip starts in the take, and the carve drops it under its own id.
    ed._arrangement.updateTrack(trackId, (t: any) => ({
      ...t,
      clips: t.clips.map((c: any) =>
        c.id === clipId
          ? {
              ...c,
              offset: 1.0155560853963512,
              waveformData: { sample_rate: 48000, scale: 256, duration: 1.2854402439903643 },
            }
          : c
      ),
    }));
    const buffer = { length: 48000, numberOfChannels: 1, sampleRate: 48000, duration: 1 };
    ed._addRecordedClip(trackId, buffer, 3, 1, 0);
    // The take's own report reaches the call before the editor's watcher.
    await expect(added).rejects.toThrow(DROPPED);
    expect(errors).toEqual([{ clipId, message: expect.stringMatching(DROPPED) }]);
  });

  it('a clip an app removes is not reported', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/a.wav');
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>',
      fake
    );
    const clipEl = ed.querySelector('daw-audio-clip') as any;
    ed.removeClip(clipEl.clipId);
    await new Promise((r) => setTimeout(r, 10));
    expect(errors).toEqual([]);
  });

  it('a clip still loading moved into an entering track is not reported', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/a.wav');
    const { ed, errors } = await setup(
      '<daw-track name="A"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>',
      fake
    );
    await new Promise((r) => setTimeout(r, 10));
    const clipEl = ed.querySelector('daw-audio-clip') as any;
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

  it('addClip from a daw-clip-ready handler: still reported, and it rejects with the removal (#962 review)', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const { ed, errors } = await setup(
      '<daw-track name="T"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>'
    );
    await settle(ed);
    const trackId = ed._arrangement.getTracks()[0].id;
    let inner: Promise<string> | null = null;
    ed.addEventListener(
      'daw-clip-ready',
      () => {
        inner = ed.addClip(trackId, { src: '/a.wav', start: 40, offset: 100 }).then(
          () => 'resolved',
          (e: Error) => e.message
        );
      },
      { once: true }
    );
    await ed.addClip(trackId, { src: '/a.wav', start: 20 });
    expect(inner).not.toBeNull();
    expect(await inner).toMatch(REMOVED);
    expect(errors.map((e) => e.message)).toEqual([expect.stringMatching(REMOVED)]);
  });

  it("an app's own removal during an arrival is not reported (#962 review)", async () => {
    stubFetch({ '/x.wav': 'ok', '/y.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/y.wav');
    const { ed, errors } = await setup('', fake);
    const handed = createArrangement({
      tracks: [
        {
          ...createTrack({ name: 'H', clips: [] }),
          id: 'H',
          clips: [
            { id: 'a', src: '/x.wav' },
            { id: 'm', src: '/y.wav', start: 10 },
          ],
        },
      ],
    });
    handed.subscribe((info) => {
      if (info.type !== 'load') return;
      const track = handed.getTracks()[0];
      if (track.clips.some((c) => c.id === 'm')) {
        handed.updateTrack('H', (t) => ({ ...t, clips: t.clips.filter((c) => c.id !== 'm') }));
      }
    });
    ed.arrangement = handed;
    await new Promise((r) => setTimeout(r, 30));
    expect(handed.getTracks()[0].clips.map((c) => c.id)).toEqual(['a']);
    expect(errors).toEqual([]);
  });
});
