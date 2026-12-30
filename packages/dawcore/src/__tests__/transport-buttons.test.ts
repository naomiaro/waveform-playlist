import { describe, it, expect, vi, beforeAll, afterAll, afterEach, type Mock } from 'vitest';
import { probeListeners } from './helpers/listener-probe';
import { installCustomStates, unavailable } from './helpers/unavailable';
import { holdEnter, stopKeysOnTheWay } from './helpers/hold-enter';

// A test that fails before its own cleanup() must not leave a second
// #test-editor for the next test's <daw-transport for> to resolve to.
afterEach(() => {
  document.body.innerHTML = '';
});

let customStates: ReturnType<typeof installCustomStates>;

beforeAll(async () => {
  customStates = installCustomStates();
  await import('../elements/daw-transport');
  await import('../elements/daw-play-pause-button');
  await import('../elements/daw-stop-button');
  await import('../elements/daw-record-button');
});
afterAll(() => {
  customStates.restore();
});

/** A plain element standing in for a transport target (a test sets the members it uses). */
type FakeTarget = HTMLElement & {
  play: Mock;
  pause: Mock;
  stop: Mock;
  startRecording: Mock;
  stopRecording: Mock;
  recordingStream: unknown;
  isPlaying: boolean;
  isPaused: boolean;
  isRecording: boolean;
  isStarting: boolean;
};

function fakeTarget(): FakeTarget {
  return document.createElement('div') as unknown as FakeTarget;
}

/**
 * Helper: create a mock editor target with transport wired up.
 * Returns the editor, transport, and all button elements.
 */
function createTransport() {
  const editor = fakeTarget();
  editor.id = 'test-editor';
  editor.play = vi.fn();
  editor.pause = vi.fn();
  editor.stop = vi.fn();
  editor.startRecording = vi.fn();
  editor.stopRecording = vi.fn(() => Promise.resolve());
  editor.isPlaying = false;
  editor.isRecording = false;
  editor.recordingStream = {};
  document.body.appendChild(editor);

  const transport = document.createElement('daw-transport') as any;
  transport.setAttribute('for', 'test-editor');
  document.body.appendChild(transport);

  const toggleBtn = document.createElement('daw-play-pause-button') as any;
  const stopBtn = document.createElement('daw-stop-button') as any;
  const recordBtn = document.createElement('daw-record-button') as any;
  transport.appendChild(toggleBtn);
  transport.appendChild(stopBtn);
  transport.appendChild(recordBtn);

  return { editor, transport, toggleBtn, stopBtn, recordBtn };
}

function cleanup(...els: HTMLElement[]) {
  els.forEach((el) => el.remove());
}

/** Simulate recording start/complete/error events on the editor */
/** The recording events, with the target's isRecording getter, where it has one, kept in step. */
function fireRecording(editor: HTMLElement & { isRecording?: boolean }, name: string) {
  if ('isRecording' in editor) editor.isRecording = name === 'daw-recording-start';
  editor.dispatchEvent(new CustomEvent(name, { bubbles: true }));
}
const fireRecordingStart = (editor: HTMLElement) => fireRecording(editor, 'daw-recording-start');
const fireRecordingComplete = (editor: HTMLElement) =>
  fireRecording(editor, 'daw-recording-complete');
const fireRecordingError = (editor: HTMLElement) => fireRecording(editor, 'daw-recording-error');
/** The editor's playback events, with its isPlaying getter kept in step. */
function fire(
  editor: HTMLElement & { isPlaying?: boolean },
  name: 'daw-play' | 'daw-pause' | 'daw-stop'
) {
  editor.isPlaying = name === 'daw-play';
  editor.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
}
const settle = () => new Promise((r) => setTimeout(r, 20));
const inner = (el: Element) => el.shadowRoot?.querySelector('button') as HTMLButtonElement;
/** The text of the slot the toggle renders: its accessible name. */
const label = (el: Element) => {
  const slot = el.shadowRoot?.querySelector('slot') as HTMLSlotElement;
  const assigned = slot.assignedNodes();
  return (assigned.length ? assigned : Array.from(slot.childNodes))
    .map((n) => n.textContent)
    .join('')
    .trim();
};

