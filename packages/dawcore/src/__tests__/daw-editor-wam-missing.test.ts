import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { installSpecs } from '../../../../scripts/build/install-specs.mjs';

// What each dawcore hint names (#884): a caret on the version in the manifests
// where dawcore's peer floor admits it, else the peer range; playout (no peer) a caret.
const specs = installSpecs('dawcore', ['@waveform-playlist/playout']);
import type { DawEditorElement } from '../elements/daw-editor';

// Simulate @dawcore/wam not being installed: make the dynamic import reject.
vi.mock('@dawcore/wam', () => {
  throw new Error("Cannot find module '@dawcore/wam'");
});

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
});

function mockGainNode() {
  return { gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() };
}

function makeMockAdapter() {
  return {
    audioContext: {
      sampleRate: 48000,
      state: 'running' as AudioContextState,
      destination: { connect: vi.fn(), disconnect: vi.fn() },
      createGain: vi.fn(() => mockGainNode()),
      resume: vi.fn().mockResolvedValue(undefined),
      decodeAudioData: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    } as unknown as AudioContext,
    ppqn: 960,
    transport: {
      connectTrackEffects: vi.fn(),
      disconnectTrackEffects: vi.fn(),
      connectMasterOutput: vi.fn(),
      disconnectMasterOutput: vi.fn(),
      masterOutputNode: mockGainNode(),
    },
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setMusicalTime: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

let editor: DawEditorElement;

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editor = document.createElement('daw-editor') as any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (editor as any).adapter = makeMockAdapter();
  document.body.appendChild(editor);
});

afterEach(() => {
  editor.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('addWamPlugin without @dawcore/wam installed', () => {
  it('rejects with an install hint and leaves the chain untouched', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(
      editor.addWamPlugin('https://plugins.example.com/reverb/index.js')
    ).rejects.toThrow(`npm install "${specs['@dawcore/wam']}"`);

    expect(editor.effects).toHaveLength(0);
    // Original import error preserved as a diagnostic
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('@dawcore/wam'));
  });
});
