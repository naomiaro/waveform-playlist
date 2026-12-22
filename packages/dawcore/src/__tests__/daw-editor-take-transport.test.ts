// #1294: while a take runs, Play, Pause and Stop act on it together with
// playback, whoever asks (a button, a key, the page, the engine), and nothing
// moves the playhead. The React editor does the same
// (playbackDuringTake.test.tsx in browser).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@waveform-playlist/worklets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/worklets')>()),
  addRecordingWorkletModule: vi.fn(async (addModule: (url: string) => Promise<void>) => {
    await addModule('blob:mock-recording-processor');
  }),
}));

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
  'daw-recording-pause',
  'daw-recording-resume',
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
  /** What the capture was told: start, pause, resume, stop. */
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
    '<daw-play-pause-button></daw-play-pause-button><daw-stop-button></daw-stop-button>';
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

describe('pause and play during an overdub', () => {
  const ways: [string, (s: Setup) => void, (s: Setup) => unknown][] = [
    ['the button', (s) => s.playPause().click(), (s) => s.playPause().click()],
    ['Space', () => key(' '), () => key(' ')],
    ['pause() and play()', (s) => s.editor.pause(), (s) => s.editor.play()],
    ['the engine', (s) => s.editor.engine!.pause(), (s) => s.editor.engine!.play()],
    [
      'togglePauseRecording()',
      (s) => s.editor.togglePauseRecording(),
      (s) => s.editor.togglePauseRecording(),
    ],
  ];
  it.each(ways)('%s: the take pauses and goes on with playback', async (_name, pause, resume) => {
    const s = await overdub();
    pause(s);
    await tick(2);
    expect(s.commands).toEqual(['pause']);
    expect(s.seen).toEqual(['daw-recording-pause', 'daw-pause']);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.isRecordingPaused).toBe(true);
    expect(s.editor.currentTime).toBe(5);

    await resume(s);
    await tick(2);
    expect(s.commands).toEqual(['pause', 'resume']);
    expect(s.seen.slice(2)).toEqual(['daw-recording-resume', 'daw-play']);
    expect(s.editor.isPlaying).toBe(true);
    expect(s.editor.isRecordingPaused).toBe(false);
    expect(s.plays()).toHaveLength(2);
    expect(s.plays()[1][0]).toBe(5);
  });

  it('Stop after a pause and a resume returns to where the playback of the take began', async () => {
    const s = await overdub();
    s.editor.togglePlayPause();
    s.editor.togglePlayPause();
    await tick(2);
    s.clockAt(8);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(2);
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.editor.currentTime).toBe(2);
    expect(s.editor.engine!.getCurrentTime()).toBe(2);
  });

  it('play() while it plays keeps where a Stop returns to', async () => {
    const s = await overdub();
    await s.editor.play();
    expect(s.editor.isPlaying).toBe(true);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(2);
  });

  it.each<[string, (s: Setup) => void, (s: Setup) => unknown]>([
    ['the editor', (s) => s.editor.pause(), (s) => s.editor.play()],
    ['the engine', (s) => s.editor.engine!.pause(), (s) => s.editor.engine!.play()],
  ])(
    'a take begun under a play of an annotation: paused and resumed on %s, it is a plain play',
    async (_name, pause, resume) => {
      const s = await setup();
      const track = s.editor.querySelector('daw-annotation-track') as DawAnnotationTrackElement;
      track.activeAnnotationId = 'x';
      track.playActive();
      await tick(2);
      expect(s.plays()[0].slice(0, 2)).toEqual([3, 6]);
      s.clockAt(4);
      await s.record(false);
      pause(s);
      await resume(s);
      await tick(2);
      expect(s.plays()).toHaveLength(2);
      // It goes on past the annotation's end, and so does the take.
      s.clockAt(6.5);
      await frames(4);
      expect(s.editor.isPlaying).toBe(true);
      expect(s.editor.isRecording).toBe(true);
    }
  );

  it('a punch-in: a Stop returns to where the running play began, also after a pause', async () => {
    const s = await setup();
    await s.editor.play(2);
    s.clockAt(5);
    await s.record(true);
    expect(s.plays()).toHaveLength(1); // the playback that runs goes on
    s.editor.pause();
    await s.editor.play();
    s.editor.stop();
    expect(s.editor.currentTime).toBe(2);
  });
});

