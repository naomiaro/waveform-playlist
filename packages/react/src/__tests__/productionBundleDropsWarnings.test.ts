// Development warnings cost nothing in a production bundle (#1033): every
// warning site is `try { if (process.env.NODE_ENV !== 'production') { … } }
// catch {}` written out, so a bundler that replaces `process.env.NODE_ENV`
// drops the branch with its message. A message behind a helper that does the
// test (`if (isDevelopmentBuild()) …`, or passed to `warnOnce()` unguarded)
// stays in the bundle: that is what this catches. Without a bundler, reading
// `process` throws and the `catch` makes it production.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { build } from 'esbuild';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { warnOnce, resetPartWarnings } from '../components/partWarnings';

const pkgRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** One piece of each development warning, from within a single string literal. */
const WARNINGS = [
  // AnnotationList
  'draws nothing without the annotation components',
  // MediaElementWaveformRoot
  'player has one track and no mixer',
  // TrackControlsColumn
  'not in the controls column',
  // TrackRows: the four markers, an unknown child, two disagreements, the grid under MediaElement
  'does nothing here: it must be a child of <WaveformTracks>',
  'ignores a child that is not <WaveformClipHeaders>',
  'and its root disagree about <WaveformClipHeaders>',
  'and its root disagree about <WaveformRecordingPreview>',
  'draws nothing under MediaElementProvider: its one clip fills the row',
  // VisualizationOverlays
  '<WaveformLoopRegion> is drawn among the tracks',
  // WaveformAnnotationBoxes
  'height> must be whole pixels from 1 to',
  // The providers' timelineAxis
  " timelineAxis> takes core's timeAxis or beatsAxis, not ",
  // WaveformViewOptions
  'waveHeight> must be whole pixels from 1 to',
  'barWidth> must be a finite number of pixels above 0',
  'barGap> must be a finite number of pixels, 0 or more',
  'progressBarWidth> must be a finite number of pixels above 0',
  'untitledTrack> must be a string: ',
  'emptyTracksHeight> must be whole pixels from 0 to',
  'timelineLabel> must be a string: ',
  // clipList
  'clipLabel> must be a string: ',
  // waveformParts
  '<WaveformTimescale> is drawn among the tracks',
  '<WaveformTimescale height> must be whole pixels from 1 to ',
  '<WaveformTrackControls width> must be a positive number of pixels',
  'inside a waveform root does nothing for that root',
  'A waveform root has more than one <WaveformTrackControls>',
  'A waveform root has more than one <WaveformTracks>',
  // TrackControlPieces: an app's text function that throws or gives no string
  'The track control prop',
  // dragOver: an onDragEnd that comes too late
  'onDragEnd was called for a drag that is not the last one ',
  // useAnnouncer: the same of announcementText
  'announcementText.',
  // useArrangementEditing
  'takes a track id since the track controls became parts',
  // arrangementIdentity
  'WebAudioProvider was given a new',
  // useEngineLifetime: a createAdapter that is new on every render
  'renders in a row, and each one builds a new engine',
  // useReadyOnce
  'play() was called before the playlist was ready',
  // useAnnotationState
  'in the store; the request is ignored',
  // givenPeaks: a clip blank at a zoom, with audio and without
  '" is blank at zooms finer than ',
  'or set regeneratePeaks to draw closer zooms',
  'It has no audio to draw them from: give it finer peaks',
  // useSelectedTrack
  'setSelectedClipId: no track holds clip "',
  // useSnapFunction
  'is not a snap value',
];

const PROVIDER_ENTRIES = [
  'src/index.tsx',
  'src/web-audio.ts',
  'src/media-element.ts',
  'src/tone-adapter.ts',
  'src/tone.ts',
].map((entry) => join(pkgRoot, entry));

/** The warnings of the `/spectrogram` entry. */
const SPECTROGRAM_WARNINGS = [
  // SpectrogramProvider
  'was registered by a second canvas while the first is registered',
];
const SPECTROGRAM_ENTRIES = [join(pkgRoot, 'src/spectrogram/index.ts')];

/** The warnings of the `/ui` entry. */
const UI_WARNINGS = [
  // MusicalTimeContext
  '120 bpm in 4/4 is drawn',
  // SegmentedVUMeter
  'does not match levels length',
  // SmartChannel
  'midiNotes are drawn only with pixelAtBeat',
];
const UI_ENTRIES = [join(pkgRoot, 'src/ui/index.tsx')];
/** The entries with no warning listed here: still read for a `typeof process` test. */
const OTHER_ENTRIES = ['src/annotations/index.ts', 'src/recording/index.ts'].map((entry) =>
  join(pkgRoot, entry)
);
/** Every entry of the package, whichever of them can reach `warnOnce` today. */
const ALL_ENTRIES = [...PROVIDER_ENTRIES, ...SPECTROGRAM_ENTRIES, ...UI_ENTRIES, ...OTHER_ENTRIES];