describe('Play button: what a press calls', () => {
  it("is the target's togglePlayPause() while it would play", async () => {
    const { editor, toggleBtn } = createTransport();
    const togglePlayPause = vi.fn();
    Object.assign(editor, { togglePlayPause });
    await settle();

    inner(toggleBtn).click();
    expect(togglePlayPause).toHaveBeenCalledTimes(1);
    expect(editor.play).not.toHaveBeenCalled();

    fire(editor, 'daw-play');
    inner(toggleBtn).click();
    expect(editor.pause).toHaveBeenCalledTimes(1);
    expect(togglePlayPause).toHaveBeenCalledTimes(1);
  });

  it('is play() for a target without that method', async () => {
    const { editor, toggleBtn } = createTransport();
    await settle();
    inner(toggleBtn).click();
    expect(editor.play).toHaveBeenCalledTimes(1);
  });
});

describe('Record button', () => {
  it('calls startRecording on click', async () => {
    const { editor, transport, recordBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));

    recordBtn.shadowRoot?.querySelector('button')?.click();
    expect(editor.startRecording).toHaveBeenCalled();

    cleanup(editor, transport);
  });

  it('is pressed when recording starts', async () => {
    const { editor, transport, recordBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));

    fireRecordingStart(editor);
    await new Promise((r) => setTimeout(r, 20));

    const button = recordBtn.shadowRoot?.querySelector('button');
    expect(button?.getAttribute('aria-pressed')).toBe('true');

    cleanup(editor, transport);
  });

  it('ignores click while recording (start-only)', async () => {
    const { editor, transport, recordBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));

    fireRecordingStart(editor);
    await new Promise((r) => setTimeout(r, 20));
    editor.startRecording.mockClear();

    recordBtn.shadowRoot?.querySelector('button')?.click();
    expect(editor.startRecording).not.toHaveBeenCalled();

    cleanup(editor, transport);
  });

  it('is no longer pressed on recording complete', async () => {
    const { editor, transport, recordBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));

    fireRecordingStart(editor);
    await new Promise((r) => setTimeout(r, 20));
    fireRecordingComplete(editor);
    await new Promise((r) => setTimeout(r, 20));

    const button = recordBtn.shadowRoot?.querySelector('button');
    expect(button?.getAttribute('aria-pressed')).toBe('false');

    cleanup(editor, transport);
  });

  it('is no longer pressed on recording error', async () => {
    const { editor, transport, recordBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));

    fireRecordingStart(editor);
    await new Promise((r) => setTimeout(r, 20));
    fireRecordingError(editor);
    await new Promise((r) => setTimeout(r, 20));

    const button = recordBtn.shadowRoot?.querySelector('button');
    expect(button?.getAttribute('aria-pressed')).toBe('false');

    cleanup(editor, transport);
  });
});

