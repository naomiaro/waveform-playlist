// @vitest-environment jsdom
//
// #687: the control panel of a track is composed from pieces bound to that
// track. `<WaveformTrackControls>` renders its children once per track inside
// a per-track context; `useTrack()` reads it; `<DefaultTrackControls />` is
// what it renders when it has no children. The three props that switched
// things on (`renderTrackControls`, `onRemoveTrack`, `trackReordering`) are
// gone: a remove button or a reorder grip is drawn by being rendered.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { TestProvider } from './helpers/arrangementProvider';
import { render, act, waitFor, cleanup, screen, fireEvent, within } from '@testing-library/react';
import React from 'react';
import { flushSync } from 'react-dom';
import WaveformData from 'waveform-data';
import {
  TOUCH_HOLD_ACTION,
  type ArrangementTrack,
  type ClipTrack,
  type AudioClip,
  type LoadingClip,
  type SpectrogramConfig,
} from '@waveform-playlist/core';
import { EditorEngine, type PlayoutAdapter } from '@waveform-playlist/engine';
import { resetPartWarnings } from '../components/partWarnings';
import { SELECTED_TRACK_MARK_Z_INDEX } from '../components/visualizationLayout';
import {
  SpectrogramIntegrationContext,
  type SpectrogramIntegration,
} from '../SpectrogramIntegrationContext';
const layoutCounts = vi.hoisted(() => ({ slots: 0 }));
vi.mock('../components/visualizationLayout', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../components/visualizationLayout')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    // Rendered once per render of a track's slot.
    ControlSlot: (props: React.ComponentProps<typeof actual.ControlSlot>) => {
      layoutCounts.slots++;
      return createElement(actual.ControlSlot, props);
    },
  };
});

import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';
import { publicApi as api } from './helpers/publicApi';
import { ClipInteractionOptions, WaveformTracks } from '../index';
import {
  WaveformRoot,
  WaveformTrackControls,
  DefaultTrackControls,
  TrackName,
  TrackMuteButton,
  TrackSoloButton,
  TrackVolumeSlider,
  TrackPanSlider,
  TrackMenuButton,
  TrackReorderGrip,
  TrackRemoveButton,
  useTrack,
  useMixer,
  useTimeline,
  useSelectedTrackId,
  useArrangement,
  useEditorControls,
  type EditorControlsContextValue,
  type TrackContextValue,
} from '../web-audio';
import { MediaElementProvider } from '../media-element';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeTrack(id: string, over: Partial<ClipTrack> = {}): ClipTrack {
  const clip = {
    id: id + '-clip',
    start: 0,
    duration: 1,
    offset: 0,
  } as AudioClip;
  return {
    id,
    name: 'Name ' + id,
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    ...over,
  } as ClipTrack;
}

function makeMidiTrack(id: string): ClipTrack {
  const clip = {
    id: id + '-clip',
    start: 0,
    duration: 1,
    offset: 0,
    midiNotes: [{ midi: 60, time: 0, duration: 0.5, velocity: 0.8 }],
  } as unknown as AudioClip;
  return { ...makeTrack(id), kind: 'midi', clips: [clip] } as ClipTrack;
}

interface FakeAdapter extends PlayoutAdapter {
  calls: Array<[string, string, unknown]>;
}

function createFakeAdapter(): FakeAdapter {
  const calls: Array<[string, string, unknown]> = [];
  return {
    calls,
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    async init() {},
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play() {},
    pause() {},
    stop() {},
    seek() {},
    getCurrentTime: () => 0,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume: (id: string, value: number) => void calls.push(['volume', id, value]),
    setTrackMute: (id: string, value: boolean) => void calls.push(['mute', id, value]),
    setTrackSolo: (id: string, value: boolean) => void calls.push(['solo', id, value]),
    setTrackPan: (id: string, value: number) => void calls.push(['pan', id, value]),
    setLoop() {},
    dispose() {},
  } as unknown as FakeAdapter;
}

// What the pieces of each track saw, by track id.
const seen = new Map<string, TrackContextValue>();
const renders = new Map<string, number>();
/** A consumer's own element in the template. */
const Spy: React.FC = () => {
  const track = useTrack();
  seen.set(track.id, track);
  renders.set(track.id, (renders.get(track.id) ?? 0) + 1);
  return <span data-testid={'spy-' + track.id}>{track.name}</span>;
};

let probe: {
  isReady: boolean;
  /** The order of the tracks, as the provider publishes it. */
  trackIds: string[];
  trackStates: ReturnType<typeof useMixer>['trackStates'];
  selectedTrackId: string | null;
  controls: EditorControlsContextValue;
};
// How often the template of each track was mounted.
const mounts = new Map<string, number>();
const MountSpy: React.FC = () => {
  const { id } = useTrack();
  React.useEffect(() => {
    mounts.set(id, (mounts.get(id) ?? 0) + 1);
  }, [id]);
  return null;
};
const Probe: React.FC = () => {
  const { isReady, tracks } = useTimeline();
  const { trackStates } = useMixer();
  const { selectedTrackId } = useSelectedTrackId();
  probe = {
    isReady,
    trackIds: tracks.map((track) => track.id),
    trackStates,
    selectedTrackId,
    controls: useEditorControls(),
  };
  return null;
};

interface AppProps {
  tracks: ArrangementTrack[];
  controls: React.ReactElement;
  spectrogram?: SpectrogramIntegration | null;
  strict?: boolean;
}

function mount(props: AppProps) {
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter;
  let current = props;
  const App: React.FC<AppProps> = ({ tracks, controls, spectrogram }) => (
    <SpectrogramIntegrationContext value={spectrogram ?? null}>
      <TestProvider tracks={tracks} sampleRate={SAMPLE_RATE} createAdapter={createAdapter}>
        <Probe />
        <WaveformRoot>
          {controls}
          <WaveformTracks />
        </WaveformRoot>
      </TestProvider>
    </SpectrogramIntegrationContext>
  );
  const view = render(<App {...current} />, { reactStrictMode: props.strict ?? false });
  return {
    adapter,
    update: (next: Partial<AppProps>) => {
      current = { ...current, ...next };
      view.rerender(<App {...current} />);
    },
  };
}

async function ready() {
  await waitFor(() => expect(probe.isReady).toBe(true));
}

/**
 * The element that holds a track's template (`[data-track-controls]`). The
 * slot the part draws, and dnd-kit registers, is its parent (#796).
 */
function slotOf(id: string): HTMLElement {
  const spy = screen.getByTestId('spy-' + id);
  let node: HTMLElement | null = spy;
  while (node && !node.hasAttribute('data-track-controls')) node = node.parentElement;
  if (!node) throw new Error('no slot around the template of ' + id);
  return node;
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  resetPartWarnings();
  seen.clear();
  renders.clear();
  mounts.clear();
});

/** A clip whose audio never arrives in these tests (the arrangement's loader never settles). */
const LOADING_CLIP = {
  id: 'loading-clip',
  src: '/never.opus',
  start: 0,
  duration: 1,
} as LoadingClip;

const A = makeTrack('a');
const B = makeTrack('b');
const C = makeTrack('c');

