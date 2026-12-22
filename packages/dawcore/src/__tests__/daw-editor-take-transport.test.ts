// #1294: what pauses or stops playback ends a running take, whoever asks (a
// button, a key, the page, the engine), the end of a take stops the playback
// that runs with it, a take starts at rest, and nothing moves the playhead
// during one. The React editor does the same
// (playbackDuringTake.test.tsx in browser).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@waveform-playlist/worklets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/worklets')>()),
  addRecordingWorkletModule: vi.fn(async (addModule: (url: string) => Promise<void>) => {
    await addModule('blob:mock-recording-processor');
  }),
}));

import { createArrangement } from '@waveform-playlist/engine';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const STREAM = {
  getAudioTracks: () => [
    {
      getSettings: () => ({ channelCount: 1 }),
      addEventListener: () => {},
      removeEventListener: () => {},
    },
  ],
} as unknown as MediaStream;

const EVENTS = [
  'daw-play',
  'daw-pause',
  'daw-stop',
  'daw-seek',
  'daw-selection',
  'daw-recording-start',
  'daw-recording-complete',
  'daw-recording-error',
] as const;

const frames = (count: number) =>
  new Promise<void>((resolve) => {
    const next = (left: number) =>
      left === 0 ? resolve() : requestAnimationFrame(() => next(left - 1));
    next(count);
  });

async function setup() {
  const fake = makeFakeAdapter();
  /** What the capture was told: start, stop. */
  const commands: string[] = [];
  let releaseSetup: (() => void) | null = null;
  const adapter = Object.assign(fake.adapter, {
    addWorkletModule: vi.fn(async () => {}),
    createMediaStreamSource: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createAudioWorkletNode: vi.fn(() => {
      const port = {
        onmessage: null as ((e: { data: unknown }) => void) | null,
        postMessage: ({ command }: { command: string }) => {
          commands.push(command);
          if (command === 'stop') port.onmessage?.({ data: { channels: [], done: true } });
        },
      };
      return { port, disconnect: vi.fn() };
    }),
  });
  const editor = await mountEditor({
    adapter,
    html: `<daw-keyboard-shortcuts playback></daw-keyboard-shortcuts>
      <daw-annotation-track><daw-annotation id="x" start="3" end="6">X</daw-annotation></daw-annotation-track>`,
  });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  editor.id = 'editor';
  const transport = document.createElement('daw-transport');
  transport.setAttribute('for', 'editor');
  transport.innerHTML =
    '<daw-play-pause-button></daw-play-pause-button><daw-stop-button></daw-stop-button>' +
    '<daw-record-button></daw-record-button>';
  document.body.append(transport);
  await frames(3);
  const seen: string[] = [];
  for (const name of EVENTS) editor.addEventListener(name, () => void seen.push(name));

  const trackId = await editor.addTrack({ name: 'Take' });
  const inner = (tag: string) =>
    transport.querySelector(tag)!.shadowRoot!.querySelector('button') as HTMLButtonElement;
  return {
    editor,
    adapter: fake.adapter,
    trackId,
    commands,
    seen,
    clockAt: (seconds: number) => (fake.adapter.seek as (time: number) => void)(seconds),
    plays: () => (fake.adapter.play as ReturnType<typeof vi.fn>).mock.calls,
    playPause: () => inner('daw-play-pause-button'),
    stopButton: () => inner('daw-stop-button'),
    recordButton: () => inner('daw-record-button'),
    record: (overdub: boolean) => editor.startRecording(STREAM, { trackId, overdub }),
    /** The capture's setup waits until this is called. */
    holdSetup: () => {
      adapter.addWorkletModule = vi.fn(
        () => new Promise<void>((resolve) => (releaseSetup = resolve))
      );
      return () => releaseSetup!();
    },
  };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** An overdub: the take and playback began at 2, and the clock has come to 5. */
async function overdub() {
  const s = await setup();
  s.editor.seekTo(2);
  await s.record(true);
  expect(s.editor.isPlaying).toBe(true);
  s.clockAt(5);
  s.seen.length = 0;
  s.commands.length = 0;
  return s;
}

const key = (value: string) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true }));

