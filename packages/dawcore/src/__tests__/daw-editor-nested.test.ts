import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { makeFakeAdapter } from './helpers/editor-harness';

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

  it('a <daw-clip> moved from a track of the editor into a nested editor leaves the editor', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"><daw-clip start="0" duration="1"></daw-clip></daw-track>' +
      '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
    document.body.appendChild(outer);
    const clipsOf = () => outer._arrangement.getTracks().flatMap((t) => t.clips);
    await vi.waitFor(() => expect(clipsOf()).toHaveLength(1));
    const clip = outer.querySelector('daw-clip')!;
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
      '<daw-track name="I" kind="midi"><daw-clip start="0" duration="1"></daw-clip></daw-track>';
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
    const clip = other.querySelector('daw-clip') as HTMLElement & { clipId: string };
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

  it('a <daw-clip> added to or removed from a track of the nested editor changes nothing in the editor', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outer, inner } = await nestedPage();
    warn.mockClear();
    const innerTrack = inner.querySelector('daw-track')!;
    const clip = document.createElement('daw-clip');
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
      '<daw-clip start="0" duration="1"></daw-clip></daw-track></daw-editor>';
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

  it('a <daw-track> and a <daw-clip> moved into a nested editor while the editor was out of the page leave it at its reconnect', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"></daw-track>' +
      '<daw-track name="B" kind="midi"><daw-clip start="0" duration="1"></daw-clip></daw-track>' +
      '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
    document.body.appendChild(outer);
    const clipsOf = () => outer._arrangement.getTracks().flatMap((t) => t.clips);
    await vi.waitFor(() => expect(clipsOf()).toHaveLength(1));
    outer.remove();
    const inner = outer.querySelector('daw-editor')!;
    inner.appendChild(outer.querySelector('daw-track[name="A"]')!);
    inner.querySelector('daw-track')!.appendChild(outer.querySelector('daw-clip')!);
    outer.adapter = makeFakeAdapter().adapter;
    document.body.appendChild(outer);
    await flush();
    await flush();
    expect(arranged(outer)).toEqual(['B']);
    expect(clipsOf()).toEqual([]);
  });

  it("removeClip() for a <daw-clip> just moved into a nested editor is the page's removal (no undo step)", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const outer = document.createElement('daw-editor') as Editor;
    outer.adapter = makeFakeAdapter().adapter;
    outer.innerHTML =
      '<daw-track name="A" kind="midi"><daw-clip start="0" duration="1"></daw-clip></daw-track>' +
      '<daw-editor><daw-track name="I" kind="midi"></daw-track></daw-editor>';
    document.body.appendChild(outer);
    const clipsOf = () => outer._arrangement.getTracks().flatMap((t) => t.clips);
    await vi.waitFor(() => expect(clipsOf()).toHaveLength(1));
    const clip = outer.querySelector('daw-clip') as HTMLElement & { clipId: string };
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
    const clip = other.querySelector('daw-clip') as HTMLElement & { clipId: string };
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