describe('the end of a take', () => {
  it.each<[string, (s: Setup) => void]>([
    ['Escape', () => key('Escape')],
    ['stop()', (s) => s.editor.stop()],
    ['the engine', (s) => s.editor.engine!.stop()],
  ])('%s ends the take once and stops playback', async (_name, stop) => {
    const s = await overdub();
    stop(s);
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.commands).toEqual(['stop']);
    // The capture gave no audio, so the take ends with its error event.
    expect(s.seen).toEqual(['daw-stop', 'daw-recording-error']);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.currentTime).toBe(2);
    expect(s.editor.arrangement.takes).toEqual([]);
  });

  it('the Stop button ends the take and stops playback', async () => {
    const s = await overdub();
    s.stopButton().click();
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.commands).toEqual(['stop']);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.currentTime).toBe(2);
  });

  it('a play that reaches its end ends the take', async () => {
    const s = await setup();
    await s.editor.play(0, 4);
    await s.record(false);
    s.clockAt(4.1);
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.commands).toEqual(['start', 'stop']);
    expect(s.editor.isPlaying).toBe(false);
  });
});

describe('a take alone, with playback at rest', () => {
  it('the button pauses and resumes the take, and starts no playback', async () => {
    const s = await setup();
    await s.record(false);
    s.playPause().click();
    expect(s.editor.isRecordingPaused).toBe(true);
    s.playPause().click();
    expect(s.editor.isRecordingPaused).toBe(false);
    await tick(2);
    expect(s.plays()).toEqual([]);
  });

  it('started where playback was paused: Stop leaves the cursor where the take began', async () => {
    const s = await setup();
    await s.editor.play(2);
    s.clockAt(5);
    s.editor.pause();
    await s.record(false);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(5);
  });
});

describe('a take that is still starting', () => {
  it('paused meanwhile: it starts paused, and the resume starts its overdub', async () => {
    const s = await setup();
    const release = s.holdSetup();
    const started = s.record(true);
    await tick(2);
    s.editor.pause();
    release();
    await started;
    expect(s.commands).toEqual(['start', 'pause']);
    expect(s.editor.isRecordingPaused).toBe(true);
    expect(s.plays()).toEqual([]);
    await s.editor.play();
    await tick(2);
    expect(s.commands).toEqual(['start', 'pause', 'resume']);
    expect(s.plays()).toHaveLength(1);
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

  it('play() plays from the cursor, not a highlighted selection', async () => {
    const s = await setup();
    s.editor.setSelection(1, 9);
    s.editor.seekTo(2);
    const release = s.holdSetup();
    const started = s.record(false);
    await tick(2);
    key(' ');
    await tick(3);
    expect(s.plays().map((args) => args.slice(0, 2))).toEqual([[2, undefined]]);
    release();
    await started;
    expect(s.editor.isPlaying).toBe(true);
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
  it.each(moves)('%s does nothing, playing or paused', async (name, move) => {
    const s = await overdub();
    vi.mocked(console.warn).mockClear();
    for (const isPlaying of [true, false]) {
      s.seen.length = 0;
      const plays = s.plays().length;
      await move(s);
      await tick(2);
      expect(s.seen).toEqual([]);
      expect(s.plays()).toHaveLength(plays);
      expect(s.editor.isPlaying).toBe(isPlaying);
      expect(s.editor.currentTime).toBe(5);
      expect(s.editor.selection).toBeNull();
      if (name === 'a click on an annotation') expect(track(s).activeAnnotationId).toBeNull();
      if (isPlaying) s.editor.pause();
    }
    expect(vi.mocked(console.warn).mock.calls).toEqual([]);
  });

  it('it can be moved again once the take is over', async () => {
    const s = await overdub();
    s.editor.stop();
    s.editor.seekTo(9);
    expect(s.editor.currentTime).toBe(9);
  });
});
