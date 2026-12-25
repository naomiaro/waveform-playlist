// @vitest-environment jsdom
//
// #686: the annotation UI is two parts that own their options, the same under
// both providers. `WaveformAnnotationBoxes` (a part of either root, with the
// edge drag wired inside), `AnnotationList` (anywhere under either provider),
// and one home for editable / link endpoints / continuous play: provider
// state, read with `useAnnotationOptions()`. Every case below runs under
// `WebAudioProvider` and under `MediaElementProvider`.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';
import { installSpecs } from '../../../../scripts/build/install-specs.mjs';

// The range browser's published manifest has for annotations (#884).
const annotationsSpec = installSpecs('browser')['@waveform-playlist/annotations'];

const dragOptions = vi.hoisted(
  () =>
    [] as {
      duration: number;
      sampleRate?: number;
      linkEndpoints: boolean;
      preview?: unknown;
      store?: unknown;
    }[]
);
const sensorOptions = vi.hoisted(() => [] as ({ touchOptimized?: boolean } | undefined)[]);
// What the sensors hook returned, and what each DragDropProvider was given.
const sensorResults = vi.hoisted(() => [] as unknown[]);
const dragProviderProps = vi.hoisted(
  () => [] as { sensors?: unknown; modifiers?: unknown[]; plugins?: unknown }[]
);

vi.mock('@dnd-kit/react', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@dnd-kit/react')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    DragDropProvider: (props: React.ComponentProps<typeof actual.DragDropProvider>) => {
      dragProviderProps.push(props as (typeof dragProviderProps)[number]);
      return createElement(actual.DragDropProvider, props);
    },
  };
});

vi.mock('../hooks/useAnnotationDragHandlers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useAnnotationDragHandlers')>();
  return {
    ...actual,
    useAnnotationDragHandlers: (...args: Parameters<typeof actual.useAnnotationDragHandlers>) => {
      const [options] = args;
      dragOptions.push(options);
      return actual.useAnnotationDragHandlers(...args);
    },
  };
});

vi.mock('../hooks/useDragSensors', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useDragSensors')>();
  return {
    ...actual,
    useDragSensors: (options?: Parameters<typeof actual.useDragSensors>[0]) => {
      sensorOptions.push(options);
      const sensors = actual.useDragSensors(options);
      sensorResults.push(sensors);
      return sensors;
    },
  };
});

import WaveformData from 'waveform-data';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import { Accessibility, defaultPreset } from '@dnd-kit/dom';
import type { Plugins } from '@dnd-kit/abstract';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type {
  ClipTrack,
  AudioClip,
  AnnotationData,
  AnnotationShortcutMap,
} from '@waveform-playlist/core';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import * as browser from '../index';
import { TestProvider } from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import {
  usePlaybackControls,
  useAnnotations,
  useActiveAnnotation,
  useAnnotationOptions,
  useIsPlaying,
  useTimeline,
} from '../contexts/providerContexts';
import {
  AnnotationIntegrationContext,
  type AnnotationIntegration,
  type AnnotationBoxIntegrationProps,
  type AnnotationBoxesWrapperIntegrationProps,
  type AnnotationTextIntegrationProps,
} from '../AnnotationIntegrationContext';
import { Waveform } from '../components/Waveform';
import { MediaElementWaveform } from '../components/MediaElementWaveform';
import { WaveformRoot } from '../components/WaveformRoot';
import { MediaElementWaveformRoot } from '../components/MediaElementWaveformRoot';
import { WaveformTracks } from '../components/waveformParts';
import { WaveformAnnotationBoxes } from '../components/WaveformAnnotationBoxes';
import { AnnotationList } from '../components/AnnotationList';
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';
import { SelectionTimeInputs } from '../components/ContextualControls';
import { KeyboardShortcuts } from '../components/KeyboardShortcuts';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts';
import { resetPartWarnings } from '../components/partWarnings';
import { WaveformExtentContext } from '../components/waveformLayoutContext';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

// jsdom has no element scrollTo: a navigation key scrolls the box it selects
// into view.
if (typeof HTMLElement.prototype.scrollTo !== 'function') {
  HTMLElement.prototype.scrollTo = () => {};
}

// Not 48000: that is the default the drag handlers fall back to.
const SAMPLE_RATE = 44100;
const SECONDS = 4;

