/**
 * What `<daw-editor>` says to a screen reader (#1114). The words and the timing
 * are core's (`announcer.test.ts`), what an arrangement says is the engine's
 * (`announceArrangement.test.ts`): both the same as in the React editor.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, createValueSource } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import type { TakePhase } from '@waveform-playlist/engine';
import type { DawEditorElement } from '../elements/daw-editor';
import { RecordingController } from '../controllers/recording-controller';
import type { RecordingHost } from '../controllers/recording-controller';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-transport');
  await import('../elements/daw-record-button');
});
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const track = (id: string) => ({ ...createTrack({ name: id, clips: [] }), id });
const regions = (editor: DawEditorElement) =>
  [...editor.shadowRoot!.querySelectorAll('.announcements > div')] as HTMLElement[];
const said = (editor: DawEditorElement) =>
  regions(editor).map((r) => [...r.children].map((c) => c.textContent));
const pause = (ms = 220) => new Promise((resolve) => setTimeout(resolve, ms));

const mount = (...ids: string[]) =>
  mountEditor({
    before: (editor) => {
      editor.arrangement = createArrangement({ tracks: ids.map(track) });
    },
  });

describe('<daw-editor> announcements', () => {
  it('has a polite and an assertive region from the first render, empty', async () => {
    const editor = await mount('A');
    expect(regions(editor).map((r) => r.getAttribute('aria-live'))).toEqual([
      'polite',
      'assertive',
    ]);
    expect(regions(editor).map((r) => r.getAttribute('aria-atomic'))).toEqual(['false', 'false']);
    expect(said(editor)).toEqual([[], []]);
  });

  it('says an edit and its undo, without rendering the editor for the message', async () => {
    const editor = await mount('A');
    const before = regions(editor);
    editor.removeTrack('A');
    await editor.updateComplete;
    const render = vi.spyOn(editor, 'render');
    await pause();
    expect(said(editor)).toEqual([['Track A removed'], []]);
    expect(render).not.toHaveBeenCalled();
    editor.undo();
    await pause();
    expect(said(editor)).toEqual([['Track A removed', 'Undone: remove track A'], []]);
    expect(regions(editor)).toEqual(before);
  });

  it('says a message of the page, twice when asked twice, and an assertive one apart', async () => {
    const editor = await mount();
    editor.announce('Saved');
    await pause();
    editor.announce('Saved');
    editor.announce('Upload failed', { assertive: true });
    await pause(400);
    expect(said(editor)).toEqual([['Saved', 'Saved\u00a0'], ['Upload failed']]);
  });

  it('uses announcementText, silences with an empty text, and falls back with one warning', async () => {
    const editor = await mount('A', 'B', 'C');
    editor.announcementText = { trackRemoved: ({ track: name }) => `${name} entfernt` };
    editor.removeTrack('A');
    await pause();
    editor.announcementText = { trackRemoved: () => '' };
    editor.removeTrack('B');
    await pause();
    editor.announcementText = { trackRemoved: () => 5 as unknown as string };
    editor.removeTrack('C');
    await pause();
    expect(said(editor)).toEqual([['A entfernt', 'Track C removed'], []]);
    const about = warn.mock.calls.filter(([m]: unknown[]) =>
      String(m).includes('announcementText.trackRemoved')
    );
    expect(about).toHaveLength(1);
  });

  it('says nothing of a new engine or another arrangement, and then says its edits only', async () => {
    const editor = await mount('A');
    const old = editor.arrangement!;
    editor.adapter = makeFakeAdapter().adapter as never;
    await tick(3);
    const next = createArrangement({ tracks: [track('X')] });
    editor.arrangement = next;
    await pause();
    expect(said(editor)).toEqual([[], []]);
    old.removeTrack('A');
    next.removeTrack('X');
    await pause();
    expect(said(editor)).toEqual([['Track X removed'], []]);
  });

  it('says nothing of an engine that could not be built, nor of a play without one', async () => {
    const { adapter } = makeFakeAdapter();
    const broken = Object.assign(adapter, {
      setTracks: () => {
        throw new Error('no tracks');
      },
    });
    const errors: string[] = [];
    const editor = await mountEditor({
      adapter: broken,
      before: (made) => {
        made.arrangement = createArrangement({ tracks: [track('A')] });
        made.addEventListener('daw-error', (event) =>
          errors.push((event as CustomEvent).detail.operation)
        );
      },
    });
    await pause();
    expect(new Set(errors)).toEqual(new Set(['engine']));
    await editor.play();
    expect(editor.isPlaying).toBe(false);
    await pause();
    expect(said(editor)).toEqual([[], []]);
    editor.removeTrack('A');
    await pause();
    expect(said(editor)).toEqual([['Track A removed'], []]);
  });

  it('says nothing of a play the engine failed to start', async () => {
    const { adapter } = makeFakeAdapter();
    adapter.play = () => {
      throw new Error('no output');
    };
    const editor = await mountEditor({
      adapter,
      before: (el) => {
        el.arrangement = createArrangement({ tracks: [track('A')] });
      },
    });
    await vi.waitFor(() => expect(editor.canPlay).toBe(true));
    await pause();
    const before = said(editor)[0].length;
    await editor.play(3).catch(() => {});
    await pause();
    expect(said(editor)[0].slice(before)).toEqual([]);
  });

  it.each(['playing', 'paused', 'stopped'] as const)(
    'says nothing of playback for another arrangement while %s, but a stop from before it',
    async (phase) => {
      const editor = await mount('A');
      await vi.waitFor(() => expect(editor.canPlay).toBe(true));
      await editor.play(3);
      if (phase !== 'playing') editor.pause();
      await pause();
      const before = said(editor)[0].length;
      if (phase === 'stopped') editor.stop();
      const at = editor.currentTime;
      editor.announce('Opened B');
      editor.arrangement = createArrangement({ tracks: [track('B')] });
      expect(editor.isPlaying || editor.isPaused).toBe(false);
      await pause();
      expect(said(editor)[0].slice(before)).toEqual(
        phase === 'stopped' ? [`Stopped at ${at} seconds`, 'Opened B'] : ['Opened B']
      );
      if (phase === 'stopped') expect(at).toBeGreaterThan(0);
    }
  );

  it('says that a play was paused and stopped, and where', async () => {
    const editor = await mount('A');
    await vi.waitFor(() => expect(editor.canPlay).toBe(true));
    await editor.play(3);
    await pause();
    expect(said(editor)).toEqual([[], []]);
    editor.pause();
    await pause();
    expect(said(editor)[0]).toHaveLength(1);
    expect(said(editor)[0][0]).toMatch(/^Paused at /);
    editor.stop();
    await pause();
    expect(said(editor)[0][1]).toMatch(/^Stopped at /);
  });

  it('tells a play that the engine ended from one that was stopped', async () => {
    const onPlaybackEnded = vi.fn();
    const { adapter } = makeFakeAdapter();
    const editor = await mountEditor({ adapter: Object.assign(adapter, { onPlaybackEnded }) });
    editor.addTrack({ name: 'T', midi: { notes: [] } });
    await editor.ready();
    await pause();
    const before = said(editor)[0].length;
    await editor.play(1, 2);
    onPlaybackEnded.mock.calls[0][0]();
    await pause();
    await editor.play(1, 2);
    editor.stop();
    await pause();
    expect(said(editor)[0].slice(before)).toEqual([
      'Playback ended, cursor at 1 second',
      'Stopped at 1 second',
    ]);
  });

  it('interrupts for an export that failed, and still rejects', async () => {
    const editor = await mount('A');
    await expect(editor.exportAudio({ duration: '5' as never })).rejects.toThrow();
    await pause();
    expect(said(editor)[1]).toHaveLength(1);
    expect(said(editor)[1][0]).toMatch(/^Export failed: /);
  });

  it('interrupts for a file that is not audio', async () => {
    const editor = await mount('A');
    const { failed } = await editor.loadFiles([
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
    ]);
    expect(failed).toHaveLength(1);
    await pause();
    expect(said(editor)).toEqual([[], ['notes.txt could not be loaded']]);
  });

  it('interrupts for a file whose track the adapter refuses', async () => {
    const { adapter } = makeFakeAdapter();
    const editor = await mountEditor({
      adapter,
      before: (el) => {
        el.arrangement = createArrangement({ tracks: [track('A')] });
      },
    });
    const refuse = () => {
      throw new Error('no voice left');
    };
    Object.assign(adapter, { addTrack: refuse, setTracks: refuse });
    const { failed } = await editor.loadFiles([new File(['x'], 'kick.wav', { type: 'audio/wav' })]);
    expect(failed).toHaveLength(1);
    await pause();
    expect(said(editor)[1]).toEqual(['kick.wav could not be loaded']);
  });

  it('interrupts for a recording that is refused', async () => {
    const editor = await mount('A');
    editor.selectedTrackId = 'A';
    await editor.play();
    await editor.startRecording({} as MediaStream);
    await pause();
    expect(said(editor)[1]).toHaveLength(1);
    expect(said(editor)[1][0]).toMatch(/^Recording failed: /);
  });

  it('interrupts for a recording without a microphone stream, and tells the page', async () => {
    const editor = await mount('A');
    const onError = vi.fn();
    editor.addEventListener('daw-recording-error', (event) =>
      onError((event as CustomEvent).detail)
    );
    await editor.startRecording();
    editor.selectedTrackId = 'A';
    await editor.startRecording();
    await pause();
    expect(said(editor)[1]).toHaveLength(2);
    // The track first, as in the React editor.
    expect(said(editor)[1][0]).toMatch(/^Recording failed: Cannot start recording: .*track/);
    expect(said(editor)[1][1]).toBe('Recording failed: No microphone stream available');
    expect(onError.mock.calls.map(([{ trackId }]) => trackId)).toEqual([null, 'A']);
    expect(onError.mock.calls[1][0].error.message).toBe('No microphone stream available');
  });

  it('says each start that is refused, also of two in one task', async () => {
    const editor = await mount('A');
    editor.selectedTrackId = 'A';
    void editor.startRecording();
    void editor.startRecording();
    await pause();
    const none = 'Recording failed: No microphone stream available';
    expect(said(editor)).toEqual([[], [none, `${none}\u00a0`]]);
  });

  it('refuses a stream whose microphone has ended, and leaves nothing behind', async () => {
    const editor = await mount('A');
    const button = document.createElement('daw-record-button');
    editor.id = 'ended';
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'ended');
    transport.append(button);
    document.body.append(transport);
    await editor.ready();
    await vi.waitFor(() => expect(editor.canPlay).toBe(true));
    await pause(50);
    const onError = vi.fn();
    const onStart = vi.fn();
    editor.addEventListener('daw-recording-error', (event) =>
      onError((event as CustomEvent).detail)
    );
    editor.addEventListener('daw-recording-start', onStart);
    const takes = vi.spyOn(editor.arrangement!, 'addTake');
    editor.selectedTrackId = 'A';
    editor.recordingStream = {
      getAudioTracks: () => [{ readyState: 'ended', getSettings: () => ({ channelCount: 1 }) }],
    } as unknown as MediaStream;
    const pressed = () => button.shadowRoot!.querySelector('button')!;
    expect(pressed().hasAttribute('aria-disabled')).toBe(false);
    const before = pressed().outerHTML;
    pressed().click();
    await pause();
    const message =
      'The microphone stream has ended (the device was disconnected or its permission revoked).';
    expect(onError.mock.calls.map(([d]) => [d.trackId, d.error.message])).toEqual([['A', message]]);
    expect(said(editor)).toEqual([[], [`Recording failed: ${message}`]]);
    expect(onStart).not.toHaveBeenCalled();
    expect(takes).not.toHaveBeenCalled();
    expect(editor.isRecording).toBe(false);
    expect(editor.arrangement!.getTracks().map(({ id, clips }) => [id, clips.length])).toEqual([
      ['A', 0],
    ]);
    expect(editor.canUndo).toBe(false);
    expect(pressed().outerHTML).toBe(before);
  });

  it('still says what was recorded when a start is refused while the take is being saved', async () => {
    const editor = await mount('A');
    const { source: phase } = createValueSource<TakePhase>('recording');
    editor.arrangement!.addTake({
      trackId: 'A',
      phase,
      captureStart: () => null,
      stop: async () => {},
    })();
    await editor.startRecording();
    editor.selectedTrackId = 'A';
    await editor.startRecording();
    const audioBuffer = {
      sampleRate: 48000,
      length: 96000,
      duration: 2,
      numberOfChannels: 1,
      getChannelData: () => new Float32Array(96000),
    } as unknown as AudioBuffer;
    const clip = createClipFromSeconds({ audioBuffer, start: 0 });
    editor.arrangement!.addClip('A', clip, { undoable: true });
    await pause(500);
    expect(said(editor)[1]).toHaveLength(2);
    expect(said(editor)[0]).toEqual(['Recorded 2 seconds on A']);
  });

  it('says a recording that could not start, and nothing of one that was cancelled', async () => {
    const editor = await mount('A');
    const fail = vi.fn(async () => {
      throw new Error('no worklet');
    });
    const host = new Proxy(editor as unknown as RecordingHost & HTMLElement, {
      get: (target, key) => {
        if (key === 'addWorkletModule') return fail;
        const value = Reflect.get(target, key, target) as unknown;
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const controller = new RecordingController(host);
    const stream = {
      getAudioTracks: () => [{ getSettings: () => ({}) }],
    } as unknown as MediaStream;
    await controller.startRecording(stream, { trackId: 'A' });
    await pause();
    expect(said(editor)).toEqual([[], ['Recording failed: no worklet']]);

    fail.mockImplementation(() => new Promise(() => {}));
    void controller.startRecording(stream, { trackId: 'A' });
    await tick();
    editor.arrangement!.takes.forEach((take) => void take.stop());
    await pause();
    expect(said(editor)).toEqual([[], ['Recording failed: no worklet']]);
  });
});
