import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { makeFakeAdapter, stubTimelineWidth } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index'); // registers all elements
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no fetch in nested tests')));
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const flush = () => new Promise((r) => setTimeout(r, 0));

type Editor = HTMLElement & {
  currentTime: number;
  adapter: unknown;
  tracks: readonly { name?: string }[];
  _engine: unknown;
  _arrangement: {
    getTracks(): readonly { id: string; name?: string; clips: readonly { id: string }[] }[];
  };
  removeTrack(trackId: string): void;
  removeClip(clipId: string): void;
  addTrack(config: object): Promise<string>;
  ready(): Promise<unknown>;
  canPlay: boolean;
  arrangement: unknown;
};

const names = (editor: Editor) => editor.tracks.map((t) => t.name);
const arranged = (editor: Editor) => editor._arrangement.getTracks().map((t) => t.name);

const NESTED_WARNING = 'inside another <daw-editor>';

/** An outer editor with track A and a nested editor with track I, both on the page. */
async function nestedPage(options: { innerAdapter?: boolean } = {}) {
  const outer = document.createElement('daw-editor') as Editor;
  outer.adapter = makeFakeAdapter().adapter;
  outer.innerHTML =
    '<daw-track name="A" kind="midi"></daw-track>' +
    '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
  const inner = outer.querySelector('daw-editor') as Editor;
  if (options.innerAdapter) inner.adapter = makeFakeAdapter().adapter;
  document.body.appendChild(outer);
  await vi.waitFor(() => expect(arranged(outer)).toEqual(['A']));
  await flush();
  return { outer, inner };
}

