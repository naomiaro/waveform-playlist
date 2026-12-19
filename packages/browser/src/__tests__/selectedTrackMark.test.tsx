// @vitest-environment jsdom
//
// #1116: the selected track has a mark that does not rest on its tint (under
// 3:1 against an unselected track): core's lines over its controls slot and
// its timeline row, core's bar at the start of the controls. A screen reader
// gets a group named after the track, `aria-current` while it is selected.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { render, act, waitFor, cleanup, screen } from '@testing-library/react';
import {
  FORCED_SELECTED_TRACK_BAR_WIDTH,
  FORCED_SYSTEM_COLORS,
  SELECTED_TRACK_BAR_WIDTH,
  SELECTED_TRACK_LINE_WIDTH,
  type ClipTrack,
} from '@waveform-playlist/core';
import {
  Playhead,
  Selection,
  darkTheme,
  defaultTheme,
  type WaveformTheme,
} from '@waveform-playlist/ui-components';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import { TestProvider } from './helpers/arrangementProvider';
import { SELECTED_TRACK_MARK_Z_INDEX } from '../components/visualizationLayout';
import { WaveformTracks, WaveformViewOptions } from '../index';
import {
  DefaultTrackControls,
  TrackRemoveButton,
  WaveformRoot,
  WaveformTrackControls,
  useEditorControls,
  useTimeline,
} from '../web-audio';

const track = (id: string, name: string) =>
  ({
    id,
    kind: 'audio',
    name,
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }) satisfies ClipTrack;

const adapter = {
  audioContext: { currentTime: 0, sampleRate: 48000, state: 'running', outputLatency: 0 },
  ppqn: 960,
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
  setTrackVolume() {},
  setTrackMute() {},
  setTrackSolo() {},
  setTrackPan() {},
  setLoop() {},
  dispose() {},
} as unknown as PlayoutAdapter;
const createAdapter = () => adapter;

let isReady = false;
let select: (id: string | null) => void;
const Probe: React.FC = () => {
  isReady = useTimeline().isReady;
  select = useEditorControls().setSelectedTrackId;
  return null;
};

async function mount(theme?: Partial<WaveformTheme>) {
  isReady = false;
  render(
    <TestProvider
      tracks={[track('a', 'Vocals'), track('b', '  ')]}
      sampleRate={48000}
      createAdapter={createAdapter}
      theme={theme}
    >
      <Probe />
      <WaveformViewOptions untitledTrack="Sans titre">
        <WaveformRoot>
          <WaveformTrackControls>
            <DefaultTrackControls />
            <TrackRemoveButton onRemove={() => {}} />
          </WaveformTrackControls>
          <WaveformTracks />
        </WaveformRoot>
      </WaveformViewOptions>
    </TestProvider>
  );
  await waitFor(() => expect(isReady).toBe(true));
}

const group = (name: string) => screen.getByRole('group', { name });
const row = (id: string) => document.querySelector(`[data-track-row][data-track-id="${id}"]`)!;
const marksIn = (el: Element) => [
  ...el.querySelectorAll<HTMLElement>('[data-selected-track-mark]'),
];

/** What styled-components wrote for `el` inside `@media (forced-colors: active)`. */
function forcedRules(el: Element): string {
  const css = [...document.querySelectorAll('style')].map((s) => s.textContent ?? '').join('\n');
  const media = /@media \(forced-colors: active\)\s*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g;
  return Array.from(css.matchAll(media), (m) => m[1])
    .flatMap((body) => Array.from(body.matchAll(/([^{}]+)\{([^{}]*)\}/g)))
    .filter(([, selector]) => [...el.classList].some((name) => selector.trim() === `.${name}`))
    .map(([, , declarations]) => declarations)
    .join(';');
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the selected track, for a screen reader', () => {
  it('each slot is a group named as the track is shown, aria-current while selected', async () => {
    await mount();
    for (const name of ['Vocals', 'Sans titre']) {
      expect(group(name).hasAttribute('aria-current')).toBe(false);
    }
    await act(async () => select('a'));
    expect(group('Vocals').getAttribute('aria-current')).toBe('true');
    expect(group('Sans titre').hasAttribute('aria-current')).toBe(false);
    await act(async () => select('b'));
    expect(group('Vocals').hasAttribute('aria-current')).toBe(false);
    expect(group('Sans titre').getAttribute('aria-current')).toBe('true');
  });
});

