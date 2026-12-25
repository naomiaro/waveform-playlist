// @vitest-environment jsdom
//
// #770: the four annotation controls have one owner. They are bound to the
// playlist provider here, in the package that draws them, and need no
// <AnnotationProvider>: every case below mounts without one.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useAnnotationOptions, useAnnotationIntegration } from '@waveform-playlist/browser';
import { WebAudioProvider, useCreateArrangement } from '@waveform-playlist/browser/web-audio';
import { MediaElementProvider } from '@waveform-playlist/browser/media-element';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import * as annotationsPackage from '../index';
import {
  ContinuousPlayCheckbox,
  LinkEndpointsCheckbox,
  EditableCheckbox,
  DownloadAnnotationsButton,
  AnnotationProvider,
} from '../index';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const ANNOTATIONS: AnnotationData[] = [
  { id: 'n1', start: 0, end: 1.5, lines: ['one'] },
  { id: 'n2', start: 1.5, end: 3, lines: ['two', 'more'] },
];

// The provider reads the rate and the length from the peak data at mount.
const MEDIA_TRACK = {
  source: 'test.mp3',
  waveformData: { sample_rate: 44100, duration: 3 },
} as never;

type Kind = 'WebAudioProvider' | 'MediaElementProvider';
type ListProp = {
  annotations?: AnnotationData[];
  editable?: boolean;
  linkEndpoints?: boolean;
  isContinuousPlay?: boolean;
};

const fakeAdapter = () =>
  ({
    audioContext: { currentTime: 0, sampleRate: 44100, state: 'running', outputLatency: 0 },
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
  }) as never;

const fakePlayout = () =>
  ({
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on() {},
    off() {},
    play() {},
    pause() {},
    stop() {},
    seekTo() {},
    setPlaybackRate() {},
    getCurrentTime: () => 0,
    dispose() {},
  }) as never;

let options: ReturnType<typeof useAnnotationOptions>;
const OptionsProbe: React.FC = () => {
  options = useAnnotationOptions();
  return null;
};

// The multitrack provider on an empty arrangement, made as an app makes it (#812).
const MultitrackProvider: React.FC<
  Omit<React.ComponentProps<typeof WebAudioProvider>, 'arrangement'>
> = (props) => {
  const arrangement = useCreateArrangement();
  return <WebAudioProvider arrangement={arrangement} {...props} />;
};

