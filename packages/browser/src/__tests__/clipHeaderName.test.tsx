// @vitest-environment jsdom
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { act, cleanup, screen, waitFor } from '@testing-library/react';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { neverLoads, renderWithArrangement } from './helpers/arrangementProvider';
import { resetPartWarnings } from '../components/partWarnings';
import { WaveformClipHeaders, WaveformTracks, WaveformViewOptions } from '../index';
import { TrackMuteButton, WaveformRoot, WaveformTrackControls } from '../web-audio';

/**
 * The name in a clip's header (#1168), as `<daw-editor clip-headers>` draws
 * it: the clip's name, else its track's name, else the untitled word
 * (`<WaveformViewOptions untitledTrack>`, default `Untitled`).
 */

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

function makeTrack(trackName: string, clipName?: string, over: Partial<AudioClip> = {}): ClipTrack {
  const clip = { id: 'c1', start: 0, duration: 1, offset: 0, name: clipName, ...over } as AudioClip;
  return {
    kind: 'audio',
    id: 't1',
    name: trackName,
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

const VIEW = (
  <WaveformRoot>
    <WaveformTrackControls>
      <TrackMuteButton />
    </WaveformTrackControls>
    <WaveformTracks>
      <WaveformClipHeaders />
    </WaveformTracks>
  </WaveformRoot>
);

function mount(track: ClipTrack, view: React.ReactElement = VIEW) {
  return renderWithArrangement([track], { children: view, loadSource: neverLoads });
}

/** The text of the one clip header in the page (its name has a tooltip of the same text). */
async function headerText(): Promise<string> {
  const span = await waitFor(() => {
    const found = document.querySelector<HTMLSpanElement>('span[title]');
    expect(found).not.toBeNull();
    return found!;
  });
  expect(span.title).toBe(span.textContent);
  return span.textContent ?? '';
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  resetPartWarnings();
});

describe('a clip header shows', () => {
  it("the clip's name", async () => {
    mount(makeTrack('Vocals', 'Take 2'));
    expect(await headerText()).toBe('Take 2');
  });

  it("the clip's name, trimmed", async () => {
    mount(makeTrack('Vocals', '  Take 2 '));
    expect(await headerText()).toBe('Take 2');
  });

  it("the track's name for an unnamed clip", async () => {
    mount(makeTrack('Vocals'));
    expect(await headerText()).toBe('Vocals');
  });

  it("the track's name for a clip named only whitespace", async () => {
    mount(makeTrack('Vocals', '   '));
    expect(await headerText()).toBe('Vocals');
  });

  it('Untitled for an unnamed clip on a track with an empty or blank name', async () => {
    mount(makeTrack(''));
    expect(await headerText()).toBe('Untitled');
    await act(async () => {
      cleanup();
    });
    mount(makeTrack('   '));
    expect(await headerText()).toBe('Untitled');
  });

  it('the new name after the clip is renamed', async () => {
    const track = makeTrack('Vocals', 'Take 2');
    const view = mount(track);
    expect(await headerText()).toBe('Take 2');
    await act(async () => {
      view.arrangement.updateTrack('t1', {
        ...track,
        clips: [{ ...(track.clips[0] as AudioClip), name: 'Take 3' }],
      });
    });
    expect(await headerText()).toBe('Take 3');
  });

  it('the same for a clip whose audio is still loading', async () => {
    mount(makeTrack('Vocals', 'Take 2', { src: 'never.wav' } as Partial<AudioClip>));
    expect(await headerText()).toBe('Take 2');
    await act(async () => {
      cleanup();
    });
    mount(makeTrack('', undefined, { src: 'never.wav' } as Partial<AudioClip>));
    expect(await headerText()).toBe('Untitled');
  });
});

describe('<WaveformViewOptions untitledTrack>', () => {
  it('is the word of the clip headers and of the track controls', async () => {
    mount(
      makeTrack(''),
      <WaveformViewOptions untitledTrack="Sans titre">{VIEW}</WaveformViewOptions>
    );
    expect(await headerText()).toBe('Sans titre');
    expect(screen.getByRole('button', { name: 'Mute, Sans titre' })).toBeTruthy();
  });

  it('is trimmed', async () => {
    mount(
      makeTrack(''),
      <WaveformViewOptions untitledTrack="  Sans titre ">{VIEW}</WaveformViewOptions>
    );
    expect(await headerText()).toBe('Sans titre');
    expect(screen.getByRole('button', { name: 'Mute, Sans titre' })).toBeTruthy();
  });

  it('a new word after mount reaches the clip headers and the track controls', async () => {
    const view = mount(
      makeTrack(''),
      <WaveformViewOptions untitledTrack="Sans titre">{VIEW}</WaveformViewOptions>
    );
    expect(await headerText()).toBe('Sans titre');
    await act(async () => {
      view.update({
        children: <WaveformViewOptions untitledTrack="Ohne Titel">{VIEW}</WaveformViewOptions>,
      });
    });
    expect(await headerText()).toBe('Ohne Titel');
    expect(screen.getByRole('button', { name: 'Mute, Ohne Titel' })).toBeTruthy();
  });

  it('null is "not given": Untitled, with no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount(
      makeTrack(''),
      <WaveformViewOptions untitledTrack={null as unknown as string}>{VIEW}</WaveformViewOptions>
    );
    expect(await headerText()).toBe('Untitled');
    expect(warn.mock.calls.map(String).filter((m) => m.includes('untitledTrack'))).toEqual([]);
  });

  it('keeps Untitled for an empty or blank word, with no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount(makeTrack(''), <WaveformViewOptions untitledTrack="  ">{VIEW}</WaveformViewOptions>);
    expect(await headerText()).toBe('Untitled');
    expect(screen.getByRole('button', { name: 'Mute, Untitled' })).toBeTruthy();
    expect(warn.mock.calls.map(String).filter((m) => m.includes('untitledTrack'))).toEqual([]);
  });

  it('keeps Untitled for a word that is not a string, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mount(
      makeTrack(''),
      <WaveformViewOptions untitledTrack={7 as unknown as string}>{VIEW}</WaveformViewOptions>
    );
    expect(await headerText()).toBe('Untitled');
    expect(warn.mock.calls.map(String).filter((m) => m.includes('untitledTrack'))).toHaveLength(1);
  });

  it('is inherited from the one above when left out', async () => {
    mount(
      makeTrack(''),
      <WaveformViewOptions untitledTrack="Sans titre">
        <WaveformViewOptions waveHeight={60}>{VIEW}</WaveformViewOptions>
      </WaveformViewOptions>
    );
    expect(await headerText()).toBe('Sans titre');
  });
});