describe('Play/Pause button (#726)', () => {
  it('plays while stopped and pauses while playing, naming the press', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    await settle();
    expect(label(toggleBtn)).toBe('Play');
    expect(inner(toggleBtn).hasAttribute('aria-pressed')).toBe(false);

    inner(toggleBtn).click();
    expect(editor.play).toHaveBeenCalledTimes(1);
    fire(editor, 'daw-play');
    await settle();
    expect(label(toggleBtn)).toBe('Pause');

    inner(toggleBtn).click();
    expect(editor.pause).toHaveBeenCalledTimes(1);
    fire(editor, 'daw-pause');
    await settle();
    expect(label(toggleBtn)).toBe('Play');

    cleanup(editor, transport);
  });

  it('Record is unavailable while the playlist plays, and available paused (#1294)', async () => {
    const { editor, transport, recordBtn } = createTransport();
    await settle();
    const outer = vi.fn();
    transport.addEventListener('click', outer);
    fire(editor, 'daw-play');
    await settle();
    expect(inner(recordBtn).getAttribute('aria-disabled')).toBe('true');
    expect(inner(recordBtn).disabled).toBe(false);
    inner(recordBtn).click();
    expect(editor.startRecording).not.toHaveBeenCalled();
    expect(outer).not.toHaveBeenCalled();
    fire(editor, 'daw-pause');
    await settle();
    expect(inner(recordBtn).hasAttribute('aria-disabled')).toBe(false);
    cleanup(editor, transport);
  });

  it('is available at rest, and never natively disabled', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    await settle();
    expect(inner(toggleBtn).disabled).toBe(false);
    expect(inner(toggleBtn).hasAttribute('aria-disabled')).toBe(false);
    expect(customStates.hasState(toggleBtn, 'unavailable')).toBe(false);
    cleanup(editor, transport);
  });

  it.each(['toggleBtn', 'recordBtn'] as const)(
    'a held Enter presses %s once: the repeats are prevented',
    async (name) => {
      const button = createTransport()[name];
      await button.updateComplete;
      expect(holdEnter(button)).toEqual({ first: true, repeat: false });
      stopKeysOnTheWay(button);
      expect(holdEnter(button), 'with a capture listener of the page').toEqual({
        first: true,
        repeat: false,
      });
    }
  );

  it('the app supplies both labels through the play and pause slots', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    toggleBtn.innerHTML = '<span slot="play">Lecture</span><span slot="pause">Arrêt</span>';
    await settle();
    expect(label(toggleBtn)).toBe('Lecture');
    fire(editor, 'daw-play');
    await settle();
    expect(label(toggleBtn)).toBe('Arrêt');
    cleanup(editor, transport);
  });

  it('during a take it shows Pause and is unavailable: one button is Stop (#1294)', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    await settle();
    fireRecordingStart(editor);
    fire(editor, 'daw-play');
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    expect(unavailable(inner(toggleBtn))).toBe(true);

    inner(toggleBtn).click();
    expect(editor.stop).not.toHaveBeenCalled();
    expect(editor.pause).not.toHaveBeenCalled();
    expect(editor.play).not.toHaveBeenCalled();

    fire(editor, 'daw-stop');
    fireRecordingComplete(editor);
    await settle();
    expect(label(toggleBtn)).toBe('Play');
    expect(unavailable(inner(toggleBtn))).toBe(false);
    cleanup(editor, transport);
  });

  it("a press reads the target's getters: a target playing with no event sent is paused (#726)", async () => {
    const { editor, transport, toggleBtn } = createTransport();
    await settle();
    editor.isPlaying = true;
    inner(toggleBtn).click();
    expect(editor.pause).toHaveBeenCalledTimes(1);
    expect(editor.play).not.toHaveBeenCalled();
    cleanup(editor, transport);
  });

  it("each press reads the target's isRecording, with no event sent: Stop ends the take (#726)", async () => {
    const { editor, transport, toggleBtn, stopBtn } = createTransport();
    await settle();
    editor.isRecording = true;
    inner(toggleBtn).click();
    expect(editor.play).not.toHaveBeenCalled();
    expect(editor.pause).not.toHaveBeenCalled();
    expect(editor.stop).not.toHaveBeenCalled();
    expect(label(toggleBtn)).toBe('Pause');
    expect(unavailable(inner(toggleBtn))).toBe(true);
    inner(stopBtn).click();
    expect(editor.stop).toHaveBeenCalledTimes(1);

    editor.isRecording = false;
    inner(toggleBtn).click();
    expect(editor.play).toHaveBeenCalledTimes(1);
    cleanup(editor, transport);
  });

  it('an isRecording that turns true right after the start event is read after it', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    editor.isRecording = false;
    await settle();
    editor.dispatchEvent(new CustomEvent('daw-recording-start', { bubbles: true }));
    editor.isRecording = true;
    await settle();
    expect(unavailable(inner(toggleBtn))).toBe(true);
    cleanup(editor, transport);
  });

  it('a press follows a swapped target first: one without getters is read as stopped and played (#726)', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    await settle();
    fire(editor, 'daw-play');
    await settle();
    const other = fakeTarget();
    other.id = 'other-editor';
    other.play = vi.fn();
    other.pause = vi.fn();
    document.body.appendChild(other);
    transport.setAttribute('for', 'other-editor');
    inner(toggleBtn).click();
    expect(other.play).toHaveBeenCalledTimes(1);
    expect(other.pause).not.toHaveBeenCalled();
    cleanup(editor, other, transport);
  });

  it('says Play again at the end of the audio', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    await settle();
    fire(editor, 'daw-play');
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    editor.isPlaying = false;
    editor.dispatchEvent(new CustomEvent('daw-ended', { bubbles: true }));
    await settle();
    expect(label(toggleBtn)).toBe('Play');
    cleanup(editor, transport);
  });

  it('starts from the target: a target already playing shows Pause', async () => {
    const editor = fakeTarget();
    editor.id = 'already-playing';
    editor.isPlaying = true;
    editor.pause = vi.fn();
    document.body.appendChild(editor);
    const transport = document.createElement('daw-transport') as any;
    transport.setAttribute('for', 'already-playing');
    document.body.appendChild(transport);
    const toggleBtn = document.createElement('daw-play-pause-button') as any;
    transport.appendChild(toggleBtn);
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    inner(toggleBtn).click();
    expect(editor.pause).toHaveBeenCalled();
    cleanup(editor, transport);
  });
});