async function mount(kind: Kind, children: React.ReactNode, annotationList: ListProp = {}) {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { annotations = ANNOTATIONS, ...list } = annotationList;
  const store = createAnnotationStore(annotations);
  const view = render(
    kind === 'WebAudioProvider' ? (
      <MultitrackProvider
        sampleRate={44100}
        createAdapter={fakeAdapter}
        annotationStore={store}
        annotationList={list}
      >
        <OptionsProbe />
        {children}
      </MultitrackProvider>
    ) : (
      <MediaElementProvider
        track={MEDIA_TRACK}
        createPlayout={fakePlayout}
        annotationStore={store}
        annotationList={list}
      >
        <OptionsProbe />
        {children}
      </MediaElementProvider>
    )
  );
  await act(async () => {});
  return view;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe.each<Kind>(['WebAudioProvider', 'MediaElementProvider'])(
  'the annotation controls under %s, without <AnnotationProvider> (#770)',
  (kind) => {
    it('the three checkboxes show the provider options and set them', async () => {
      const { getByLabelText } = await mount(
        kind,
        <>
          <ContinuousPlayCheckbox />
          <LinkEndpointsCheckbox />
          <EditableCheckbox />
        </>,
        { linkEndpoints: true }
      );
      const boxes = ['Continuous Play', 'Link Endpoints', 'Editable Annotations'].map(
        (label) => getByLabelText(label) as HTMLInputElement
      );
      expect(boxes.map((box) => box.checked)).toEqual([false, true, false]);
      boxes.forEach((box) => fireEvent.click(box));
      expect(options).toEqual({
        continuousPlay: true,
        linkEndpoints: false,
        editable: true,
        shortcuts: null,
      });
      expect(boxes.map((box) => box.checked)).toEqual([true, false, true]);
    });

    it('children replace the label; className goes on the wrapper; the input classes stay', async () => {
      const { getByLabelText, queryByText, container } = await mount(
        kind,
        <>
          <ContinuousPlayCheckbox className="mine">Sans arrêt</ContinuousPlayCheckbox>
          <LinkEndpointsCheckbox>Lier</LinkEndpointsCheckbox>
          <EditableCheckbox>Modifiable</EditableCheckbox>
        </>
      );
      expect(queryByText('Continuous Play')).toBeNull();
      const continuous = getByLabelText('Sans arrêt') as HTMLInputElement;
      expect(continuous.className).toContain('continuous-play');
      expect(container.querySelector('.mine')?.contains(continuous)).toBe(true);
      expect(getByLabelText('Lier').className).toContain('link-endpoints');
      fireEvent.click(getByLabelText('Modifiable'));
      expect(options.editable).toBe(true);
    });

    it('`disabled` disables each checkbox; a click then changes nothing', async () => {
      const { getByLabelText } = await mount(
        kind,
        <>
          <ContinuousPlayCheckbox disabled />
          <LinkEndpointsCheckbox disabled />
          <EditableCheckbox disabled />
          <EditableCheckbox>Still on</EditableCheckbox>
        </>
      );
      const boxes = ['Continuous Play', 'Link Endpoints', 'Editable Annotations'].map(
        (label) => getByLabelText(label) as HTMLInputElement
      );
      expect(boxes.map((box) => box.disabled)).toEqual([true, true, true]);
      expect((getByLabelText('Still on') as HTMLInputElement).disabled).toBe(false);
      // The element's own click(), which a disabled input ignores as a real
      // click does (a dispatched synthetic event would get through in jsdom).
      act(() => boxes.forEach((box) => box.click()));
      expect(options).toEqual({
        continuousPlay: false,
        linkEndpoints: false,
        editable: false,
        shortcuts: null,
      });
      act(() => (getByLabelText('Still on') as HTMLInputElement).click());
      expect(options.editable).toBe(true);
    });

    it('`children={null}` is "not given": the default label is drawn, so the box keeps its name', async () => {
      const { getByLabelText } = await mount(
        kind,
        <>
          <ContinuousPlayCheckbox>{null}</ContinuousPlayCheckbox>
          <LinkEndpointsCheckbox>{null}</LinkEndpointsCheckbox>
          <EditableCheckbox>{null}</EditableCheckbox>
        </>
      );
      for (const label of ['Continuous Play', 'Link Endpoints', 'Editable Annotations']) {
        expect(getByLabelText(label)).toBeTruthy();
      }
    });

    it('two of one checkbox do not share an id', async () => {
      const { container } = await mount(
        kind,
        <>
          <EditableCheckbox />
          <EditableCheckbox />
        </>
      );
      const ids = [...container.querySelectorAll('input')].map((input) => input.id);
      expect(ids).toHaveLength(2);
      expect(ids[0]).not.toBe('');
      expect(new Set(ids).size).toBe(2);
    });

    it('the download button saves the provider annotations as Aeneas fragments', async () => {
      const blobs: Blob[] = [];
      const createObjectURL = vi.fn((blob: Blob) => {
        blobs.push(blob);
        return 'blob:test';
      });
      const revokeObjectURL = vi.fn();
      Object.assign(URL, { createObjectURL, revokeObjectURL });
      const downloads: string[] = [];
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement
      ) {
        downloads.push(this.download);
      });
      const { getByRole } = await mount(
        kind,
        <DownloadAnnotationsButton filename="mine.json" className="dl" />
      );
      const button = getByRole('button', { name: 'Download JSON' }) as HTMLButtonElement;
      expect(unavailable(button)).toBe(false);
      expect(button.title).toBe('Download the annotations as JSON');
      expect(button.className).toContain('dl');
      fireEvent.click(button);
      expect(downloads).toEqual(['mine.json']);
      expect(blobs).toHaveLength(1);
      expect(blobs[0].type).toBe('application/json');
      expect(JSON.parse(await blobs[0].text())).toEqual([
        { id: 'n1', begin: '0.000', end: '1.500', lines: ['one'], language: 'en' },
        { id: 'n2', begin: '1.500', end: '3.000', lines: ['two', 'more'], language: 'en' },
      ]);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
    });

    it('the download button: default filename, children as the label, `disabled`', async () => {
      const downloads: string[] = [];
      Object.assign(URL, { createObjectURL: () => 'blob:test', revokeObjectURL: () => {} });
      vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
        this: HTMLAnchorElement
      ) {
        downloads.push(this.download);
      });
      const { getByRole } = await mount(
        kind,
        <>
          <DownloadAnnotationsButton>Enregistrer</DownloadAnnotationsButton>
          <DownloadAnnotationsButton disabled>Off</DownloadAnnotationsButton>
        </>
      );
      fireEvent.click(getByRole('button', { name: 'Enregistrer' }));
      expect(downloads).toEqual(['annotations.json']);
      const off = getByRole('button', { name: 'Off' }) as HTMLButtonElement;
      expect(unavailable(off)).toBe(true);
      fireEvent.click(off);
      expect(downloads).toEqual(['annotations.json']);
    });

    it('the download button: a held Enter presses it once', async () => {
      const { getByRole } = await mount(kind, <DownloadAnnotationsButton />);
      const button = getByRole('button', { name: 'Download JSON' });
      // `false`: prevented, so the browser sends no click for it.
      expect(fireEvent.keyDown(button, { key: 'Enter' })).toBe(true);
      expect(fireEvent.keyDown(button, { key: 'Enter', repeat: true })).toBe(false);
    });

    it('the download button is unavailable, and says why, without annotations', async () => {
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
      const { getByRole } = await mount(kind, <DownloadAnnotationsButton />, { annotations: [] });
      const button = getByRole('button', { name: 'Download JSON' }) as HTMLButtonElement;
      expect(unavailable(button)).toBe(true);
      expect(button.title).toBe('No annotations to download');
      fireEvent.click(button);
      expect(click).not.toHaveBeenCalled();
      // It keeps focus, so it is dimmed through its colours, not an opacity,
      // which would fade its focus ring too (#1108).
      const unavailableRules = Array.from(document.querySelectorAll('style'))
        .map((style) => style.textContent ?? '')
        .join('\n')
        .match(/[^{}]*\[aria-disabled=['"]true['"]\][^{}]*\{[^{}]*\}/g);
      expect(unavailableRules?.length).toBeGreaterThan(0);
      // An app's content in it (an icon) is dimmed by its own opacity, at the
      // same share, in a rule with no specificity (maintainer, 2026-12-14).
      const ownRules = (unavailableRules ?? []).filter((rule) => !/>\s*\*\s*\{/.test(rule));
      expect(ownRules.length).toBeGreaterThan(0);
      for (const rule of ownRules) expect(rule).not.toMatch(/opacity/);
      const childRule = (unavailableRules ?? []).find((rule) => />\s*\*\s*\{/.test(rule));
      expect(childRule?.trim()).toMatch(/^:where\(/);
      expect(childRule).toMatch(/opacity:\s*0\.6\b/);
      // In forced colours GrayText is the dimming: the opacity is lifted.
      const forcedChildRule = (unavailableRules ?? []).find(
        (rule) => />\s*\*\s*\{/.test(rule) && /GrayText/.test(rule)
      );
      expect(forcedChildRule).toMatch(/opacity:\s*1\b/);
      // In forced colours an app's class does not make it look available.
      const css = [...document.querySelectorAll('style')].map((el) => el.textContent).join('');
      const own = [...button.classList].map((name) => css.split(`.${name}[aria-disabled='true']{`));
      expect(own.flat().map((rule) => rule.split('}')[0])).toContain(
        'color:GrayText!important;border-color:GrayText!important;'
      );
    });

    it('the download button: `title` replaces the tooltip, with and without annotations', async () => {
      const first = await mount(kind, <DownloadAnnotationsButton title="Télécharger" />);
      expect((first.getByRole('button') as HTMLButtonElement).title).toBe('Télécharger');
      first.unmount();
      const second = await mount(kind, <DownloadAnnotationsButton title="Télécharger" />, {
        annotations: [],
      });
      expect((second.getByRole('button') as HTMLButtonElement).title).toBe('Télécharger');
    });
  }
);

// Unavailable (#726): `aria-disabled="true"`, never `disabled`, so the button keeps focus.
const unavailable = (button: HTMLElement) =>
  button.getAttribute('aria-disabled') === 'true' && !(button as HTMLButtonElement).disabled;
describe('a control written for the controlled form these names had before (#770)', () => {
  // The names stayed and their props changed, so such code still imports.
  const Old = ContinuousPlayCheckbox as unknown as React.FC<{
    checked: boolean;
    onChange: (checked: boolean) => void;
  }>;

  it('under a provider: its `checked` and `onChange` are ignored, the provider option is used', async () => {
    const onChange = vi.fn();
    const { getByLabelText } = await mount('WebAudioProvider', <Old checked onChange={onChange} />);
    const box = getByLabelText('Continuous Play') as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(onChange).not.toHaveBeenCalled();
    expect(options.continuousPlay).toBe(true);
  });

  it('without a playlist provider: throws the provider hook message', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Old checked onChange={() => {}} />)).toThrow(
      /WebAudioProvider or MediaElementProvider/
    );
    expect(() => render(<DownloadAnnotationsButton />)).toThrow(
      /WebAudioProvider or MediaElementProvider/
    );
  });
});

describe('what the package exports (#770)', () => {
  it('has the bound controls and none of the removed names', () => {
    const names = Object.keys(annotationsPackage);
    expect(names).toEqual(
      expect.arrayContaining([
        'ContinuousPlayCheckbox',
        'LinkEndpointsCheckbox',
        'EditableCheckbox',
        'DownloadAnnotationsButton',
        'AnnotationBox',
        'AnnotationBoxesWrapper',
        'AnnotationText',
        'AnnotationProvider',
        'parseAeneas',
        'serializeAeneas',
      ])
    );
    for (const removed of ['Annotation', 'AnnotationsTrack', 'useAnnotationControls']) {
      expect(names).not.toContain(removed);
    }
  });

  it('<AnnotationProvider> hands browser only what its own views draw', () => {
    let keys: string[] = [];
    const Probe: React.FC = () => {
      keys = Object.keys(useAnnotationIntegration()).sort();
      return null;
    };
    render(
      <AnnotationProvider>
        <Probe />
      </AnnotationProvider>
    );
    expect(keys).toEqual([
      'AnnotationBox',
      'AnnotationBoxesWrapper',
      'AnnotationText',
      'parseAeneas',
      'serializeAeneas',
    ]);
  });
});
