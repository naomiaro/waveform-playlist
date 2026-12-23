// @vitest-environment jsdom
//
// #768. The provider publishes its state through several contexts, grouped by
// how often their fields change, so that a component that reads `sampleRate`
// is not re-rendered by a volume slider, and one that reads `selectedTrackId`
// is not re-rendered by a loop change. Each test performs one action and
// states exactly which hooks' readers render for it.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import * as contextModule from '../WebAudioProvider';
import { publicApi } from './helpers/publicApi';
import { TestProvider } from './helpers/arrangementProvider';
import {
  useArrangement,
  usePlaybackControls,
  useEditorControls,
  useEngineRefs,
  useAnnotations,
  useAnnotationOptions,
  useAudioSettings,
  useDisplaySettings,
  useZoom,
  useTimeline,
  useMixer,
  useTrackReorderPreview,
  useLoop,
  useSelectedTrackId,
  useUndoRedo,
  useIsPlaying,
  usePlaybackRefs,
  useSelection,
  useCurrentTime,
  useActiveAnnotation,
  useRecordingTrack,
  useTrimPreviewOptional,
  useTrimPreviewPeaksOptional,
} from '../contexts/providerContexts';
import type { AnnotationData, ClipTrack, AudioClip } from '@waveform-playlist/core';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeTrack(id: string, seconds = 1): ClipTrack {
  const clip = {
    id: id + '-clip',
    start: 0,
    duration: seconds,
    offset: 0,
  } as AudioClip;
  return {
    kind: 'audio',
    id,
    name: id,
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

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
    play: vi.fn(),
    pause() {},
    stop() {},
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

// One reader per hook. Each records the value it was given and how many times
// it rendered.
const HOOKS = {
  view: useAudioSettings,
  settings: useDisplaySettings,
  zoom: useZoom,
  timeline: useTimeline,
  mixer: useMixer,
  reorder: useTrackReorderPreview,
  annotations: useAnnotations,
  annotationOptions: useAnnotationOptions,
  loop: useLoop,
  selectedTrack: useSelectedTrackId,
  undo: useUndoRedo,
  isPlaying: useIsPlaying,
  refs: usePlaybackRefs,
  engineRefs: useEngineRefs,
  selection: useSelection,
  currentTime: useCurrentTime,
  activeAnnotation: useActiveAnnotation,
  controls: usePlaybackControls,
  editorControls: useEditorControls,
  // The arrangement (#812): the same object for the life of the mount.
  arrangement: useArrangement,
  // Internal (#812): the trim preview source and the previewed clip's drawing.
  // Both values are stable; what changes during a trim is the source's value,
  // which only the dragged clip's view and the root subscribe to.
  trimPreview: useTrimPreviewOptional,
  trimPreviewPeaks: useTrimPreviewPeaksOptional,
  // Internal (#812): the track a take is recorded onto.
  recordingTrack: useRecordingTrack,
} as const;

// The hooks both providers serve (#688); the rest need WebAudioProvider.
const SHARED_HOOKS: HookName[] = [
  'view',
  'settings',
  'zoom',
  'annotations',
  'annotationOptions',
  'isPlaying',
  'refs',
  'selection',
  'currentTime',
  'activeAnnotation',
  'controls',
];

type HookName = keyof typeof HOOKS;
const HOOK_NAMES = Object.keys(HOOKS) as HookName[];
// The internal readers return null where there is no provider instead of throwing.
const OPTIONAL_HOOKS: HookName[] = ['trimPreview', 'trimPreviewPeaks'];
const THROWING_HOOK_NAMES = HOOK_NAMES.filter((name) => !OPTIONAL_HOOKS.includes(name));

const renders = {} as Record<HookName, number>;
const values = {} as { [K in HookName]: ReturnType<(typeof HOOKS)[K]> };

const readers = HOOK_NAMES.map((name) => {
  const Reader: React.FC = () => {
    renders[name] = (renders[name] ?? 0) + 1;
    (values as Record<HookName, unknown>)[name] = HOOKS[name]();
    return null;
  };
  Reader.displayName = `Reader(${name})`;
  return <Reader key={name} />;
});

// One set of elements for every render of the wrapper: a reader then renders
// only when the context it reads changes.
const CHILDREN = <>{readers}</>;

const ANNOTATIONS: AnnotationData[] = [
  { id: 'a1', start: 0, end: 0.4, lines: ['one'] },
  { id: 'a2', start: 0.5, end: 0.9, lines: ['two'] },
];

const TRACKS = [makeTrack('track-1'), makeTrack('track-2')];
const ZOOM_LEVELS = [500, 1000, 2000];

async function mount() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  for (const name of HOOK_NAMES) renders[name] = 0;
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter;
  const annotationStore = createAnnotationStore(ANNOTATIONS);
  const Wrapper: React.FC = () => (
    <TestProvider
      tracks={TRACKS}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={1000}
      zoomLevels={ZOOM_LEVELS}
      createAdapter={createAdapter}
      annotationStore={annotationStore}
    >
      {CHILDREN}
    </TestProvider>
  );
  render(<Wrapper />);
  await waitFor(() => expect(values.timeline.isReady).toBe(true));
  return {
    // A track edit is the arrangement's (#812).
    addTrack: (track: ClipTrack) => values.arrangement.addTrack(track),
    // The annotation store owns the annotations (#867): an edit is one of its calls.
    setStoredAnnotations: (next: AnnotationData[]) => annotationStore.set(next),
  };
}

/** Runs `action` and returns the names of the hooks whose reader rendered. */
async function rendered(action: () => void | Promise<void>): Promise<HookName[]> {
  const before = { ...renders };
  await act(async () => {
    await action();
  });
  return HOOK_NAMES.filter((name) => renders[name] !== before[name]).sort();
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('each hook returns its own group of fields (#768)', () => {
  it('has exactly the documented fields', async () => {
    await mount();
    const keys = (name: HookName) => Object.keys(values[name] as object).sort();

    // The options of one view are `<WaveformViewOptions>` (#689), not here.
    expect(keys('view')).toEqual(['mono', 'sampleRate']);
    expect(keys('settings')).toEqual(['isAutomaticScroll', 'timeFormat']);
    expect(keys('zoom')).toEqual(['canZoomIn', 'canZoomOut', 'samplesPerPixel']);
    expect(keys('timeline')).toEqual(['duration', 'isReady', 'peaksDataArray', 'tracks'].sort());
    expect(keys('mixer')).toEqual(['masterVolume', 'trackStates']);
    expect(keys('reorder')).toEqual(['trackDragPreview']);
    expect(keys('annotations')).toEqual(['annotations']);
    expect(keys('annotationOptions')).toEqual([
      'continuousPlay',
      'editable',
      'linkEndpoints',
      'shortcuts',
    ]);
    expect(keys('loop')).toEqual(['isLoopEnabled', 'loopEnd', 'loopStart']);
    expect(keys('selectedTrack')).toEqual(['selectedTrackId']);
    expect(keys('undo')).toEqual(['canRedo', 'canUndo']);
    expect(keys('isPlaying')).toEqual(['canPlay', 'isPlaying']);
    expect(keys('refs')).toEqual(
      ['currentTimeRef', 'visualTimeRef', 'registerFrameCallback', 'unregisterFrameCallback'].sort()
    );
    expect(keys('engineRefs')).toEqual(
      [
        'playbackStartTimeRef',
        'audioStartPositionRef',
        'getPlaybackTime',
        'getAudioContextTime',
        'getLookAhead',
        'getOutputLatency',
        'playoutRef',
      ].sort()
    );
    expect(keys('controls')).toEqual(
      [
        'play',
        'pause',
        'stop',
        'seekTo',
        'setSelection',
        'setTimeFormat',
        'setAutomaticScroll',
        'getScrollContainers',
        'registerScrollContainer',
        'getViewNumber',
        'setContinuousPlay',
        'setAnnotationsEditable',
        'setLinkEndpoints',
        'annotationPreview',
        'annotationStore',
        'setActiveAnnotationId',
        'playAnnotation',
      ].sort()
    );
    expect(keys('editorControls')).toEqual(
      [
        'setCurrentTime',
        'setTrackMute',
        'setTrackSolo',
        'setTrackVolume',
        'setTrackPan',
        'setTrackPanLaw',
        'reorderTrack',
        'setTrackDragPreview',
        'setSelectedTrackId',
        'zoomIn',
        'zoomOut',
        'setMasterVolume',
        'setLoopEnabled',
        'setLoopRegion',
        'setLoopRegionFromSelection',
        'clearLoopRegion',
        'undo',
        'redo',
        'setRecordingActive',
      ].sort()
    );
    expect(keys('trimPreview')).toEqual(['publish', 'source']);
    expect(keys('trimPreviewPeaks')).toEqual(['peaksFor']);
    expect(keys('recordingTrack')).toEqual(['recordingTrackId']);
    // The arrangement itself, not a value made for it.
    expect(typeof values.arrangement.getTracks).toBe('function');
    expect(values.arrangement.getTracks().map((t) => t.id)).toEqual(['track-1', 'track-2']);
  });

  it('carries the values the provider was given', async () => {
    await mount();
    expect(values.view.sampleRate).toBe(SAMPLE_RATE);
    expect(values.zoom.samplesPerPixel).toBe(1000);
    expect(values.timeline.tracks).toHaveLength(2);
    expect(values.timeline.duration).toBe(1);
    expect(values.mixer.trackStates).toHaveLength(2);
    expect(values.annotations.annotations).toHaveLength(2);
    expect(values.engineRefs.playoutRef.current).not.toBeNull();
  });
});

describe('an action re-renders only the readers of the group it changes (#768)', () => {
  // Rule (#843): a setter call is an undo step, so the first one also
  // re-renders the readers of `canUndo`; before, the mixer readers only.
  it('a track volume change: the mixer, and the undo readers when it is the first step', async () => {
    await mount();
    expect(await rendered(() => values.editorControls.setTrackVolume('track-1', 0.4))).toEqual([
      'mixer',
      'undo',
    ]);
    expect(values.mixer.trackStates[0].volume).toBe(0.4);
    expect(await rendered(() => values.editorControls.setTrackVolume('track-1', 0.3))).toEqual([
      'mixer',
    ]);
    expect(values.mixer.trackStates[0].volume).toBe(0.3);
  });

  it('a mute, a solo and a pan change: the mixer (and the undo readers for the first step)', async () => {
    await mount();
    // Rule (#843): the first setter call is the first undo step; before, `['mixer']`.
    expect(await rendered(() => values.editorControls.setTrackMute('track-1', true))).toEqual([
      'mixer',
      'undo',
    ]);
    expect(await rendered(() => values.editorControls.setTrackSolo('track-2', true))).toEqual([
      'mixer',
    ]);
    expect(await rendered(() => values.editorControls.setTrackPan('track-2', -0.5))).toEqual([
      'mixer',
    ]);
  });

  it('a master volume change: the mixer', async () => {
    await mount();
    expect(await rendered(() => values.editorControls.setMasterVolume(0.5))).toEqual(['mixer']);
    expect(values.mixer.masterVolume).toBe(0.5);
  });

  // The two settings a user toggles are apart from the audio settings value: every clip
  // overlay and the visualization shell read that one for `sampleRate`.
  it('a time-format change: the settings', async () => {
    await mount();
    expect(await rendered(() => values.controls.setTimeFormat('seconds'))).toEqual(['settings']);
    expect(values.settings.timeFormat).toBe('seconds');
  });

  it('an automatic-scroll toggle: the settings', async () => {
    await mount();
    const next = !values.settings.isAutomaticScroll;
    expect(await rendered(() => values.controls.setAutomaticScroll(next))).toEqual(['settings']);
    expect(values.settings.isAutomaticScroll).toBe(next);
  });

  it('a zoom: the zoom value, and the timeline (peaks are per zoom level)', async () => {
    await mount();
    expect(await rendered(() => values.editorControls.zoomIn())).toEqual(['timeline', 'zoom']);
    expect(values.zoom.samplesPerPixel).toBe(500);
    expect(values.zoom.canZoomIn).toBe(false);
  });

  it('a loop toggle and a loop region change: the loop', async () => {
    await mount();
    expect(await rendered(() => values.editorControls.setLoopEnabled(true))).toEqual(['loop']);
    expect(await rendered(() => values.editorControls.setLoopRegion(0.2, 0.6))).toEqual(['loop']);
    expect(values.loop).toEqual({ isLoopEnabled: true, loopStart: 0.2, loopEnd: 0.6 });
  });

  it('selecting a track: the selected track id', async () => {
    await mount();
    expect(await rendered(() => values.editorControls.setSelectedTrackId('track-2'))).toEqual([
      'selectedTrack',
    ]);
    expect(values.selectedTrack.selectedTrackId).toBe('track-2');
  });

  // #686: the three annotation options have one value of their own, under
  // both providers, and their setters are in the shared controls. The
  // annotations value holds the annotations only, so its readers do not render
  // for a toggle, and the options' readers do not render for an edit.
  it('continuous play, link endpoints and editable: the annotation options, not the annotations; an annotation edit: the annotations, not the options', async () => {
    const { setStoredAnnotations } = await mount();
    const annotationsBefore = values.annotations;
    expect(await rendered(() => values.controls.setContinuousPlay(true))).toEqual([
      'annotationOptions',
    ]);
    expect(values.annotationOptions.continuousPlay).toBe(true);
    expect(await rendered(() => values.controls.setLinkEndpoints(true))).toEqual([
      'annotationOptions',
    ]);
    expect(await rendered(() => values.controls.setAnnotationsEditable(true))).toEqual([
      'annotationOptions',
    ]);
    expect(values.annotationOptions).toEqual({
      editable: true,
      shortcuts: null,
      linkEndpoints: true,
      continuousPlay: true,
    });
    expect(values.annotations).toBe(annotationsBefore);
    const optionsBefore = values.annotationOptions;
    expect(
      await rendered(() =>
        setStoredAnnotations([{ ...ANNOTATIONS[0], lines: ['changed'] }, ANNOTATIONS[1]])
      )
    ).toEqual(['annotations']);
    expect(values.annotations.annotations[0].lines).toEqual(['changed']);
    expect(values.annotationOptions).toBe(optionsBefore);
  });

  it('an edit and its undo: the undo state (and nothing that is not about tracks)', async () => {
    await mount();
    expect(values.undo).toEqual({ canUndo: false, canRedo: false });
    const quiet: HookName[] = [
      'view',
      'settings',
      'zoom',
      'loop',
      'selectedTrack',
      'annotations',
      'annotationOptions',
    ];

    const afterEdit = await rendered(() => {
      values.engineRefs.playoutRef.current!.moveClip('track-1-clip', 0.1);
    });
    expect(afterEdit).toContain('undo');
    expect(values.undo).toEqual({ canUndo: true, canRedo: false });
    for (const name of quiet) expect(afterEdit).not.toContain(name);

    const afterUndo = await rendered(() => values.editorControls.undo());
    expect(afterUndo).toContain('undo');
    expect(values.undo).toEqual({ canUndo: false, canRedo: true });
    for (const name of quiet) expect(afterUndo).not.toContain(name);
  });

  it('a track-reorder preview: the reorder preview', async () => {
    await mount();
    expect(
      await rendered(() =>
        values.editorControls.setTrackDragPreview({ trackId: 'track-1', toIndex: 1 })
      )
    ).toEqual(['reorder']);
  });

  // #843: the take's mute is the arrangement's, outside the history:
  // `trackStates` shows the take's track muted, so the mixer follows; the
  // take's track is its own value, read by the track controls; the undo
  // readers do not render, since the take's mute is no undo step.
  it('starting a take on a track, moving it to another and ending the take: the recording track and the mixer', async () => {
    await mount();
    // Rule (#843): the take's mute is no undo step. Before, it was a mute
    // written to the mix (#812), and in part 1 of #843 that write was an
    // undo step, so the first take also rendered the undo readers.
    expect(await rendered(() => values.editorControls.setRecordingActive(true, 'track-1'))).toEqual(
      ['mixer', 'recordingTrack']
    );
    expect(values.undo).toEqual({ canUndo: false, canRedo: false });
    expect(values.recordingTrack.recordingTrackId).toBe('track-1');
    expect(values.mixer.trackStates[0].muted).toBe(true);
    expect(await rendered(() => values.editorControls.setRecordingActive(true, 'track-2'))).toEqual(
      ['mixer', 'recordingTrack']
    );
    expect(await rendered(() => values.editorControls.setRecordingActive(false))).toEqual([
      'mixer',
      'recordingTrack',
    ]);
    expect(values.recordingTrack.recordingTrackId).toBeNull();
    expect(values.mixer.trackStates.map((s) => s.muted)).toEqual([false, false]);
    // A session without a track to record onto: no reader renders.
    expect(await rendered(() => values.editorControls.setRecordingActive(true))).toEqual([]);
    expect(await rendered(() => values.editorControls.setRecordingActive(false))).toEqual([]);
  });

  it('play: isPlaying only; pause: isPlaying and the resting position', async () => {
    await mount();
    expect(await rendered(() => values.controls.play(0))).toEqual(['isPlaying']);
    expect(values.isPlaying.isPlaying).toBe(true);
    // A frame marks the annotation the playhead is in; the pause keeps it.
    await waitFor(() => expect(values.activeAnnotation.playingAnnotationId).not.toBeNull());
    const afterPause = await rendered(() => values.controls.pause());
    expect(afterPause).toContain('isPlaying');
    expect(afterPause.filter((n) => n !== 'isPlaying' && n !== 'currentTime')).toEqual([]);
    expect(values.isPlaying.isPlaying).toBe(false);
  });

  it('a seek while stopped: the resting position only', async () => {
    await mount();
    expect(await rendered(() => values.controls.seekTo(0.5))).toEqual(['currentTime']);
  });

  it('a selection: the selection (and the resting position, which follows its start)', async () => {
    await mount();
    expect(await rendered(() => values.controls.setSelection(0.1, 0.5))).toEqual([
      'currentTime',
      'selection',
    ]);
  });

  it('a trim preview move: no reader of any group (the dragged clip follows the source itself)', async () => {
    await mount();
    const preview = values.trimPreview!;
    const move = (startSample: number) => ({
      trackId: 'track-1',
      clipId: 'track-1-clip',
      start: startSample / SAMPLE_RATE,
      duration: 0.5,
      offset: startSample / SAMPLE_RATE,
    });
    expect(await rendered(() => preview.publish(move(100)))).toEqual([]);
    expect(await rendered(() => preview.publish(move(200)))).toEqual([]);
    expect(await rendered(() => preview.publish(null))).toEqual([]);
    expect(values.trimPreview).toBe(preview);
  });

  it('a longer timeline: the timeline, and none of the view, zoom, loop, selection or annotation readers', async () => {
    const { addTrack } = await mount();
    const names = await rendered(() => addTrack(makeTrack('track-3', 2)));
    await waitFor(() => expect(values.timeline.duration).toBe(2));
    expect(names).toContain('timeline');
    // The mixer follows too: the new track gets its mixer state.
    expect(names).toContain('mixer');
    for (const quiet of [
      'view',
      'settings',
      'zoom',
      'loop',
      'selectedTrack',
      'annotations',
      'annotationOptions',
      'reorder',
      'isPlaying',
      'refs',
      'engineRefs',
      'selection',
      'activeAnnotation',
      'controls',
      'editorControls',
      'trimPreview',
      'trimPreviewPeaks',
      'arrangement',
      // #994: an add is not an undo step, so the undo readers stay quiet.
      'undo',
      'recordingTrack',
    ] as HookName[]) {
      expect(names).not.toContain(quiet);
    }
  });
});

describe('the refs values never change (#768)', () => {
  it('keep their identity through every kind of change', async () => {
    const { addTrack } = await mount();
    const before = values.refs;
    const arrangementBefore = values.arrangement;
    const arrangementRendersBefore = renders.arrangement;
    const rendersBefore = renders.refs;
    const engineBefore = values.engineRefs;
    const engineRendersBefore = renders.engineRefs;
    const trimPreviewBefore = values.trimPreview;
    const trimPreviewPeaksBefore = values.trimPreviewPeaks;
    const trimRendersBefore = renders.trimPreview + renders.trimPreviewPeaks;

    await act(async () => {
      values.editorControls.setTrackVolume('track-1', 0.4);
      values.editorControls.setLoopEnabled(true);
      values.editorControls.setSelectedTrackId('track-2');
      values.controls.setTimeFormat('seconds');
      values.editorControls.zoomIn();
    });
    await act(async () => {
      await values.controls.play(0);
    });
    await act(async () => {
      values.controls.stop();
    });
    await act(async () => {
      addTrack(makeTrack('track-3', 2));
    });
    await waitFor(() => expect(values.timeline.duration).toBe(2));

    expect(values.refs).toBe(before);
    expect(renders.refs).toBe(rendersBefore);
    expect(values.engineRefs).toBe(engineBefore);
    expect(renders.engineRefs).toBe(engineRendersBefore);
    expect(values.trimPreview).toBe(trimPreviewBefore);
    expect(values.trimPreviewPeaks).toBe(trimPreviewPeaksBefore);
    expect(renders.trimPreview + renders.trimPreviewPeaks).toBe(trimRendersBefore);
    expect(values.arrangement).toBe(arrangementBefore);
    expect(renders.arrangement).toBe(arrangementRendersBefore);
  });
});

describe('the hooks the groups replace are gone (#768)', () => {
  // A hook kept under its old name with fewer fields would hand `undefined`
  // to plain-JS consumers without any error; a missing export fails at once.
  it.each([
    'usePlaylistData',
    'usePlaylistDataOptional',
    'usePlaylistState',
    'usePlaybackAnimation',
    // #686: replaced by useAnnotationOptions(), which both providers serve.
    'useAnnotationEditing',
  ])('%s is not exported', (name) => {
    expect(name in contextModule).toBe(false);
    expect(name in publicApi).toBe(false);
  });

  it.each([
    'useAudioSettings',
    'useDisplaySettings',
    'useZoom',
    'useTimeline',
    'useMixer',
    'useTrackReorderPreview',
    'useAnnotations',
    'useAnnotationOptions',
    'useLoop',
    'useSelectedTrackId',
    'useUndoRedo',
    'useIsPlaying',
    'usePlaybackRefs',
    'useArrangement',
  ])('%s is exported from the package entry', (name) => {
    expect(typeof (publicApi as Record<string, unknown>)[name]).toBe('function');
  });

  it('the optional readers stay internal to the package', () => {
    expect('useAudioSettingsOptional' in publicApi).toBe(false);
    expect('useZoomOptional' in publicApi).toBe(false);
    expect('useTrimPreviewOptional' in publicApi).toBe(false);
    expect('useTrimPreviewPeaksOptional' in publicApi).toBe(false);
    expect('useRecordingTrack' in publicApi).toBe(false);
  });

  it('the trim preview readers are null outside a provider', () => {
    const Reader: React.FC = () => {
      values.trimPreview = useTrimPreviewOptional();
      values.trimPreviewPeaks = useTrimPreviewPeaksOptional();
      return null;
    };
    render(<Reader />);
    expect(values.trimPreview).toBeNull();
    expect(values.trimPreviewPeaks).toBeNull();
  });

  it.each(THROWING_HOOK_NAMES)('the %s hook throws outside the provider, naming itself', (name) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Reader: React.FC = () => {
      HOOKS[name]();
      return null;
    };
    // A hook both providers serve names both (#688).
    const provider = SHARED_HOOKS.includes(name)
      ? 'WebAudioProvider or MediaElementProvider'
      : 'WebAudioProvider';
    let message: string | null = null;
    try {
      render(<Reader />);
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toBe(`${HOOKS[name].name} must be used within ${provider}`);
  });
});