describe("the takes of the target's arrangement (#1294)", () => {
  /** What the buttons read of an arrangement. */
  function fakeArrangement() {
    const listeners = new Set<() => void>();
    let takes: unknown[] = [];
    let recordingTrackIds: ReadonlySet<string> = new Set();
    return {
      get recordingTrackIds() {
        return recordingTrackIds;
      },
      get takes() {
        return takes;
      },
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
      /** That many takes, which have begun to capture or not yet. */
      set: (count: number, captured = count > 0) => {
        takes = Array.from({ length: count }, () => ({}));
        recordingTrackIds = new Set(captured ? ['t'] : []);
        listeners.forEach((listener) => listener());
      },
      listeners,
    };
  }
  const mount = async () => {
    const all = createTransport();
    const arrangement = fakeArrangement();
    Object.assign(all.editor, { arrangement });
    await settle();
    return { ...all, arrangement };
  };

  it('a recording error of another start leaves a running take on the buttons', async () => {
    const { editor, toggleBtn, recordBtn, arrangement } = await mount();
    arrangement.set(1);
    fireRecordingError(editor);
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    expect(inner(recordBtn).getAttribute('aria-pressed')).toBe('true');
    arrangement.set(0);
    await settle();
    expect(label(toggleBtn)).toBe('Play');
  });

  it('a target that gets its arrangement later (an upgrade) is followed from the next render', async () => {
    const { editor, toggleBtn } = createTransport();
    await settle();
    const arrangement = fakeArrangement();
    arrangement.set(1);
    Object.assign(editor, { arrangement });
    toggleBtn.requestUpdate();
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
  });

  it('another arrangement of the target is followed at its event, and the old one let go', async () => {
    const { editor, toggleBtn, arrangement } = await mount();
    const next = fakeArrangement();
    next.set(1);
    Object.assign(editor, { arrangement: next });
    editor.dispatchEvent(new CustomEvent('daw-arrangement-change'));
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    expect(arrangement.listeners.size).toBe(0);
  });

  it('a button that leaves the page follows none', async () => {
    const { toggleBtn, stopBtn, recordBtn, arrangement } = await mount();
    expect(arrangement.listeners.size).toBe(3);
    [toggleBtn, stopBtn, recordBtn].forEach((el) => el.remove());
    expect(arrangement.listeners.size).toBe(0);
  });

  it('Record is unavailable during a take, starting or recording, and shows it', async () => {
    const { editor, recordBtn, arrangement } = await mount();
    const pressed = () => inner(recordBtn).getAttribute('aria-pressed');
    arrangement.set(1, false);
    await settle();
    expect(unavailable(inner(recordBtn))).toBe(true);
    expect(pressed()).toBe('false');
    arrangement.set(1);
    await settle();
    expect(unavailable(inner(recordBtn))).toBe(true);
    expect(pressed()).toBe('true');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    inner(recordBtn).click();
    expect(editor.startRecording).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    // It is being saved: `takes` lists it no longer, `recordingTrackIds` does.
    arrangement.set(0, true);
    await settle();
    expect(pressed()).toBe('true');
    expect(unavailable(inner(recordBtn))).toBe(true);
    arrangement.set(0);
    await settle();
    expect(unavailable(inner(recordBtn))).toBe(false);
    expect(pressed()).toBe('false');
  });

  it('Record put on a target without an arrangement that records shows the take', async () => {
    const { editor, transport } = createTransport();
    editor.isRecording = true;
    const added = document.createElement('daw-record-button');
    transport.append(added);
    await settle();
    expect(inner(added).getAttribute('aria-pressed')).toBe('true');
    editor.isRecording = false;
    fireRecordingComplete(editor);
    await settle();
    expect(inner(added).getAttribute('aria-pressed')).toBe('false');
  });

  it('a button that renders while it is out of the page keeps what it saw of such a target', async () => {
    const { editor, transport, recordBtn } = createTransport();
    delete (editor as Partial<FakeTarget>).isRecording;
    await settle();
    fireRecordingStart(editor);
    await settle();
    recordBtn.remove();
    recordBtn.requestUpdate();
    await settle();
    transport.append(recordBtn);
    await settle();
    expect(inner(recordBtn).getAttribute('aria-pressed')).toBe('true');
  });

  it('while a play waits: Play/Pause is Pause, Stop is available, Record is not', async () => {
    const { editor, toggleBtn, stopBtn, recordBtn } = createTransport();
    await settle();
    editor.isStarting = true;
    editor.dispatchEvent(new CustomEvent('daw-starting'));
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    expect(unavailable(inner(toggleBtn))).toBe(false);
    expect(unavailable(inner(stopBtn))).toBe(false);
    expect(unavailable(inner(recordBtn))).toBe(true);
    inner(toggleBtn).click();
    expect(editor.pause).toHaveBeenCalledTimes(1);
    expect(editor.play).not.toHaveBeenCalled();
    editor.isStarting = false;
    editor.dispatchEvent(new CustomEvent('daw-stop'));
    await settle();
    expect(label(toggleBtn)).toBe('Play');
    expect(unavailable(inner(stopBtn))).toBe(true);
    expect(unavailable(inner(recordBtn))).toBe(false);
  });
});