describe('the end of a take', () => {
  const ways: [string, (s: Setup) => void][] = [
    ['the Play/Pause button', (s) => s.playPause().click()],
    ['Space', () => key(' ')],
    ['togglePlayPause()', (s) => s.editor.togglePlayPause()],
    ['pause()', (s) => s.editor.pause()],
    ['the Stop button', (s) => s.stopButton().click()],
    ['Escape', () => key('Escape')],
    ['stop()', (s) => s.editor.stop()],
  ];
  const others: [string, (s: Setup) => void][] = [
    ['stopRecording()', (s) => void s.editor.stopRecording()],
    ["the page's own pause of the engine", (s) => s.editor.engine!.pause()],
    ["the page's own stop of the engine", (s) => s.editor.engine!.stop()],
  ];
  it.each([...ways, ...others])(
    '%s ends an overdub once, stops playback, and the cursor is where it began',
    async (_name, end) => {
      const s = await overdub();
      end(s);
      expect(s.editor.isPlaying).toBe(false);
      expect(s.editor.isPaused).toBe(false);
      expect(s.editor.arrangement.takes).toEqual([]);
      await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
      expect(s.commands).toEqual(['stop']);
      // The capture gave no audio, so the take ends with its error event.
      expect(s.seen).toEqual(['daw-stop', 'daw-recording-error']);
      expect(s.editor.currentTime).toBe(2);
      expect(s.editor.engine!.getCurrentTime()).toBe(2);
    }
  );

  it.each(ways)('%s ends a take alone', async (_name, end) => {
    const s = await setup();
    s.editor.seekTo(2);
    await s.record(false);
    await frames(2);
    end(s);
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.commands).toEqual(['start', 'stop']);
    expect(s.plays()).toEqual([]);
    expect(s.editor.currentTime).toBe(2);
  });

  it('a play that reaches its end ends the take', async () => {
    const s = await setup();
    await s.record(false);
    await s.editor.play(0, 4);
    s.clockAt(4.1);
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.commands).toEqual(['start', 'stop']);
    expect(s.editor.isPlaying).toBe(false);
  });

  it('a play the page started on the engine: Stop returns to where the take began', async () => {
    const s = await setup();
    await s.editor.play(7);
    s.editor.stop();
    s.editor.seekTo(2);
    await s.record(false);
    s.editor.engine!.play();
    s.clockAt(5);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(2);
  });

  it('a stop while the overdub waits for the audio context: it does not start later', async () => {
    const s = await setup();
    let release = () => {};
    vi.spyOn(s.editor.engine!, 'init').mockReturnValue(
      new Promise<void>((resolve) => (release = resolve))
    );
    const started = s.record(true);
    await vi.waitFor(() => expect(s.commands).toEqual(['start']));
    void s.editor.stopRecording();
    release();
    await started;
    await tick(2);
    expect(s.plays()).toEqual([]);
    expect(s.editor.isPlaying).toBe(false);
  });

  it("a page's own take: the controls name it, and end it", async () => {
    const s = await setup();
    const stop = vi.fn(async () => remove());
    const remove = s.editor.arrangement.addTake({
      trackId: s.trackId,
      phase: { getSnapshot: () => 'recording', subscribe: () => () => {} },
      stop,
    });
    await frames(2);
    expect(s.editor.isRecording).toBe(true);
    expect(s.stopButton().getAttribute('aria-disabled')).toBeNull();
    const shown = () => s.playPause().textContent!.trim();
    expect(shown()).toBe('Stop');
    s.playPause().click();
    expect(stop).toHaveBeenCalledTimes(1);
    await frames(2);
    expect(s.stopButton().getAttribute('aria-disabled')).toBe('true');
    expect(shown()).toBe('Play');
  });

  it('a take the page added whose stop() throws does not keep playback running', async () => {
    const s = await setup();
    s.editor.arrangement.addTake({
      trackId: s.trackId,
      phase: { getSnapshot: () => 'recording', subscribe: () => () => {} },
      stop: () => {
        throw new Error('no capture');
      },
    });
    await s.editor.play();
    s.editor.stop();
    expect(s.editor.isPlaying).toBe(false);
  });
});

const takeStart = ({ editor, trackId }: Setup) =>
  (
    editor as unknown as {
      _recordingController: { getSession(id: string): { start: number } | undefined };
    }
  )._recordingController.getSession(trackId)?.start;