const TRACKS: ClipTrack[] = [
  {
    kind: 'audio',
    id: 't1',
    name: 't1',
    clips: [
      {
        id: 'c1',
        start: 0,
        duration: SECONDS,
        offset: 0,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack,
];

const SOURCE_SCALE = 441;
const LENGTH = (SECONDS * SAMPLE_RATE) / SOURCE_SCALE;
const WAVEFORM_DATA = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: SAMPLE_RATE,
  samples_per_pixel: SOURCE_SCALE,
  bits: 8,
  length: LENGTH,
  data: Array.from({ length: LENGTH * 2 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
});
const MEDIA_TRACK = { source: 'test.mp3', waveformData: WAVEFORM_DATA, name: 'Test' };

const ANNOTATIONS: AnnotationData[] = [
  { id: 'n1', start: 0, end: 1, lines: ['one'] },
  { id: 'n2', start: 1, end: 2.5, lines: ['two'] },
  { id: 'n3', start: 2.5, end: 3, lines: ['three'] },
];

const adapterStop = vi.fn();
const adapterPlay = vi.fn();

function createFakeAdapter(): PlayoutAdapter {
  return {
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    ppqn: 960,
    async init() {},
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play: adapterPlay,
    pause() {},
    stop: adapterStop,
    seek() {},
    getCurrentTime: () => 0,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume() {},
    setTrackMute() {},
    setTrackSolo() {},
    setTrackPan() {},
    setLoop() {},
    dispose() {},
  } as unknown as PlayoutAdapter;
}

function createFakePlayout() {
  return {
    addTrack: vi.fn(),
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on(event: string, listener: () => void) {
      if (event === 'loadedmetadata') queueMicrotask(listener);
    },
    off() {},
    play: vi.fn(),
    pause() {},
    stop() {},
    seekTo() {},
    setPlaybackRate() {},
    getCurrentTime: () => 0,
    dispose() {},
  };
}

let boxProps: Record<string, AnnotationBoxIntegrationProps> = {};
let wrapperProps: AnnotationBoxesWrapperIntegrationProps[] = [];
let listProps: AnnotationTextIntegrationProps[] = [];

const FakeBox: React.FC<AnnotationBoxIntegrationProps> = (props) => {
  boxProps[props.annotationId] = props;
  return (
    <button
      data-box={props.annotationId}
      data-annotation-id={props.annotationId}
      tabIndex={props.tabIndex}
      onClick={props.onClick}
    >
      {props.label}
    </button>
  );
};
const FakeWrapper: React.FC<AnnotationBoxesWrapperIntegrationProps> = (props) => {
  wrapperProps.push(props);
  return (
    <div data-box-row {...props.widgetProps}>
      {props.children}
    </div>
  );
};
const FakeAnnotationText: React.FC<AnnotationTextIntegrationProps> = (props) => {
  listProps.push(props);
  return <div data-list />;
};
const INTEGRATION = {
  AnnotationBox: FakeBox,
  AnnotationBoxesWrapper: FakeWrapper,
  AnnotationText: FakeAnnotationText,
} as unknown as AnnotationIntegration;

let probe: {
  controls: ReturnType<typeof usePlaybackControls>;
  annotations: ReturnType<typeof useAnnotations>;
  options: ReturnType<typeof useAnnotationOptions>;
  active: ReturnType<typeof useActiveAnnotation>;
  playing: ReturnType<typeof useIsPlaying>;
};

const ProbeChild: React.FC = () => {
  probe = {
    controls: usePlaybackControls(),
    annotations: useAnnotations(),
    options: useAnnotationOptions(),
    active: useActiveAnnotation(),
    playing: useIsPlaying(),
  };
  return null;
};

// The multitrack provider is ready when its engine is built.
let timelineReady = false;
const TimelineReadyProbe: React.FC = () => {
  timelineReady = useTimeline().isReady;
  return null;
};

type Kind = 'WebAudioProvider' | 'MediaElementProvider';
type AnnotationListProp = {
  annotations?: AnnotationData[];
  editable?: boolean;
  linkEndpoints?: boolean;
  isContinuousPlay?: boolean;
  shortcuts?: AnnotationShortcutMap;
};

interface MountOptions {
  /** Multitrack provider only. */
  tracks?: ClipTrack[];
  annotationList?: AnnotationListProp;
  integration?: AnnotationIntegration | null;
  onStoreChange?: (annotations: AnnotationData[]) => void;
}

const DEFAULT_LIST: AnnotationListProp = { annotations: ANNOTATIONS };

async function mount(kind: Kind, children: React.ReactNode, options: MountOptions = {}) {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  boxProps = {};
  wrapperProps = [];
  listProps = [];
  dragOptions.length = 0;
  sensorOptions.length = 0;
  sensorResults.length = 0;
  dragProviderProps.length = 0;
  const firstList = options.annotationList ?? DEFAULT_LIST;
  const integration = options.integration === undefined ? INTEGRATION : options.integration;
  // The store owns the annotations (#867); `annotations` in a test's list is
  // what the store holds, and `onStoreChange` is told after each change.
  const store = createAnnotationStore(firstList.annotations ?? []);
  const onStoreChange = options.onStoreChange;
  if (onStoreChange) {
    store.subscribe(() => onStoreChange(store.getAnnotations() as AnnotationData[]));
  }
  const optionsOf = ({ annotations: _annotations, ...rest }: AnnotationListProp) => rest;
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter;
  const playout = createFakePlayout();
  const createPlayout = () => playout as unknown as MediaElementPlayout;
  timelineReady = false;
  let ready = false;
  const onReady = () => {
    ready = true;
  };
  const tree = (content: React.ReactNode, annotationList: AnnotationListProp = firstList) => (
    <AnnotationIntegrationContext value={integration}>
      {kind === 'WebAudioProvider' ? (
        <TestProvider
          tracks={options.tracks ?? TRACKS}
          sampleRate={SAMPLE_RATE}
          samplesPerPixel={882}
          zoomLevels={[441, 882, 1764]}
          createAdapter={createAdapter}
          annotationStore={store}
          annotationList={optionsOf(annotationList)}
        >
          <ProbeChild />
          <TimelineReadyProbe />
          {content}
        </TestProvider>
      ) : (
        <MediaElementProvider
          track={MEDIA_TRACK}
          samplesPerPixel={882}
          createPlayout={createPlayout}
          annotationStore={store}
          annotationList={optionsOf(annotationList)}
          onReady={onReady}
        >
          <ProbeChild />
          {content}
        </MediaElementProvider>
      )}
    </AnnotationIntegrationContext>
  );
  const view = render(tree(children));
  await waitFor(() => expect(kind === 'WebAudioProvider' ? timelineReady : ready).toBe(true));
  await act(async () => {});
  return {
    ...view,
    rerender: (content: React.ReactNode) => view.rerender(tree(content)),
    store,
    /** Renders the provider again with other options; `annotations` goes to the store. */
    setAnnotationList: (list: AnnotationListProp) => {
      if (list.annotations && list.annotations !== store.getAnnotations()) {
        act(() => store.set(list.annotations!));
      }
      view.rerender(tree(children, list));
    },
  };
}

const lastList = () => listProps[listProps.length - 1];
const lastWrapper = () => wrapperProps[wrapperProps.length - 1];
const lastDrag = () => dragOptions[dragOptions.length - 1];

/** A root of the right kind with the tracks and the given parts. */
const view = (kind: Kind, parts: React.ReactNode) =>
  kind === 'WebAudioProvider' ? (
    <WaveformRoot>
      <WaveformTracks />
      {parts}
    </WaveformRoot>
  ) : (
    <MediaElementWaveformRoot>
      <WaveformTracks />
      {parts}
    </MediaElementWaveformRoot>
  );

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  resetPartWarnings();
  vi.restoreAllMocks();
});

describe('the annotation exports (#686)', () => {
  it('exports the two parts and the options hook, and not the names they replace', () => {
    const names = Object.keys(browser);
    expect(names).toEqual(
      expect.arrayContaining(['WaveformAnnotationBoxes', 'AnnotationList', 'useAnnotationOptions'])
    );
    for (const gone of [
      'MediaElementAnnotationBoxes',
      'PlaylistAnnotationList',
      'MediaElementAnnotationList',
      'useAnnotationEditing',
    ]) {
      expect(names).not.toContain(gone);
    }
  });

  it("leaves the checkboxes, the download button and core's keyboard helpers to their owners (#770)", () => {
    const names = Object.keys(browser);
    for (const gone of [
      'ContinuousPlayCheckbox',
      'LinkEndpointsCheckbox',
      'EditableCheckbox',
      'DownloadAnnotationsButton',
      'getShortcutLabel',
      'handleKeyboardEvent',
    ]) {
      expect(names).not.toContain(gone);
    }
  });
});

describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  'annotation options under %s (#686)',
  (kind) => {
    it('start from the annotationList prop and have one home', async () => {
      await mount(kind, null, {
        annotationList: {
          annotations: ANNOTATIONS,
          editable: true,
          linkEndpoints: true,
          isContinuousPlay: true,
        },
      });
      expect(probe.options).toEqual({
        editable: true,
        linkEndpoints: true,
        continuousPlay: true,
        shortcuts: null,
      });
      // The annotations value holds the annotations and nothing else.
      expect(Object.keys(probe.annotations)).toEqual(['annotations']);
    });

    it('default to false, each on its own', async () => {
      await mount(kind, null);
      expect(probe.options).toEqual({
        editable: false,
        linkEndpoints: false,
        continuousPlay: false,
        shortcuts: null,
      });
      cleanup();
      await mount(kind, null, { annotationList: { annotations: ANNOTATIONS, editable: true } });
      expect(probe.options).toEqual({
        editable: true,
        linkEndpoints: false,
        continuousPlay: false,
        shortcuts: null,
      });
      cleanup();
      await mount(kind, null, {
        annotationList: { annotations: ANNOTATIONS, linkEndpoints: true },
      });
      expect(probe.options).toEqual({
        editable: false,
        linkEndpoints: true,
        continuousPlay: false,
        shortcuts: null,
      });
    });

    it('are set through the shared controls, one at a time', async () => {
      await mount(kind, null);
      const before = probe.options;
      const annotationsBefore = probe.annotations;
      act(() => probe.controls.setAnnotationsEditable(true));
      expect(probe.options).toEqual({ ...before, editable: true });
      act(() => probe.controls.setLinkEndpoints(true));
      expect(probe.options).toEqual({ ...before, editable: true, linkEndpoints: true });
      act(() => probe.controls.setContinuousPlay(true));
      expect(probe.options).toEqual({
        editable: true,
        linkEndpoints: true,
        continuousPlay: true,
        shortcuts: null,
      });
      // No option is part of the annotations value: its readers stand still.
      expect(probe.annotations).toBe(annotationsBefore);
    });

    it('follow the prop when the value of a field changes', async () => {
      const { setAnnotationList } = await mount(kind, null, {
        annotationList: { annotations: ANNOTATIONS },
      });
      setAnnotationList({ annotations: ANNOTATIONS, editable: true });
      expect(probe.options).toEqual({
        editable: true,
        linkEndpoints: false,
        continuousPlay: false,
        shortcuts: null,
      });
      setAnnotationList({ annotations: ANNOTATIONS, editable: true, linkEndpoints: true });
      expect(probe.options).toEqual({
        editable: true,
        linkEndpoints: true,
        continuousPlay: false,
        shortcuts: null,
      });
      setAnnotationList({
        annotations: ANNOTATIONS,
        editable: true,
        linkEndpoints: true,
        isContinuousPlay: true,
      });
      expect(probe.options).toEqual({
        editable: true,
        linkEndpoints: true,
        continuousPlay: true,
        shortcuts: null,
      });
      // A field that is left out again counts as false.
      setAnnotationList({ annotations: ANNOTATIONS });
      expect(probe.options).toEqual({
        editable: false,
        linkEndpoints: false,
        continuousPlay: false,
        shortcuts: null,
      });
    });

    it('keep a value set with a setter while the prop says the same as before', async () => {
      const { setAnnotationList } = await mount(kind, null, {
        annotationList: { annotations: ANNOTATIONS, editable: true },
      });
      act(() => probe.controls.setAnnotationsEditable(false));
      act(() => probe.controls.setLinkEndpoints(true));
      act(() => probe.controls.setContinuousPlay(true));
      // A new object with the same values (an inline prop), and new annotations.
      setAnnotationList({ annotations: [...ANNOTATIONS], editable: true });
      expect(probe.options).toEqual({
        editable: false,
        linkEndpoints: true,
        continuousPlay: true,
        shortcuts: null,
      });
      // The prop changes: it wins, for the field that changed only.
      setAnnotationList({ annotations: ANNOTATIONS, editable: false, linkEndpoints: false });
      expect(probe.options).toEqual({
        editable: false,
        linkEndpoints: true,
        continuousPlay: true,
        shortcuts: null,
      });
      setAnnotationList({ annotations: ANNOTATIONS, editable: true, linkEndpoints: false });
      expect(probe.options).toEqual({
        editable: true,
        linkEndpoints: true,
        continuousPlay: true,
        shortcuts: null,
      });
    });
  }
);

describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  'AnnotationList under %s (#686)',
  (kind) => {
    it('hands the list the annotations and the options of the provider', async () => {
      await mount(kind, <AnnotationList />, {
        annotationList: { annotations: ANNOTATIONS, linkEndpoints: true, isContinuousPlay: true },
      });
      expect(lastList().annotations).toBe(ANNOTATIONS);
      expect(lastList().editable).toBe(false);
      expect(lastList().annotationListConfig).toEqual({
        linkEndpoints: true,
        continuousPlay: true,
      });
      act(() => probe.controls.setLinkEndpoints(false));
      act(() => probe.controls.setContinuousPlay(false));
      act(() => probe.controls.setAnnotationsEditable(true));
      expect(lastList().annotationListConfig).toEqual({
        linkEndpoints: false,
        continuousPlay: false,
      });
      expect(lastList().editable).toBe(true);
    });

    it('passes height, the scroll options and a function child', async () => {
      const row = () => <span />;
      await mount(
        kind,
        <AnnotationList height={123} scrollActivePosition="start" scrollActiveContainer="all">
          {row}
        </AnnotationList>
      );
      expect(lastList().height).toBe(123);
      expect(lastList().scrollActivePosition).toBe('start');
      expect(lastList().scrollActiveContainer).toBe('all');
      expect(lastList().shouldScrollToActive).toBe(true);
      expect(lastList().renderAnnotationItem).toBe(row);
    });

    it('defaults: centred in the nearest container, the default row, no height', async () => {
      await mount(kind, <AnnotationList />);
      expect(lastList().scrollActivePosition).toBe('center');
      expect(lastList().scrollActiveContainer).toBe('nearest');
      expect(lastList().shouldScrollToActive).toBe(true);
      expect(lastList().renderAnnotationItem).toBeUndefined();
      expect(lastList().height).toBeUndefined();
    });

    it('does not follow the active annotation with scrollActivePosition="none"', async () => {
      await mount(kind, <AnnotationList scrollActivePosition="none" />);
      expect(lastList().shouldScrollToActive).toBe(false);
    });

    it('shows the actions only while editable', async () => {
      const actions = [{ text: 'x', title: 'x', action: () => {} }];
      await mount(kind, <AnnotationList actions={actions} />);
      expect(lastList().controls).toBeUndefined();
      act(() => probe.controls.setAnnotationsEditable(true));
      expect(lastList().controls).toBe(actions);
    });

    it('reports an edit through the provider and nowhere else', async () => {
      const onStoreChange = vi.fn();
      await mount(kind, <AnnotationList />, { onStoreChange });
      const edited = [{ ...ANNOTATIONS[0], lines: ['changed'] }, ...ANNOTATIONS.slice(1)];
      act(() => lastList().store?.update(() => edited));
      expect(onStoreChange).toHaveBeenCalledTimes(1);
      expect(onStoreChange).toHaveBeenCalledWith(edited);
    });

    it('a click on a row makes the annotation active and plays it', async () => {
      await mount(kind, <AnnotationList />);
      expect(probe.playing.isPlaying).toBe(false);
      await act(async () => {
        lastList().onAnnotationClick?.(ANNOTATIONS[1]);
      });
      await waitFor(() => expect(probe.playing.isPlaying).toBe(true));
      expect(probe.active.activeAnnotationId).toBe('n2');
    });

    it("a rename through the list's store keeps the annotation selected (#1083)", async () => {
      await mount(kind, <AnnotationList />);
      act(() => probe.controls.setActiveAnnotationId('n2'));
      act(() => lastList().store?.rename?.('n2', 'n2-renamed'));
      expect(probe.annotations.annotations.map((a) => a.id)).toContain('n2-renamed');
      expect(probe.active.activeAnnotationId).toBe('n2-renamed');
    });

    it('keeps the click handler across a continuous-play toggle', async () => {
      await mount(kind, <AnnotationList />);
      const before = lastList().onAnnotationClick;
      expect(before).toBeTypeOf('function');
      act(() => probe.controls.setContinuousPlay(true));
      expect(lastList().onAnnotationClick).toBe(before);
    });

    it('keeps what it hands the list across an active-annotation change', async () => {
      await mount(kind, <AnnotationList />);
      const before = lastList();
      act(() => probe.controls.setActiveAnnotationId('n2'));
      const after = lastList();
      expect(after).not.toBe(before);
      const keys = Array.from(
        new Set([...Object.keys(before), ...Object.keys(after)])
      ) as (keyof AnnotationTextIntegrationProps)[];
      // The selected row is the grid's Tab stop (#723).
      expect(keys.filter((key) => after[key] !== before[key])).toEqual([
        'activeAnnotationId',
        'tabStopId',
      ]);
    });

    it('follows the preview of an edge drag', async () => {
      await mount(kind, <AnnotationList />);
      const moved = [{ ...ANNOTATIONS[0], end: 0.5 }, ...ANNOTATIONS.slice(1)];
      act(() => probe.controls.annotationPreview.publish(moved));
      expect(lastList().annotations).toBe(moved);
      act(() => probe.controls.annotationPreview.publish(null));
      expect(lastList().annotations).toBe(ANNOTATIONS);
    });

    it('draws nothing without annotations', async () => {
      const { container } = await mount(kind, <AnnotationList height={200} />, {
        annotationList: { annotations: [] },
      });
      expect(listProps).toHaveLength(0);
      expect(container.querySelector('[data-list]')).toBeNull();
    });

    it('draws nothing without the annotation integration, and says so once', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { container } = await mount(
        kind,
        <>
          <AnnotationList />
          <AnnotationList />
        </>,
        { integration: null }
      );
      expect(container.querySelector('[data-list]')).toBeNull();
      const messages = warn.mock.calls
        .map((call) => String(call[0]))
        .filter((text) => text.includes('AnnotationList'));
      expect(messages).toHaveLength(1);
      expect(messages[0]).toContain('AnnotationProvider');
      expect(messages[0]).toContain(`npm install "${annotationsSpec}"`);
    });

    it('two lists both get the annotations', async () => {
      await mount(
        kind,
        <>
          <AnnotationList height={1} />
          <AnnotationList height={2} />
        </>
      );
      const heights = new Set(listProps.map((props) => props.height));
      expect(heights).toEqual(new Set([1, 2]));
    });
  }
);

describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  'WaveformAnnotationBoxes under %s (#686)',
  (kind) => {
    it('draws a box per annotation, 32 px high (DEFAULT_ANNOTATION_LANE_HEIGHT), labelled with the id', async () => {
      const { container } = await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      expect(container.querySelectorAll('[data-box]')).toHaveLength(3);
      expect(lastWrapper().height).toBe(32);
      expect(boxProps.n2.label).toBe('n2');
      expect(boxProps.n2.editable).toBe(false);
      // 882 samples per pixel at 44100 Hz: 50 px per second.
      expect(boxProps.n2.startPosition).toBe(50);
      expect(boxProps.n2.endPosition).toBe(125);
      expect(lastWrapper().width).toBe(SECONDS * 50);
    });

    it('takes getLabel and height', async () => {
      const getLabel = (annotation: AnnotationData, index: number) =>
        `${index + 1}:${annotation.id}`;
      await mount(kind, view(kind, <WaveformAnnotationBoxes getLabel={getLabel} height={44} />));
      expect(boxProps.n3.label).toBe('3:n3');
      expect(lastWrapper().height).toBe(44);
    });

    it("takes the box colour from the theme's annotationBoxBorder", async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      expect(boxProps.n1.color).toBe('#ff9800');
    });

    it('is editable when the provider says so', async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      act(() => probe.controls.setAnnotationsEditable(true));
      expect(boxProps.n1.editable).toBe(true);
    });

    it('wires the edge drag itself: preview, real sample rate, edge end, link endpoints', async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />), {
        annotationList: { annotations: ANNOTATIONS, linkEndpoints: true },
      });
      expect(lastDrag().preview).toBe(probe.controls.annotationPreview);
      expect(lastDrag().sampleRate).toBe(SAMPLE_RATE);
      // No end under the multitrack root (#851); the audio's under MediaElement.
      expect(lastDrag().duration).toBe(kind === 'WebAudioProvider' ? Infinity : SECONDS);
      expect(lastDrag().linkEndpoints).toBe(true);
      expect(lastDrag().store).toBe(probe.controls.annotationStore);
      act(() => probe.controls.setLinkEndpoints(false));
      expect(lastDrag().linkEndpoints).toBe(false);
    });

    it('takes the touch setting of the drag from ClipInteractionOptions', async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      expect(sensorOptions[sensorOptions.length - 1]).toEqual({ touchOptimized: false });
      cleanup();
      await mount(
        kind,
        <ClipInteractionOptions touchOptimized>
          {view(kind, <WaveformAnnotationBoxes />)}
        </ClipInteractionOptions>
      );
      expect(sensorOptions[sensorOptions.length - 1]).toEqual({ touchOptimized: true });
    });

    it('a click on a box makes the annotation active and plays it', async () => {
      const { container } = await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      await act(async () => {
        fireEvent.click(container.querySelector('[data-box="n2"]') as HTMLElement);
      });
      await waitFor(() => expect(probe.playing.isPlaying).toBe(true));
      expect(probe.active.activeAnnotationId).toBe('n2');
    });

    it('gives its drag provider those sensors and restricts the drag to the time axis', async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      const given = dragProviderProps[dragProviderProps.length - 1];
      expect(given.sensors).toBe(sensorResults[sensorResults.length - 1]);
      expect(given.modifiers).toEqual([RestrictToHorizontalAxis]);
    });

    it("leaves dnd-kit's Accessibility plugin out of its drag provider, and keeps the others (#1112)", async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      const { plugins } = dragProviderProps[dragProviderProps.length - 1];
      expect(typeof plugins).toBe('function');
      const used = (plugins as (defaults: Plugins) => Plugins)(defaultPreset.plugins);
      expect(used).not.toContain(Accessibility);
      expect(used).toEqual(defaultPreset.plugins.filter((plugin) => plugin !== Accessibility));
      expect(used.length).toBe(defaultPreset.plugins.length - 1);
    });

    it('a toggle of continuous play or link endpoints renders no box', async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      const before = { ...boxProps };
      act(() => probe.controls.setContinuousPlay(true));
      act(() => probe.controls.setLinkEndpoints(true));
      // The fake box records its props on every render: the same objects.
      for (const id of Object.keys(before)) expect(boxProps[id]).toBe(before[id]);
      // An editable toggle does render them: each gets or loses its handles.
      act(() => probe.controls.setAnnotationsEditable(true));
      for (const id of Object.keys(before)) expect(boxProps[id]).not.toBe(before[id]);
    });

    it('follows the preview of an edge drag', async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      const moved = [{ ...ANNOTATIONS[0], end: 0.5 }, ...ANNOTATIONS.slice(1)];
      act(() => probe.controls.annotationPreview.publish(moved));
      expect(boxProps.n1.endPosition).toBe(25);
    });

    it('draws nothing without annotations or without the integration', async () => {
      const first = await mount(kind, view(kind, <WaveformAnnotationBoxes />), {
        annotationList: { annotations: [] },
      });
      expect(first.container.querySelector('[data-box-row]')).toBeNull();
      // And mounts no drag provider for it.
      expect(dragProviderProps).toHaveLength(0);
      cleanup();
      const second = await mount(kind, view(kind, <WaveformAnnotationBoxes />), {
        integration: null,
      });
      expect(second.container.querySelector('[data-box-row]')).toBeNull();
      expect(dragProviderProps).toHaveLength(0);
    });

    it('works without a list, and the list without boxes', async () => {
      const first = await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      expect(first.container.querySelectorAll('[data-box]')).toHaveLength(3);
      expect(listProps).toHaveLength(0);
      cleanup();
      const second = await mount(
        kind,
        <>
          {view(kind, null)}
          <AnnotationList />
        </>
      );
      expect(second.container.querySelectorAll('[data-box]')).toHaveLength(0);
      expect(second.container.querySelector('[data-list]')).not.toBeNull();
    });
  }
);

describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  'the ready-made composition under %s (#686)',
  (kind) => {
    const Composition = (kind === 'WebAudioProvider' ? Waveform : MediaElementWaveform) as React.FC<
      Record<string, unknown>
    >;

    it('draws the boxes and the list with their defaults', async () => {
      const { container } = await mount(kind, <Composition />);
      expect(container.querySelectorAll('[data-box]')).toHaveLength(3);
      expect(container.querySelector('[data-list]')).not.toBeNull();
      expect(lastWrapper().height).toBe(32);
      expect(lastList().height).toBeUndefined();
    });

    it('takes className and ignores the annotation props it used to take', async () => {
      const { container } = await mount(
        kind,
        <Composition
          className="mine"
          annotationTextHeight={300}
          annotationControls={[{ text: 'x', action: () => {} }]}
          annotationListConfig={{ linkEndpoints: true }}
          renderAnnotationItem={() => null}
          getAnnotationBoxLabel={() => 'label'}
          scrollActivePosition="start"
          scrollActiveContainer="all"
          editable
          linkEndpoints
          onAnnotationUpdate={() => {}}
        />
      );
      expect(container.querySelector('.mine')).not.toBeNull();
      expect(lastList().height).toBeUndefined();
      expect(lastList().renderAnnotationItem).toBeUndefined();
      expect(lastList().scrollActivePosition).toBe('center');
      expect(lastList().scrollActiveContainer).toBe('nearest');
      expect(lastList().editable).toBe(false);
      expect(lastList().annotationListConfig).toEqual({
        linkEndpoints: false,
        continuousPlay: false,
      });
      expect(boxProps.n1.label).toBe('n1');
      expect(boxProps.n1.editable).toBe(false);
    });

    it('draws no list and no box row without annotations', async () => {
      const { container } = await mount(kind, <Composition />, {
        annotationList: { annotations: [] },
      });
      expect(container.querySelector('[data-list]')).toBeNull();
      expect(container.querySelector('[data-box-row]')).toBeNull();
    });
  }
);

describe('how far the edge of an annotation can be dragged (#686, #851)', () => {
  it('to the edge end the root publishes, not to the drawn length', async () => {
    await mount(
      'WebAudioProvider',
      <WaveformExtentContext
        value={{ displayDuration: 60, tracksFullWidth: 3000, annotationEdgeEnd: 40 }}
      >
        <WaveformAnnotationBoxes />
      </WaveformExtentContext>
    );
    expect(lastWrapper().width).toBe(3000);
    expect(lastDrag().duration).toBe(40);
  });

  it('multitrack, no audio: no end, over the 60 s that an empty timeline is drawn', async () => {
    const { container } = await mount(
      'WebAudioProvider',
      view('WebAudioProvider', <WaveformAnnotationBoxes />),
      { tracks: [] }
    );
    expect(container.querySelectorAll('[data-box]')).toHaveLength(3);
    expect(lastWrapper().width).toBe(60 * 50);
    // Not 0, which would collapse every dragged edge.
    expect(lastDrag().duration).toBe(Infinity);
  });
});

// The annotation keys are the lane's (#723): a listbox that handles the keys
// pressed while it, or a box in it, has focus. `lane()` is the fake wrapper's
// element, which gets the widget's props.
const lane = (container: HTMLElement) => container.querySelector<HTMLElement>('[role="listbox"]')!;
const pressOn = (target: HTMLElement, init: KeyboardEventInit) => {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
};
const LANE = view('WebAudioProvider', <WaveformAnnotationBoxes />);