describe('Stop button', () => {
  it('is unavailable while stopped, available while playing and while paused (#726)', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await settle();
    const off = () => unavailable(inner(stopBtn));
    expect(off()).toBe(true);
    expect(inner(stopBtn).disabled).toBe(false);

    fire(editor, 'daw-play');
    await settle();
    expect(off()).toBe(false);
    fire(editor, 'daw-pause');
    await settle();
    expect(off()).toBe(false);

    inner(stopBtn).click();
    expect(editor.stop).toHaveBeenCalledTimes(1);
    fire(editor, 'daw-stop');
    await settle();
    expect(off()).toBe(true);
    cleanup(editor, transport);
  });

  it('a press while stopped does nothing, and its click reaches no parent (#726)', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await settle();
    const parentClicks = vi.fn();
    transport.addEventListener('click', parentClicks);
    inner(stopBtn).click();
    expect(editor.stop).not.toHaveBeenCalled();
    expect(parentClicks).not.toHaveBeenCalled();
    cleanup(editor, transport);
  });

  it('is available during a recording, also with no playback', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await settle();
    fireRecordingStart(editor);
    await settle();
    expect(inner(stopBtn).hasAttribute('aria-disabled')).toBe(false);
    cleanup(editor, transport);
  });

  it('a recording that fails ends it: unavailable again with no playback (#726)', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await settle();
    fireRecordingStart(editor);
    await settle();
    expect(unavailable(inner(stopBtn))).toBe(false);
    fireRecordingError(editor);
    await settle();
    expect(unavailable(inner(stopBtn))).toBe(true);
    cleanup(editor, transport);
  });

  it('starts from the target: a target already recording makes it available (#726)', async () => {
    const editor = Object.assign(document.createElement('div'), {
      isPlaying: false,
      isPaused: false,
      isRecording: true,
    });
    editor.id = 'recording-editor';
    document.body.appendChild(editor);
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'recording-editor');
    document.body.appendChild(transport);
    const stopBtn = document.createElement('daw-stop-button');
    transport.append(stopBtn);
    await settle();
    expect(unavailable(inner(stopBtn))).toBe(false);
    cleanup(editor, transport);
  });

  it('calls stop, which ends a take too, once while recording (#1294)', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));

    editor.isRecording = true;
    fireRecordingStart(editor);
    await settle();
    stopBtn.shadowRoot?.querySelector('button')?.click();
    expect(editor.stop).toHaveBeenCalledTimes(1);
    // Nothing follows later either: a second stop() would end what plays by then.
    await new Promise((r) => setTimeout(r, 0));
    expect(editor.stop).toHaveBeenCalledTimes(1);
    expect(editor.stopRecording).not.toHaveBeenCalled();

    cleanup(editor, transport);
  });

  it('calls stop while playing', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));
    fire(editor, 'daw-play');
    await settle();

    stopBtn.shadowRoot?.querySelector('button')?.click();
    expect(editor.stop).toHaveBeenCalledTimes(1);

    cleanup(editor, transport);
  });

  it('catches sync throws from editor.stop', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await new Promise((r) => setTimeout(r, 20));

    fire(editor, 'daw-play');
    await settle();
    editor.stop = vi.fn(() => {
      throw new Error('engine.stop blew up');
    });
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(() => stopBtn.shadowRoot?.querySelector('button')?.click()).not.toThrow();
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('stop failed'));
    warnSpy.mockRestore();

    cleanup(editor, transport);
  });
});

