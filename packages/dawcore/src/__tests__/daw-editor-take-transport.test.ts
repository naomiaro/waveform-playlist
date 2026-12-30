// #1294: what pauses or stops playback ends a running take, whoever asks (a
// button, a key, the page, the engine), the end of a take stops the playback
// that runs with it, a take starts at rest, and nothing moves the playhead
// during one. The React editor does the same
// (playbackDuringTake.test.tsx in `packages/react`).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@waveform-playlist/worklets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/worklets')>()),
  addRecordingWorkletModule: vi.fn(async (addModule: (url: string) => Promise<void>) => {
    await addModule('blob:mock-recording-processor');
  }),
}));

import { createClipFromSeconds, createTrack, takenByShortcutsFirst } from '@waveform-playlist/core';
import { createArrangement, takePosition, type Arrangement } from '@waveform-playlist/engine';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
  suspendAudio,
} from './helpers/editor-harness';
import { addFakeTake } from './helpers/fake-take';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { RecordingOptions } from '../controllers/recording-controller';
import type { DawErrorDetail, DawRecordingErrorDetail } from '../events';

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  const editors = [...document.querySelectorAll('daw-editor')];
  document.body.innerHTML = '';
  // A take that ran is saved after its editor has left, with its own events.
  await vi.waitFor(
    () => expect(editors.some((e) => e['_recordingController'].isRecording)).toBe(false),
    3000
  );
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
  Object.assign(fake.adapter.audioContext, {
    createBuffer: (numberOfChannels: number, length: number, sampleRate: number) => ({
      numberOfChannels,
      length,
      sampleRate,
      duration: length / sampleRate,
      copyToChannel: () => {},
      getChannelData: () => new Float32Array(length),
    }),
  });
  /** What the capture was told: start, stop. */
  const commands: string[] = [];
  let send: (data: unknown) => void = () => {};
  let releaseSetup: (() => void) | null = null;
  let savesAtOnce = true;
  const adapter = Object.assign(fake.adapter, {
    addWorkletModule: vi.fn(async () => {}),
    createMediaStreamSource: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createAudioWorkletNode: vi.fn(() => {
      const port = {
        onmessage: null as ((e: { data: unknown }) => void) | null,
        postMessage: ({ command }: { command: string }) => {
          commands.push(command);
          if (command === 'stop' && savesAtOnce)
            port.onmessage?.({ data: { channels: [], done: true } });
        },
      };
      send = (data) => port.onmessage?.({ data });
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
    recordOn: (id: string, isOverdub: boolean) =>
      editor.startRecording(STREAM, { trackId: id, overdub: isOverdub }),
    /** Audio that arrives from the microphone. */
    capture: (samples: Float32Array) => send({ channels: [samples] }),
    session: (id: string) =>
      (
        editor as unknown as {
          _recordingController: { getSession(id: string): { start: number } | undefined };
        }
      )._recordingController.getSession(id),
    /** A stopped take waits for its last audio, and is being saved, until this is called. */
    holdSave: () => {
      savesAtOnce = false;
      return () => send({ channels: [], done: true });
    },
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

/** Space pressed with the focus on the button. */
const spaceOn = (button: HTMLElement) =>
  button.dispatchEvent(
    new KeyboardEvent('keydown', { key: ' ', bubbles: true, composed: true, cancelable: true })
  );

describe('the end of a take', () => {
  const ways: [string, (s: Setup) => void][] = [
    ['Space', () => key(' ')],
    ['Space on the unavailable Play/Pause button', (s) => spaceOn(s.playPause())],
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

  it("a page's own take: the controls show it, and Stop ends it", async () => {
    const s = await setup();
    const stop = vi.fn(async () => remove());
    const remove = s.editor.arrangement.addTake({
      trackId: s.trackId,
      phase: { getSnapshot: () => 'recording', subscribe: () => () => {} },
      captureStart: () => null,
      stop,
    });
    await frames(2);
    expect(s.editor.isRecording).toBe(true);
    expect(s.stopButton().getAttribute('aria-disabled')).toBeNull();
    const shown = () => s.playPause().textContent!.trim();
    expect(shown()).toBe('Pause');
    expect(s.playPause().getAttribute('aria-disabled')).toBe('true');
    s.playPause().click();
    expect(stop).not.toHaveBeenCalled();
    s.stopButton().click();
    expect(stop).toHaveBeenCalledTimes(1);
    await frames(2);
    expect(s.stopButton().getAttribute('aria-disabled')).toBe('true');
    expect(shown()).toBe('Play');
    expect(s.playPause().getAttribute('aria-disabled')).toBeNull();
  });

  it('a take the page added whose stop() throws does not keep playback running', async () => {
    const s = await setup();
    s.editor.arrangement.addTake({
      trackId: s.trackId,
      phase: { getSnapshot: () => 'recording', subscribe: () => () => {} },
      captureStart: () => null,
      stop: () => {
        throw new Error('no capture');
      },
    });
    await s.editor.play();
    s.editor.stop();
    expect(s.editor.isPlaying).toBe(false);
  });
});

const takeStart = ({ session, trackId }: Setup) => session(trackId)?.start;

describe('an overdub over the rest of the selection', () => {
  /** The selection is 2 to 6 and the cursor at 3, with a take of the page's. */
  async function atThree(isTake = true) {
    const s = await setup();
    s.editor.setSelection(2, 6);
    s.editor.seekTo(3);
    expect(s.editor.selection).toEqual({ start: 2, end: 6 });
    const take = isTake ? addFakeTake(s.editor.arrangement, s.trackId) : null;
    return { ...s, take };
  }
  async function overTheRest(isTake = true) {
    const s = await atThree(isTake);
    await s.editor.play(3, 6);
    expect(s.plays().slice(-1)[0]).toEqual([3, 6]);
    s.clockAt(5);
    return s;
  }

  it.each<[string, (s: Setup) => void]>([
    ['stop()', (s) => s.editor.stop()],
    ['pause()', (s) => s.editor.pause()],
    ['its end', (s) => s.clockAt(6.1)],
    [
      'a stop the adapter throws on once',
      (s) => {
        vi.spyOn(s.editor.adapter!, 'stop').mockImplementationOnce(() => {
          throw new Error('no stop');
        });
        s.editor.stop();
      },
    ],
  ])('%s returns the cursor to where the take began', async (_name, end) => {
    const s = await overTheRest();
    end(s);
    await vi.waitFor(() => expect(s.editor.isPlaying).toBe(false));
    expect(s.take!.stop).toHaveBeenCalled();
    expect(s.editor.currentTime).toBe(3);
    expect(s.editor.engine!.getState().currentTime).toBe(3);
  });

  it('a refused one leaves the cursor there', async () => {
    const s = await atThree();
    vi.spyOn(s.editor.adapter!, 'play').mockImplementationOnce(() => {
      throw new Error('no play');
    });
    await s.editor.play(3, 6);
    expect(s.take!.stop).toHaveBeenCalledTimes(1);
    expect(s.editor.currentTime).toBe(3);
    expect(s.editor.engine!.getState().currentTime).toBe(3);
  });

  it('without a take a Stop returns to the start of the selection', async () => {
    const s = await overTheRest(false);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(2);
  });
});

describe('playback that fails during a take', () => {
  /** The errors reported, and whether a take still ran then. */
  const failures = (s: Setup) => {
    const seen: unknown[] = [];
    s.editor.addEventListener('daw-error', (e) => {
      const { operation, error } = (e as CustomEvent<DawErrorDetail>).detail;
      seen.push([operation, String(error), s.editor.arrangement.takes.length]);
    });
    return seen;
  };
  const refuse = (s: Setup, method: 'play' | 'stop') =>
    (s.adapter[method] as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('no ' + method);
    });
  const clipsOf = (s: Setup) =>
    s.editor.arrangement.getTracks().find((t) => t.id === s.trackId)!.clips;

  it('a refused overdub ends the take and saves it at the cursor', async () => {
    const s = await setup();
    stubPeakPipeline(s.editor);
    s.editor.seekTo(2);
    s.seen.length = 0;
    const errors = failures(s);
    refuse(s, 'play');
    s.editor.addEventListener('daw-recording-start', () =>
      s.capture(new Float32Array(24000).fill(0.25))
    );
    await s.record(true);
    expect(errors).toEqual([['play', 'Error: no play', 0]]);
    await vi.waitFor(() => expect(clipsOf(s)).toHaveLength(1));
    expect(clipsOf(s)[0]).toMatchObject({ start: 2, duration: 0.5 });
    expect(s.seen).toEqual(['daw-recording-start', 'daw-stop', 'daw-recording-complete']);
    expect(s.editor.currentTime).toBe(2);
    expect(s.editor.isRecording).toBe(false);
  });

  it('an audio context that does not start cancels a take that is starting', async () => {
    const s = await setup();
    const errors = failures(s);
    s.holdSetup();
    void s.record(false);
    await tick(2);
    vi.spyOn(s.editor.engine!, 'init').mockRejectedValue(new Error('no context'));
    await s.editor.play();
    expect(s.editor.isRecording).toBe(false);
    expect(errors).toEqual([['play', 'Error: no context', 0]]);
    expect(s.seen).toEqual(['daw-recording-error', 'daw-stop']);
  });

  it.each<[string, (s: Setup) => void]>([
    ['stop()', (s) => s.editor.stop()],
    ['stopRecording()', (s) => void s.editor.stopRecording()],
  ])('an engine that throws on %s: the take ends, back at its start', async (_name, end) => {
    const s = await overdub();
    await frames(2);
    const errors = failures(s);
    refuse(s, 'stop');
    end(s);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.arrangement.takes).toEqual([]);
    expect(s.editor.currentTime).toBe(2);
    expect(errors).toEqual([['play', 'Error: no stop', 0]]);
    await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    expect(s.commands).toEqual(['stop']);
    expect(s.seen).toEqual(['daw-stop', 'daw-recording-error']);
  });

  it('one that throws once is stopped again, with the engine where the take began', async () => {
    const s = await overdub();
    await frames(2);
    const { adapter } = s.editor;
    const stop = vi.spyOn(adapter!, 'stop').mockImplementationOnce(() => {
      throw new Error('no stop');
    });
    s.editor.stop();
    expect(stop).toHaveBeenCalledTimes(2);
    expect(s.editor.engine!.getCurrentTime()).toBe(2);
    expect(s.editor.engine!.getState()).toMatchObject({ isPlaying: false, currentTime: 2 });
  });

  it('a take without playback that is stopped then stays at its own start', async () => {
    const s = await setup();
    await s.editor.play(7);
    s.editor.stop();
    s.editor.seekTo(2);
    await s.record(false);
    refuse(s, 'stop');
    s.editor.stop();
    expect(s.editor.arrangement.takes).toEqual([]);
    expect(s.editor.currentTime).toBe(2);
  });
});

describe('a start with no track selected', () => {
  it.each([false, true])('is refused with an event (playing: %s)', async (isPlaying) => {
    const s = await setup();
    s.editor.selectedTrackId = null;
    if (isPlaying) await s.editor.play();
    const errors: DawRecordingErrorDetail[] = [];
    s.editor.addEventListener('daw-recording-error', (e) =>
      errors.push((e as CustomEvent<DawRecordingErrorDetail>).detail)
    );
    await s.editor.startRecording(STREAM);
    expect(errors).toEqual([{ trackId: null, error: expect.any(Error) }]);
    expect((errors[0].error as Error).message).toBe(
      'Cannot start recording: no track selected. Select or create a track first.'
    );
    expect(s.commands).toEqual([]);
    expect(s.editor.isPlaying).toBe(isPlaying);
  });

  it('an empty id names no track', async () => {
    const s = await setup();
    const errors: DawRecordingErrorDetail[] = [];
    s.editor.addEventListener('daw-recording-error', (e) =>
      errors.push((e as CustomEvent<DawRecordingErrorDetail>).detail)
    );
    await s.editor.startRecording(STREAM, { trackId: '' });
    expect(errors.map((detail) => detail.trackId)).toEqual([null]);
  });

  it('while a take runs sends none, which would reset the buttons', async () => {
    const s = await setup();
    await s.record(false);
    s.editor.selectedTrackId = null;
    s.seen.length = 0;
    await s.editor.startRecording(STREAM);
    expect(s.seen).toEqual([]);
    expect(s.editor.isRecording).toBe(true);
  });
});

it('a `start` from plain JavaScript is ignored: the take is at the cursor', async () => {
  const s = await setup();
  s.editor.seekTo(2);
  await s.editor.startRecording(STREAM, { trackId: s.trackId, start: 8 } as RecordingOptions);
  expect(s.session(s.trackId)?.start).toBe(2);
});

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
          captureStart: () => null,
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
    // Paused by the page on the engine: the play that began waits no longer.
    await s.editor.play();
    s.editor.engine!.pause();
    await frames(2);
    expect(s.recordButton().getAttribute('aria-disabled')).toBeNull();
  });

  it('the Record button is unavailable while a play waits, and during a take', async () => {
    const s = await setup();
    const isUnavailable = () => s.recordButton().getAttribute('aria-disabled') === 'true';
    const audio = suspendAudio(s.adapter);
    void s.editor.play(2);
    await frames(2);
    expect(s.editor.isPlaying).toBe(false);
    expect(isUnavailable()).toBe(true);
    // The wait is over without a play.
    s.editor.stop();
    await frames(2);
    expect(isUnavailable()).toBe(false);
    const refused = s.editor.play(2);
    await tick(2);
    audio.refuse(new Error('no audio'));
    await refused;
    await frames(2);
    expect(isUnavailable()).toBe(false);
    audio.resume();
    s.adapter.init = vi.fn(async () => {});
    const release = s.holdSetup();
    const started = s.record(false);
    await frames(2);
    expect(isUnavailable()).toBe(true);
    release();
    await started;
    await frames(2);
    expect(isUnavailable()).toBe(true);
    expect(s.recordButton().getAttribute('aria-pressed')).toBe('true');
  });

  it('a play that is not awaited: the preview and the clip are where the capture began', async () => {
    const s = await setup();
    stubPeakPipeline(s.editor);
    s.editor.seekTo(2);
    const release = s.holdSetup();
    const started = s.record(false);
    await tick(2);
    await s.editor.play();
    s.clockAt(2.5);
    release();
    await started;
    // What the preview is drawn from.
    expect(takeStart(s)).toBe(2.5);
    s.capture(new Float32Array(24000).fill(0.25));
    s.clockAt(3);
    await s.editor.stopRecording();
    const track = s.editor.arrangement.getTracks().find((t) => t.id === s.trackId)!;
    expect(track.clips.map((clip) => clip.start)).toEqual([2.5]);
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

  it("a page's own take reads its place while the editor plays, and at rest", async () => {
    const s = await setup();
    s.editor.seekTo(2);
    expect(takePosition(s.editor.arrangement)).toBe(2);
    await s.editor.play();
    s.clockAt(5);
    expect(takePosition(s.editor.arrangement)).toBe(5);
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
    s.editor._dragRestingCursor(4);
    await s.record(false);
    s.editor._cancelRestingDrag();
    expect(takeStart(s)).toBe(4);
    expect(s.editor.currentTime).toBe(4);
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
      captureStart: () => null,
      stop: async () => {},
    });
    expect(() => s.editor.arrangement.addTake(take('b'))).toThrow(/the playlist is playing/);
    expect(() => old.addTake(take(s.trackId))()).not.toThrow();
  });
});