/** The dawcore package's warnings, from its own entry. */
const DAWCORE_WARNINGS = [
  // <daw-editor> play() before the first ready
  'play() was called before the editor was ready',
  // <daw-editor> timelineLabel and clipLabel that are not a string
  ' must be a string: ',
  // coarsePeaks: a clip blank at a zoom, with audio and without
  '" is blank at zooms finer than ',
  'or set regenerate-peaks to draw closer zooms',
  'It has no audio to draw them from: give it finer peaks',
];
const DAWCORE_ENTRIES = [join(pkgRoot, '../dawcore/src/index.ts')];

/** Core's: the other bundles leave core out, as a dependency. */
const CORE_WARNINGS = [
  // givenPeaks: a clip with nothing to draw from
  '" has no audio data or waveform data: it is drawn blank',
];
const CORE_ENTRIES = [join(pkgRoot, '../core/src/index.ts')];

async function build_(entryPoints: string[], production: boolean) {
  return build({
    entryPoints,
    bundle: true,
    write: false,
    outdir: 'out',
    format: 'esm',
    platform: 'browser',
    minify: true,
    metafile: true,
    logLevel: 'silent',
    // Given in both: esbuild defines it as production by itself when it minifies for browsers.
    define: { 'process.env.NODE_ENV': production ? '"production"' : '"development"' },
    // Every dependency stays out: only the package's own source is bundled.
    packages: 'external',
  });
}

async function bundle(production: boolean, entryPoints = PROVIDER_ENTRIES): Promise<string> {
  const result = await build_(entryPoints, production);
  return (result.outputFiles ?? []).map((file) => file.text).join('\n');
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  resetPartWarnings();
});

describe('development warnings (#1033)', () => {
  it('are in a bundle built with NODE_ENV=development (so the list is real)', async () => {
    const code = await bundle(false);
    expect(WARNINGS.filter((text) => !code.includes(text))).toEqual([]);
    const spectrogram = await bundle(false, SPECTROGRAM_ENTRIES);
    expect(SPECTROGRAM_WARNINGS.filter((text) => !spectrogram.includes(text))).toEqual([]);
    const ui = await bundle(false, UI_ENTRIES);
    expect(UI_WARNINGS.filter((text) => !ui.includes(text))).toEqual([]);
    const dawcore = await bundle(false, DAWCORE_ENTRIES);
    expect(DAWCORE_WARNINGS.filter((text) => !dawcore.includes(text))).toEqual([]);
    const core = await bundle(false, CORE_ENTRIES);
    expect(CORE_WARNINGS.filter((text) => !core.includes(text))).toEqual([]);
  });

  it('do not depend on a global `process` in a development bundle', async () => {
    // rspack (the docs site) replaces process.env.NODE_ENV in development and
    // defines no global `process`: a `typeof process` test there is false and
    // switches the warnings off.
    const entries = [
      PROVIDER_ENTRIES,
      CORE_ENTRIES,
      [join(pkgRoot, '../engine/src/index.ts')],
      SPECTROGRAM_ENTRIES,
      UI_ENTRIES,
      OTHER_ENTRIES,
      DAWCORE_ENTRIES,
    ];
    for (const entryPoints of entries) {
      expect(await bundle(false, entryPoints)).not.toMatch(/typeof process/);
    }
  });

  it('leave no call of warnOnce in a production bundle (every caller is guarded)', async () => {
    // Unlike the list above, this finds a new warning nobody added to it: an
    // unguarded warnOnce() call keeps partWarnings.ts, and its text, in the bundle.
    const result = await build_(ALL_ENTRIES, true);
    const bytes = Object.values(result.metafile?.outputs ?? {}).flatMap((output) =>
      Object.entries(output.inputs)
        .filter(([path]) => path.endsWith('partWarnings.ts'))
        .map(([, input]) => input.bytesInOutput)
    );
    expect(bytes.filter((n) => n > 0)).toEqual([]);
    const development = await build_(ALL_ENTRIES, false);
    const inDevelopment = Object.values(development.metafile?.outputs ?? {}).some((output) =>
      Object.entries(output.inputs).some(
        ([path, input]) => path.endsWith('partWarnings.ts') && input.bytesInOutput > 0
      )
    );
    expect(inDevelopment).toBe(true);
  });

  it('are dropped from a minified bundle built with NODE_ENV=production', async () => {
    const code = await bundle(true);
    expect(WARNINGS.filter((text) => code.includes(text))).toEqual([]);
    const spectrogram = await bundle(true, SPECTROGRAM_ENTRIES);
    expect(SPECTROGRAM_WARNINGS.filter((text) => spectrogram.includes(text))).toEqual([]);
    const ui = await bundle(true, UI_ENTRIES);
    expect(UI_WARNINGS.filter((text) => ui.includes(text))).toEqual([]);
    const dawcore = await bundle(true, DAWCORE_ENTRIES);
    expect(DAWCORE_WARNINGS.filter((text) => dawcore.includes(text))).toEqual([]);
    const core = await bundle(true, CORE_ENTRIES);
    expect(CORE_WARNINGS.filter((text) => core.includes(text))).toEqual([]);
  });

  it('print nothing, and throw nothing, where there is no `process` at all (no bundler)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('process', undefined);
    expect(() => warnOnce('a warning')).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });

  it('print nothing, and throw nothing, where `process` has no `env`', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('process', {});
    expect(() => warnOnce('a warning')).not.toThrow();
    expect(warn).not.toHaveBeenCalled();
  });
});