describe('the state a control keeps across a reconnect and a target swap (#726)', () => {
  it('a reconnect while paused keeps Stop available; a swap to a stopped editor makes it unavailable', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await settle();
    const off = () => unavailable(inner(stopBtn));
    fire(editor, 'daw-play');
    fire(editor, 'daw-pause');
    await settle();
    expect(off()).toBe(false);

    stopBtn.remove();
    transport.appendChild(stopBtn);
    await settle();
    // No getter says "paused": a reconnect keeps it.
    expect(off()).toBe(false);

    const other = fakeTarget();
    other.id = 'other-editor';
    other.isPlaying = false;
    other.isRecording = false;
    document.body.appendChild(other);
    transport.setAttribute('for', 'other-editor');
    stopBtn.requestUpdate();
    await stopBtn.updateComplete;
    await settle();
    expect(off()).toBe(true);
    cleanup(editor, other, transport);
  });

  it('a target that says isPaused starts the control paused: Stop available, the toggle says Play', async () => {
    const editor = Object.assign(document.createElement('div'), {
      isPlaying: false,
      isPaused: true,
      isRecording: false,
    });
    editor.id = 'paused-editor';
    document.body.appendChild(editor);
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'paused-editor');
    document.body.appendChild(transport);
    const stopBtn = document.createElement('daw-stop-button');
    const toggleBtn = document.createElement('daw-play-pause-button');
    transport.append(toggleBtn, stopBtn);
    await settle();
    expect(inner(stopBtn).hasAttribute('aria-disabled')).toBe(false);
    expect(label(toggleBtn)).toBe('Play');
    cleanup(editor, transport);
  });

  it('a reconnect after the target stopped meanwhile reads it from isPlaying', async () => {
    const { editor, transport, toggleBtn } = createTransport();
    await settle();
    fire(editor, 'daw-play');
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    toggleBtn.remove();
    // The stop happens while the control is out of the page.
    fire(editor, 'daw-stop');
    transport.appendChild(toggleBtn);
    await settle();
    expect(label(toggleBtn)).toBe('Play');
    cleanup(editor, transport);
  });
});

