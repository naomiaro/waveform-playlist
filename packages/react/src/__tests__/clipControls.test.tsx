// @vitest-environment jsdom
//
// The clip panel under the real provider (#1113): what its buttons and fields
// do to the arrangement. What it draws is in `clipControlsPanel.test.tsx`.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import React from 'react';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { renderWithArrangement } from './helpers/arrangementProvider';
import { useEditorControls, useSelectedClipId } from '../contexts/providerContexts';
import { Waveform, WaveformEditor } from '../components/Waveform';
import { ClipControls } from '../components/ClipControls';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';

const clip = (id: string, start: number) =>
  ({
    id,
    name: id,
    start,
    duration: 1,
    offset: 1,
    sourceDuration: 3,
    gain: 1,
    waveformData: { sample_rate: 48000, duration: 3 } as AudioClip['waveformData'],
  }) satisfies AudioClip;
const TRACK = {
  id: 'one',
  name: 'One',
  kind: 'audio',
  clips: [clip('a', 1), clip('b', 4)],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
} satisfies ClipTrack;

let controls: ReturnType<typeof useEditorControls>;
let selectedClipId: string | null;
const Probe: React.FC = () => {
  controls = useEditorControls();
  selectedClipId = useSelectedClipId().selectedClipId;
  return null;
};

async function mount(view: React.ReactNode) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const rendered = renderWithArrangement([TRACK], {
    samplesPerPixel: 480,
    zoomLevels: [480],
    children: (
      <>
        <Probe />
        {view}
      </>
    ),
  });
  await act(async () => {});
  return rendered;
}
const editor = (
  <ClipInteractionProvider snap="second">
    <WaveformEditor />
  </ClipInteractionProvider>
);
const panel = () => screen.queryByRole('group', { name: /^Selected clip/ });
const click = (name: string) => {
  const button = screen.getByRole('button', { name });
  button.focus();
  fireEvent.click(button);
  return button;
};

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe('<ClipControls>', () => {
  it('moves and trims the selected clip by the snap, one undo step a press', async () => {
    const { arrangement } = await mount(editor);
    act(() => controls.setSelectedClipId('a'));
    const first = () => {
      const [{ start, duration }] = arrangement.getTracks()[0].clips;
      return [start, duration];
    };
    click('Move later');
    expect(first()).toEqual([2, 1]);
    click('Trim end later');
    expect(first()).toEqual([2, 2]);
    act(() => void arrangement.undo());
    expect(first()).toEqual([2, 1]);
    fireEvent.change(screen.getByLabelText('Start'), { target: { value: '0:00.250' } });
    fireEvent.keyDown(screen.getByLabelText('Start'), { key: 'Enter' });
    expect(first()).toEqual([0.25, 1]);
  });

  it('removes the clip, keeps the focus and has no clip then', async () => {
    const { arrangement } = await mount(editor);
    act(() => controls.setSelectedClipId('a'));
    const button = click('Remove clip');
    expect(arrangement.getTracks()[0].clips.map(({ id }) => id)).toEqual(['b']);
    expect(document.activeElement).toBe(button);
    expect(selectedClipId).toBeNull();
    expect(button.getAttribute('aria-disabled')).toBe('true');
  });

  it('is below the tracks of <WaveformEditor> while its clips can be dragged', async () => {
    await mount(editor);
    const view = document.querySelector('[data-waveform-state]')!;
    expect(view.compareDocumentPosition(panel()!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await act(async () => cleanup());
    await mount(<WaveformEditor />);
    expect(panel()).toBeNull();
    await act(async () => cleanup());
    await mount(
      <ClipInteractionProvider>
        <Waveform />
      </ClipInteractionProvider>
    );
    expect(panel()).toBeNull();
  });

  it("takes the app's words", async () => {
    await mount(<ClipControls text={{ removeClip: 'Clip entfernen' }} />);
    expect(screen.getByRole('button', { name: 'Clip entfernen' })).not.toBeNull();
  });
});