describe('the annotation keys read the options of the provider (#686)', () => {
  it('Shift+{ moves the end of the selected annotation, and the next start with link endpoints on', async () => {
    const onStoreChange = vi.fn();
    const { container } = await mount('WebAudioProvider', LANE, {
      annotationList: { annotations: ANNOTATIONS, linkEndpoints: true, editable: true },
      onStoreChange,
    });
    act(() => probe.controls.setActiveAnnotationId('n1'));

    pressOn(lane(container), { key: '{', shiftKey: true });
    expect(onStoreChange).toHaveBeenCalledTimes(1);
    const linked = onStoreChange.mock.lastCall![0] as AnnotationData[];
    expect(linked[0].end).toBeCloseTo(0.99, 5);
    expect(linked[1].start).toBeCloseTo(0.99, 5);

    // The second press starts from what the first stored; with link endpoints
    // off the next annotation's start stays where it is.
    act(() => probe.controls.setLinkEndpoints(false));
    pressOn(lane(container), { key: '{', shiftKey: true });
    const unlinked = onStoreChange.mock.lastCall![0] as AnnotationData[];
    expect(unlinked[0].end).toBeCloseTo(0.98, 5);
    expect(unlinked[1].start).toBeCloseTo(0.99, 5);
  });

  it('Shift+} moves an end past the end of the audio: the multitrack timeline has none (#851)', async () => {
    const onStoreChange = vi.fn();
    const { container } = await mount('WebAudioProvider', LANE, {
      annotationList: {
        annotations: [...ANNOTATIONS, { id: 'n4', start: 3, end: SECONDS, lines: ['four'] }],
        editable: true,
      },
      onStoreChange,
    });
    act(() => probe.controls.setActiveAnnotationId('n4'));
    pressOn(lane(container), { key: '}', shiftKey: true });
    const moved = onStoreChange.mock.lastCall![0] as AnnotationData[];
    expect(moved[3].end).toBeCloseTo(SECONDS + 0.01, 5);
  });

  it('the boundary keys need editable (#723)', async () => {
    const onStoreChange = vi.fn();
    const { container } = await mount('WebAudioProvider', LANE, {
      annotationList: { annotations: ANNOTATIONS },
      onStoreChange,
    });
    act(() => probe.controls.setActiveAnnotationId('n1'));
    expect(pressOn(lane(container), { key: ']' }).defaultPrevented).toBe(false);
    expect(onStoreChange).not.toHaveBeenCalled();
  });
});

describe('the lane is a listbox, and its keys act only while it has focus (#723)', () => {
  it('names itself, makes the selected box its Tab stop, and moves focus with the selection', async () => {
    const { container } = await mount('WebAudioProvider', LANE);
    const widget = lane(container);
    expect(widget.getAttribute('aria-label')).toBe('Annotations');
    expect(widget.getAttribute('aria-orientation')).toBe('horizontal');
    // Nothing selected: the first box is the Tab stop.
    expect(boxProps.n1.tabIndex).toBe(0);
    expect(boxProps.n2.tabIndex).toBe(-1);
    // The default label is the id.
    expect(boxProps.n1.accessibleName).toBe('n1 0:00.000–0:01.000');

    const first = container.querySelector<HTMLElement>('[data-box="n1"]')!;
    first.focus();
    // Nothing selected: the first press selects the focused box, as the
    // first ArrowDown in a native listbox selects the focused option.
    pressOn(first, { key: 'ArrowRight' });
    expect(probe.active.activeAnnotationId).toBe('n1');
    expect(document.activeElement).toBe(first);
    pressOn(first, { key: 'ArrowRight' });
    expect(probe.active.activeAnnotationId).toBe('n2');
    expect(boxProps.n2.tabIndex).toBe(0);
    expect(boxProps.n1.tabIndex).toBe(-1);
    expect(document.activeElement).toBe(container.querySelector('[data-box="n2"]'));
  });

  it('a key on the window does nothing', async () => {
    await mount('WebAudioProvider', LANE);
    act(() => probe.controls.setActiveAnnotationId('n1'));
    const right = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    act(() => {
      window.dispatchEvent(right);
    });
    expect(right.defaultPrevented).toBe(false);
    expect(probe.active.activeAnnotationId).toBe('n1');
  });

  it('the lane with no annotation selected: Escape is not taken', async () => {
    const { container } = await mount('WebAudioProvider', LANE);
    expect(pressOn(lane(container), { key: 'Escape' }).defaultPrevented).toBe(false);
  });
});

describe("the app's shortcut on an annotation key runs in its place (#823)", () => {
  it('ArrowRight selects the next annotation, Enter plays the selected one (control)', async () => {
    const { container } = await mount('WebAudioProvider', LANE);
    act(() => probe.controls.setActiveAnnotationId('n1'));
    pressOn(lane(container), { key: 'ArrowRight' });
    expect(probe.active.activeAnnotationId).toBe('n2');
    expect(pressOn(lane(container), { key: 'Enter' }).defaultPrevented).toBe(true);
  });

  it("the app's ArrowRight, Enter and Escape run, and the annotation keys do not", async () => {
    const right = vi.fn();
    const enterAction = vi.fn();
    const escape = vi.fn();
    const additionalShortcuts = [
      { key: 'ArrowRight', action: right },
      { key: 'Enter', action: enterAction, preventDefault: false },
      { key: 'Escape', action: escape },
    ];
    const { container } = await mount(
      'WebAudioProvider',
      <>
        <KeyboardShortcuts additionalShortcuts={additionalShortcuts} />
        {LANE}
      </>
    );
    act(() => probe.controls.setActiveAnnotationId('n1'));

    pressOn(lane(container), { key: 'ArrowRight' });
    expect(right).toHaveBeenCalledTimes(1);
    expect(probe.active.activeAnnotationId).toBe('n1');

    // The app's Enter does not prevent the default; neither does the
    // annotation key it replaced.
    const enter = pressOn(lane(container), { key: 'Enter' });
    expect(enterAction).toHaveBeenCalledTimes(1);
    expect(enter.defaultPrevented).toBe(false);

    pressOn(lane(container), { key: 'Escape' });
    expect(escape).toHaveBeenCalledTimes(1);
    expect(probe.active.activeAnnotationId).toBe('n1');

    // A key the app did not bind is still the annotation key.
    pressOn(lane(container), { key: 'ArrowLeft' });
    expect(right).toHaveBeenCalledTimes(1);
    expect(probe.active.activeAnnotationId).toBe('n3');
  });
});