describe('the start of a take', () => {
  it.each<[string, (s: Setup) => unknown]>([
    ['plays', (s) => s.editor.play(2)],
    // Not awaited: the play waits for the engine and the audio context.
    ['is about to play', (s) => void s.editor.play(2)],
  ])('is refused while the playlist %s, which goes on', async (_name, play) => {
    for (const overdub of [false, true]) {
      const s = await setup();
      const errors: Error[] = [];
      s.editor.addEventListener('daw-recording-error', (e) => {
        errors.push((e as CustomEvent<{ error: Error }>).detail.error);
      });
      await play(s);
      await s.record(overdub);
      expect(errors.map((error) => error.message)).toEqual([
        expect.stringMatching(/^Cannot start recording: the playlist is playing/),
      ]);
      expect(() =>
        s.editor.arrangement.addTake({
          trackId: s.trackId,
          phase: { getSnapshot: () => 'recording', subscribe: () => () => {} },
          stop: async () => {},
        })
      ).toThrow(errors[0].message);
      expect(s.commands).toEqual([]);
      expect(s.editor.isRecording).toBe(false);
      await vi.waitFor(() => expect(s.editor.isPlaying).toBe(true));
      expect(s.plays()).toHaveLength(1);
      expect(s.seen).not.toContain('daw-stop');
      s.editor.remove();
      document.body.innerHTML = '';
    }
  });

  it('the Record button is unavailable while it plays, and available paused', async () => {
    const s = await setup();
    await s.editor.play(2);
    await frames(2);
    expect(s.recordButton().getAttribute('aria-disabled')).toBe('true');
    s.editor.pause();
    await frames(2);
    expect(s.recordButton().getAttribute('aria-disabled')).toBeNull();
  });

  it('where playback was paused: the take and a Stop are at the cursor', async () => {
    const s = await setup();
    await s.editor.play(2);
    s.clockAt(5);
    s.editor.pause();
    await s.record(true);
    expect(takeStart(s)).toBe(5);
    s.clockAt(8);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(5);
  });

  it('after a seek in the same handler it is at the new cursor', async () => {
    const s = await setup();
    s.editor.seekTo(7);
    await s.record(false);
    expect(takeStart(s)).toBe(7);
  });

  it('during a selection drag that is then cancelled: the cursor stays at the take', async () => {
    const s = await setup();
    s.editor.seekTo(2);
    // What a drag leaves: the cursor drawn elsewhere, and where it goes back to.
    const internals = s.editor as unknown as { _cursorBeforeDrag: number | null };
    internals._cursorBeforeDrag = 0.5;
    await s.record(false);
    expect(internals._cursorBeforeDrag).toBeNull();
  });

  it('a paused play of an annotation is over: the overdub is a plain play', async () => {
    const s = await setup();
    const track = s.editor.querySelector('daw-annotation-track') as DawAnnotationTrackElement;
    track.activeAnnotationId = 'x';
    track.playActive();
    await tick(2);
    s.clockAt(4);
    s.editor.pause();
    await s.record(true);
    expect(s.plays().map((args) => args.slice(0, 2))).toEqual([
      [3, 6],
      [4, undefined],
    ]);
  });
});

describe('an arrangement the editor no longer plays', () => {
  it('takes a take while the editor plays another one', async () => {
    const s = await setup();
    const { arrangement: old } = s.editor;
    s.editor.arrangement = createArrangement({ tracks: [] });
    await s.editor.ready();
    await tick(2);
    await s.editor.play();
    expect(s.editor.isPlaying).toBe(true);
    const take = (trackId: string) => ({
      trackId,
      phase: { getSnapshot: () => 'recording' as const, subscribe: () => () => {} },
      stop: async () => {},
    });
    expect(() => s.editor.arrangement.addTake(take('b'))).toThrow(/the playlist is playing/);
    expect(() => old.addTake(take(s.trackId))()).not.toThrow();
  });
});