describe('the mark of the selected track', () => {
  it('is drawn over the controls and the row of the selected track alone', async () => {
    await mount();
    expect(marksIn(document.body)).toEqual([]);
    await act(async () => select('a'));
    expect(marksIn(group('Vocals'))).toHaveLength(1);
    expect(marksIn(row('a'))).toHaveLength(1);
    expect(marksIn(document.body)).toHaveLength(2);
  });

  it("is core's lines, with core's bar on the controls alone, and takes no pointer", async () => {
    await mount();
    await act(async () => select('a'));
    const line = `${SELECTED_TRACK_LINE_WIDTH}px`;
    const controls = getComputedStyle(marksIn(group('Vocals'))[0]);
    const timeline = getComputedStyle(marksIn(row('a'))[0]);
    for (const style of [controls, timeline]) {
      expect([style.borderTopWidth, style.borderBottomWidth]).toEqual([line, line]);
      expect(style.borderRightWidth).toBe('0px');
      expect(style.pointerEvents).toBe('none');
    }
    expect(controls.borderLeftWidth).toBe(`${SELECTED_TRACK_BAR_WIDTH}px`);
    expect(timeline.borderLeftWidth).toBe('0px');
  });

  it("is under the remove button, at the same corner: the button's focus ring is not covered", async () => {
    await mount();
    await act(async () => select('a'));
    const button = screen.getByRole('button', { name: 'Remove track Vocals' });
    const zIndex = (el: Element) => Number(getComputedStyle(el).zIndex);
    const mark = zIndex(marksIn(group('Vocals'))[0]);
    expect(mark).toBeGreaterThan(0);
    expect(zIndex(button.parentElement!)).toBeGreaterThan(mark);
  });

  it('is under the selection and the playhead', () => {
    const { container } = render(
      <>
        <Selection startPosition={0} endPosition={10} />
        <Playhead position={5} />
      </>
    );
    const zIndexes = [...container.children].map((el) => Number(getComputedStyle(el).zIndex));
    expect(zIndexes).toHaveLength(2);
    for (const zIndex of zIndexes) expect(SELECTED_TRACK_MARK_Z_INDEX).toBeLessThan(zIndex);
  });

  it.each([
    ['the default theme', undefined, defaultTheme.selectedTrackIndicatorColor],
    ['the dark theme', darkTheme, darkTheme.selectedTrackIndicatorColor],
    [
      'a theme with the key undefined',
      { selectedTrackIndicatorColor: undefined },
      defaultTheme.selectedTrackIndicatorColor,
    ],
    [
      'a theme with the key empty',
      { selectedTrackIndicatorColor: '' },
      defaultTheme.selectedTrackIndicatorColor,
    ],
    ["an app's colour", { selectedTrackIndicatorColor: '#123456' }, '#123456'],
  ] as const)('is drawn in selectedTrackIndicatorColor (%s)', async (_name, theme, colour) => {
    await mount(theme);
    await act(async () => select('a'));
    const probe = document.createElement('div');
    probe.style.color = colour!;
    for (const mark of marksIn(document.body)) {
      const style = getComputedStyle(mark);
      expect([style.borderTopColor, style.borderLeftColor]).toEqual([
        probe.style.color,
        probe.style.color,
      ]);
    }
  });

  it("in forced colours takes core's system colour, with the wider bar on the controls", async () => {
    await mount();
    await act(async () => select('a'));
    const controls = forcedRules(marksIn(group('Vocals'))[0]);
    const timeline = forcedRules(marksIn(row('a'))[0]);
    for (const rules of [controls, timeline]) {
      expect(rules).toMatch(/forced-color-adjust:\s*none/);
      expect(rules).toMatch(new RegExp(`border-color:\\s*${FORCED_SYSTEM_COLORS.selectedTrack}`));
    }
    const bar = new RegExp(`border-left-width:\\s*${FORCED_SELECTED_TRACK_BAR_WIDTH}px`);
    expect(controls).toMatch(bar);
    expect(timeline).not.toMatch(/border-left-width/);
  });
});