describe('a control whose target was swapped follows it without a render (#726 review)', () => {
  function duckEditor(id: string) {
    const el = fakeTarget();
    el.id = id;
    el.isPlaying = false;
    el.isPaused = false;
    el.isRecording = false;
    el.stop = vi.fn();
    return el;
  }

  it('an editor replaced by one with the same id that plays: a click on Stop (no pointer first) stops it', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await settle();
    expect(unavailable(inner(stopBtn))).toBe(true);
    editor.remove();
    const replacement = duckEditor('test-editor');
    document.body.prepend(replacement);
    fire(replacement, 'daw-play');
    await settle();
    // Enter or Space on the focused inner button is a click with no
    // pointerenter before it.
    inner(stopBtn).click();
    expect(replacement.stop).toHaveBeenCalledTimes(1);
    cleanup(replacement, transport);
  });

  it('<daw-transport for> moved from a playing editor to one at rest: a click on Record records', async () => {
    const { editor, transport, recordBtn } = createTransport();
    await settle();
    fire(editor, 'daw-play');
    await settle();
    expect(unavailable(inner(recordBtn))).toBe(true);
    const other = duckEditor('other-editor');
    other.startRecording = vi.fn();
    other.stopRecording = vi.fn();
    document.body.appendChild(other);
    transport.setAttribute('for', 'other-editor');
    inner(recordBtn).click();
    expect(other.startRecording).toHaveBeenCalledTimes(1);
    cleanup(editor, other, transport);
  });

  it('<daw-transport for> moved to a playing editor: a click on Stop stops it', async () => {
    const { editor, transport, stopBtn } = createTransport();
    await settle();
    const other = duckEditor('other-editor');
    other.isPlaying = true;
    document.body.appendChild(other);
    transport.setAttribute('for', 'other-editor');
    inner(stopBtn).click();
    expect(other.stop).toHaveBeenCalledTimes(1);
    expect(editor.stop).not.toHaveBeenCalled();
    cleanup(editor, other, transport);
  });

  it('focus on a control renders it again: a keyboard user sees the swapped target', async () => {
    const { editor, transport, stopBtn, toggleBtn } = createTransport();
    await settle();
    const other = duckEditor('other-editor');
    other.isPlaying = true;
    document.body.appendChild(other);
    transport.setAttribute('for', 'other-editor');
    expect(unavailable(inner(stopBtn))).toBe(true);
    expect(label(toggleBtn)).toBe('Play');
    inner(stopBtn).dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    inner(toggleBtn).dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    await stopBtn.updateComplete;
    await toggleBtn.updateComplete;
    expect(unavailable(inner(stopBtn))).toBe(false);
    expect(label(toggleBtn)).toBe('Pause');
    cleanup(editor, other, transport);
  });

  it("a swap through no target (A, none, B) is a swap: B without getters does not inherit A's pause", async () => {
    const a = Object.assign(document.createElement('div'), { isPlaying: false });
    a.id = 'a-editor';
    document.body.appendChild(a);
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'a-editor');
    document.body.appendChild(transport);
    const stopBtn = document.createElement('daw-stop-button') as any;
    transport.append(stopBtn);
    await settle();
    fire(a, 'daw-play');
    fire(a, 'daw-pause');
    await stopBtn.updateComplete;
    expect(unavailable(inner(stopBtn))).toBe(false);

    transport.setAttribute('for', 'nowhere');
    stopBtn.requestUpdate();
    await stopBtn.updateComplete;

    const b = Object.assign(document.createElement('div'), { isPlaying: false });
    b.id = 'b-editor';
    document.body.appendChild(b);
    transport.setAttribute('for', 'b-editor');
    stopBtn.requestUpdate();
    await stopBtn.updateComplete;
    await stopBtn.updateComplete;
    expect(unavailable(inner(stopBtn))).toBe(true);
    cleanup(a, b, transport);
  });

  it('a target without isPaused that leaves while paused, and comes back, is still paused', async () => {
    const { editor, toggleBtn, stopBtn } = createTransport();
    await settle();
    fire(editor, 'daw-play');
    fire(editor, 'daw-pause');
    await settle();
    expect(unavailable(inner(stopBtn))).toBe(false);
    editor.remove();
    [toggleBtn, stopBtn].forEach((button) => button.requestUpdate());
    await settle();
    document.body.prepend(editor);
    [toggleBtn, stopBtn].forEach((button) => button.requestUpdate());
    await settle();
    expect(unavailable(inner(stopBtn))).toBe(false);
  });

  it('a target that leaves while a play waits is waited for no longer', async () => {
    const { editor, toggleBtn, recordBtn } = createTransport();
    await settle();
    editor.isStarting = true;
    editor.dispatchEvent(new CustomEvent('daw-starting'));
    await settle();
    expect(label(toggleBtn)).toBe('Pause');
    expect(unavailable(inner(recordBtn))).toBe(true);
    editor.remove();
    [toggleBtn, recordBtn].forEach((button) => button.requestUpdate());
    await settle();
    expect(label(toggleBtn)).toBe('Play');
    expect(unavailable(inner(recordBtn))).toBe(false);
  });

  it('a target that leaves before its first ready leaves buttons that say there is no target', async () => {
    const { editor, toggleBtn, recordBtn } = createTransport();
    Object.assign(editor, { canPlay: false });
    await settle();
    const buttons = [toggleBtn, recordBtn];
    expect(buttons.map((button) => unavailable(inner(button)))).toEqual([true, true]);
    editor.remove();
    buttons.forEach((button) => button.requestUpdate());
    await settle();
    expect(buttons.map((button) => unavailable(inner(button)))).toEqual([false, false]);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    inner(recordBtn).click();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a reconnect of the control to the same target through a disconnect still keeps its pause', async () => {
    const a = Object.assign(document.createElement('div'), { isPlaying: false });
    a.id = 'a-editor';
    document.body.appendChild(a);
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'a-editor');
    document.body.appendChild(transport);
    const stopBtn = document.createElement('daw-stop-button') as any;
    transport.append(stopBtn);
    await settle();
    fire(a, 'daw-play');
    fire(a, 'daw-pause');
    stopBtn.remove();
    transport.append(stopBtn);
    await settle();
    expect(unavailable(inner(stopBtn))).toBe(false);
    cleanup(a, transport);
  });
});

