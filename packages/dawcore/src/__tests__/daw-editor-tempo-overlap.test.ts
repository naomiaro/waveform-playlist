/* eslint-disable @typescript-eslint/no-explicit-any */
// A tempo change can make clips of a track overlap without an edit (#1343,
// #1062). The editor then refuses an edit only for an overlap it adds, and a
// recorded take is saved.
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
  await import('../elements/daw-audio-clip');
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  restoreFetch();
  vi.restoreAllMocks();
});

const HTML =
  '<daw-track name="T" timebase="beats">' +
  '<daw-audio-clip src="/a.wav" start="0" duration="1"></daw-audio-clip>' +
  '<daw-audio-clip src="/a.wav" start="1" duration="1"></daw-audio-clip>' +
  '<daw-audio-clip src="/a.wav" start="8" duration="1"></daw-audio-clip>' +
  '</daw-track><daw-track name="U"><daw-audio-clip src="/a.wav" start="40" duration="1"></daw-audio-clip></daw-track>';

/** At 240 bpm the first two clips of T overlap (0 to 1 s, 0.5 to 1.5 s); the third is at 4 s. */
async function overlapped() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubFetch({ '/a.wav': 'ok' });
  const refused: string[] = [];
  const lostTakes: string[] = [];
  const ed: any = await mountEditor({
    adapter: makeFakeAdapter().adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.addEventListener('daw-clip-error', (ev: any) => refused.push(ev.detail.error.message));
      e.addEventListener('daw-recording-error', (ev: any) =>
        lostTakes.push(ev.detail.error.message)
      );
    },
    html: HTML,
  });
  editors.push(ed);
  await settle(ed);
  ed.bpm = 240;
  await settle(ed);
  const track = () => ed._arrangement.getTracks()[0];
  expect(track().clips.map((c: any) => [c.start, c.duration])).toEqual([
    [0, 1],
    [0.5, 1],
    [4, 1],
  ]);
  return { ed, refused, lostTakes, track, clipIds: track().clips.map((c: any) => c.id) };
}

const buffer = { length: 48000, numberOfChannels: 1, sampleRate: 48000, duration: 1 };

describe('a track whose clips a tempo change made overlap (#1343)', () => {
  it('removeClip removes a clip; Undo brings it back', async () => {
    const { ed, track, clipIds } = await overlapped();
    ed.removeClip(clipIds[2]);
    await settle(ed);
    expect(track().clips.map((c: any) => c.id)).toEqual(clipIds.slice(0, 2));
    ed.undo();
    expect(track().clips.map((c: any) => c.id)).toEqual(clipIds);
  });

  it.each([
    ['away from the overlap', 20],
    ['over the overlap', 0.25],
  ])('a take is saved %s', async (_, start) => {
    const { ed, lostTakes, track } = await overlapped();
    await ed._addRecordedClip(track().id, buffer, start, 1, 0);
    expect(lostTakes).toEqual([]);
    expect(track().clips.some((c: any) => c.start === start && c.duration === 1)).toBe(true);
  });

  it('updateClip changes the gain of each clip, and moves one to a free place', async () => {
    const { ed, refused, track, clipIds } = await overlapped();
    for (const id of clipIds) ed.updateClip(id, { gain: 0.5 });
    ed.updateClip(clipIds[2], { start: 6 });
    expect(refused).toEqual([]);
    expect(track().clips.map((c: any) => [c.gain, c.start])).toEqual([
      [0.5, 0],
      [0.5, 0.5],
      [0.5, 6],
    ]);
  });

  it('updateClip that adds an overlap is refused, and names the clip it meets', async () => {
    const { ed, refused, track, clipIds } = await overlapped();
    ed.updateClip(clipIds[2], { start: 1.25 });
    expect(refused).toHaveLength(1);
    expect(refused[0]).toContain('overlaps clip "' + clipIds[1] + '"');
    expect(track().clips[2].start).toBe(4);
  });

  it('a <daw-audio-clip> moved in from another track enters a free place', async () => {
    const { ed, refused, track } = await overlapped();
    const [t, u] = ed.querySelectorAll('daw-track');
    const clipEl = u.querySelector('daw-audio-clip');
    t.appendChild(clipEl);
    await settle(ed);
    await vi.waitFor(() => expect(track().clips).toHaveLength(4));
    expect(track().clips[3].id).toBe(clipEl.clipId);
    expect(refused).toEqual([]);
  });
});