describe('a take that is still starting', () => {
  it.each<[string, (s: Setup) => void]>([
    ['pause()', (s) => s.editor.pause()],
    ['Space', () => key(' ')],
    ['the Play/Pause button', (s) => s.playPause().click()],
  ])('%s cancels it', async (_name, end) => {
    const s = await setup();
    const release = s.holdSetup();
    const started = s.record(true);
    await tick(2);
    await frames(2);
    expect(s.playPause().textContent!.trim()).toBe('Stop');
    end(s);
    expect(s.editor.isRecording).toBe(false);
    release();
    await started;
    expect(s.commands).toEqual([]);
    expect(s.plays()).toEqual([]);
  });

  it('Stop cancels it at once, also when its setup never ends, and another can start', async () => {
    const s = await setup();
    s.holdSetup();
    void s.record(true);
    await tick(2);
    expect(s.editor.arrangement.takes).toHaveLength(1);
    s.editor.stop();
    expect(s.editor.isRecording).toBe(false);
    expect(s.editor.arrangement.takes).toEqual([]);
    expect(s.seen).toContain('daw-recording-error');
    const release = s.holdSetup();
    const second = s.record(false);
    await tick(2);
    release();
    await second;
    expect(s.editor.isRecording).toBe(true);
  });

  it('the editor leaving the page takes it off the arrangement', async () => {
    const s = await setup();
    s.holdSetup();
    void s.record(false);
    await tick(2);
    const { arrangement } = s.editor;
    expect(arrangement.takes).toHaveLength(1);
    s.editor.remove();
    expect(arrangement.takes).toEqual([]);
  });

  it('a second play() while the first waits for the audio context changes nothing', async () => {
    const s = await setup();
    let resume = () => {};
    s.adapter.init = vi.fn(() => new Promise<void>((resolve) => (resume = resolve)));
    const release = s.holdSetup();
    const started = s.record(false);
    await tick(2);
    const first = s.editor.play(undefined, 4);
    await tick(2);
    const second = s.editor.play();
    resume();
    await Promise.all([first, second]);
    release();
    await started;
    expect(s.plays().map((args) => args.slice(0, 2))).toEqual([[0, 4]]);
  });

  it('play() starts the playback of an overdub, once, from the cursor', async () => {
    const s = await setup();
    s.editor.setSelection(1, 9);
    s.editor.seekTo(2);
    const release = s.holdSetup();
    const started = s.record(true);
    await tick(2);
    await s.editor.play();
    release();
    await started;
    await s.editor.play();
    expect(s.plays().map((args) => args.slice(0, 2))).toEqual([[2, undefined]]);
    expect(s.editor.isPlaying).toBe(true);
    expect(s.editor.isRecording).toBe(true);
  });
});

describe('the playhead cannot be moved during a take', () => {
  const track = (s: Setup) =>
    s.editor.querySelector('daw-annotation-track') as DawAnnotationTrackElement;
  const moves: [string, (s: Setup) => unknown][] = [
    ['seekTo()', (s) => s.editor.seekTo(8)],
    ['setSelection()', (s) => s.editor.setSelection(8, 12)],
    ['play() elsewhere', (s) => s.editor.play(8)],
    ['the key 0', () => key('0')],
    ['a click on an annotation', (s) => track(s)._selectAndPlay('x')],
    [
      'playActive()',
      (s) => {
        track(s).activeAnnotationId = 'x';
        track(s).playActive();
      },
    ],
  ];
  it.each(moves)('%s does nothing, with playback or without', async (name, move) => {
    for (const isPlaying of [true, false]) {
      const s = await setup();
      s.editor.seekTo(2);
      await s.record(isPlaying);
      vi.mocked(console.warn).mockClear();
      s.seen.length = 0;
      const plays = s.plays().length;
      await move(s);
      await tick(2);
      expect(s.seen).toEqual([]);
      expect(s.plays()).toHaveLength(plays);
      expect(s.editor.isPlaying).toBe(isPlaying);
      expect(s.editor.currentTime).toBe(2);
      expect(s.editor.selection).toBeNull();
      if (name === 'a click on an annotation') expect(track(s).activeAnnotationId).toBeNull();
      expect(vi.mocked(console.warn).mock.calls).toEqual([]);
      document.body.innerHTML = '';
    }
  });

  it('the last track removed during the take leaves the cursor', async () => {
    const s = await setup();
    s.editor.seekTo(2);
    await s.record(false);
    for (const { id } of s.editor.arrangement.getTracks()) s.editor.removeTrack(id);
    await tick(2);
    expect(s.editor.arrangement.getTracks()).toEqual([]);
    expect(s.editor.currentTime).toBe(2);
  });

  it('it can be moved again once the take is over', async () => {
    const s = await overdub();
    s.editor.stop();
    s.editor.seekTo(9);
    expect(s.editor.currentTime).toBe(9);
  });
});
