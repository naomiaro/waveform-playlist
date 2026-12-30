// @vitest-environment jsdom
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { act, cleanup, screen, within } from '@testing-library/react';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { renderWithArrangement } from './helpers/arrangementProvider';
import { resetPartWarnings } from '../components/partWarnings';
import { AudioPosition, WaveformTracks, WaveformViewOptions } from '../index';
import {
  TrackMuteButton,
  TrackName,
  TrackPanSlider,
  TrackReorderGrip,
  TrackRemoveButton,
  TrackSoloButton,
  TrackVolumeSlider,
  WaveformRoot,
  WaveformTrackControls,
} from '../web-audio';

/**
 * The names and spoken values of the track controls (#1109): each names its
 * track, in dawcore's order (the word, then the track: `Mute, Vocals`), the
 * sliders speak their value, and every text can be supplied by the app.
 */

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

function makeTrack(id: string, over: Partial<ClipTrack> = {}): ClipTrack {
  const clip = { id: id + '-clip', start: 0, duration: 1, offset: 0 } as AudioClip;
  return {
    id,
    name: id === 'a' ? 'Vocals' : 'Drums',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    ...over,
  } as ClipTrack;
}

function mountControls(
  panel: React.ReactElement,
  tracks: ClipTrack[] = [makeTrack('a')],
  untitledTrack?: string
) {
  return renderWithArrangement(tracks, {
    children: (
      <WaveformViewOptions untitledTrack={untitledTrack}>
        <WaveformRoot>
          {panel}
          <WaveformTracks />
        </WaveformRoot>
      </WaveformViewOptions>
    ),
  });
}

const PIECES = (
  <WaveformTrackControls>
    <TrackName />
    <TrackMuteButton />
    <TrackSoloButton />
    <TrackVolumeSlider />
    <TrackPanSlider />
  </WaveformTrackControls>
);

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  resetPartWarnings();
});

describe('the default names', () => {
  it('name each control with its track, the visible word first', async () => {
    mountControls(PIECES, [makeTrack('a'), makeTrack('b')]);
    for (const track of ['Vocals', 'Drums']) {
      expect(await screen.findByRole('button', { name: `Mute, ${track}` })).toBeTruthy();
      expect(screen.getByRole('button', { name: `Solo, ${track}` })).toBeTruthy();
      expect(screen.getByRole('slider', { name: `Volume, ${track}` })).toBeTruthy();
      expect(screen.getByRole('slider', { name: `Pan, ${track}` })).toBeTruthy();
    }
    // The visible words stay.
    expect(screen.getByRole('button', { name: 'Mute, Vocals' }).textContent).toBe('Mute');
  });

  it('speak the volume as a percentage and the pan in words', async () => {
    mountControls(PIECES, [
      makeTrack('a', { volume: 0.75, pan: -0.3 }),
      makeTrack('b', { volume: 1, pan: 0 }),
    ]);
    const volume = await screen.findByRole('slider', { name: 'Volume, Vocals' });
    expect(volume.getAttribute('aria-valuetext')).toBe('75%');
    expect(screen.getByRole('slider', { name: 'Pan, Vocals' }).getAttribute('aria-valuetext')).toBe(
      'Left 30'
    );
    expect(screen.getByRole('slider', { name: 'Pan, Drums' }).getAttribute('aria-valuetext')).toBe(
      'Centre'
    );
  });

  it('hide the L and R beside the pan slider: the spoken value says the side', async () => {
    mountControls(PIECES);
    const pan = await screen.findByRole('slider', { name: 'Pan, Vocals' });
    const sides = Array.from(pan.parentElement!.querySelectorAll('span')).filter((s) =>
      ['L', 'R'].includes(s.textContent ?? '')
    );
    expect(sides).toHaveLength(2);
    for (const side of sides) expect(side.getAttribute('aria-hidden')).toBe('true');
  });

  it('name the remove, move and drag buttons with the track', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackRemoveButton onRemove={() => {}} />
        <TrackReorderGrip />
      </WaveformTrackControls>
    );
    const remove = await screen.findByRole('button', { name: 'Remove track Vocals' });
    expect(remove.getAttribute('title')).toBe('Remove track Vocals');
    expect(screen.getByRole('button', { name: 'Move track up Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move track down Vocals' })).toBeTruthy();
    const grip = screen.getByRole('button', { name: 'Drag to reorder track Vocals' });
    expect(grip.getAttribute('title')).toBe('Drag to reorder track Vocals');
  });
});

describe('a track with an empty name', () => {
  it('is Untitled, shown and spoken', async () => {
    mountControls(PIECES, [makeTrack('a', { name: '' })]);
    expect(await screen.findByRole('button', { name: 'Mute, Untitled' })).toBeTruthy();
    expect(screen.getByText('Untitled')).toBeTruthy();
  });

  it('takes the app word from <WaveformViewOptions untitledTrack>', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackName />
        <TrackMuteButton />
      </WaveformTrackControls>,
      [makeTrack('a', { name: '' })],
      'Sans titre'
    );
    expect(await screen.findByRole('button', { name: 'Mute, Sans titre' })).toBeTruthy();
    expect(screen.getByText('Sans titre')).toBeTruthy();
  });

  it('is Untitled for a name of only whitespace', async () => {
    mountControls(PIECES, [makeTrack('a', { name: '   ' })]);
    expect(await screen.findByRole('button', { name: 'Mute, Untitled' })).toBeTruthy();
  });

  it('keeps Untitled for an empty or blank word', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton />
      </WaveformTrackControls>,
      [makeTrack('a', { name: '' })],
      '  '
    );
    expect(await screen.findByRole('button', { name: 'Mute, Untitled' })).toBeTruthy();
  });
});

