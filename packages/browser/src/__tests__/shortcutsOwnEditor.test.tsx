// @vitest-environment jsdom
//
// #1170: an annotation widget asks only the shortcuts of its own provider
// before it takes a key. Two editors on one page, of either provider, with
// real window listeners: A plays, and focus is in the lane or the list of B.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import {
  createAnnotationStore,
  matchesKeyBinding,
  registerShortcutsFirst,
  takenBeforeAnnotationKeys,
} from '@waveform-playlist/core';
import type { AnnotationStore, ClipTrack, KeyboardShortcut } from '@waveform-playlist/core';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { TestProvider, recordingAdapter } from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import {
  useActiveAnnotation,
  useIsPlaying,
  usePlaybackControls,
  usePlaybackRefs,
} from '../contexts/providerContexts';
import {
  AnnotationIntegrationContext,
  type AnnotationIntegration,
  type AnnotationTextIntegrationProps,
} from '../AnnotationIntegrationContext';
import { AnnotationList } from '../components/AnnotationList';
import { KeyboardShortcuts } from '../components/KeyboardShortcuts';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';

const RATE = 48000;
const TRACKS: ClipTrack[] = [
  {
    kind: 'audio',
    id: 't1',
    name: 't1',
    clips: [{ id: 'c1', start: 0, duration: 4, offset: 0, sourceDuration: 4, gain: 1 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack,
];
const PEAKS = 400;
const MEDIA_TRACK = {
  source: 'test.mp3',
  name: 'Test',
  waveformData: WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: RATE,
    samples_per_pixel: 480,
    bits: 8,
    length: PEAKS,
    data: new Array<number>(PEAKS * 2).fill(0),
  }),
};

function fakePlayout(): MediaElementPlayout {
  return {
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on(event: string, listener: () => void) {
      if (event === 'loadedmetadata') queueMicrotask(listener);
    },
    off() {},
    play() {},
    pause() {},
    stop() {},
    seekTo() {},
    setPlaybackRate() {},
    getCurrentTime: () => 0,
    dispose() {},
  } as unknown as MediaElementPlayout;
}

type Kind = 'WebAudioProvider' | 'MediaElementProvider';

interface Probed {
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
  isPlaying: boolean;
  canPlay: boolean;
  selected: string | null;
}
let probes: Record<string, Probed> = {};
let takesKeyFirst: Record<string, AnnotationTextIntegrationProps['takesKeyFirst'][]> = {};

const Probe: React.FC<{ id: string }> = ({ id }) => {
  const { isPlaying, canPlay } = useIsPlaying();
  probes[id] = {
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
    isPlaying,
    canPlay,
    selected: useActiveAnnotation().activeAnnotationId,
  };
  return null;
};

/** The list, drawn as one element that has the grid's key handler. */
const FakeList: React.FC<AnnotationTextIntegrationProps> = (props) => {
  const id = props.annotations[0].id.slice(0, 1);
  (takesKeyFirst[id] ??= []).push(props.takesKeyFirst);
  return <div data-widget={`list-${id}`} {...props.gridProps} />;
};
const INTEGRATION = { AnnotationText: FakeList } as unknown as AnnotationIntegration;

/** A widget of the app's own, built with the hook. */
const OwnWidget: React.FC<{ id: string; store: AnnotationStore }> = ({ id, store }) => {
  const { setActiveAnnotationId } = usePlaybackControls();
  const { activeAnnotationId } = useActiveAnnotation();
  const { onKeyDown } = useAnnotationKeyboardControls({
    store,
    activeAnnotationId,
    onActiveAnnotationChange: setActiveAnnotationId,
    duration: 10,
    linkEndpoints: false,
  });
  return <div data-widget={`hook-${id}`} role="listbox" tabIndex={0} onKeyDown={onKeyDown} />;
};

const stores: Record<string, AnnotationStore> = {};
const storeOf = (id: string) =>
  (stores[id] ??= createAnnotationStore([
    { id: `${id}1`, start: 0, end: 1, lines: ['one'] },
    { id: `${id}2`, start: 1, end: 2, lines: ['two'] },
  ]));

const Editor: React.FC<{ kind: Kind; id: string; children?: React.ReactNode }> = ({
  kind,
  id,
  children,
}) => {
  const store = storeOf(id);
  const [adapter] = React.useState(() => recordingAdapter(RATE));
  const [createAdapter] = React.useState(() => () => adapter);
  const [playout] = React.useState(fakePlayout);
  const [createPlayout] = React.useState(() => () => playout);
  const content = (
    <>
      <Probe id={id} />
      <AnnotationList />
      <OwnWidget id={id} store={store} />
      {children}
    </>
  );
  return kind === 'WebAudioProvider' ? (
    <TestProvider
      tracks={TRACKS}
      sampleRate={RATE}
      createAdapter={createAdapter}
      annotationStore={store}
    >
      {content}
    </TestProvider>
  ) : (
    <MediaElementProvider track={MEDIA_TRACK} createPlayout={createPlayout} annotationStore={store}>
      {content}
    </MediaElementProvider>
  );
};

async function mount(tree: React.ReactNode, ids: string[]) {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const view = render(
    <AnnotationIntegrationContext value={INTEGRATION}>{tree}</AnnotationIntegrationContext>
  );
  await waitFor(() => ids.forEach((id) => expect(probes[id].canPlay).toBe(true)));
  await act(async () => {});
  return view;
}

function press(widget: string, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
  act(() => {
    document.querySelector(`[data-widget="${widget}"]`)!.dispatchEvent(event);
  });
  return event;
}

const select = (id: string, annotation: string) =>
  act(() => probes[id].controls.setActiveAnnotationId(annotation));
const play = async (id: string) => {
  await act(async () => {
    await probes[id].controls.play();
  });
  await waitFor(() => expect(probes[id].isPlaying).toBe(true));
};

const HookKeys: React.FC<{ additionalShortcuts?: KeyboardShortcut[] }> = (props) => {
  usePlaybackShortcuts(props);
  return null;
};

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  probes = {};
  takesKeyFirst = {};
  for (const id of Object.keys(stores)) delete stores[id];
  vi.restoreAllMocks();
});