describe('a key press in the lane runs one action: an annotation key that applies, else playback', () => {
  const withPlayback = (shortcuts: React.ReactNode = <KeyboardShortcuts playback />) => (
    <>
      {shortcuts}
      {LANE}
    </>
  );

  // An Escape that already cancelled something (a drag; dnd-kit prevents
  // its default) does nothing else in the lane.
  it('an Escape whose default was prevented leaves the selection alone', async () => {
    const { container } = await mount('WebAudioProvider', withPlayback());
    act(() => probe.controls.setActiveAnnotationId('n1'));
    const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    event.preventDefault();
    act(() => {
      lane(container).dispatchEvent(event);
    });
    expect(probe.active.activeAnnotationId).toBe('n1');
  });

  it('stopped: Escape deselects, and the next Escape goes to Stop', async () => {
    const { container } = await mount('WebAudioProvider', withPlayback());
    act(() => probe.controls.setActiveAnnotationId('n1'));
    adapterStop.mockClear();
    expect(pressOn(lane(container), { key: 'Escape' }).defaultPrevented).toBe(true);
    expect(probe.active.activeAnnotationId).toBeNull();
    expect(adapterStop).not.toHaveBeenCalled();
    // Nothing selected: Escape is no annotation key now, so Stop takes it,
    // which has nothing to stop.
    expect(pressOn(lane(container), { key: 'Escape' }).defaultPrevented).toBe(true);
  });

  // While playing, Stop is matched first (maintainer). The selection is the
  // user's and survives the stop (#1080), so the next Escape deselects: the
  // same two presses as in <daw-editor>.
  it('playing: the first Escape stops and keeps the selection, the next deselects', async () => {
    const { container } = await mount('WebAudioProvider', withPlayback());
    act(() => probe.controls.setActiveAnnotationId('n1'));
    fireEvent.keyDown(window, { key: ' ' });
    await waitFor(() => expect(probe.playing.isPlaying).toBe(true));

    pressOn(lane(container), { key: 'Escape' });
    await waitFor(() => expect(probe.playing.isPlaying).toBe(false));
    expect(probe.active).toEqual({ activeAnnotationId: 'n1', playingAnnotationId: null });

    adapterStop.mockClear();
    pressOn(lane(container), { key: 'Escape' });
    expect(probe.active.activeAnnotationId).toBeNull();
    expect(adapterStop).not.toHaveBeenCalled();
  });

  it('Enter plays the selected annotation as a click on it does, and it stays selected', async () => {
    const { container } = await mount('WebAudioProvider', withPlayback());
    act(() => probe.controls.setActiveAnnotationId('n2'));
    adapterPlay.mockClear();
    pressOn(lane(container), { key: 'Enter' });
    await waitFor(() => expect(probe.playing.isPlaying).toBe(true));
    expect(adapterPlay).toHaveBeenLastCalledWith(1, 2.5);
    expect(probe.active.activeAnnotationId).toBe('n2');

    // It is a play OF the annotation (`playAnnotation`), not a play(start,
    // duration) of the same range: continuous play switched on takes its end
    // away, which it does for no other bounded play.
    await act(async () => probe.controls.setContinuousPlay(true));
    await waitFor(() => expect(adapterPlay.mock.lastCall?.[1]).toBeUndefined());

    await act(async () => probe.controls.stop());
    expect(probe.active).toEqual({ activeAnnotationId: 'n2', playingAnnotationId: null });
  });

  it('Enter with nothing selected selects and plays the annotation at the Tab stop (#1085)', async () => {
    const { container } = await mount('WebAudioProvider', withPlayback());
    adapterPlay.mockClear();
    pressOn(lane(container), { key: 'Enter' });
    await waitFor(() => expect(probe.playing.isPlaying).toBe(true));
    expect(adapterPlay).toHaveBeenLastCalledWith(0, 1);
    expect(probe.active.activeAnnotationId).toBe('n1');
  });

  const startPlaying = async () => {
    act(() => probe.controls.setActiveAnnotationId('n1'));
    await act(async () => {
      await probe.controls.play();
    });
    await waitFor(() => expect(probe.playing.isPlaying).toBe(true));
    adapterStop.mockClear();
  };

  // Without `playback`, <KeyboardShortcuts> has no Stop key: Escape while
  // playing is the lane's, and deselects.
  it('with <KeyboardShortcuts> but not playback, Escape while playing deselects', async () => {
    const { container } = await mount('WebAudioProvider', withPlayback(<KeyboardShortcuts />));
    await startPlaying();
    expect(pressOn(lane(container), { key: 'Escape' }).defaultPrevented).toBe(true);
    expect(probe.active.activeAnnotationId).toBeNull();
  });

  it('playing without the playback keys: Escape in the lane deselects and does not stop', async () => {
    const { container } = await mount('WebAudioProvider', LANE);
    await startPlaying();
    pressOn(lane(container), { key: 'Escape' });
    expect(adapterStop).not.toHaveBeenCalled();
    expect(probe.playing.isPlaying).toBe(true);
    expect(probe.active.activeAnnotationId).toBeNull();
  });

  // An app that builds its keys from the hook, without <KeyboardShortcuts>,
  // gets the same order: Stop while playing goes before the lane's Escape.
  it('playing with usePlaybackShortcuts alone: the first Escape in the lane stops and keeps the selection', async () => {
    const PlaybackKeys: React.FC = () => {
      usePlaybackShortcuts();
      return null;
    };
    const { container } = await mount(
      'WebAudioProvider',
      <>
        <PlaybackKeys />
        {LANE}
      </>
    );
    await startPlaying();
    pressOn(lane(container), { key: 'Escape' });
    await waitFor(() => expect(probe.playing.isPlaying).toBe(false));
    expect(probe.active.activeAnnotationId).toBe('n1');
  });

  it("usePlaybackShortcuts with its own list: the app's key goes before the lane's", async () => {
    const mine = vi.fn();
    const PlaybackKeys: React.FC = () => {
      usePlaybackShortcuts({ shortcuts: [{ key: 'ArrowRight', action: mine }] });
      return null;
    };
    const { container } = await mount(
      'WebAudioProvider',
      <>
        <PlaybackKeys />
        {LANE}
      </>
    );
    act(() => probe.controls.setActiveAnnotationId('n1'));
    pressOn(lane(container), { key: 'ArrowRight' });
    expect(mine).toHaveBeenCalledTimes(1);
    expect(probe.active.activeAnnotationId).toBe('n1');
  });

  it('usePlaybackShortcuts with enabled false takes no key from the lane', async () => {
    const PlaybackKeys: React.FC = () => {
      usePlaybackShortcuts({ enabled: false });
      return null;
    };
    const { container } = await mount(
      'WebAudioProvider',
      <>
        <PlaybackKeys />
        {LANE}
      </>
    );
    await startPlaying();
    pressOn(lane(container), { key: 'Escape' });
    expect(adapterStop).not.toHaveBeenCalled();
    expect(probe.active.activeAnnotationId).toBeNull();
  });

  it('playing with Stop remapped: the new key stops and Escape does not', async () => {
    const { container } = await mount(
      'WebAudioProvider',
      withPlayback(<KeyboardShortcuts playback playbackShortcuts={{ stop: { key: 'q' } }} />)
    );
    await startPlaying();
    pressOn(lane(container), { key: 'Escape' });
    expect(adapterStop).not.toHaveBeenCalled();
    pressOn(lane(container), { key: 'q' });
    await waitFor(() => expect(probe.playing.isPlaying).toBe(false));
  });

  it("playing: the app's shortcut on Escape still runs in place of Stop", async () => {
    const mine = vi.fn();
    const { container } = await mount(
      'WebAudioProvider',
      withPlayback(
        <KeyboardShortcuts playback additionalShortcuts={[{ key: 'Escape', action: mine }]} />
      )
    );
    await startPlaying();
    pressOn(lane(container), { key: 'Escape' });
    expect(mine).toHaveBeenCalledTimes(1);
    expect(adapterStop).not.toHaveBeenCalled();
    expect(probe.playing.isPlaying).toBe(true);
    expect(probe.active.activeAnnotationId).toBe('n1');
  });

  it('two annotation actions on one key: the first in the order of the actions runs alone', async () => {
    const onStoreChange = vi.fn();
    const { container } = await mount('WebAudioProvider', LANE, {
      annotationList: {
        annotations: ANNOTATIONS,
        editable: true,
        shortcuts: { selectNext: { key: 'j' }, moveStartLater: { key: 'j' } },
      },
      onStoreChange,
    });
    act(() => probe.controls.setActiveAnnotationId('n1'));
    pressOn(lane(container), { key: 'j' });
    expect(probe.active.activeAnnotationId).toBe('n2');
    expect(onStoreChange).not.toHaveBeenCalled();
  });
});