describe('Escape goes before the annotation keys', () => {
  it('during a take, and no longer while it is being saved', async () => {
    const s = await setup();
    const escape = new KeyboardEvent('keydown', { key: 'Escape' });
    // The element inside the editor registers for that editor.
    s.editor.append(
      Object.assign(document.createElement('daw-keyboard-shortcuts'), { playback: true })
    );
    const goesFirst = () => takenByShortcutsFirst(s.editor, escape);
    expect(goesFirst()).toBe(false);
    await s.record(false);
    expect(goesFirst()).toBe(true);
    s.capture(new Float32Array(512));
    const saved = s.editor.stopRecording();
    expect(s.editor.isRecording).toBe(true);
    expect(goesFirst()).toBe(false);
    await saved;
  });
});

describe('a press on the unavailable Record button', () => {
  it('reaches no listener of the element, also a capture listener', async () => {
    const s = await setup();
    const button = s.recordButton();
    const host = (button.getRootNode() as ShadowRoot).host;
    const pressed = vi.fn((event: Event) => event.stopImmediatePropagation());
    host.addEventListener('click', pressed, { capture: true });
    button.click();
    expect(pressed).toHaveBeenCalledTimes(1);
    await s.editor.play();
    button.click();
    expect(pressed).toHaveBeenCalledTimes(1);
    s.editor.pause();
    button.click();
    expect(pressed).toHaveBeenCalledTimes(2);
  });
});