describe.each<[Kind, Kind]>([
  ['WebAudioProvider', 'WebAudioProvider'],
  ['WebAudioProvider', 'MediaElementProvider'],
  ['MediaElementProvider', 'WebAudioProvider'],
  ['MediaElementProvider', 'MediaElementProvider'],
])('A (%s) plays, focus is in a widget of B (%s) (#1170)', (kindA, kindB) => {
  it.each([
    ['<KeyboardShortcuts playback>', <KeyboardShortcuts playback key="k" />],
    ['usePlaybackShortcuts()', <HookKeys key="k" />],
  ])(
    'with %s in both: Escape deselects in B and goes no further; the next one stops A',
    async (_name, keys) => {
      await mount(
        <>
          <Editor kind={kindA} id="a">
            {keys}
          </Editor>
          <Editor kind={kindB} id="b">
            {keys}
          </Editor>
        </>,
        ['a', 'b']
      );
      for (const widget of ['list-b', 'hook-b']) {
        select('b', 'b1');
        await play('a');

        expect(press(widget, 'Escape').defaultPrevented).toBe(true);
        expect(probes.b.selected).toBeNull();
        expect(probes.a.isPlaying).toBe(true);

        press(widget, 'Escape');
        await waitFor(() => expect(probes.a.isPlaying).toBe(false));
      }
    }
  );
});