describe('<daw-editor> inside another <daw-editor> is refused (#1226)', () => {
  it("the nested editor's tracks are in neither editor, and the nested editor warns", async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    expect(names(outer)).toEqual(['A']);
    expect(names(inner)).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(NESTED_WARNING));
  });

  it('the nested editor builds no engine with an adapter, set before or after it is nested', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { inner } = await nestedPage({ innerAdapter: true });
    expect(inner._engine).toBeNull();
    inner.adapter = makeFakeAdapter().adapter;
    await flush();
    expect(inner._engine).toBeNull();
    expect(names(inner)).toEqual([]);
  });

  it('moved out of the other editor, the editor works and its tracks enter it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage({ innerAdapter: true });
    document.body.appendChild(inner);
    // The disconnect kept the adapter (no engine was built): it builds now.
    await vi.waitFor(() => expect(arranged(inner)).toEqual(['I']));
    expect(inner._engine).not.toBeNull();
    expect(names(outer)).toEqual(['A']);
  });

  it('a working editor moved into another one stops; its tracks do not enter the other', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML = '<daw-track name="A" kind="midi"></daw-track>';
    const other = document.createElement('daw-editor') as Editor;
    other.adapter = makeFakeAdapter().adapter;
    other.innerHTML = '<daw-track name="I" kind="midi"></daw-track>';
    document.body.append(outer, other);
    await vi.waitFor(() => expect(arranged(other)).toEqual(['I']));
    await vi.waitFor(() => expect(arranged(outer)).toEqual(['A']));
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining(NESTED_WARNING));
    outer.appendChild(other);
    await flush();
    await flush();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(NESTED_WARNING));
    expect(names(outer)).toEqual(['A']);
    expect(other._engine).toBeNull();
    // It keeps its arrangement, as an editor out of the page does.
    expect(arranged(other)).toEqual(['I']);
    // A new adapter builds nothing while it is nested.
    other.adapter = makeFakeAdapter().adapter;
    await flush();
    expect(other._engine).toBeNull();
  });

  it('a <daw-track> moved from the editor into a nested editor leaves the editor', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    const removed = vi.fn();
    outer.addEventListener('daw-track-removed', removed);
    const a = outer.querySelector('daw-track[name="A"]')!;
    inner.appendChild(a);
    await flush();
    await flush();
    expect(arranged(outer)).toEqual([]);
    expect(removed).toHaveBeenCalledTimes(1);
    expect(names(inner)).toEqual([]);
  });

  it('a <daw-audio-clip> moved from a track of the editor into a nested editor leaves the editor', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"><daw-midi-clip start="0" duration="1"></daw-midi-clip></daw-track>' +
      '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
    document.body.appendChild(outer);
    const clipsOf = () => outer._arrangement.getTracks().flatMap((t) => t.clips);
    await vi.waitFor(() => expect(clipsOf()).toHaveLength(1));
    const clip = outer.querySelector('daw-midi-clip')!;
    // Not `querySelector('daw-editor daw-track')`: the outer editor matches `daw-editor` too.
    const inner = outer.querySelector('daw-editor')!;
    inner.querySelector('daw-track')!.appendChild(clip);
    await flush();
    await flush();
    expect(arranged(outer)).toEqual(['A']);
    expect(clipsOf()).toEqual([]);
  });

  it("the nested editor's <daw-annotation-track> is drawn by neither editor", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"></daw-track>' +
      '<daw-editor><daw-annotation-track>' +
      '<daw-annotation start="0" end="1">x</daw-annotation>' +
      '</daw-annotation-track></daw-editor>';
    document.body.appendChild(outer);
    await vi.waitFor(() => expect(arranged(outer)).toEqual(['A']));
    await flush();
    await (outer as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    const track = outer.querySelector('daw-annotation-track') as HTMLElement & {
      _isDrawnByEditor?: boolean;
    };
    expect(track._isDrawnByEditor).toBeFalsy();
    expect(outer.shadowRoot!.querySelector('.annotation-lane')).toBeNull();
  });

  it('an editor in a shadow root inside another editor is refused too', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML = '<daw-track name="A" kind="midi"></daw-track>';
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
    const inner = root.querySelector('daw-editor') as Editor;
    inner.adapter = makeFakeAdapter().adapter;
    outer.appendChild(host);
    document.body.appendChild(outer);
    await vi.waitFor(() => expect(arranged(outer)).toEqual(['A']));
    await flush();
    expect(inner._engine).toBeNull();
    expect(names(inner)).toEqual([]);
    expect(names(outer)).toEqual(['A']);
    // One warning, the nested editor's: not one per track about a shadow root.
    expect(warn).toHaveBeenCalledWith(expect.stringContaining(NESTED_WARNING));
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining('outside the light DOM'));
  });

  it("the editor is ready to play with a nested editor's track inside it", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer } = await nestedPage();
    await vi.waitFor(() => expect((outer as unknown as { canPlay: boolean }).canPlay).toBe(true));
  });

  it('removeTrack() on a nested editor removes the track at once, as on an editor out of the page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    const other = document.createElement('daw-editor') as Editor;
    other.adapter = makeFakeAdapter().adapter;
    other.innerHTML = '<daw-track name="I" kind="midi"></daw-track>';
    document.body.append(outer, other);
    await vi.waitFor(() => expect(arranged(other)).toEqual(['I']));
    outer.appendChild(other);
    await flush();
    const removed = vi.fn();
    outer.addEventListener('daw-track-removed', removed);
    const [track] = other._arrangement.getTracks();
    other.removeTrack(track.id);
    expect(arranged(other)).toEqual([]);
    expect(other.querySelector('daw-track')).toBeNull();
    // No event from the nested editor reaches the other one's listeners.
    expect(removed).not.toHaveBeenCalled();
  });

  /** A working editor with track I holding one clip, moved into an outer editor. */
  async function movedIn() {
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    const other = document.createElement('daw-editor') as Editor;
    other.adapter = makeFakeAdapter().adapter;
    other.innerHTML =
      '<daw-track name="I" kind="midi"><daw-midi-clip start="0" duration="1"></daw-midi-clip></daw-track>';
    document.body.append(outer, other);
    await vi.waitFor(() =>
      expect(other._arrangement.getTracks().flatMap((t) => t.clips)).toHaveLength(1)
    );
    outer.appendChild(other);
    await flush();
    return { outer, other };
  }

  it('removeClip() on a nested editor removes the clip at once', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { other } = await movedIn();
    const clip = other.querySelector('daw-midi-clip') as HTMLElement & { clipId: string };
    other.removeClip(clip.clipId);
    expect(other._arrangement.getTracks().flatMap((t) => t.clips)).toEqual([]);
    expect(clip.isConnected).toBe(false);
  });

  it('a nested editor builds no engine on ready() or an arrangement swap', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { inner } = await nestedPage({ innerAdapter: true });
    await expect(inner.ready()).rejects.toThrow('inside another <daw-editor>');
    inner.arrangement = createArrangement();
    await flush();
    expect(inner._engine).toBeNull();
  });

  it('a nested editor takes no hold on its arrangement for a track added by addTrack()', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { inner } = await nestedPage({ innerAdapter: true });
    void inner.addTrack({ name: 'X' }).catch(() => {});
    await flush();
    // Another editor that plays the same arrangement gets ready: the nested
    // editor, which can build no engine, does not keep it waiting.
    const sibling = document.createElement('daw-editor') as Editor;
    sibling.adapter = makeFakeAdapter().adapter;
    sibling.arrangement = inner._arrangement;
    document.body.appendChild(sibling);
    await vi.waitFor(() => expect(sibling.canPlay).toBe(true));
  });

  it('a <daw-audio-clip> added to or removed from a track of the nested editor changes nothing in the editor', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    warn.mockClear();
    const innerTrack = inner.querySelector('daw-track')!;
    const clip = document.createElement('daw-audio-clip');
    clip.setAttribute('start', '0');
    clip.setAttribute('duration', '1');
    innerTrack.appendChild(clip);
    await flush();
    clip.remove();
    await flush();
    expect(arranged(outer)).toEqual(['A']);
    expect(outer._arrangement.getTracks().flatMap((t) => t.clips)).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('removing a nested editor with clips changes nothing in the editor', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"></daw-track>' +
      '<daw-editor><daw-track name="I" kind="midi">' +
      '<daw-midi-clip start="0" duration="1"></daw-midi-clip></daw-track></daw-editor>';
    document.body.appendChild(outer);
    await vi.waitFor(() => expect(arranged(outer)).toEqual(['A']));
    await flush();
    warn.mockClear();
    outer.querySelector('daw-editor')!.remove();
    await flush();
    expect(arranged(outer)).toEqual(['A']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a <daw-track> in a wrapper moved into a nested editor leaves the editor', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    const wrapper = document.createElement('div');
    outer.insertBefore(wrapper, outer.firstChild);
    wrapper.appendChild(outer.querySelector('daw-track[name="A"]')!);
    await flush();
    expect(arranged(outer)).toEqual(['A']);
    inner.appendChild(wrapper);
    await flush();
    await flush();
    expect(arranged(outer)).toEqual([]);
  });

  it('a <daw-track> and a <daw-audio-clip> moved into a nested editor while the editor was out of the page leave it at its reconnect', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"></daw-track>' +
      '<daw-track name="B" kind="midi"><daw-midi-clip start="0" duration="1"></daw-midi-clip></daw-track>' +
      '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
    document.body.appendChild(outer);
    const clipsOf = () => outer._arrangement.getTracks().flatMap((t) => t.clips);
    await vi.waitFor(() => expect(clipsOf()).toHaveLength(1));
    outer.remove();
    const inner = outer.querySelector('daw-editor')!;
    inner.appendChild(outer.querySelector('daw-track[name="A"]')!);
    inner.querySelector('daw-track')!.appendChild(outer.querySelector('daw-midi-clip')!);
    outer.adapter = makeFakeAdapter().adapter;
    document.body.appendChild(outer);
    await flush();
    await flush();
    expect(arranged(outer)).toEqual(['B']);
    expect(clipsOf()).toEqual([]);
  });

  it("removeClip() for a <daw-audio-clip> just moved into a nested editor is the page's removal (no undo step)", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"><daw-midi-clip start="0" duration="1"></daw-midi-clip></daw-track>' +
      '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
    document.body.appendChild(outer);
    const clipsOf = () => outer._arrangement.getTracks().flatMap((t) => t.clips);
    await vi.waitFor(() => expect(clipsOf()).toHaveLength(1));
    const clip = outer.querySelector('daw-midi-clip') as HTMLElement & { clipId: string };
    outer.querySelector('daw-editor')!.querySelector('daw-track')!.appendChild(clip);
    outer.removeClip(clip.clipId); // same task: the observer has not run
    await flush();
    expect(clipsOf()).toEqual([]);
    expect((outer._arrangement as unknown as { canUndo: boolean }).canUndo).toBe(false);
  });

  it('removeTrack() then a move into a nested editor in one task is one undo step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    const a = outer.querySelector('daw-track[name="A"]') as HTMLElement & { trackId: string };
    outer.removeTrack(a.trackId);
    inner.appendChild(a); // the page puts it in the nested editor, not back
    await flush();
    await flush();
    expect(arranged(outer)).toEqual([]);
    const history = outer._arrangement as unknown as { canUndo: boolean; undo(): void };
    expect(history.canUndo).toBe(true);
    history.undo();
    expect(arranged(outer)).toEqual(['A']);
  });

  it('a <daw-track> taken out of a removed wrapper into a nested editor leaves the editor', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    const wrapper = document.createElement('div');
    outer.insertBefore(wrapper, outer.firstChild);
    const a = outer.querySelector('daw-track[name="A"]')!;
    wrapper.appendChild(a);
    await flush();
    wrapper.remove();
    inner.appendChild(a); // out of the removed wrapper: in no removal record
    await flush();
    await flush();
    expect(arranged(outer)).toEqual([]);
  });

  it("removeTrack() and removeClip() on a nested editor leave no mark: the page's later removal is not an undo step", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { other } = await movedIn();
    const track = other.querySelector('daw-track') as HTMLElement & { trackId: string };
    const clip = other.querySelector('daw-midi-clip') as HTMLElement & { clipId: string };
    other.removeClip(clip.clipId);
    other.removeTrack(track.trackId);
    // Out of the other editor again, the page puts the elements back and removes them.
    document.body.appendChild(other);
    other.adapter = makeFakeAdapter().adapter;
    track.appendChild(clip);
    other.appendChild(track);
    await vi.waitFor(() => expect(arranged(other)).toEqual(['I']));
    await vi.waitFor(() =>
      expect(other._arrangement.getTracks().flatMap((t) => t.clips)).toHaveLength(1)
    );
    const history = other._arrangement as unknown as { canUndo: boolean };
    clip.remove();
    await flush();
    expect(history.canUndo).toBe(false);
    track.remove();
    await flush();
    expect(arranged(other)).toEqual([]);
    expect(history.canUndo).toBe(false);
  });

  /** A working editor whose track I holds `markup`, moved into an outer editor. */
  async function workingMovedIn(markup: string, attributes: Record<string, string> = {}) {
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    const other = document.createElement('daw-editor') as Editor;
    for (const [name, value] of Object.entries(attributes)) other.setAttribute(name, value);
    other.adapter = makeFakeAdapter().adapter;
    other.innerHTML = '<daw-track name="I" kind="midi">' + markup + '</daw-track>';
    document.body.append(outer, other);
    await vi.waitFor(() => expect(arranged(other)).toEqual(['I']));
    await (other as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    return { outer, other, trackId: other._arrangement.getTracks()[0].id };
  }
  const rows = (editor: Editor) => editor.shadowRoot!.querySelectorAll('.controls-row').length;
  const settled = async (editor: Editor) => {
    await flush();
    await (editor as unknown as { updateComplete: Promise<unknown> }).updateComplete;
  };

  it('a refused editor draws no rows; moved out, it draws them again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other } = await workingMovedIn('');
    expect(rows(other)).toBe(1);
    outer.appendChild(other);
    // The move in asks for its own render: no frame is needed.
    await (other as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    expect(rows(other)).toBe(0);
    // Its arrangement stays, as for an editor out of the page.
    expect(names(other)).toEqual(['I']);
    other.remove();
    await settled(other);
    expect(rows(other)).toBe(1);
  });

  it("a refused editor's track controls are inert: no change, no undo step", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other, trackId } = await workingMovedIn('<daw-mute-button></daw-mute-button>');
    const mixer = () =>
      other._arrangement as unknown as {
        getMixer(): Map<string, { muted: boolean }>;
        canUndo: boolean;
      };
    outer.appendChild(other);
    await settled(other);
    const mute = other.querySelector('daw-mute-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    await mute.updateComplete;
    // Drawn unavailable, and a press does nothing.
    expect(mute.shadowRoot!.querySelector('button')!.getAttribute('aria-disabled')).toBe('true');
    mute.shadowRoot!.querySelector('button')!.click();
    expect(mixer().getMixer().get(trackId)?.muted).toBe(false);
    expect(mixer().canUndo).toBe(false);
    // Moved out, the control acts again.
    document.body.appendChild(other);
    await settled(other);
    await mute.updateComplete;
    mute.shadowRoot!.querySelector('button')!.click();
    expect(mixer().getMixer().get(trackId)?.muted).toBe(true);
  });

  it('a control linked with `for` from outside a refused editor is drawn unavailable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other } = await workingMovedIn('');
    other.querySelector('daw-track')!.id = 'track-i';
    const mute = document.createElement('daw-mute-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    mute.setAttribute('for', 'track-i');
    document.body.appendChild(mute);
    await mute.updateComplete;
    const disabled = () => mute.shadowRoot!.querySelector('button')!.getAttribute('aria-disabled');
    expect(disabled()).not.toBe('true');
    outer.appendChild(other);
    await settled(other);
    await mute.updateComplete;
    expect(disabled()).toBe('true');
  });

  /** A press and release at x = 100 on the editor's timeline. */
  const clickTimeline = (editor: Editor) => {
    const timeline = editor.shadowRoot!.querySelector('.timeline')!;
    const at = {
      clientX: 100,
      clientY: 10,
      pointerId: 1,
      isPrimary: true,
      bubbles: true,
      composed: true,
    };
    timeline.dispatchEvent(new PointerEvent('pointerdown', at));
    timeline.dispatchEvent(new PointerEvent('pointerup', at));
  };

  it("a click on a refused editor's timeline moves no cursor and sends no event", async () => {
    stubTimelineWidth();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other } = await workingMovedIn('');
    const sent = vi.fn();
    for (const name of ['daw-seek', 'daw-timeupdate', 'daw-selection', 'daw-track-select']) {
      other.addEventListener(name, sent);
    }
    const cursor = () => other.currentTime;
    outer.appendChild(other);
    await settled(other);
    clickTimeline(other);
    await settled(other);
    expect(cursor()).toBe(0);
    expect(sent).not.toHaveBeenCalled();
    // Moved out, the same click seeks (the test can fail).
    document.body.appendChild(other);
    await settled(other);
    clickTimeline(other);
    await settled(other);
    expect(cursor()).toBeGreaterThan(0);
    expect(sent).toHaveBeenCalled();
  });

  /** Sends a drag event carrying one file to the editor's timeline. */
  const drag = (editor: Editor, type: string) => {
    const timeline = editor.shadowRoot!.querySelector('.timeline')!;
    const file = new File([new Uint8Array(4)], 'a.wav', { type: 'audio/wav' });
    const event = new Event(type, { bubbles: true, cancelable: true, composed: true });
    const dataTransfer = { files: [file], dropEffect: 'copy' };
    Object.defineProperty(event, 'dataTransfer', { value: dataTransfer });
    timeline.dispatchEvent(event);
    return { prevented: event.defaultPrevented, dropEffect: dataTransfer.dropEffect };
  };

  it('a file dropped on a refused editor with file-drop is refused: nothing loads, no event', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other } = await workingMovedIn('', { 'file-drop': '' });
    outer.appendChild(other);
    await settled(other);
    const sent = vi.fn();
    for (const name of ['daw-error', 'daw-files-load-error', 'daw-track-connected']) {
      other.addEventListener(name, sent);
    }
    // Cancelled, so the browser does not open the file in the tab; refused.
    expect(drag(other, 'dragover')).toEqual({ prevented: true, dropEffect: 'none' });
    expect(drag(other, 'drop').prevented).toBe(true);
    await flush();
    await flush();
    expect(sent).not.toHaveBeenCalled();
    expect(names(other)).toEqual(['I']);
    expect((other as unknown as { _dragOver: boolean })._dragOver).toBe(false);
    // Moved out, the editor takes the drop.
    document.body.appendChild(other);
    await settled(other);
    expect(drag(other, 'dragover')).toEqual({ prevented: true, dropEffect: 'copy' });
  });

  it('a file of any type given to a refused editor is refused with no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { inner } = await nestedPage({ innerAdapter: true });
    warn.mockClear();
    const text = new File(['x'], 'n.txt', { type: 'text/plain' });
    const result = await (
      inner as unknown as {
        loadFiles(files: File[]): Promise<{ failed: { error: unknown }[] }>;
      }
    ).loadFiles([text]);
    expect(String(result.failed[0].error)).toContain('inside another <daw-editor>');
    expect(warn).not.toHaveBeenCalled();
  });

  it('a detached editor (control) still warns for a non-audio file and refuses an audio one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = document.createElement('daw-editor') as unknown as {
      loadFiles(files: File[]): Promise<{ failed: { error: unknown }[] }>;
    };
    const text = new File(['x'], 'n.txt', { type: 'text/plain' });
    const audio = new File([new Uint8Array(4)], 'a.wav', { type: 'audio/wav' });
    const result = await editor.loadFiles([text, audio]);
    expect(String(result.failed[0].error)).toContain('Non-audio MIME type');
    expect(String(result.failed[1].error)).toContain('was disconnected');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Skipping non-audio file'));
  });

  it('a refused editor without file-drop leaves a drop alone, as it does in the page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other } = await workingMovedIn('');
    expect(drag(other, 'dragover')).toEqual({ prevented: false, dropEffect: 'copy' });
    outer.appendChild(other);
    await settled(other);
    expect(drag(other, 'dragover')).toEqual({ prevented: false, dropEffect: 'copy' });
    expect(drag(other, 'drop').prevented).toBe(false);
  });

  it('a refused editor starts no track reorder drag', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other, trackId } = await workingMovedIn('');
    other.setAttribute('track-reordering', '');
    outer.appendChild(other);
    await settled(other);
    const internals = other as unknown as {
      _trackReorderDrag: { onGrab: (...args: unknown[]) => void };
      _beginTrackReorder(id: string, e: PointerEvent, grip: HTMLElement): void;
    };
    const grab = vi.spyOn(internals._trackReorderDrag, 'onGrab').mockImplementation(() => {});
    internals._beginTrackReorder(trackId, new PointerEvent('pointerdown'), other);
    expect(grab).not.toHaveBeenCalled();
  });

  it("a refused editor's <daw-keyboard-shortcuts> presets do nothing", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other, trackId } = await workingMovedIn('');
    other.insertAdjacentHTML('beforeend', '<daw-keyboard-shortcuts undo></daw-keyboard-shortcuts>');
    (other as unknown as { updateTrack(id: string, p: object): void }).updateTrack(trackId, {
      volume: 0.5,
    });
    outer.appendChild(other);
    await settled(other);
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })
    );
    const volume = () =>
      (other._arrangement as unknown as { getMixer(): Map<string, { volume: number }> })
        .getMixer()
        .get(trackId)?.volume;
    expect(volume()).toBe(0.5);
    // Moved out, Ctrl+Z undoes again.
    document.body.appendChild(other);
    await settled(other);
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })
    );
    expect(volume()).toBe(1);
  });

  it('a refused editor with eager-resume listens for no gesture; moved out, it does', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other } = await workingMovedIn('', { 'eager-resume': '' });
    const add = vi.spyOn(other, 'addEventListener');
    const captures = () =>
      add.mock.calls.filter(([, , opts]) => (opts as AddEventListenerOptions)?.capture === true)
        .length;
    outer.appendChild(other);
    await new Promise((r) => setTimeout(r, 50));
    expect(captures()).toBe(0);
    document.body.appendChild(other);
    await new Promise((r) => setTimeout(r, 50));
    expect(captures()).toBeGreaterThanOrEqual(2);
  });

  it("a refused editor's annotation controller is disconnected; moved out, it connects", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, other } = await workingMovedIn('');
    const observer = () =>
      (other as unknown as { _annotations: { _removalObserver: MutationObserver | null } })
        ._annotations._removalObserver;
    expect(observer()).not.toBeNull();
    outer.appendChild(other);
    await settled(other);
    expect(observer()).toBeNull();
    document.body.appendChild(other);
    await settled(other);
    expect(observer()).not.toBeNull();
  });

  it('loadFiles() on a refused editor fails at once and sends no event', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage({ innerAdapter: true });
    const errors = vi.fn();
    outer.addEventListener('daw-files-load-error', errors);
    const file = new File([new Uint8Array(4)], 'a.wav', { type: 'audio/wav' });
    const result = await (
      inner as unknown as {
        loadFiles(files: File[]): Promise<{ loaded: string[]; failed: { error: unknown }[] }>;
      }
    ).loadFiles([file]);
    expect(result.loaded).toEqual([]);
    expect(String(result.failed[0].error)).toContain('inside another <daw-editor>');
    expect(errors).not.toHaveBeenCalled();
  });

  it("a nested editor's <daw-annotation-select> does not scroll the editor", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    await settled(outer);
    const scrollArea = outer.shadowRoot!.querySelector('.scroll-area') as HTMLElement;
    const set = vi.fn();
    Object.defineProperty(scrollArea, 'scrollLeft', { configurable: true, get: () => 0, set });
    inner.querySelector('daw-track')!.dispatchEvent(
      new CustomEvent('daw-annotation-select', {
        bubbles: true,
        composed: true,
        detail: { annotation: { start: 10 } },
      })
    );
    expect(set).not.toHaveBeenCalled();
    // Control: one from the editor's own child scrolls it.
    outer.querySelector('daw-track')!.dispatchEvent(
      new CustomEvent('daw-annotation-select', {
        bubbles: true,
        composed: true,
        detail: { annotation: { start: 10 } },
      })
    );
    expect(set).toHaveBeenCalled();
  });

  it("a <daw-audio-clip> added to a nested editor's track is not counted as the editor's", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    const clip = document.createElement('daw-audio-clip') as HTMLElement & { clipId: string };
    clip.setAttribute('start', '0');
    clip.setAttribute('duration', '1');
    inner.querySelector('daw-track')!.appendChild(clip);
    await flush();
    expect(
      (outer as unknown as { _elementClipIds: Set<string> })._elementClipIds.has(clip.clipId)
    ).toBe(false);
  });

  it('an annotation track taken out of a removed wrapper into a nested editor loses its lane', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    outer.insertAdjacentHTML(
      'afterbegin',
      '<div><daw-annotation-track><daw-annotation start="0" end="1">x</daw-annotation></daw-annotation-track></div>'
    );
    await settled(outer);
    const track = outer.querySelector('daw-annotation-track') as HTMLElement & {
      _isDrawnByEditor?: boolean;
    };
    expect(track._isDrawnByEditor).toBe(true);
    track.parentElement!.remove();
    inner.appendChild(track); // in no removal record the editor reads
    await settled(outer);
    expect(track._isDrawnByEditor).toBe(false);
  });

  it('two editors side by side both work (control)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = document.createElement('daw-editor') as Editor;
    a.adapter = makeFakeAdapter().adapter;
    a.innerHTML = '<daw-track name="A" kind="midi"></daw-track>';
    const b = document.createElement('daw-editor') as Editor;
    b.adapter = makeFakeAdapter().adapter;
    b.innerHTML = '<daw-track name="B" kind="midi"></daw-track>';
    const wrapper = document.createElement('div');
    wrapper.append(a, b);
    document.body.appendChild(wrapper);
    await vi.waitFor(() => expect(arranged(a)).toEqual(['A']));
    await vi.waitFor(() => expect(arranged(b)).toEqual(['B']));
    expect(warn).not.toHaveBeenCalledWith(expect.stringContaining(NESTED_WARNING));
  });
});