describe('the annotation keys can be remapped through annotationList.shortcuts', () => {
  const REMAP = { selectNext: { key: 'j' }, moveStartLater: { key: '.' } };

  it('a remapped action has the new key in place of its defaults; the others keep theirs', async () => {
    const onStoreChange = vi.fn();
    const { container } = await mount('WebAudioProvider', LANE, {
      annotationList: { annotations: ANNOTATIONS, editable: true, shortcuts: REMAP },
      onStoreChange,
    });
    act(() => probe.controls.setActiveAnnotationId('n1'));

    pressOn(lane(container), { key: 'ArrowRight' });
    pressOn(lane(container), { key: 'ArrowDown' });
    expect(probe.active.activeAnnotationId).toBe('n1');
    pressOn(lane(container), { key: 'j' });
    expect(probe.active.activeAnnotationId).toBe('n2');
    pressOn(lane(container), { key: 'ArrowLeft' });
    expect(probe.active.activeAnnotationId).toBe('n1');

    pressOn(lane(container), { key: ']' });
    expect(onStoreChange).not.toHaveBeenCalled();
    pressOn(lane(container), { key: '.' });
    expect(onStoreChange).toHaveBeenCalledTimes(1);
    expect((onStoreChange.mock.lastCall![0] as AnnotationData[])[0].start).toBeCloseTo(0.01, 5);
  });

  it.each([
    ['a navigation key', 'j', 'ArrowRight'],
    ['a boundary key', '.', ']'],
  ])('follows a map that changes after the first render: %s', async (_name, key, oldKey) => {
    const onStoreChange = vi.fn();
    const mounted = await mount('WebAudioProvider', LANE, {
      annotationList: { annotations: ANNOTATIONS, editable: true },
      onStoreChange,
    });
    act(() => probe.controls.setActiveAnnotationId('n1'));
    mounted.setAnnotationList({ editable: true, shortcuts: REMAP });
    pressOn(lane(mounted.container), { key: oldKey });
    expect(probe.active.activeAnnotationId).toBe('n1');
    expect(onStoreChange).not.toHaveBeenCalled();
    pressOn(lane(mounted.container), { key });
    if (key === 'j') expect(probe.active.activeAnnotationId).toBe('n2');
    else expect(onStoreChange).toHaveBeenCalledTimes(1);
  });
});

// Here because this file mounts both providers; not an annotation part.
describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  'SelectionTimeInputs under %s (#770)',
  (kind) => {
    it('shows the provider time format, also when it is set from code and no select is on the page', async () => {
      const { container } = await mount(kind, <SelectionTimeInputs />);
      const shown = () => [...container.querySelectorAll('input')].map((input) => input.value);
      act(() => probe.controls.setSelection(1, 2));
      expect(shown()).toEqual(['00:00:01.000', '00:00:02.000']);
      act(() => probe.controls.setTimeFormat('hh:mm:ss'));
      expect(shown()).toEqual(['00:00:01', '00:00:02']);
      act(() => probe.controls.setTimeFormat('hh:mm:ss.u'));
      expect(shown()).toEqual(['00:00:01.0', '00:00:02.0']);
    });

    it('a text that is not a time stays, with the message of the app', async () => {
      const { container } = await mount(kind, <SelectionTimeInputs notATime="Keine Zeit" />);
      act(() => probe.controls.setSelection(1, 2));
      const [start, end] = container.querySelectorAll('input');
      fireEvent.change(start, { target: { value: 'soon' } });
      fireEvent.keyDown(start, { key: 'Enter' });
      expect([start.value, end.value]).toEqual(['soon', '00:00:02.000']);
      const messages = [...container.querySelectorAll('[role="alert"]')];
      expect(messages.map((message) => message.textContent)).toEqual(['Keine Zeit', '']);
      // The next selection of the provider is shown, not hidden by the text.
      act(() => probe.controls.setSelection(3, 4));
      expect(start.value).toBe('00:00:03.000');
    });
  }
);

// One owner for the Tab stop's memory (#723): the provider keeps the
// annotation selected last, so a widget mounted after a deselect puts its Tab
// stop where the others have it, as in dawcore (the track keeps it).
describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  '%s: the Tab stop after a deselect',
  (kind) => {
    it('the annotation selected last keeps the Tab stop when it is renamed', async () => {
      const { rerender, store } = await mount(kind, null);
      act(() => probe.controls.setActiveAnnotationId('n2'));
      act(() => probe.controls.setActiveAnnotationId(null));
      act(() => store.rename!('n2', 'n2b'));
      rerender(<AnnotationList />);
      expect(lastList().tabStopId).toBe('n2b');
    });

    it('a list mounted after a deselect has its Tab stop on the annotation selected last', async () => {
      const { rerender } = await mount(kind, null);
      act(() => probe.controls.setActiveAnnotationId('n2'));
      act(() => probe.controls.setActiveAnnotationId(null));
      rerender(<AnnotationList />);
      expect(lastList().tabStopId).toBe('n2');
    });
  }
);

describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  '%s: the widgets learn where focus is',
  (kind) => {
    it("the list's grid props carry the hook's onFocus", async () => {
      await mount(kind, <AnnotationList />);
      expect(typeof lastList().gridProps?.onFocus).toBe('function');
    });

    it("the lane's widget props carry the hook's onFocus", async () => {
      await mount(kind, view(kind, <WaveformAnnotationBoxes />));
      expect(typeof lastWrapper().widgetProps?.onFocus).toBe('function');
    });
  }
);