describe("the app's shortcuts of one editor (#1170)", () => {
  it.each([
    ['additionalShortcuts of <KeyboardShortcuts>', KeyboardShortcuts],
    ['additionalShortcuts of usePlaybackShortcuts', HookKeys],
  ])("%s go before their own editor's widgets only", async (_name, Keys) => {
    const action = vi.fn();
    await mount(
      <>
        <Editor kind="WebAudioProvider" id="a">
          <Keys
            additionalShortcuts={[
              { key: 'ArrowDown', action },
              { key: 'F2', action },
            ]}
          />
        </Editor>
        <Editor kind="WebAudioProvider" id="b" />
      </>,
      ['a', 'b']
    );
    select('a', 'a1');
    select('b', 'b1');
    for (const widget of ['list', 'hook']) {
      action.mockClear();
      press(`${widget}-b`, 'ArrowDown');
      expect(action).not.toHaveBeenCalled();
      press(`${widget}-a`, 'ArrowDown');
      expect(action).toHaveBeenCalledTimes(1);
    }
    expect(probes.a.selected).toBe('a1');
    expect(probes.b.selected).toBe('b1'); // two steps of two annotations

    // What the list asks for its own keys (F2): one function for its life.
    const f2 = new KeyboardEvent('keydown', { key: 'F2' });
    expect(takesKeyFirst.a[0]!(f2)).toBe(true);
    expect(takesKeyFirst.b[0]!(f2)).toBe(false);
    expect(new Set(takesKeyFirst.a).size).toBe(1);
  });

  // The advice of the upgrade guide for one shortcut and several providers.
  it('a shortcut of A whose key B reserves runs once from a widget of either', async () => {
    const shortcut = { key: 'ArrowDown', action: vi.fn() };
    const ReserveShortcut = () => {
      const { currentTimeRef } = usePlaybackRefs();
      React.useEffect(
        () => registerShortcutsFirst(currentTimeRef, (event) => matchesKeyBinding(event, shortcut)),
        [currentTimeRef]
      );
      return null;
    };
    await mount(
      <>
        <Editor kind="WebAudioProvider" id="a">
          <KeyboardShortcuts additionalShortcuts={[shortcut]} />
        </Editor>
        <Editor kind="MediaElementProvider" id="b">
          <ReserveShortcut />
        </Editor>
      </>,
      ['a', 'b']
    );
    select('a', 'a1');
    select('b', 'b1');
    for (const widget of ['list-a', 'hook-a', 'list-b', 'hook-b']) {
      shortcut.action.mockClear();
      press(widget, 'ArrowDown');
      expect(shortcut.action).toHaveBeenCalledTimes(1);
    }
    expect(probes.a.selected).toBe('a1');
    expect(probes.b.selected).toBe('b1');
  });

  it("a provider inside another: each one's shortcuts are its own", async () => {
    const outer = vi.fn();
    const inner = vi.fn();
    await mount(
      <Editor kind="WebAudioProvider" id="a">
        <KeyboardShortcuts additionalShortcuts={[{ key: 'ArrowDown', action: outer }]} />
        <Editor kind="MediaElementProvider" id="b">
          <KeyboardShortcuts additionalShortcuts={[{ key: 'ArrowUp', action: inner }]} />
        </Editor>
      </Editor>,
      ['a', 'b']
    );
    select('a', 'a1');
    select('b', 'b1');
    press('list-b', 'ArrowDown');
    expect(outer).not.toHaveBeenCalled();
    expect(probes.b.selected).toBe('b2');
    press('list-b', 'ArrowUp');
    expect(inner).toHaveBeenCalledTimes(1);
    expect(probes.b.selected).toBe('b2');
    press('list-a', 'ArrowUp');
    expect(inner).toHaveBeenCalledTimes(1);
    expect(probes.a.selected).toBe('a2');
  });

  it.each<[string, React.FC<{ additionalShortcuts?: KeyboardShortcut[] }>]>([
    ['<KeyboardShortcuts>', KeyboardShortcuts],
    ['usePlaybackShortcuts', HookKeys],
  ])('%s that unmounted goes first no more', async (_name, Keys) => {
    let setShown!: (shown: boolean) => void;
    const Toggled = () => {
      const [shown, set] = React.useState(true);
      setShown = set;
      return shown ? <Keys additionalShortcuts={[{ key: 'x', action: () => {} }]} /> : null;
    };
    await mount(
      <Editor kind="WebAudioProvider" id="a">
        <Toggled />
      </Editor>,
      ['a']
    );
    const x = new KeyboardEvent('keydown', { key: 'x' });
    expect(takenBeforeAnnotationKeys(probes.a.refs.currentTimeRef, x)).toBe(true);
    act(() => setShown(false));
    expect(takenBeforeAnnotationKeys(probes.a.refs.currentTimeRef, x)).toBe(false);
  });

  it.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
    "the editor's name in core's registry is the `currentTimeRef` of %s, for code of the app's own",
    async (kind) => {
      await mount(
        <Editor kind={kind} id="a">
          <KeyboardShortcuts additionalShortcuts={[{ key: 'x', action: () => {} }]} />
        </Editor>,
        ['a']
      );
      const x = new KeyboardEvent('keydown', { key: 'x' });
      expect(takenBeforeAnnotationKeys(probes.a.refs.currentTimeRef, x)).toBe(true);
      expect(takenBeforeAnnotationKeys({}, x)).toBe(false);
    }
  );
});