describe('a swap of the arrangement during a take', () => {
  /** A take of 0.5 s from 2 s. */
  async function take(s: Setup, isOverdub: boolean, trackId = s.trackId) {
    stubPeakPipeline(s.editor);
    s.editor.seekTo(2);
    await s.recordOn(trackId, isOverdub);
    s.capture(new Float32Array(24000).fill(0.25));
    return s.editor.arrangement;
  }
  const clipsOf = (arrangement: Arrangement, id: string) =>
    arrangement.getTracks().find((t) => t.id === id)!.clips;
  const withTrack = (id: string) =>
    createArrangement({ tracks: [{ ...createTrack({ name: 'T', clips: [] }), id }] });

  it.each([true, false])('ends it and saves it into its own (overdub: %s)', async (isOverdub) => {
    const s = await setup();
    const own = await take(s, isOverdub);
    const added: string[] = [];
    s.editor.addEventListener('daw-recording-clip-add', (e) =>
      added.push((e as CustomEvent<{ clipId: string }>).detail.clipId)
    );
    s.seen.length = 0;
    const next = createArrangement({ tracks: [] });
    s.editor.arrangement = next;
    expect(s.editor.arrangement).toBe(next);
    expect(own.takes).toEqual([]);
    expect(s.editor.isPlaying).toBe(false);
    await vi.waitFor(() => expect(clipsOf(own, s.trackId)).toHaveLength(1));
    const [clip] = clipsOf(own, s.trackId);
    expect(clip.start).toBe(2);
    expect(added).toEqual([clip.id]);
    expect(next.getTracks()).toEqual([]);
    expect(own.recordingTrackIds.size).toBe(0);
    expect(s.editor.isRecording).toBe(false);
    expect(s.seen).toEqual([...(isOverdub ? ['daw-stop'] : []), 'daw-recording-complete']);
    // Nothing of it is kept for the arrangement played now.
    const caches = s.editor as unknown as Record<string, Map<string, unknown>>;
    for (const cache of ['_clipSources', '_clipOffsets', '_peaksData']) {
      expect(caches[cache].has(clip.id)).toBe(false);
    }
    s.editor.arrangement = null;
    await vi.waitFor(() => expect(caches._peaksData.has(clip.id)).toBe(true));
  });

  it('the tempo may change from daw-recording-clip-add on, not at daw-recording-complete', async () => {
    const s = await setup();
    s.editor.updateTrack(s.trackId, { timebase: 'beats' });
    const own = await take(s, false);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const heard: [string, number][] = [];
    for (const type of ['daw-recording-complete', 'daw-recording-clip-add']) {
      s.editor.addEventListener(type, () => {
        s.editor.bpm = 60;
        heard.push([type, s.editor.bpm]);
      });
    }
    await s.editor.stopRecording();
    expect(heard).toEqual([
      ['daw-recording-complete', 120],
      ['daw-recording-clip-add', 60],
    ]);
    // On its beat: 2 s at 120 bpm.
    expect(clipsOf(own, s.trackId)[0].start).toBe(4);
  });

  it('its preview is not drawn on a track of the same id', async () => {
    const s = await setup();
    const first = withTrack('shared');
    s.editor.arrangement = first;
    await s.editor.ready();
    await take(s, false, 'shared');
    expect(s.session('shared')).toBeDefined();
    const next = withTrack('shared');
    s.editor.arrangement = next;
    expect(s.editor.isRecording).toBe(true);
    expect(s.session('shared')).toBeUndefined();
    await vi.waitFor(() => expect(clipsOf(first, 'shared')).toHaveLength(1));
    expect(clipsOf(next, 'shared')).toEqual([]);
  });

  it('a swap once the take is complete, before its clip is on the track, loses nothing', async () => {
    const s = await setup();
    const own = await take(s, false);
    const next = createArrangement({ tracks: [] });
    s.editor.addEventListener('daw-recording-complete', () =>
      queueMicrotask(() => (s.editor.arrangement = next))
    );
    await s.editor.stopRecording();
    expect(s.editor.arrangement).toBe(next);
    expect(clipsOf(own, s.trackId)).toHaveLength(1);
  });

  // As React's `isRecording`, which is true until the take is saved.
  it.each([
    ['is saved', false],
    ['cannot be saved', true],
  ])(
    'the Record button shows it until it %s, one put on the page then too',
    async (_name, fails) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const s = await setup();
      if (fails) {
        stubPeakPipeline(s.editor);
        await s.record(false);
      } else {
        await take(s, false);
      }
      const release = s.holdSave();
      const transport = document.querySelector('daw-transport')!;
      const states = () =>
        [...transport.querySelectorAll('daw-record-button')].map((one) => {
          const button = one.shadowRoot!.querySelector('button')!;
          return [button.getAttribute('aria-pressed'), button.getAttribute('aria-disabled')];
        });
      s.editor.arrangement = createArrangement({ tracks: [] });
      await s.editor.ready();
      transport.append(document.createElement('daw-record-button'));
      await frames(3);
      expect(states()).toEqual([
        ['true', 'true'],
        ['true', 'true'],
      ]);
      s.seen.length = 0;
      release();
      await vi.waitFor(() =>
        expect(s.seen).toContain(fails ? 'daw-recording-error' : 'daw-recording-complete')
      );
      // No pointer or focus asks the buttons to look again.
      await frames(2);
      expect(states()).toEqual([
        ['false', null],
        ['false', null],
      ]);
    }
  );

  // As React's `isRecording` (`runningTake.test.tsx`).
  it('the Record button shows it beside a take that is starting on the next arrangement', async () => {
    const s = await setup();
    await take(s, false);
    const release = s.holdSave();
    const next = withTrack('n');
    const starting = addFakeTake(next, 'n', 'starting');
    s.editor.arrangement = next;
    await s.editor.ready();
    await frames(2);
    const look = () =>
      ['aria-pressed', 'aria-disabled'].map((name) => s.recordButton().getAttribute(name));
    expect(next.takes).toHaveLength(1);
    expect(look()).toEqual(['true', 'true']);
    release();
    await vi.waitFor(() => expect(s.seen).toContain('daw-recording-complete'));
    await frames(2);
    // The one that is starting is not shown yet, and refuses a press.
    expect(look()).toEqual(['false', 'true']);
    starting.end();
    await frames(2);
    expect(look()).toEqual(['false', null]);
  });

  it('cancels one that is still starting', async () => {
    const s = await setup();
    const release = s.holdSetup();
    const started = s.record(true);
    await tick(2);
    s.editor.arrangement = createArrangement({ tracks: [] });
    expect(s.editor.isRecording).toBe(false);
    release();
    await started;
    expect(s.commands).toEqual([]);
    expect(s.plays()).toEqual([]);
  });

  it('a swap, and a second one while the take is saved, send no daw-stop when nothing played', async () => {
    const s = await setup();
    await take(s, false);
    s.seen.length = 0;
    s.editor.arrangement = createArrangement({ tracks: [] });
    s.editor.arrangement = createArrangement({ tracks: [] });
    expect(s.seen).toEqual([]);
  });
});