describe("the app's texts", () => {
  it('a visible word is spoken with the track', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton>Stumm</TrackMuteButton>
        <TrackSoloButton>{'  Solo!  '}</TrackSoloButton>
      </WaveformTrackControls>
    );
    const mute = await screen.findByRole('button', { name: 'Stumm, Vocals' });
    expect(mute.textContent).toBe('Stumm');
    expect(screen.getByRole('button', { name: 'Solo!, Vocals' })).toBeTruthy();
  });

  it('a visible word of text in a fragment, an array or a number is spoken', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton>
          <>Stumm</>
        </TrackMuteButton>
        <TrackSoloButton>{['Ein', 'zeln']}</TrackSoloButton>
      </WaveformTrackControls>
    );
    expect(await screen.findByRole('button', { name: 'Stumm, Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Einzeln, Vocals' }).textContent).toBe('Einzeln');
    cleanup();
    mountControls(
      <WaveformTrackControls>
        <TrackSoloButton>{0}</TrackSoloButton>
      </WaveformTrackControls>
    );
    expect(await screen.findByRole('button', { name: '0, Vocals' })).toBeTruthy();
  });

  it('a blank visible word is spoken as the English word', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton>{'   '}</TrackMuteButton>
      </WaveformTrackControls>
    );
    expect(await screen.findByRole('button', { name: 'Mute, Vocals' })).toBeTruthy();
  });

  it('a visible word that is not text is spoken as the English word, with one warning without a label', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton>
          <svg data-testid="icon" />
        </TrackMuteButton>
        <TrackSoloButton label={(name) => `Solo, ${name}`}>
          <svg />
        </TrackSoloButton>
      </WaveformTrackControls>,
      [makeTrack('a'), makeTrack('b')]
    );
    expect(await screen.findByRole('button', { name: 'Mute, Vocals' })).toBeTruthy();
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(
      messages.filter((m) => m.includes('children of <TrackMuteButton> is not text'))
    ).toHaveLength(1);
    // With a label the name is the app's: nothing to warn about.
    expect(messages.some((m) => m.includes('<TrackSoloButton>'))).toBe(false);
  });

  it('an element in an array makes the visible word not text', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton>{[<svg key="i" />, 'x']}</TrackMuteButton>
      </WaveformTrackControls>
    );
    expect(await screen.findByRole('button', { name: 'Mute, Vocals' })).toBeTruthy();
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(
      messages.filter((m) => m.includes('children of <TrackMuteButton> is not text'))
    ).toHaveLength(1);
  });

  it('a blank label beside a visible word that is not text warns too', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton label={() => ' '}>
          <svg />
        </TrackMuteButton>
      </WaveformTrackControls>
    );
    expect(await screen.findByRole('button', { name: 'Mute, Vocals' })).toBeTruthy();
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(
      messages.filter((m) => m.includes('children of <TrackMuteButton> is not text'))
    ).toHaveLength(1);
  });

  it('trims a track name and an app text, as dawcore does', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackName />
        <TrackMuteButton label={(name) => ` Stumm, ${name} `} />
        <TrackSoloButton />
      </WaveformTrackControls>,
      [makeTrack('a', { name: ' Vox ' })]
    );
    // Read the attribute: a computed name collapses the spaces either way.
    const mute = await screen.findByRole('button', { name: 'Stumm, Vox' });
    expect(mute.getAttribute('aria-label')).toBe('Stumm, Vox');
    expect(screen.getByRole('button', { name: 'Solo, Vox' }).getAttribute('aria-label')).toBe(
      'Solo, Vox'
    );
    expect(document.querySelector('[data-track-name]')?.textContent).toBe('Vox');
  });

  it('the default pieces warn about nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountControls(
      <WaveformTrackControls>
        <TrackName />
        <TrackMuteButton />
        <TrackSoloButton />
        <TrackVolumeSlider />
        <TrackPanSlider />
        <TrackRemoveButton onRemove={() => {}} />
        <TrackReorderGrip />
      </WaveformTrackControls>
    );
    await screen.findByRole('button', { name: 'Mute, Vocals' });
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.filter((m) => m.includes('track control'))).toEqual([]);
  });

  it('a label replaces the spoken name, and a format the spoken value', async () => {
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton label={(name) => `Couper ${name}`} />
        <TrackSoloButton label={(name) => `Isoler ${name}`} />
        <TrackVolumeSlider
          label={(name) => `Lautstärke ${name}`}
          formatValueText={(v) => `${v * 10} sur 10`}
        />
        <TrackPanSlider
          label={(name) => `Panorama ${name}`}
          formatValueText={(v) => (v === 0 ? 'Mitte' : String(v))}
        />
        <TrackRemoveButton onRemove={() => {}} label={(name) => `Supprimer ${name}`} />
        <TrackReorderGrip
          moveUpLabel={(name) => `Monter ${name}`}
          moveDownLabel={(name) => `Descendre ${name}`}
          dragLabel={(name) => `Glisser ${name}`}
        />
      </WaveformTrackControls>
    );
    expect(await screen.findByRole('button', { name: 'Couper Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Isoler Vocals' })).toBeTruthy();
    expect(
      screen.getByRole('slider', { name: 'Lautstärke Vocals' }).getAttribute('aria-valuetext')
    ).toBe('10 sur 10');
    expect(
      screen.getByRole('slider', { name: 'Panorama Vocals' }).getAttribute('aria-valuetext')
    ).toBe('Mitte');
    expect(screen.getByRole('button', { name: 'Supprimer Vocals' }).getAttribute('title')).toBe(
      'Supprimer Vocals'
    );
    expect(screen.getByRole('button', { name: 'Monter Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Descendre Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Glisser Vocals' })).toBeTruthy();
  });

  it('a function that throws or gives no text falls back to the default, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton
          label={() => {
            throw new Error('boom');
          }}
        />
        <TrackSoloButton label={() => ''} />
        <TrackVolumeSlider formatValueText={() => 42 as unknown as string} />
        <TrackPanSlider label={() => '   '} formatValueText={() => ''} />
        <TrackRemoveButton onRemove={() => {}} label={() => ''} />
        <TrackReorderGrip moveUpLabel={() => ''} moveDownLabel={() => ' '} dragLabel={() => ''} />
      </WaveformTrackControls>
    );
    expect(await screen.findByRole('button', { name: 'Mute, Vocals' })).toBeTruthy();
    // An empty or blank text names nothing: the default, with no warning.
    expect(screen.getByRole('button', { name: 'Solo, Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Remove track Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move track up Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Move track down Vocals' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Drag to reorder track Vocals' })).toBeTruthy();
    expect(screen.getByRole('slider', { name: 'Pan, Vocals' }).getAttribute('aria-valuetext')).toBe(
      'Centre'
    );
    expect(
      screen.getByRole('slider', { name: 'Volume, Vocals' }).getAttribute('aria-valuetext')
    ).toBe('100%');
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(
      messages.filter((m) => m.includes('label of <TrackMuteButton> threw (Error: boom)'))
    ).toHaveLength(1);
    expect(
      messages.filter((m) =>
        m.includes('formatValueText of <TrackVolumeSlider> returned number, not a string')
      )
    ).toHaveLength(1);
    expect(messages.filter((m) => m.includes('track control prop'))).toHaveLength(2);
  });

  it('warns once per piece and prop, whatever the detail; each piece for itself', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mountControls(
      <WaveformTrackControls>
        <TrackMuteButton
          label={(name) => {
            throw new Error('no ' + name);
          }}
        />
        <TrackSoloButton label={() => 1 as unknown as string} />
        <TrackVolumeSlider label={() => 1 as unknown as string} />
      </WaveformTrackControls>,
      [makeTrack('a'), makeTrack('b')]
    );
    await screen.findByRole('button', { name: 'Mute, Drums' });
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.filter((m) => m.includes('<TrackMuteButton>'))).toHaveLength(1);
    expect(messages.filter((m) => m.includes('<TrackSoloButton>'))).toHaveLength(1);
    expect(messages.filter((m) => m.includes('<TrackVolumeSlider>'))).toHaveLength(1);
  });
});

