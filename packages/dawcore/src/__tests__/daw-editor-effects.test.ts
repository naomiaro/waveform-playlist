import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawTrackElement } from '../elements/daw-track';
import { installSpecs } from '../../../../scripts/build/install-specs.mjs';

// What the install hints name in this build (the vitest config passes the same define).
const specs = installSpecs('dawcore', ['@waveform-playlist/playout']);

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
});

function mockGainNode() {
  return {
    gain: { value: 1 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function makeMockAdapter() {
  const ctx = {
    sampleRate: 48000,
    state: 'suspended' as AudioContextState,
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    createGain: vi.fn(() => mockGainNode()),
    createDynamicsCompressor: vi.fn(() => ({
      connect: vi.fn(),
      disconnect: vi.fn(),
      threshold: { value: -24 },
      knee: { value: 30 },
      ratio: { value: 12 },
      attack: { value: 0.003 },
      release: { value: 0.25 },
    })),
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const transport = {
    connectTrackEffects: vi.fn(),
    disconnectTrackEffects: vi.fn(),
    connectMasterOutput: vi.fn(),
    disconnectMasterOutput: vi.fn(),
    masterOutputNode: mockGainNode(),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    transport,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setMusicalTime: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: vi.fn().mockReturnValue(0),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

async function flush() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

let editor: DawEditorElement;
let adapter: ReturnType<typeof makeMockAdapter>;

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editor = document.createElement('daw-editor') as any;
  adapter = makeMockAdapter();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (editor as any).adapter = adapter;
  document.body.appendChild(editor);
});

afterEach(() => {
  editor.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function appendTrack(): Promise<DawTrackElement> {
  const track = document.createElement('daw-track') as DawTrackElement;
  editor.appendChild(track);
  await flush();
  return track;
}

describe('<daw-editor> master effects API', () => {
  it('addEffect creates the master chain wired through connectMasterOutput', () => {
    const id = editor.addEffect('native-gain', { gain: 0.5 });

    expect(typeof id).toBe('string');
    expect(adapter.transport.connectMasterOutput).toHaveBeenCalledTimes(1);
    const chainInput = adapter.transport.connectMasterOutput.mock.calls[0][0];
    expect(chainInput).toBeTruthy();
    expect(editor.effects).toHaveLength(1);
    expect(editor.effects[0]).toMatchObject({
      kind: 'native',
      type: 'native-gain',
      params: { gain: 0.5 },
      bypassed: false,
    });
  });

  it('routes the master chain output to the destination', () => {
    editor.addEffect('native-gain');

    // The chain's output gain must be connected onward to ctx.destination.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gains = (adapter.audioContext.createGain as any).mock.results.map(
      (r: { value: ReturnType<typeof mockGainNode> }) => r.value
    );
    const wiredToDestination = gains.some((g: ReturnType<typeof mockGainNode>) =>
      g.connect.mock.calls.some(
        (c: unknown[]) => c[0] === (adapter.audioContext as AudioContext).destination
      )
    );
    expect(wiredToDestination).toBe(true);
  });

  it('addEffect with an unknown type throws listing available types', () => {
    expect(() => editor.addEffect('nope')).toThrow(/nope[\s\S]*native-gain/);
  });

  it('addEffect without an adapter throws a clear error', () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const bare = document.createElement('daw-editor') as any;
    document.body.appendChild(bare);
    try {
      expect(() => bare.addEffect('native-gain')).toThrow(/adapter/i);
    } finally {
      bare.remove();
    }
  });

  it('full chain ops: setEffectParams / setEffectBypassed / moveEffect / removeEffect', () => {
    const a = editor.addEffect('native-gain');
    const b = editor.addEffect('native-compressor');

    editor.setEffectParams(a, { gain: 0.25 });
    expect(editor.effects[0].params.gain).toBe(0.25);

    editor.setEffectBypassed(a, true);
    expect(editor.effects[0].bypassed).toBe(true);

    editor.moveEffect(b, 0);
    expect(editor.effects.map((e) => e.id)).toEqual([b, a]);

    editor.removeEffect(a);
    expect(editor.effects.map((e) => e.id)).toEqual([b]);
  });

  it('operations on an unknown effectId warn and no-op', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    editor.setEffectParams('nope', { gain: 1 });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[waveform-playlist]'));
    expect(editor.effects).toHaveLength(0);
  });
});

describe('<daw-track> effects API', () => {
  it('addEffect wires the track chain as a pre-fader insert via connectTrackEffects (#660)', async () => {
    const track = await appendTrack();
    const id = track.addEffect('native-gain');

    expect(typeof id).toBe('string');
    expect(adapter.transport.connectTrackEffects).toHaveBeenCalledTimes(1);
    const [trackId, chainInput, chainOutput] = adapter.transport.connectTrackEffects.mock.calls[0];
    expect(trackId).toBe(track.trackId);
    // Both ends of the chain go to the transport, which returns the output
    // into the track ahead of volume/pan. The manager must NOT also route the
    // chain to the master bus — that would bypass the fader, pan and mute.
    expect(chainInput).not.toBe(chainOutput);
    expect(chainOutput.connect).not.toHaveBeenCalledWith(adapter.transport.masterOutputNode);
    expect(track.effects).toHaveLength(1);
    expect(track.effects[0].type).toBe('native-gain');
    // Master chain untouched
    expect(editor.effects).toHaveLength(0);
  });

  it('track effect events bubble to the editor with correct detail', async () => {
    const track = await appendTrack();
    const seen: Array<{ type: string; detail: Record<string, unknown> }> = [];
    for (const type of [
      'daw-effect-add',
      'daw-effect-change',
      'daw-effect-bypass',
      'daw-effect-reorder',
      'daw-effect-remove',
    ]) {
      editor.addEventListener(type, ((e: CustomEvent) => {
        seen.push({ type, detail: e.detail });
      }) as EventListener);
    }

    const id = track.addEffect('native-gain', { gain: 0.5 });
    track.setEffectParams(id, { gain: 0.75 });
    track.setEffectBypassed(id, true);
    const second = track.addEffect('native-compressor');
    track.moveEffect(second, 0);
    track.removeEffect(id);

    const types = seen.map((s) => s.type);
    expect(types).toEqual([
      'daw-effect-add',
      'daw-effect-change',
      'daw-effect-bypass',
      'daw-effect-add',
      'daw-effect-reorder',
      'daw-effect-remove',
    ]);
    expect(seen[0].detail).toMatchObject({ effectId: id, type: 'native-gain', index: 0 });
    expect(seen[1].detail).toMatchObject({ effectId: id, params: { gain: 0.75 } });
    expect(seen[2].detail).toMatchObject({ effectId: id, bypassed: true });
    expect(seen[4].detail).toMatchObject({ effectId: second, fromIndex: 1, toIndex: 0 });
    expect(seen[5].detail).toMatchObject({ effectId: id });
  });

  it('master effect events dispatch from the editor itself', () => {
    const onAdd = vi.fn();
    editor.addEventListener('daw-effect-add', onAdd as EventListener);

    editor.addEffect('native-gain');

    expect(onAdd).toHaveBeenCalledTimes(1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect((onAdd.mock.calls[0][0] as any).target).toBe(editor);
  });

  it('rewiring after a structural change hands the same chain ends back to the transport', async () => {
    const track = await appendTrack();
    track.addEffect('native-gain');
    const [, chainInput, chainOutput] = adapter.transport.connectTrackEffects.mock.calls[0];

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (editor as any)._effectsManager.rewireTrackChains(new Set([track.trackId]));

    expect(adapter.transport.connectTrackEffects).toHaveBeenLastCalledWith(
      track.trackId,
      chainInput,
      chainOutput
    );
    expect(chainOutput.connect).not.toHaveBeenCalledWith(adapter.transport.masterOutputNode);
  });

  it('an adapter that only has the old post-fader hook is refused with an upgrade hint', async () => {
    const old = makeMockAdapter();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const transport = old.transport as any;
    transport.connectTrackOutput = vi.fn();
    delete transport.connectTrackEffects;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (editor as any).adapter = old;
    const track = await appendTrack();

    expect(() => track.addEffect('native-gain')).toThrow(/pre-fader[\s\S]*connectTrackEffects/);
    // The upgrade names versions inside dawcore's peer ranges, not an open floor.
    expect(() => track.addEffect('native-gain')).toThrow(
      `npm install "${specs['@dawcore/transport']}"`
    );
    expect(() => track.addEffect('native-gain')).toThrow(
      `npm install "${specs['@waveform-playlist/playout']}"`
    );
    expect(transport.connectTrackOutput).not.toHaveBeenCalled();
  });

  it('removing the track disposes its chain, and asks nothing of a track that is gone', async () => {
    const track = await appendTrack();
    track.addEffect('native-gain');
    const { connectTrackEffects, disconnectTrackEffects } = adapter.transport;
    const [, input] = connectTrackEffects.mock.calls.slice(-1)[0];
    input.disconnect.mockClear();

    track.remove();
    await flush();

    expect(input.disconnect).toHaveBeenCalled();
    expect(disconnectTrackEffects).not.toHaveBeenCalled();
  });

  it('removing a track that no arrangement holds any more disposes the chain made since', async () => {
    const track = await appendTrack();
    editor.arrangement.removeTrack(track.trackId);
    await flush();
    track.addEffect('native-gain');
    expect(editor.trackEffects(track.trackId)).toHaveLength(1);
    const [, input] = adapter.transport.connectTrackEffects.mock.calls.slice(-1)[0];
    input.disconnect.mockClear();

    track.remove();
    await flush();

    expect(editor.trackEffects(track.trackId)).toEqual([]);
    expect(input.disconnect).toHaveBeenCalled();
    expect(adapter.transport.disconnectTrackEffects).not.toHaveBeenCalled();
  });

  it("removing an element whose id is a track of the app's by now disconnects its chain", async () => {
    const element = await appendTrack();
    const own = editor.arrangement;
    const app = createArrangement({ tracks: [] });
    editor.arrangement = app;
    await flush();
    own.removeTrack(element.trackId);
    app.addTrack({ ...createTrack({ name: 'app', clips: [] }), id: element.trackId });
    await flush();
    editor.addTrackEffect(element.trackId, 'native-gain');
    adapter.transport.disconnectTrackEffects.mockClear();

    element.remove();
    await flush();

    expect(app.getTracks().map((t) => t.id)).toEqual([element.trackId]);
    expect(adapter.transport.disconnectTrackEffects).toHaveBeenCalledTimes(1);
    expect(adapter.transport.disconnectTrackEffects).toHaveBeenCalledWith(element.trackId);
  });

  it('disconnecting the editor disconnects the master chain', () => {
    editor.addEffect('native-gain');
    editor.remove();

    expect(adapter.transport.disconnectMasterOutput).toHaveBeenCalled();
  });

  it('replacing the adapter disposes chains from the OLD adapter graph', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const track = await appendTrack();
    editor.addEffect('native-gain');
    track.addEffect('native-gain');

    const next = makeMockAdapter();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (editor as any).adapter = next;

    // Chains were wired into the OLD adapter's transport — they must be
    // severed there, not on the new adapter (which never saw them).
    expect(adapter.transport.disconnectMasterOutput).toHaveBeenCalled();
    expect(adapter.transport.disconnectTrackEffects).toHaveBeenCalledWith(track.trackId);
    expect(next.transport.disconnectMasterOutput).not.toHaveBeenCalled();
    expect(editor.effects).toHaveLength(0);
    expect(track.effects).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('effect'));
  });
});

describe('reorder event index (audit wave 3)', () => {
  it('daw-effect-reorder reports the clamped toIndex the chain actually used', () => {
    const a = editor.addEffect('native-gain');
    const b = editor.addEffect('native-compressor');
    const events: CustomEvent[] = [];
    editor.addEventListener('daw-effect-reorder', ((e: CustomEvent) => {
      events.push(e);
    }) as EventListener);

    editor.moveEffect(a, 99);

    // The chain clamps to the last slot; the event must report what actually
    // happened — a consumer mirroring order from detail.toIndex=99 crashes
    // or mis-sorts.
    expect(editor.effects.map((e) => e.id)).toEqual([b, a]);
    expect(events[0].detail.toIndex).toBe(1);
  });
});