describe('a take the page starts from an event of the end of the last one', () => {
  const failingStop = (s: Setup) => {
    (s.adapter.stop as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('stop failed');
    });
    s.editor.stop();
  };
  it.each<[string, string, (s: Setup) => void]>([
    ['stop()', 'daw-stop', (s) => s.editor.stop()],
    ['the end of the engine', 'daw-stop', (s) => s.editor.engine!.stop()],
    ['a stop() that fails', 'daw-error', failingStop],
    ['a stop() that fails', 'daw-stop', failingStop],
  ])('%s, from %s: it goes on', async (_name, event, end) => {
    const s = await overdub();
    const { arrangement } = s.editor;
    let next: ReturnType<typeof addFakeTake> | null = null;
    s.editor.addEventListener(event, () => (next = addFakeTake(arrangement, s.trackId)), {
      once: true,
    });
    const [first] = arrangement.takes;
    end(s);
    expect(next!.stop).not.toHaveBeenCalled();
    expect(arrangement.takes.some((take) => take.phase === next!.phase)).toBe(true);
    expect(arrangement.takes).not.toContain(first);
  });
});

describe('<daw-record-button> while a take is saved', () => {
  it('is unavailable until the take is saved', async () => {
    const s = await setup();
    stubPeakPipeline(s.editor);
    await s.record(false);
    s.capture(new Float32Array(4800).fill(0.25));
    const start = vi.spyOn(s.editor, 'startRecording');
    s.editor.stop();
    await frames(1);
    expect(s.editor.arrangement.takes).toEqual([]);
    expect(s.seen).not.toContain('daw-recording-complete');
    expect(s.recordButton().getAttribute('aria-disabled')).toBe('true');
    s.recordButton().click();
    expect(start).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(s.seen).toContain('daw-recording-complete'));
    await frames(2);
    expect(s.recordButton().hasAttribute('aria-disabled')).toBe(false);
  });

  it('that ends while the button is out of the page does not keep it unavailable', async () => {
    const s = await setup();
    await s.record(false);
    await frames(1);
    const button = document.querySelector('daw-record-button')!;
    const transport = button.parentElement!;
    button.remove();
    await s.editor.stopRecording();
    transport.append(button);
    await frames(3);
    const inner = s.recordButton();
    expect(inner.hasAttribute('aria-disabled')).toBe(false);
    expect(inner.getAttribute('aria-pressed')).toBe('false');
  });

  it('a button put back, or added, during a take shows it; one that is only starting is not shown', async () => {
    const s = await setup();
    const release = s.holdSetup();
    const started = s.record(false);
    const button = document.querySelector('daw-record-button')!;
    const transport = button.parentElement!;
    const pressed = () =>
      [...transport.querySelectorAll('daw-record-button')].map((one) =>
        one.shadowRoot!.querySelector('button')!.getAttribute('aria-pressed')
      );
    /** Put the first button back, and add another. */
    const attach = async () => {
      button.remove();
      transport.append(button, document.createElement('daw-record-button'));
      await frames(3);
    };
    await attach();
    expect(pressed()).toEqual(['false', 'false']);
    release();
    await started;
    await frames(2);
    expect(pressed()).toEqual(['true', 'true']);
    await attach();
    expect(pressed()).toEqual(['true', 'true', 'true']);
    await s.editor.stopRecording();
    await frames(2);
    expect(pressed()).toEqual(['false', 'false', 'false']);
  });
});