describe('<AudioPosition>', () => {
  it('is a named timer, which is not live', async () => {
    renderWithArrangement([makeTrack('a')], { children: <AudioPosition /> });
    const timer = await screen.findByRole('timer', { name: 'Audio position' });
    expect(timer.hasAttribute('aria-live')).toBe(false);
  });

  it('takes the name from the app', async () => {
    renderWithArrangement([makeTrack('a')], {
      children: <AudioPosition aria-label="Position" />,
    });
    expect(await screen.findByRole('timer', { name: 'Position' })).toBeTruthy();
  });
});

describe('two tracks', () => {
  it('give each control a name of its own', async () => {
    mountControls(PIECES, [makeTrack('a'), makeTrack('b')]);
    await screen.findByRole('button', { name: 'Mute, Vocals' });
    const controls = Array.from(document.querySelectorAll('[data-track-controls]'));
    expect(controls).toHaveLength(2);
    const names = controls.flatMap((row) =>
      [
        ...within(row as HTMLElement).getAllByRole('button'),
        ...within(row as HTMLElement).getAllByRole('slider'),
      ].map((el) => el.getAttribute('aria-label'))
    );
    expect(names).toHaveLength(8);
    expect(new Set(names).size).toBe(8);
    const vocalsRow = screen
      .getByRole('button', { name: 'Mute, Vocals' })
      .closest('[data-track-controls]') as HTMLElement;
    expect(within(vocalsRow).queryByRole('button', { name: /Drums/ })).toBeNull();
  });
});