describe('late-upgrading target wiring (audit wave 4)', () => {
  it('the toggle is unavailable in the take of a late-appearing editor', async () => {
    const transport = document.createElement('daw-transport') as any;
    transport.setAttribute('for', 'late-editor-2');
    document.body.appendChild(transport);
    const pauseBtn = document.createElement('daw-play-pause-button') as any;
    transport.appendChild(pauseBtn);
    await new Promise((r) => setTimeout(r, 20));

    const editor = fakeTarget();
    editor.id = 'late-editor-2';
    editor.pause = vi.fn();
    editor.stop = vi.fn();
    document.body.appendChild(editor);

    pauseBtn.requestUpdate();
    await pauseBtn.updateComplete;

    editor.dispatchEvent(new CustomEvent('daw-recording-start', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 20));

    expect(unavailable(inner(pauseBtn))).toBe(true);
    inner(pauseBtn).click();
    expect(editor.stop).not.toHaveBeenCalled();
    expect(editor.pause).not.toHaveBeenCalled();
    cleanup(editor, transport);
  });
});

describe('listener lifetimes (D8, #848)', () => {
  const wait = () => new Promise((r) => setTimeout(r, 20));
  const made: HTMLElement[] = [];

  afterEach(() => {
    cleanup(...made.splice(0));
  });

  function editorWithId(id: string) {
    const editor = document.createElement('div');
    editor.id = id;
    document.body.appendChild(editor);
    made.push(editor);
    return editor;
  }

  it.each(['daw-play-pause-button', 'daw-stop-button', 'daw-record-button'])(
    '%s: its listeners on the target go when the target changes and when it disconnects',
    async (tag) => {
      const a = editorWithId(tag + '-a');
      const b = editorWithId(tag + '-b');
      const onA = probeListeners(a);
      const onB = probeListeners(b);
      const transport = document.createElement('daw-transport');
      transport.setAttribute('for', tag + '-a');
      document.body.appendChild(transport);
      made.push(transport);
      const button = document.createElement(tag) as HTMLElement & {
        requestUpdate(): void;
        updateComplete: Promise<boolean>;
      };
      transport.appendChild(button);
      await wait();
      const count = onA.live();
      expect(count).toBeGreaterThanOrEqual(3);

      transport.setAttribute('for', tag + '-b');
      button.requestUpdate();
      await button.updateComplete;
      expect(onA.live()).toBe(0);
      expect(onB.live()).toBe(count);

      button.remove();
      expect(onB.live()).toBe(0);
    }
  );

  it('the capability listeners on a button go when it disconnects and come back on a reconnect', async () => {
    const transport = document.createElement('daw-transport');
    document.body.appendChild(transport);
    made.push(transport);
    const button = document.createElement('daw-stop-button');
    const probe = probeListeners(button);
    // pointerenter and focusin.
    transport.appendChild(button);
    expect(probe.live()).toBe(2);
    button.remove();
    expect(probe.live()).toBe(0);
    transport.appendChild(button);
    expect(probe.live()).toBe(2);
    button.remove();
    expect(probe.live()).toBe(0);
  });
});