describe('the editor leaves the page during a take', () => {
  it.each([
    ['', false, false],
    [', an overdub', true, false],
    [', and the button is put back after it', false, true],
    [', an overdub, and the button is put back after it', true, true],
  ])('Record shows no take any more%s', async (_name, isOverdub, isPutBack) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const s = await setup();
    await s.record(isOverdub);
    await frames(2);
    const record = s.recordButton();
    expect(record.getAttribute('aria-pressed')).toBe('true');
    const button = document.querySelector('daw-record-button')!;
    const transport = button.parentElement!;
    if (isPutBack) button.remove();
    s.editor.remove();
    await frames(2);
    if (isPutBack) transport.append(button);
    await frames(3);
    expect(record.getAttribute('aria-pressed')).toBe('false');
    expect(record.hasAttribute('aria-disabled')).toBe(false);
  });

  it.each([
    ['a removal', false, false],
    ['a removal while an overdub plays', true, false],
    ['a move in one task', true, true],
  ])('%s ends the take and saves it', async (_name, isOverdub, isMove) => {
    const s = await setup();
    stubPeakPipeline(s.editor);
    s.editor.seekTo(2);
    await s.record(isOverdub);
    s.capture(new Float32Array(24000).fill(0.25));
    const { arrangement } = s.editor;
    s.seen.length = 0;
    s.editor.remove();
    if (isMove) document.body.append(s.editor);
    expect(arrangement.takes).toEqual([]);
    const toDocument = vi.fn();
    document.addEventListener('daw-recording-complete', toDocument, { once: true });
    await vi.waitFor(() =>
      expect(s.seen.slice(0, isOverdub ? 2 : 1)).toEqual([
        ...(isOverdub ? ['daw-stop'] : []),
        'daw-recording-complete',
      ])
    );
    // An element out of the page: only its own listeners hear it.
    expect(toDocument).toHaveBeenCalledTimes(isMove ? 1 : 0);
    document.removeEventListener('daw-recording-complete', toDocument);
    const clips = () => arrangement.getTracks().find((t) => t.id === s.trackId)!.clips;
    await vi.waitFor(() => expect(clips()).toHaveLength(1));
    expect(clips()[0]).toMatchObject({ start: 2, duration: 0.5 });
    expect(arrangement.canUndo).toBe(true);
    expect(arrangement.recordingTrackIds.size).toBe(0);
    expect(s.editor.isRecording).toBe(false);
  });
});