describe('what the package exports', () => {
  it('has the pieces, the default panel and the hooks, and no SortableTrackControls', () => {
    for (const name of [
      'DefaultTrackControls',
      'TrackName',
      'TrackMuteButton',
      'TrackSoloButton',
      'TrackVolumeSlider',
      'TrackPanSlider',
      'TrackMenuButton',
      'TrackReorderGrip',
      'TrackRemoveButton',
      'useTrack',
      'useTrackReorderHandle',
    ]) {
      expect(api, name).toHaveProperty(name);
    }
    expect(api).not.toHaveProperty('SortableTrackControls');
  });
});

describe('<WaveformTrackControls> without children', () => {
  it('draws the default panel for every track: name, mute, solo, volume, pan', async () => {
    mount({ tracks: [A, B], controls: <WaveformTrackControls /> });
    await ready();
    expect(screen.getByText('Name a')).toBeTruthy();
    expect(screen.getByText('Name b')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Mute, / })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /^Solo, / })).toHaveLength(2);
    expect(screen.getAllByRole('slider', { name: /^Volume, / })).toHaveLength(2);
    expect(screen.getAllByRole('slider', { name: /^Pan, / })).toHaveLength(2);
  });

  it('draws no remove button and no reorder grip: those are drawn by being rendered', async () => {
    mount({ tracks: [A, B], controls: <WaveformTrackControls /> });
    await ready();
    expect(screen.queryByTitle(/^Remove track /)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Move track up / })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Drag to reorder track / })).toBeNull();
  });

  it('is the same as <DefaultTrackControls /> written as the child', async () => {
    mount({ tracks: [A], controls: <WaveformTrackControls /> });
    await ready();
    const implicit = document.querySelector('[data-track-controls]')!.innerHTML;
    await act(async () => cleanup());
    mount({
      tracks: [A],
      controls: (
        <WaveformTrackControls>
          <DefaultTrackControls />
        </WaveformTrackControls>
      ),
    });
    await ready();
    const explicit = document.querySelector('[data-track-controls]')!.innerHTML;
    // styled-components class names are the same for the same components.
    expect(explicit).toBe(implicit);
  });
});

describe('<DefaultTrackControls> with children', () => {
  it('draws them inside the panel, after the pan slider, for every track', async () => {
    mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <DefaultTrackControls>
            <Spy />
          </DefaultTrackControls>
        </WaveformTrackControls>
      ),
    });
    await ready();
    const spy = screen.getByTestId('spy-b');
    const pan = within(slotOf('b')).getByRole('slider', { name: /^Pan, / });
    // In the panel with the pan slider, and after it.
    const frame = slotOf('b').querySelector('header')!.parentElement!;
    expect(frame.contains(pan)).toBe(true);
    expect(frame.contains(spy)).toBe(true);
    expect(pan.compareDocumentPosition(spy) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(spy.textContent).toBe('Name b');
  });

  it('their height counts: in a track of 100 px one of 24 px takes the place of the pan slider', async () => {
    // jsdom lays nothing out: the panel is the header's parent, its other rows 24 px.
    const isPanel = (el: Element) => el.querySelector(':scope > header') !== null;
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (
      this: HTMLElement
    ) {
      if (isPanel(this)) return 100;
      return this.parentElement && isPanel(this.parentElement) && this.childElementCount ? 24 : 0;
    });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return isPanel(this) ? 98 : 0;
    });
    const panel = (children?: React.ReactNode) =>
      mount({
        tracks: [B],
        controls: (
          <WaveformTrackControls>
            <DefaultTrackControls>{children}</DefaultTrackControls>
          </WaveformTrackControls>
        ),
      });
    const sliders = () => screen.getAllByRole('slider').length;
    panel();
    await ready();
    expect(sliders()).toBe(2);
    cleanup();
    panel(<Spy />);
    await ready();
    expect(sliders()).toBe(1);
  });
});

