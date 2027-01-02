/** A start the browser may refuse, on the real Tone.js. */
import './helpers/realTone';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorEngine } from '@waveform-playlist/engine';
import { createToneAdapter } from '../TonePlayoutAdapter';
import { resumeGlobalAudioContext } from '../audioContext';
import { newPage } from './helpers/song';

/** What is asked of the page and of Tone's context, in order. */
let done: unknown[];
let policy: 'allowed' | 'disallowed';

beforeEach(() => {
  done = [];
  policy = 'allowed';
  vi.stubGlobal('document', {});
  vi.stubGlobal('navigator', {
    getAutoplayPolicy: (context: unknown) => {
      done.push(context);
      return policy;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

/** Tone's context before its first resume. */
async function suspendedPage() {
  const { raw } = await newPage(0);
  raw.state = 'suspended';
  raw.resume = async () => {
    done.push('resume');
    raw.state = 'running';
  };
  return raw;
}

describe('init', () => {
  // A click counts for the task it is in: nothing may be awaited on the way.
  it('asks the browser and resumes in the task it is called in, in that order', async () => {
    const raw = await suspendedPage();
    const engine = new EditorEngine({ adapter: createToneAdapter() });
    const started = engine.init();
    expect(done).toHaveLength(2);
    expect(done[0]).toBe(raw);
    expect(done[1]).toBe('resume');
    await started;
    engine.dispose();
  });

  it("asks about the browser's context where Tone wraps it", async () => {
    const raw = await suspendedPage();
    const inside = { state: 'suspended', currentTime: 0 };
    Object.assign(raw, { _nativeAudioContext: inside });
    const adapter = createToneAdapter();
    await adapter.init();
    expect(done[0]).toBe(inside);
    adapter.dispose();
  });

  it('rejects where it is refused and does not resume; the next one asks again', async () => {
    const raw = await suspendedPage();
    policy = 'disallowed';
    const adapter = createToneAdapter();
    await expect(adapter.init()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(done).toEqual([raw]);
    policy = 'allowed';
    await adapter.init();
    expect(done.slice(1)).toEqual([raw, 'resume']);
    adapter.dispose();
  });
});

describe('resumeGlobalAudioContext', () => {
  it("asks about the browser's context and resumes in the task it is called in", async () => {
    const raw = await suspendedPage();
    const inside = { state: 'suspended', currentTime: 0 };
    Object.assign(raw, { _nativeAudioContext: inside });
    const resumed = resumeGlobalAudioContext();
    expect(done).toHaveLength(2);
    expect(done[0]).toBe(inside);
    expect(done[1]).toBe('resume');
    await resumed;
  });

  it('rejects where it is refused and does not resume; the next call asks again', async () => {
    const raw = await suspendedPage();
    policy = 'disallowed';
    await expect(resumeGlobalAudioContext()).rejects.toMatchObject({ name: 'NotAllowedError' });
    expect(done).toEqual([raw]);
    policy = 'allowed';
    await resumeGlobalAudioContext();
    expect(done.slice(1)).toEqual([raw, 'resume']);
  });
});