describe('a take that is still starting', () => {
  it.each<[string, (s: Setup) => void]>([
    ['pause()', (s) => s.editor.pause()],
    ['Space', () => key(' ')],
    ['the Stop button', (s) => s.stopButton().click()],
  ])('%s cancels it', async (_name, end) => {
    const s = await setup();
    const release = s.holdSetup();
    const started = s.record(true);
    await tick(2);
    await frames(2);
    expect(s.playPause().textContent!.trim()).toBe('Pause');
    s.playPause().click();
    expect(s.editor.isRecording).toBe(true);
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
      await vi.waitFor(() => expect(s.editor.isRecording).toBe(false));
    }
  });

  it('the last track undone during the take leaves the cursor', async () => {
    const s = await setup();
    s.editor.seekTo(2);
    const { arrangement } = s.editor;
    arrangement.setTracks([]);
    arrangement.clearHistory();
    const track = createTrack({ name: 'Only' });
    arrangement.addTrack(track, { undoable: true });
    await s.recordOn(track.id, false);
    arrangement.undo();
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

// The first start of an editor loads the capture's module; a later one has nothing to load.
describe('right after Record was pressed, in the same task', () => {
  type Live = MediaStreamTrack & { readyState: string };
  /** What came of a press, on the first start of the editor or on its second. */
  async function pressed(which: 'first' | 'second', then: (s: Setup, mic: Live) => void) {
    const s = await setup();
    if (which === 'second') {
      await s.record(false);
      await s.editor.stopRecording();
      expect(s.editor.isRecording).toBe(false);
    }
    s.seen.length = 0;
    s.commands.length = 0;
    const errors: string[] = [];
    s.editor.addEventListener('daw-recording-error', (event) =>
      errors.push(String((event as CustomEvent<DawRecordingErrorDetail>).detail.error))
    );
    const [track] = STREAM.getAudioTracks();
    const mic = { ...track, readyState: 'live' } as Live;
    s.editor.recordingStream = { getAudioTracks: () => [mic] } as unknown as MediaStream;
    s.editor.selectedTrackId = s.trackId;
    await frames(2);
    s.recordButton().click();
    const isStarting = s.editor.isRecording;
    then(s, mic);
    await frames(3);
    return {
      isStarting,
      seen: s.seen,
      errors,
      commands: s.commands,
      isRecording: s.editor.isRecording,
      takes: s.editor.arrangement.takes.length,
    };
  }
  const nothing = { isStarting: true, commands: [], isRecording: false, takes: 0 };
  const records = {
    isStarting: true,
    seen: ['daw-recording-start'],
    errors: [],
    commands: ['start'],
    isRecording: true,
    takes: 1,
  };
  const cancelled = {
    ...nothing,
    seen: ['daw-recording-error'],
    errors: ['Error: Recording start cancelled: stop requested before setup completed'],
  };
  const cases: [string, (s: Setup, mic: Live) => void, object][] = [
    ['nothing more: it records', () => {}, records],
    [
      'the page stops the microphone: refused',
      (_s, mic) => Object.assign(mic, { readyState: 'ended' }),
      {
        ...nothing,
        seen: ['daw-recording-error'],
        errors: [
          'Error: The microphone changed or was disconnected while recording was starting. Start recording again.',
        ],
      },
    ],
    ['stopRecording(): cancelled', (s) => void s.editor.stopRecording(), cancelled],
    ['the Stop button: cancelled', (s) => s.stopButton().click(), cancelled],
    ['a second press: one take', (s) => s.recordButton().click(), records],
    [
      'the track is removed: refused, and it records',
      (s) => expect(() => s.editor.removeTrack(s.trackId)).toThrow('Cannot remove track'),
      records,
    ],
  ];
  it.each(
    cases.flatMap(([name, then, result]) => [
      [name, 'first', then, result] as const,
      [name, 'second', then, result] as const,
    ])
  )('%s (the %s start)', async (_name, which, then, result) => {
    expect(await pressed(which, then)).toEqual(result);
  });
});

it('clips, annotation edges and the loop region are edited; the take and playback go on', async () => {
  const s = await setup();
  const { arrangement } = s.editor;
  const clip = {
    ...createClipFromSeconds({
      audioBuffer: makeAudioBuffer(10),
      start: 0,
      duration: 10,
      offset: 0,
    }),
    id: 'clip',
  };
  arrangement.addTrack(createTrack({ name: 'Clips', clips: [clip] }));
  s.editor.seekTo(2);
  await s.record(true);
  s.clockAt(5);
  s.seen.length = 0;
  const calls = ['play', 'seek', 'pause', 'stop'].map(
    (name) => s.adapter[name] as ReturnType<typeof vi.fn>
  );
  calls.forEach((call) => call.mockClear());
  arrangement.moveClip('clip', 1);
  arrangement.trimClip('clip', 'right', -2);
  const annotation = s.editor.querySelector('daw-annotation')!;
  annotation.setAttribute('end', '7');
  s.editor.engine!.setLoopRegion(1, 4);
  s.editor.engine!.setLoopEnabled(true);
  await tick(5);
  const edited = arrangement.getTracks().flatMap((track) => track.clips);
  expect(edited.find((c) => c.id === 'clip')).toMatchObject({ start: 1, duration: 8 });
  expect(calls.flatMap((call) => call.mock.calls)).toEqual([]);
  expect(s.editor.isPlaying).toBe(true);
  expect(arrangement.takes).toHaveLength(1);
  expect(s.editor.engine!.getCurrentTime()).toBe(5);
  expect(s.seen.filter((name) => name !== 'daw-recording-start')).toEqual([]);
  await s.editor.stopRecording();
});

// The maintainer's rulings of 2026-12-24; what is refused is in
// daw-editor-track-of-a-take.test.ts. React:
// integratedRecordingArrangement.test.tsx in recording.
describe('a take whose track an Undo takes away', () => {
  const lost = (s: Setup) => {
    const details: DawRecordingErrorDetail[] = [];
    s.editor.addEventListener('daw-recording-error', (e) =>
      details.push((e as CustomEvent<DawRecordingErrorDetail>).detail)
    );
    return details;
  };
  /** A take on a track whose adding is the newest undo step. */
  const recorded = async (position = 0) => {
    const s = await setup();
    const track = createTrack({ name: 'Take' });
    s.editor.arrangement.addTrack(track, { undoable: true });
    s.editor.seekTo(position);
    await s.recordOn(track.id, false);
    const isThere = () => s.editor.arrangement.getTracks().some((t) => t.id === track.id);
    const undo = () => {
      s.editor.arrangement.undo();
      expect(isThere()).toBe(false);
    };
    return { ...s, trackId: track.id, undo };
  };
  const clipsOf = (s: Setup) =>
    s.editor.arrangement.getTracks().find((t) => t.id === s.trackId)?.clips ?? [];
  /** What a screen reader is told of the end of a take, from here on. */
  const endsSaid = (s: Setup) => {
    const say = vi.spyOn(s.editor._announcements, 'say');
    const ends = ['recordingStopped', 'recordingFailed'];
    return () => say.mock.calls.map(([name]) => name).filter((name) => ends.includes(name));
  };

  it('goes on, and its loss is told at Stop, with the audio and no complete event', async () => {
    const s = await recorded(2);
    const details = lost(s);
    s.capture(new Float32Array(4800));
    s.undo();
    s.capture(new Float32Array(4800));
    expect(s.editor.isRecording).toBe(true);
    s.seen.length = 0;
    vi.mocked(console.warn).mockClear();
    const said = endsSaid(s);
    await s.editor.stopRecording();

    expect(s.seen).toEqual(['daw-recording-error']);
    expect(said()).toEqual(['recordingFailed']);
    const message = 'The recording on "Take" could not be saved: the track is gone.';
    expect(details).toEqual([
      {
        trackId: s.trackId,
        error: new Error(message),
        audioBuffer: expect.objectContaining({ length: 9600 }),
        start: 2,
        duration: 0.2,
        offset: 0,
      },
    ]);
    expect(console.warn).toHaveBeenCalledWith('[dawcore] ' + message);
    expect([...s.editor.arrangement.takeTrackIds]).toEqual([]);
  });

  it.each(['a Redo of its removal', 'an aborted transaction'])(
    '%s takes it away too, and the loss is told the same',
    async (way) => {
      const s = await setup();
      const details = lost(s);
      const { arrangement } = s.editor;
      const track = createTrack({ name: 'Take' });
      const redo = way.startsWith('a Redo');
      if (!redo) arrangement.beginTransaction();
      arrangement.addTrack(track, { undoable: true });
      if (redo) {
        arrangement.removeTrack(track.id);
        arrangement.undo();
      }
      await s.recordOn(track.id, false);
      s.capture(new Float32Array(4800));
      if (redo) arrangement.redo();
      else arrangement.abortTransaction();
      expect(arrangement.getTracks().some((t) => t.id === track.id)).toBe(false);
      s.seen.length = 0;
      await s.editor.stopRecording();
      expect(s.seen).toEqual(['daw-recording-error']);
      expect(details[0].audioBuffer).toMatchObject({ length: 4800 });
    }
  );

  it('and the page then hands in another arrangement: the loss is told once', async () => {
    const s = await recorded();
    const details = lost(s);
    const own = s.editor.arrangement;
    s.capture(new Float32Array(4800));
    s.undo();
    const said = endsSaid(s);
    s.editor.arrangement = createArrangement();
    await vi.waitFor(() => expect(details).toHaveLength(1));
    await s.editor.stopRecording();
    await tick(5);
    expect(details).toHaveLength(1);
    expect(said()).toEqual(['recordingFailed']);
    expect(details[0].audioBuffer).toBeDefined();
    expect(own.takeTrackIds.size).toBe(0);
    expect(s.seen).not.toContain('daw-recording-complete');
  });

  it('is saved when a Redo has brought the track back before Stop', async () => {
    const s = await recorded();
    s.capture(new Float32Array(4800));
    s.undo();
    s.editor.arrangement.redo();
    s.seen.length = 0;
    await s.editor.stopRecording();
    expect(s.seen).toEqual(['daw-recording-complete']);
    expect(clipsOf(s)).toHaveLength(1);
  });

  it('a take that captured nothing says that, and has no audio to give', async () => {
    const s = await recorded();
    const details = lost(s);
    s.undo();
    await s.editor.stopRecording();
    expect(details).toHaveLength(1);
    expect(details[0].audioBuffer).toBeUndefined();
    expect((details[0].error as Error).message).not.toContain('could not be saved');
  });

  it('while its peaks are made: the loss is told after the complete event', async () => {
    const s = await recorded();
    const details = lost(s);
    s.capture(new Float32Array(4800));
    s.editor.addEventListener('daw-recording-complete', () => queueMicrotask(() => s.undo()));
    await s.editor.stopRecording();
    expect(details).toHaveLength(1);
    expect(details[0].audioBuffer).toBeDefined();
  });

  it('while its peaks are made, and the editor then leaves the page: told on the editor', async () => {
    const s = await recorded();
    const details = lost(s);
    s.capture(new Float32Array(4800));
    s.editor.addEventListener('daw-recording-complete', () =>
      queueMicrotask(() => {
        s.undo();
        s.editor.remove();
      })
    );
    await s.editor.stopRecording();
    expect(details).toHaveLength(1);
    expect(details[0].audioBuffer).toBeDefined();
  });
});

describe('the track of a take that is being saved', () => {
  it('is held until the clip is in: a listener of the complete event cannot remove it', async () => {
    const s = await setup();
    await s.record(false);
    s.capture(new Float32Array(4800));
    let refusal: unknown;
    s.editor.addEventListener('daw-recording-complete', () => {
      try {
        s.editor.removeTrack(s.trackId);
      } catch (err) {
        refusal = err;
      }
    });
    await s.editor.stopRecording();
    expect(String(refusal)).toContain('Cannot remove track "Take"');
    expect(s.editor.arrangement.getTracks().find((t) => t.id === s.trackId)?.clips).toHaveLength(1);
    s.editor.removeTrack(s.trackId);
    expect(s.editor.arrangement.getTracks().some((t) => t.id === s.trackId)).toBe(false);
  });

  it('a second stop waits for it, and the track can be removed then', async () => {
    const s = await setup();
    let peaksMade = () => {};
    const made = new Promise<void>((resolve) => (peaksMade = resolve));
    const { _peakPipeline: pipeline } = s.editor;
    const make = pipeline.generatePeaks.bind(pipeline);
    vi.spyOn(pipeline, 'generatePeaks').mockImplementation(async (...args) => {
      await made;
      return make(...args);
    });
    await s.record(false);
    s.capture(new Float32Array(4800));
    const first = s.editor.stopRecording();
    await vi.waitFor(() => expect(pipeline.generatePeaks).toHaveBeenCalled());
    // As after a press of the Stop button: no take runs any more.
    expect(s.editor.isRecording).toBe(false);
    let isStopped = false;
    const second = s.editor.stopRecording().then(() => {
      isStopped = true;
      s.editor.removeTrack(s.trackId);
    });
    await tick(3);
    expect(isStopped).toBe(false);
    peaksMade();
    await Promise.all([first, second]);
    expect(s.editor.arrangement.getTracks().some((t) => t.id === s.trackId)).toBe(false);
    expect(s.seen.filter((name) => name.startsWith('daw-recording'))).toEqual([
      'daw-recording-start',
      'daw-recording-complete',
    ]);
    await s.editor.stopRecording(); // nothing left to wait for
    expect(s.editor['_recordingController']['_ending'].size).toBe(0);
  });

  it('is free in a microtask after a complete event the page cancelled', async () => {
    const s = await setup();
    await s.record(false);
    s.capture(new Float32Array(4800));
    s.editor.addEventListener('daw-recording-complete', (e) => {
      e.preventDefault();
      queueMicrotask(() => s.editor.removeTrack(s.trackId));
    });
    await s.editor.stopRecording();
    expect(s.editor.arrangement.getTracks().some((t) => t.id === s.trackId)).toBe(false);
  });

  it('is free once the page has taken the take itself', async () => {
    const s = await setup();
    await s.record(false);
    s.capture(new Float32Array(4800));
    s.editor.addEventListener('daw-recording-complete', (e) => e.preventDefault());
    await s.editor.stopRecording();
    s.editor.removeTrack(s.trackId);
    expect(s.editor.arrangement.getTracks().some((t) => t.id === s.trackId)).toBe(false);
  });
});