describe('the template and useTrack()', () => {
  it('renders the children once per track, each inside its own track', async () => {
    mount({
      tracks: [A, B, C],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    expect([...seen.keys()]).toEqual(['a', 'b', 'c']);
    expect(document.querySelectorAll('[data-track-controls]')).toHaveLength(3);
    expect(seen.get('b')).toMatchObject({
      id: 'b',
      kind: 'audio',
      index: 1,
      name: 'Name b',
      muted: false,
      soloed: false,
      volume: 1,
      pan: 0,
      renderMode: 'waveform',
      isSelected: false,
      isFirst: false,
      isLast: false,
      hasSpectrogram: false,
    });
    expect(seen.get('a')).toMatchObject({ index: 0, isFirst: true, isLast: false });
    expect(seen.get('c')).toMatchObject({ index: 2, isFirst: false, isLast: true });
  });

  it('has exactly the documented fields', async () => {
    mount({
      tracks: [A],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    expect(Object.keys(seen.get('a')!).sort()).toEqual(
      [
        'id',
        'kind',
        'index',
        'name',
        'muted',
        'soloed',
        'volume',
        'pan',
        'panLaw',
        'renderMode',
        'isSelected',
        'isFirst',
        'isLast',
        'hasSpectrogram',
        'isRecording',
        'setMuted',
        'setSoloed',
        'setVolume',
        'setPan',
        'setPanLaw',
        'select',
        'moveUp',
        'moveDown',
        'setRenderMode',
        'openSpectrogramSettings',
      ].sort()
    );
  });

  it('the actions are bound to the track: they tell the engine its id', async () => {
    const { adapter } = mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    act(() => {
      seen.get('b')!.setMuted(true);
      seen.get('b')!.setSoloed(true);
      seen.get('b')!.setVolume(0.5);
      seen.get('b')!.setPan(-1);
    });
    expect(adapter.calls).toEqual([
      ['mute', 'b', true],
      ['solo', 'b', true],
      ['volume', 'b', 0.5],
      ['pan', 'b', -1],
    ]);
    expect(seen.get('b')).toMatchObject({ muted: true, soloed: true, volume: 0.5, pan: -1 });
    expect(seen.get('a')).toMatchObject({ muted: false, soloed: false, volume: 1, pan: 0 });
  });

  it('a change of one track renders the pieces of that track only', async () => {
    mount({
      tracks: [A, B, C],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    const before = new Map(renders);
    const aBefore = seen.get('a');
    act(() => seen.get('b')!.setVolume(0.2));
    expect(renders.get('b')).toBe(before.get('b')! + 1);
    expect(renders.get('a')).toBe(before.get('a'));
    expect(renders.get('c')).toBe(before.get('c'));
    // Another track's value is the very same object.
    expect(seen.get('a')).toBe(aBefore);
  });

  it('the actions keep their identity when the state of their track changes', async () => {
    mount({
      tracks: [A],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    const before = seen.get('a')!;
    act(() => before.setMuted(true));
    const after = seen.get('a')!;
    expect(after).not.toBe(before);
    for (const action of [
      'setMuted',
      'setSoloed',
      'setVolume',
      'setPan',
      'setPanLaw',
      'select',
      'moveUp',
      'moveDown',
      'setRenderMode',
      'openSpectrogramSettings',
    ] as const) {
      expect(after[action], action).toBe(before[action]);
    }
  });

  it('select() selects the track, and isSelected follows for the two tracks concerned', async () => {
    mount({
      tracks: [A, B, C],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    act(() => seen.get('a')!.select());
    const before = new Map(renders);
    act(() => seen.get('b')!.select());
    expect(probe.selectedTrackId).toBe('b');
    expect(seen.get('a')!.isSelected).toBe(false);
    expect(seen.get('b')!.isSelected).toBe(true);
    expect(renders.get('c')).toBe(before.get('c'));
  });

  it('moveDown() and moveUp() reorder, and index, isFirst and isLast follow', async () => {
    mount({
      tracks: [A, B, C],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    await act(async () => seen.get('a')!.moveDown());
    expect(probe.trackIds).toEqual(['b', 'a', 'c']);
    expect(seen.get('a')).toMatchObject({ index: 1, isFirst: false, isLast: false });
    expect(seen.get('b')).toMatchObject({ index: 0, isFirst: true });
    await act(async () => seen.get('c')!.moveUp());
    expect(probe.trackIds).toEqual(['b', 'c', 'a']);
    expect(seen.get('a')).toMatchObject({ index: 2, isLast: true });
  });

  it('a track moved twice moves from where it is, not from where it was mounted', async () => {
    const D = makeTrack('d');
    mount({
      tracks: [A, B, C, D],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    await act(async () => seen.get('b')!.moveDown());
    expect(probe.trackIds).toEqual(['a', 'c', 'b', 'd']);
    // From the middle to the middle: neither isFirst nor isLast changed.
    expect(seen.get('b')).toMatchObject({ index: 2, isFirst: false, isLast: false });
    await act(async () => seen.get('b')!.moveDown());
    expect(probe.trackIds).toEqual(['a', 'c', 'd', 'b']);
    await act(async () => seen.get('b')!.moveUp());
    await act(async () => seen.get('b')!.moveUp());
    expect(probe.trackIds).toEqual(['a', 'b', 'c', 'd']);
  });

  it('a change of one track renders the slot of that track only', async () => {
    mount({ tracks: [A, B, C], controls: <WaveformTrackControls /> });
    await ready();
    layoutCounts.slots = 0;
    act(() => probe.controls.setTrackVolume('b', 0.2));
    expect(layoutCounts.slots).toBe(1);
  });

  // #796: nothing remounts a slot when tracks are reordered, so React state
  // inside a panel survives a reorder (until then every reorder drag remounted
  // all slots).
  it('a reorder keeps every slot mounted', async () => {
    mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <MountSpy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    expect([...mounts.entries()]).toEqual([
      ['a', 1],
      ['b', 1],
    ]);
    // What the interaction provider calls when a reorder drag is dropped.
    act(() => probe.controls.reorderTrack('a', 1));
    expect(probe.trackIds).toEqual(['b', 'a']);
    expect([...mounts.entries()]).toEqual([
      ['a', 1],
      ['b', 1],
    ]);
  });

  it('throws outside the controls part, and says where it belongs', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Spy />)).toThrow(/useTrack.*<WaveformTrackControls>/);
    expect(() =>
      render(
        <TestProvider tracks={[A]} createAdapter={createFakeAdapter}>
          <TrackMuteButton />
        </TestProvider>
      )
    ).toThrow(/useTrack.*<WaveformTrackControls>/);
  });
});

describe('the template is compared with the previous one', () => {
  const Parent: React.FC<{ tick: number; onRemove?: (id: string) => void }> = ({ onRemove }) => (
    <TestProvider tracks={PARENT_TRACKS} createAdapter={PARENT_ADAPTER}>
      <Probe />
      <WaveformRoot>
        <WaveformTrackControls>
          <div style={{ height: '100%' }}>
            <TrackName />
            <Spy />
            {onRemove ? <TrackRemoveButton onRemove={onRemove} /> : null}
          </div>
        </WaveformTrackControls>
        <WaveformTracks />
      </WaveformRoot>
    </TestProvider>
  );
  const PARENT_TRACKS = [A, B];
  const parentAdapter = createFakeAdapter();
  const PARENT_ADAPTER = () => parentAdapter;

  it('children written inline do not render the panels when the parent renders', async () => {
    const view = render(<Parent tick={0} />);
    await ready();
    const before = new Map(renders);
    view.rerender(<Parent tick={1} />);
    view.rerender(<Parent tick={2} />);
    expect(renders.get('a')).toBe(before.get('a'));
    expect(renders.get('b')).toBe(before.get('b'));
  });

  it('a prop with a new identity is a new template: every panel renders', async () => {
    const view = render(<Parent tick={0} onRemove={() => {}} />);
    await ready();
    const before = new Map(renders);
    view.rerender(<Parent tick={1} onRemove={() => {}} />);
    expect(renders.get('a')).toBe(before.get('a')! + 1);
    expect(renders.get('b')).toBe(before.get('b')! + 1);
  });

  it('a prop with the same identity is the same template', async () => {
    const onRemove = () => {};
    const view = render(<Parent tick={0} onRemove={onRemove} />);
    await ready();
    const before = new Map(renders);
    view.rerender(<Parent tick={1} onRemove={onRemove} />);
    expect(renders.get('a')).toBe(before.get('a'));
  });

  it('a changed template is drawn', async () => {
    const view = render(<Parent tick={0} />);
    await ready();
    expect(screen.queryByTitle(/^Remove track /)).toBeNull();
    view.rerender(<Parent tick={1} onRemove={() => {}} />);
    expect(screen.getAllByTitle(/^Remove track /)).toHaveLength(2);
  });
});

describe('the pieces', () => {
  const PIECES = (
    <WaveformTrackControls>
      <Spy />
      <TrackName />
      <TrackMuteButton />
      <TrackSoloButton />
      <TrackVolumeSlider />
      <TrackPanSlider />
    </WaveformTrackControls>
  );

  it('show and change the state of their own track', async () => {
    const { adapter } = mount({ tracks: [A, B], controls: PIECES });
    await ready();
    const b = within(slotOf('b'));
    fireEvent.click(b.getByRole('button', { name: /^Mute, / }));
    fireEvent.click(b.getByRole('button', { name: /^Solo, / }));
    fireEvent.change(b.getByRole('slider', { name: /^Volume, / }), { target: { value: '0.4' } });
    fireEvent.change(b.getByRole('slider', { name: /^Pan, / }), { target: { value: '0.5' } });
    expect(adapter.calls).toEqual([
      ['mute', 'b', true],
      ['solo', 'b', true],
      ['volume', 'b', 0.4],
      ['pan', 'b', 0.5],
    ]);
    expect(b.getByRole('button', { name: /^Mute, / }).getAttribute('aria-pressed')).toBe('true');
    expect(b.getByRole('button', { name: /^Solo, / }).getAttribute('aria-pressed')).toBe('true');
    expect((b.getByRole('slider', { name: /^Volume, / }) as HTMLInputElement).value).toBe('0.4');
    expect((b.getByRole('slider', { name: /^Pan, / }) as HTMLInputElement).value).toBe('0.5');
    const a = within(slotOf('a'));
    expect(a.getByRole('button', { name: /^Mute, / }).getAttribute('aria-pressed')).toBe('false');
    expect((a.getByRole('slider', { name: /^Volume, / }) as HTMLInputElement).value).toBe('1');
  });

  // A6 (#812): every track has its mix in the arrangement from the start, so
  // a change made while its audio loads is kept and nothing is disabled.
  it('work while their track loads, and a change made then is kept; an empty name is Untitled', async () => {
    mount({
      tracks: [{ ...makeTrack('a', { name: '' }), clips: [LOADING_CLIP] } as ArrangementTrack],
      controls: PIECES,
    });
    const mute = await screen.findByRole('button', { name: 'Mute, Untitled' });
    expect(probe.trackStates).toHaveLength(1);
    expect(seen.get('a')).toMatchObject({ name: 'Untitled' });
    expect('isLoading' in seen.get('a')!).toBe(false);
    for (const control of [
      mute,
      screen.getByRole('button', { name: /^Solo, / }),
      screen.getByRole('slider', { name: /^Volume, / }),
      screen.getByRole('slider', { name: /^Pan, / }),
    ]) {
      expect(control.getAttribute('aria-disabled')).toBeNull();
    }
    await act(async () => {
      fireEvent.click(mute);
    });
    expect(probe.trackStates[0].muted).toBe(true);
    expect(seen.get('a')).toMatchObject({ muted: true });
  });

  it('two of the same piece stay in sync', async () => {
    mount({
      tracks: [A],
      controls: (
        <WaveformTrackControls>
          <TrackMuteButton />
          <TrackMuteButton />
        </WaveformTrackControls>
      ),
    });
    await ready();
    const [first, second] = screen.getAllByRole('button', { name: /^Mute, / });
    fireEvent.click(first);
    expect(second.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(second);
    expect(first.getAttribute('aria-pressed')).toBe('false');
  });
});

describe('a click in a panel', () => {
  it('selects the track, in a panel of the consumer as well', async () => {
    mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    fireEvent.click(screen.getByTestId('spy-b'));
    expect(probe.selectedTrackId).toBe('b');
    expect(slotOf('b').getAttribute('data-track-controls')).toBe('b');
  });

  it('a press selects once: the focus selects, the click after it finds the track selected', async () => {
    mount({ tracks: [A, B], controls: WITH_PANEL });
    await ready();
    const select = vi.spyOn(EditorEngine.prototype, 'selectTrack');
    const mute = within(slotOf('b')).getByRole('button', { name: /^Mute, / });
    await act(async () => mute.focus());
    expect(probe.selectedTrackId).toBe('b');
    fireEvent.click(mute);
    expect(probe.selectedTrackId).toBe('b');
    expect(select.mock.calls).toEqual([['b']]);
  });

  // A finger on a slider gives no click and no focus; a mouse drag released
  // outside it gives no click.
  it('a slider whose value changes selects its track, once', async () => {
    mount({ tracks: [A, B], controls: WITH_PANEL });
    await ready();
    const select = vi.spyOn(EditorEngine.prototype, 'selectTrack');
    const pan = within(slotOf('b')).getByRole('slider', { name: /^Pan/ });
    for (const value of ['0.2', '0.4']) {
      await act(async () => {
        fireEvent.input(pan, { target: { value } });
      });
    }
    expect(probe.selectedTrackId).toBe('b');
    expect(select.mock.calls).toEqual([['b']]);
  });

  // React writes the old value back into a controlled input it renders, so a
  // selection rendered before the control's `onChange` would lose the change.
  // A browser runs that render between the capturing and the bubbling
  // listeners; here a listener of the test's on the control does.
  it('the click or change that selects the track keeps the new value of the control', async () => {
    const Panel = () => {
      const { name, muted, setMuted, volume, setVolume } = useTrack();
      return (
        <>
          <input
            type="checkbox"
            aria-label={`Mute ${name}`}
            checked={muted}
            onChange={(e) => setMuted(e.target.checked)}
          />
          <input
            type="range"
            aria-label={`Level ${name}`}
            min="0"
            max="1"
            step="0.1"
            value={volume}
            onChange={(e) => setVolume(Number(e.target.value))}
          />
        </>
      );
    };
    mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <Panel />
        </WaveformTrackControls>
      ),
    });
    const boxes = (await screen.findAllByRole('checkbox')) as HTMLInputElement[];
    const levels = screen.getAllByRole('slider') as HTMLInputElement[];
    // React's capturing listener has run when the event is at its target.
    const renderNow = () => flushSync(() => {});
    boxes[1].addEventListener('click', renderNow);
    levels[0].addEventListener('input', renderNow);

    await act(async () => boxes[1].click());
    expect(probe.selectedTrackId).toBe('b');
    expect(boxes[1].checked).toBe(true);
    await act(async () => {
      fireEvent.input(levels[0], { target: { value: '0.3' } });
    });
    expect(probe.selectedTrackId).toBe('a');
    expect(levels[0].value).toBe('0.3');
  });

  describe('a click on a checkbox or a radio button that changes nothing', () => {
    const clickRadioOf = async (
      panel: React.ReactNode,
      index: number,
      selected: string | null = null
    ) => {
      mount({
        tracks: [A, B, C],
        controls: <WaveformTrackControls>{panel}</WaveformTrackControls>,
      });
      const radios = await screen.findAllByRole('radio');
      await act(async () => probe.controls.setSelectedTrackId(selected));
      const select = vi.spyOn(EditorEngine.prototype, 'selectTrack');
      await act(async () => radios[index].click());
      await act(async () => new Promise((resolve) => setTimeout(resolve)));
      return select.mock.calls;
    };

    it('selects its track, once', async () => {
      const calls = await clickRadioOf(<input type="radio" checked readOnly />, 1);
      expect(probe.selectedTrackId).toBe('b');
      expect(calls).toEqual([['b']]);
    });

    it('writes nothing for the track that is selected already', async () => {
      expect(await clickRadioOf(<input type="radio" checked readOnly />, 1, 'b')).toEqual([]);
    });

    it('selects also when the app stops the click', async () => {
      await clickRadioOf(
        <input type="radio" checked readOnly onClick={(e) => e.stopPropagation()} />,
        1
      );
      expect(probe.selectedTrackId).toBe('b');
    });

    it.each([
      ['another track', 'c'],
      ['the track that is selected already', 'a'],
    ])("leaves the selection that the app's handler made: %s", async (_what, id) => {
      const Panel = () => {
        const { setSelectedTrackId } = useEditorControls();
        return <input type="radio" checked readOnly onClick={() => setSelectedTrackId(id)} />;
      };
      await clickRadioOf(<Panel />, 1, 'a');
      expect(probe.selectedTrackId).toBe(id);
    });

    it('leaves the selection that the app made just after the event', async () => {
      const Panel = () => {
        const { setSelectedTrackId } = useEditorControls();
        return (
          <input
            type="radio"
            checked
            readOnly
            onClick={() => queueMicrotask(() => setSelectedTrackId('c'))}
          />
        );
      };
      await clickRadioOf(<Panel />, 1, 'a');
      expect(probe.selectedTrackId).toBe('c');
    });

    it("selects nothing when the app's handler removed the track", async () => {
      const Panel = () => {
        const { id } = useTrack();
        const arrangement = useArrangement();
        return <input type="radio" checked readOnly onClick={() => arrangement.removeTrack(id)} />;
      };
      await clickRadioOf(<Panel />, 1, 'a');
      expect(screen.getAllByRole('radio')).toHaveLength(2);
      expect(probe.selectedTrackId).toBeNull();
    });

    it("selects also when the app's handler removed the track that was selected", async () => {
      const Panel = () => {
        const arrangement = useArrangement();
        return <input type="radio" checked readOnly onClick={() => arrangement.removeTrack('a')} />;
      };
      await clickRadioOf(<Panel />, 1, 'a');
      expect(probe.selectedTrackId).toBe('b');
    });

    // A transition is held back until every pending async action has ended.
    it('selects while an async action of the app is pending', async () => {
      let end = () => {};
      let pending = false;
      const Panel = () => {
        const [isPending, startAction] = React.useTransition();
        const { id } = useTrack();
        if (id === 'b') pending = isPending;
        const act = () => startAction(() => new Promise<void>((resolve) => (end = resolve)));
        return <input type="radio" checked readOnly onClick={act} />;
      };
      await clickRadioOf(<Panel />, 1, 'a');
      expect(pending).toBe(true);
      expect(probe.selectedTrackId).toBe('b');
      await act(async () => end());
    });

    it.each([
      ['another radio button', 'radio', 2, 'c'],
      ['a button of the selected track', 'button', 0, 'a'],
      ['a radio button of the selected track', 'radio', 0, 'a'],
    ] as const)('the last of two clicks in one task wins: %s', async (_what, role, index, id) => {
      mount({
        tracks: [A, B, C],
        controls: (
          <WaveformTrackControls>
            <input type="radio" checked readOnly />
            <button>More</button>
          </WaveformTrackControls>
        ),
      });
      const radios = await screen.findAllByRole('radio');
      const last = role === 'radio' ? radios : screen.getAllByRole('button', { name: 'More' });
      await act(async () => probe.controls.setSelectedTrackId('a'));
      await act(async () => {
        radios[1].click();
        last[index].click();
        await new Promise((resolve) => setTimeout(resolve));
      });
      expect(probe.selectedTrackId).toBe(id);
    });

    it('selects nothing after the provider is unmounted', async () => {
      mount({
        tracks: [A, B],
        controls: (
          <WaveformTrackControls>
            <input type="radio" checked readOnly />
          </WaveformTrackControls>
        ),
      });
      const radios = await screen.findAllByRole('radio');
      await ready();
      const select = vi.spyOn(EditorEngine.prototype, 'selectTrack');
      await act(async () => {
        radios[1].click();
        cleanup();
        await new Promise((resolve) => setTimeout(resolve));
      });
      expect(select).not.toHaveBeenCalled();
    });

    it('selects under StrictMode', async () => {
      mount({
        tracks: [A, B],
        strict: true,
        controls: (
          <WaveformTrackControls>
            <input type="radio" checked readOnly />
          </WaveformTrackControls>
        ),
      });
      const radios = await screen.findAllByRole('radio');
      await act(async () => {
        radios[1].click();
        await new Promise((resolve) => setTimeout(resolve));
      });
      expect(probe.selectedTrackId).toBe('b');
    });
  });

  // Its `input` leaves the shadow root; a finger gives no click and no focus,
  // and React's `onChange` does not follow an element it does not know.
  it("a new value of a slider inside an app's custom element selects its track, once", async () => {
    if (!customElements.get('app-slider')) {
      customElements.define(
        'app-slider',
        class extends HTMLElement {
          constructor() {
            super();
            this.attachShadow({ mode: 'open' }).innerHTML = '<input type="range">';
          }
        }
      );
    }
    mount({
      tracks: [A, B],
      controls: <WaveformTrackControls>{React.createElement('app-slider')}</WaveformTrackControls>,
    });
    await act(async () => {});
    const select = vi.spyOn(EditorEngine.prototype, 'selectTrack');
    const slider = document.querySelectorAll('app-slider')[1].shadowRoot!.querySelector('input')!;
    for (let i = 0; i < 2; i++) {
      await act(async () => {
        slider.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
      });
    }
    expect(probe.selectedTrackId).toBe('b');
    expect(select.mock.calls).toEqual([['b']]);
  });

  // WebKit gives a pressed button no focus, so the click alone has to select,
  // also from a button that stops it on its way up.
  it.each([
    ['the remove button', /^Remove track /],
    ['the reorder grip', /^Drag to reorder track /],
    ['a move button', /^Move track up /],
    ['an unavailable move button', /^Move track down /],
  ])('with no focus before it, on %s selects the track, once', async (_what, name) => {
    mount({ tracks: [A, B], controls: WITH_PANEL });
    await ready();
    const select = vi.spyOn(EditorEngine.prototype, 'selectTrack');
    await act(async () => {
      fireEvent.click(within(slotOf('b')).getByRole('button', { name }));
    });
    expect(probe.selectedTrackId).toBe('b');
    expect(select.mock.calls).toEqual([['b']]);
  });

  it("selects from an app's control that stops its click, too", async () => {
    mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <Spy />
          <button onClick={(e) => e.stopPropagation()}>Notes</button>
        </WaveformTrackControls>
      ),
    });
    await ready();
    fireEvent.click(within(slotOf('b')).getByRole('button', { name: 'Notes' }));
    expect(probe.selectedTrackId).toBe('b');
  });

  it('a press given up before the release selects nothing', async () => {
    mount({ tracks: [A, B], controls: WITH_PANEL });
    await ready();
    const mute = within(slotOf('b')).getByRole('button', { name: /^Mute, / });
    fireEvent.pointerDown(mute);
    fireEvent.mouseDown(mute);
    expect(probe.selectedTrackId).toBeNull();
  });

  it('on the remove button selects the track, then calls onRemove with its id', async () => {
    const onRemove = vi.fn();
    mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <Spy />
          <DefaultTrackControls />
          <TrackRemoveButton onRemove={onRemove} />
        </WaveformTrackControls>
      ),
    });
    await ready();
    fireEvent.click(within(slotOf('b')).getByTitle(/^Remove track /));
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledWith('b');
    expect(probe.selectedTrackId).toBe('b');
  });
});

const WITH_PANEL = (
  <WaveformTrackControls>
    <Spy />
    <DefaultTrackControls />
    <TrackReorderGrip />
    <TrackRemoveButton onRemove={() => {}} />
  </WaveformTrackControls>
);

// #1116: as in <daw-editor>, so a keyboard user's split and record target is
// the track whose controls they are in.
describe('focus in a panel', () => {
  it.each([
    ['the Mute button', /^Mute, /, 'button'],
    ['the volume slider', /^Volume, /, 'slider'],
    ['the remove button', /^Remove track /, 'button'],
    ['the reorder grip', /^Drag to reorder track /, 'button'],
    ['an unavailable move button', /^Move track down /, 'button'],
  ] as const)('on %s selects the track', async (_what, name, role) => {
    mount({ tracks: [A, B], controls: WITH_PANEL });
    await ready();
    expect(probe.selectedTrackId).toBeNull();
    await act(async () => within(slotOf('b')).getByRole(role, { name }).focus());
    expect(probe.selectedTrackId).toBe('b');
  });

  it('moving between the controls of one track selects once', async () => {
    mount({ tracks: [A, B], controls: WITH_PANEL });
    await ready();
    const select = vi.spyOn(EditorEngine.prototype, 'selectTrack');
    await act(async () =>
      within(slotOf('a'))
        .getByRole('button', { name: /^Mute, / })
        .focus()
    );
    await act(async () =>
      within(slotOf('a'))
        .getByRole('button', { name: /^Solo, / })
        .focus()
    );
    expect(select.mock.calls).toEqual([['a']]);
  });
});

describe('<TrackReorderGrip />', () => {
  const WITH_GRIP = (
    <WaveformTrackControls>
      <Spy />
      <DefaultTrackControls />
      <TrackReorderGrip />
    </WaveformTrackControls>
  );

  it('draws the grip and the two move buttons, unavailable at the ends (aria-disabled)', async () => {
    mount({ tracks: [A, B, C], controls: WITH_GRIP });
    await ready();
    expect(screen.getAllByRole('button', { name: /^Drag to reorder track / })).toHaveLength(3);
    const up = (id: string) => within(slotOf(id)).getByRole('button', { name: /^Move track up / });
    const down = (id: string) =>
      within(slotOf(id)).getByRole('button', { name: /^Move track down / });
    // aria-disabled, not disabled: the button keeps focus (#726).
    const off = (el: HTMLElement) => el.getAttribute('aria-disabled') === 'true';
    expect([off(up('a')), off(down('a'))]).toEqual([true, false]);
    expect([off(up('b')), off(down('b'))]).toEqual([false, false]);
    expect([off(up('c')), off(down('c'))]).toEqual([false, true]);
    for (const id of ['a', 'b', 'c']) {
      expect(up(id)).toHaveProperty('disabled', false);
      expect(down(id)).toHaveProperty('disabled', false);
    }
  });

  it.each([
    [false, 'none'],
    [true, TOUCH_HOLD_ACTION],
  ])('lets a finger scroll until it has held (touchOptimized %s, #1264)', async (on, action) => {
    mount({
      tracks: [A],
      controls: <ClipInteractionOptions touchOptimized={on}>{WITH_GRIP}</ClipInteractionOptions>,
    });
    await ready();
    const grip = screen.getByRole('button', { name: /^Drag to reorder track / });
    const css = Array.from(document.querySelectorAll('style'), (el) => el.textContent).join('');
    const own = Array.from(grip.classList).map((name) => css.split(`.${name}{`)[1] ?? '');
    expect(own.join('')).toContain(`touch-action:${action};`);
  });

  it('a click on an unavailable move button moves nothing and stops at the button (#726)', async () => {
    mount({ tracks: [A, B, C], controls: WITH_GRIP });
    await ready();
    const parentClicks = vi.fn();
    slotOf('a').addEventListener('click', parentClicks);
    await act(async () => {
      fireEvent.click(within(slotOf('a')).getByRole('button', { name: /^Move track up / }));
      fireEvent.click(within(slotOf('c')).getByRole('button', { name: /^Move track down / }));
    });
    expect(probe.trackIds).toEqual(['a', 'b', 'c']);
    // The click stops at the button, as a disabled button's does.
    expect(parentClicks).not.toHaveBeenCalled();
  });

  it('the move buttons reorder, and select the track they move', async () => {
    mount({
      tracks: [A, B, C],
      controls: WITH_GRIP,
    });
    await ready();
    await act(async () => {
      fireEvent.click(within(slotOf('a')).getByRole('button', { name: /^Move track down / }));
    });
    expect(probe.trackIds).toEqual(['b', 'a', 'c']);
    expect(probe.selectedTrackId).toBe('a');
    await act(async () => {
      fireEvent.click(within(slotOf('c')).getByRole('button', { name: /^Move track up / }));
    });
    expect(probe.trackIds).toEqual(['b', 'c', 'a']);
    expect(probe.selectedTrackId).toBe('c');
  });

  function mountWithManager(tracks: ArrangementTrack[]) {
    const manager = new DragDropManager();
    const adapter = createFakeAdapter();
    render(
      <DragDropProvider manager={manager}>
        <TestProvider tracks={tracks} createAdapter={() => adapter}>
          <Probe />
          <WaveformRoot>
            {WITH_GRIP}
            <WaveformTracks />
          </WaveformRoot>
        </TestProvider>
      </DragDropProvider>
    );
    return manager;
  }

  // #796: the registered element is the keyed slot (the parent of the
  // element that holds the panel), a sibling of the other tracks' slots.
  it("registers the track's slot as the sortable item and the grip as its handle", async () => {
    const manager = mountWithManager([A, B]);
    await ready();
    const source = manager.registry.draggables.get('track-reorder-b')!;
    expect(source).toBeDefined();
    expect(source.element).toBe(slotOf('b').parentElement);
    expect(source.element!.parentElement).toBe(slotOf('a').parentElement!.parentElement);
    expect(source.handle).toBe(
      within(slotOf('b')).getByRole('button', { name: /^Drag to reorder track / })
    );
  });

  // #796: dnd-kit's OptimisticSortingPlugin moves the dragged item's element
  // next to the element of the item it is dragged over
  // (`targetElement.insertAdjacentElement(position, sourceElement)`), outside
  // React. When the registered element was one level inside the keyed slot,
  // that put A's panel into B's slot, and the reorders after it left the
  // panels where they were (names stayed, tracks moved).
  it("the sorting plugin's DOM move during a drag leaves each panel in its own slot", async () => {
    const manager = mountWithManager([A, B]);
    await ready();
    const elementOf = (id: string) =>
      manager.registry.draggables.get(`track-reorder-${id}`)!.element!;
    const panelOrder = () =>
      [...document.querySelectorAll('[data-track-controls]')].map((el) =>
        el.getAttribute('data-track-controls')
      );
    const eachInItsOwnSlot = () =>
      [...document.querySelectorAll('[data-track-controls]')].every(
        (el) => el.parentElement === elementOf(el.getAttribute('data-track-controls')!)
      );

    // A dragged over B: what `reorder()` does (A's new index 1, B's 0: 'afterend').
    elementOf('b').insertAdjacentElement('afterend', elementOf('a'));
    // The drop commits the reorder, then a move-up button puts A back.
    act(() => probe.controls.reorderTrack('a', 1));
    expect(probe.trackIds).toEqual(['b', 'a']);
    expect(panelOrder()).toEqual(['b', 'a']);
    act(() => probe.controls.reorderTrack('a', 0));
    expect(probe.trackIds).toEqual(['a', 'b']);
    expect(panelOrder()).toEqual(['a', 'b']);
    expect(eachInItsOwnSlot()).toBe(true);
  });

  it('a second handle in one panel warns once, and one handle does not', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const about = () =>
      warn.mock.calls.filter((call) => String(call[0]).includes('more than one reorder handle'));
    mount({ tracks: [A, B], controls: WITH_GRIP });
    await ready();
    expect(about()).toHaveLength(0);
    await act(async () => cleanup());
    mount({
      tracks: [A, B],
      controls: (
        <WaveformTrackControls>
          <DefaultTrackControls />
          <TrackReorderGrip />
          <TrackReorderGrip />
        </WaveformTrackControls>
      ),
    });
    await ready();
    // Two tracks, one message.
    expect(about()).toHaveLength(1);
  });

  it('the move buttons work while the track loads (A6)', async () => {
    mount({
      tracks: [A, { ...B, clips: [LOADING_CLIP] } as ArrangementTrack],
      controls: WITH_GRIP,
    });
    await screen.findAllByRole('button', { name: /^Mute, / });
    const up = within(slotOf('b')).getByRole('button', { name: /^Move track up / });
    expect(up.getAttribute('aria-disabled')).toBeNull();
    await act(async () => {
      fireEvent.click(up);
    });
    expect(probe.trackIds).toEqual(['b', 'a']);
  });
});

describe('<TrackMenuButton />', () => {
  type Applied = (config: SpectrogramConfig, colorMap: string) => void;
  const settings: Array<{ open: boolean; config: SpectrogramConfig }> = [];
  let apply: Applied = () => {};
  const setTrackSpectrogramConfig = vi.fn();
  const getFrequencyScale = vi.fn(() => (f: number) => f);
  const setTrackRenderMode = vi.fn();
  const spectrogram = {
    setTrackRenderMode,
    setTrackSpectrogramConfig,
    registerSpectrogramCanvas: vi.fn(),
    unregisterSpectrogramCanvas: vi.fn(),
    renderMenuItems: (props: {
      renderMode: string;
      onRenderModeChange: (mode: 'waveform' | 'spectrogram' | 'both') => void;
      onOpenSettings: () => void;
    }) => [
      {
        id: 'mode',
        content: (
          <button onClick={() => props.onRenderModeChange('both')}>
            mode is {props.renderMode}
          </button>
        ),
      },
      { id: 'settings', content: <button onClick={props.onOpenSettings}>open settings</button> },
    ],
    SettingsModal: (props: { open: boolean; config: SpectrogramConfig; onApply: Applied }) => {
      apply = props.onApply;
      settings.push({ open: props.open, config: props.config });
      return null;
    },
    getColorMap: () => new Uint8Array(0),
    getFrequencyScale,
  } as unknown as SpectrogramIntegration;

  const MENU = (
    <WaveformTrackControls>
      <Spy />
      <TrackMenuButton />
    </WaveformTrackControls>
  );

  it('draws nothing without a spectrogram integration', async () => {
    mount({ tracks: [A], controls: MENU });
    await ready();
    expect(screen.queryByRole('button', { name: 'Track menu' })).toBeNull();
    expect(seen.get('a')!.hasSpectrogram).toBe(false);
  });

  it('draws the menu for an audio track and nothing for a MIDI track', async () => {
    mount({ tracks: [A, makeMidiTrack('m')], controls: MENU, spectrogram });
    await ready();
    expect(within(slotOf('a')).getByRole('button', { name: 'Track menu' })).toBeTruthy();
    expect(within(slotOf('m')).queryByRole('button', { name: 'Track menu' })).toBeNull();
    expect(seen.get('a')!.hasSpectrogram).toBe(true);
    expect(seen.get('m')).toMatchObject({ kind: 'midi', hasSpectrogram: false });
  });

  it('its items set the render mode of the track and open its settings', async () => {
    settings.length = 0;
    setTrackRenderMode.mockClear();
    mount({ tracks: [A, B], controls: MENU, spectrogram });
    await ready();
    fireEvent.click(within(slotOf('b')).getByRole('button', { name: 'Track menu' }));
    fireEvent.click(screen.getByText('mode is waveform'));
    expect(setTrackRenderMode).toHaveBeenCalledWith('b', 'both');
    // The fake items do not close the menu: it is still open.
    fireEvent.click(screen.getByText('open settings'));
    expect(settings[settings.length - 1].open).toBe(true);
  });

  it("the settings and the frequency labels have the track's config over the shared one", async () => {
    settings.length = 0;
    getFrequencyScale.mockClear();
    const own = { gainDb: 3 };
    mount({
      tracks: [{ ...A, renderMode: 'spectrogram', spectrogramConfig: own }],
      controls: MENU,
      spectrogram: { ...spectrogram, spectrogramConfig: { frequencyScale: 'linear', gainDb: 9 } },
    });
    await ready();
    expect(getFrequencyScale).toHaveBeenCalledWith('linear');
    fireEvent.click(within(slotOf('a')).getByRole('button', { name: 'Track menu' }));
    fireEvent.click(screen.getByText('open settings'));
    expect(settings[settings.length - 1]).toEqual({
      open: true,
      config: { frequencyScale: 'linear', gainDb: 3 },
    });
  });

  it("an Apply stores what differs from the provider's settings, and nothing when nothing does", async () => {
    setTrackSpectrogramConfig.mockClear();
    const shared = { gainDb: 30, minFrequency: 200 };
    mount({
      tracks: [{ ...A, renderMode: 'spectrogram' }],
      controls: MENU,
      spectrogram: { ...spectrogram, spectrogramConfig: shared, spectrogramColorMap: 'magma' },
    });
    await ready();
    fireEvent.click(within(slotOf('a')).getByRole('button', { name: 'Track menu' }));
    fireEvent.click(screen.getByText('open settings'));
    // Gain emptied: the provider's again, which it was.
    apply({ minFrequency: 200 }, 'magma');
    expect(setTrackSpectrogramConfig).not.toHaveBeenCalled();
    apply({ ...shared, rangeDb: 60 }, 'magma');
    expect(setTrackSpectrogramConfig).toHaveBeenLastCalledWith('a', { rangeDb: 60 }, undefined);
    apply(shared, 'viridis');
    expect(setTrackSpectrogramConfig).toHaveBeenLastCalledWith('a', {}, 'viridis');
    expect(setTrackSpectrogramConfig).toHaveBeenCalledTimes(2);
  });

  it.each<[string, SpectrogramConfig, SpectrogramConfig, SpectrogramConfig | null]>([
    ['a value emptied', { gainDb: 3 }, { minFrequency: 200 }, {}],
    ['another value', { gainDb: 3 }, { minFrequency: 200, gainDb: 4 }, { gainDb: 4 }],
    ["the provider's own value emptied", { gainDb: 30 }, { minFrequency: 200 }, {}],
    ['nothing new', { gainDb: 3, rangeDb: undefined }, { minFrequency: 200, gainDb: 3 }, null],
  ])('an Apply on a track with a config of its own: %s', async (_case, own, applied, stored) => {
    setTrackSpectrogramConfig.mockClear();
    mount({
      tracks: [{ ...A, renderMode: 'spectrogram', spectrogramConfig: own }],
      controls: MENU,
      spectrogram: { ...spectrogram, spectrogramConfig: { gainDb: 30, minFrequency: 200 } },
    });
    await ready();
    fireEvent.click(within(slotOf('a')).getByRole('button', { name: 'Track menu' }));
    fireEvent.click(screen.getByText('open settings'));
    apply(applied, 'viridis');
    expect(setTrackSpectrogramConfig.mock.calls).toEqual(
      stored === null ? [] : [['a', stored, undefined]]
    );
  });

  // #1116: the mark's top line crosses the button's focus ring.
  it("the default panel's menu button is above the selected track's mark", async () => {
    mount({ tracks: [A], controls: <WaveformTrackControls />, spectrogram });
    const menu = await screen.findByRole('button', { name: 'Track menu' });
    let anchor: HTMLElement | null = menu;
    while (anchor && getComputedStyle(anchor).position !== 'absolute') {
      anchor = anchor.parentElement;
    }
    expect(Number(getComputedStyle(anchor!).zIndex)).toBeGreaterThan(SELECTED_TRACK_MARK_Z_INDEX);
  });

  it('the default panel has the menu', async () => {
    mount({ tracks: [A], controls: <WaveformTrackControls />, spectrogram });
    await ready();
    expect(screen.getByRole('button', { name: 'Track menu' })).toBeTruthy();
  });

  it('draws nothing when the integration offers no menu items', async () => {
    const { renderMenuItems: _none, ...withoutMenu } = spectrogram;
    mount({ tracks: [A], controls: MENU, spectrogram: withoutMenu as SpectrogramIntegration });
    await ready();
    expect(screen.queryByRole('button', { name: 'Track menu' })).toBeNull();
    // The integration is there: the actions of useTrack() still work.
    expect(seen.get('a')!.hasSpectrogram).toBe(true);
  });

  it('renderMode is the track’s own mode (#814)', async () => {
    mount({
      tracks: [A, { ...B, renderMode: 'both' }],
      controls: MENU,
      spectrogram: spectrogram as SpectrogramIntegration,
    });
    await ready();
    expect(seen.get('a')!.renderMode).toBe('waveform');
    expect(seen.get('b')!.renderMode).toBe('both');
    fireEvent.click(within(slotOf('b')).getByRole('button', { name: 'Track menu' }));
    expect(screen.getByText('mode is both')).toBeTruthy();
  });

  it('the actions reach the integration that is there now, not the one from the first render', async () => {
    setTrackRenderMode.mockClear();
    const later = vi.fn();
    const view = mount({ tracks: [A], controls: MENU, spectrogram });
    await ready();
    const before = seen.get('a')!;
    await act(async () =>
      view.update({ spectrogram: { ...spectrogram, setTrackRenderMode: later } })
    );
    // The action is the same function, and it calls the new integration.
    expect(seen.get('a')!.setRenderMode).toBe(before.setRenderMode);
    act(() => seen.get('a')!.setRenderMode('both'));
    expect(later).toHaveBeenCalledWith('a', 'both');
    expect(setTrackRenderMode).not.toHaveBeenCalled();
  });

  it('openSpectrogramSettings() without an integration opens nothing, also once one is there', async () => {
    settings.length = 0;
    const view = mount({
      tracks: [A],
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    act(() => seen.get('a')!.openSpectrogramSettings());
    await act(async () => view.update({ spectrogram }));
    expect(settings.length).toBeGreaterThan(0);
    expect(settings.every((call) => call.open === false)).toBe(true);
  });

  it('a panel of the consumer opens the settings and sets the mode through useTrack()', async () => {
    settings.length = 0;
    setTrackRenderMode.mockClear();
    mount({
      tracks: [A],
      spectrogram,
      controls: (
        <WaveformTrackControls>
          <Spy />
        </WaveformTrackControls>
      ),
    });
    await ready();
    act(() => seen.get('a')!.setRenderMode('spectrogram'));
    expect(setTrackRenderMode).toHaveBeenCalledWith('a', 'spectrogram');
    act(() => seen.get('a')!.openSpectrogramSettings());
    expect(settings[settings.length - 1].open).toBe(true);
  });
});

describe('the removed props', () => {
  it('are ignored when left in plain JavaScript: the default panel, no remove button, no grip', async () => {
    const renderTrackControls = vi.fn(() => <span>custom</span>);
    const Loose = WaveformTrackControls as unknown as React.FC<Record<string, unknown>>;
    mount({
      tracks: [A],
      controls: (
        <Loose renderTrackControls={renderTrackControls} onRemoveTrack={() => {}} trackReordering />
      ),
    });
    await ready();
    expect(renderTrackControls).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^Mute, / })).toBeTruthy();
    expect(screen.queryByTitle(/^Remove track /)).toBeNull();
    expect(screen.queryByRole('button', { name: /^Drag to reorder track / })).toBeNull();
  });
});

describe('a slider gesture is one undo step (#843)', () => {
  const SLIDERS = (
    <WaveformTrackControls>
      <Spy />
      <TrackVolumeSlider />
      <TrackPanSlider />
    </WaveformTrackControls>
  );
  const slider = (name: string) =>
    within(slotOf('a')).getByRole('slider', { name: `${name}, Name a` }) as HTMLInputElement;
  const volumeOf = () => probe.trackStates[0].volume;
  // React's onChange is the native `input` event; the native `change` ends a drag.
  const move = (el: HTMLInputElement, value: string) => fireEvent.input(el, { target: { value } });
  const release = (el: HTMLInputElement) => fireEvent(el, new Event('change', { bubbles: true }));
  const press = (el: HTMLInputElement, key: string, value: string) => {
    fireEvent.keyDown(el, { key });
    move(el, value);
    release(el);
    fireEvent.keyUp(el, { key });
  };

  it('a drag is one step', async () => {
    mount({ tracks: [A], controls: SLIDERS });
    await ready();
    const el = slider('Volume');
    move(el, '0.8');
    move(el, '0.6');
    move(el, '0.4');
    release(el);
    expect(volumeOf()).toBe(0.4);
    act(() => probe.controls.undo());
    expect(volumeOf()).toBe(1);
  });

  it('two key presses are two steps', async () => {
    mount({ tracks: [A], controls: SLIDERS });
    await ready();
    const el = slider('Volume');
    press(el, 'ArrowLeft', '0.9');
    press(el, 'ArrowLeft', '0.8');
    act(() => probe.controls.undo());
    expect(volumeOf()).toBe(0.9);
    act(() => probe.controls.undo());
    expect(volumeOf()).toBe(1);
  });

  // A held key repeats keydown, and each repeat moves the slider: an `input`
  // and a native `change`. The gesture ends only on the keyup.
  it('a held arrow key is one step', async () => {
    mount({ tracks: [A], controls: SLIDERS });
    await ready();
    const el = slider('Volume');
    fireEvent.keyDown(el, { key: 'ArrowLeft' });
    move(el, '0.9');
    release(el);
    for (const value of ['0.8', '0.7', '0.6']) {
      fireEvent.keyDown(el, { key: 'ArrowLeft', repeat: true });
      move(el, value);
      release(el);
    }
    fireEvent.keyUp(el, { key: 'ArrowLeft' });
    expect(volumeOf()).toBe(0.6);
    act(() => probe.controls.undo());
    expect(volumeOf()).toBe(1);
  });

  it('volume then pan are two steps', async () => {
    mount({ tracks: [A], controls: SLIDERS });
    await ready();
    move(slider('Volume'), '0.5');
    release(slider('Volume'));
    move(slider('Pan'), '0.5');
    release(slider('Pan'));
    act(() => probe.controls.undo());
    expect(probe.trackStates[0].pan).toBe(0);
    expect(volumeOf()).toBe(0.5);
    act(() => probe.controls.undo());
    expect(volumeOf()).toBe(1);
  });

  it('the gesture survives a re-render', async () => {
    const m = mount({ tracks: [A], controls: SLIDERS });
    await ready();
    const el = slider('Volume');
    move(el, '0.8');
    m.update({});
    move(el, '0.6');
    m.update({});
    move(el, '0.4');
    release(el);
    act(() => probe.controls.undo());
    expect(volumeOf()).toBe(1);
  });
});

describe('under the MediaElement provider', () => {
  it('a piece throws the message of useTrack()', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const playout = {
      on: () => () => {},
      addTrack: () => {},
      dispose: () => {},
      setOnPlaybackComplete: () => {},
    };
    expect(() =>
      render(
        <MediaElementProvider
          track={{
            source: 'x.mp3',
            waveformData: WaveformData.create({
              version: 2,
              channels: 1,
              sample_rate: SAMPLE_RATE,
              samples_per_pixel: 256,
              bits: 8,
              length: 4,
              data: [0, 0, 0, 0, 0, 0, 0, 0],
            }),
          }}
          createPlayout={() => playout as never}
        >
          <TrackVolumeSlider />
        </MediaElementProvider>
      )
    ).toThrow(/useTrack.*<WaveformTrackControls>/);
  });
});
