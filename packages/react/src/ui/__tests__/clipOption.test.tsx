// @vitest-environment jsdom
//
// A clip as an option of the list of clips (#1113): its box has the role, the
// name, the Tab stop and the focus; the header and the trim handles in it are
// for the pointer only, and a press on one puts the focus on the box.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { FOCUSED_CLIP_NAME_SHIFT } from '@waveform-playlist/core';
import { DragDropProvider } from '@dnd-kit/react';
import { ThemeProvider } from 'styled-components';
import { Clip, type ClipProps } from '../components/Clip';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';
import { evenTime } from './helpers/evenTime';

afterEach(cleanup);

type ClipOption = NonNullable<ClipProps['option']>;

const OPTION: ClipOption = {
  label: 'Kick 0:00.000–0:01.000',
  isSelected: false,
  tabIndex: -1,
};

function mount(option: ClipOption | undefined, theme: Partial<WaveformTheme> = {}) {
  const view = render(
    <ThemeProvider theme={{ ...defaultTheme, ...theme }}>
      <DragDropProvider plugins={[]}>
        <Clip
          clipId="a"
          trackId="t1"
          trackIndex={0}
          clipIndex={0}
          name="Kick"
          startSample={0}
          durationSamples={48000}
          axis={evenTime(100)}
          showHeader
          option={option}
        />
      </DragDropProvider>
    </ThemeProvider>
  );
  const root = view.container;
  return {
    box: root.querySelector('[data-clip-container]') as HTMLElement,
    header: root.querySelector('[data-clip-id]:not([data-boundary-edge])') as HTMLElement,
    handle: root.querySelector('[data-boundary-edge="left"]') as HTMLElement,
  };
}

describe('a clip that is an option', () => {
  it('has the role, the name, the state and the Tab stop on its box', () => {
    const { box } = mount({ ...OPTION, isSelected: true, tabIndex: 0 });
    expect(box.getAttribute('role')).toBe('option');
    expect(box.getAttribute('aria-label')).toBe('Kick 0:00.000–0:01.000');
    expect(box.getAttribute('aria-selected')).toBe('true');
    expect(box.tabIndex).toBe(0);
    expect(box.dataset.clipOption).toBe('a');
  });

  it('is not selected and no Tab stop when the list says so', () => {
    const { box } = mount(OPTION);
    expect(box.getAttribute('aria-selected')).toBe('false');
    expect(box.getAttribute('tabindex')).toBe('-1');
  });

  it('leaves its header and its handles out of the accessibility tree and the Tab order', () => {
    const { header, handle } = mount(OPTION);
    for (const part of [header, handle]) {
      expect(part.getAttribute('role')).toBe('none');
      expect(part.getAttribute('tabindex')).toBe('-1');
      expect(part.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it.each(['header', 'handle'] as const)('has the focus after a press on its %s', (name) => {
    const parts = mount(OPTION);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    fireEvent(parts[name], press);
    expect(document.activeElement).toBe(parts.box);
    // Else the browser would focus the part itself.
    expect(press.defaultPrevented).toBe(true);
  });

  it('keeps the focus where it is on a press of another button', () => {
    const { box, header } = mount(OPTION);
    fireEvent.mouseDown(header, { button: 2 });
    expect(document.activeElement).not.toBe(box);
  });
});

describe('a clip that is no option', () => {
  it('has no role and no Tab stop, and its header is read', () => {
    const { box, header } = mount(undefined);
    for (const name of ['role', 'tabindex', 'aria-label', 'aria-selected', 'data-clip-option']) {
      expect(box.hasAttribute(name), name).toBe(false);
    }
    expect(header.hasAttribute('aria-hidden')).toBe(false);
    expect(header.getAttribute('tabindex')).toBe('-1');
  });
});

describe('the mark of the selected clip', () => {
  const markOf = (box: HTMLElement) => box.querySelector('[data-selected-clip-mark]');
  const colourOf = (theme: Partial<WaveformTheme>) =>
    getComputedStyle(markOf(mount({ ...OPTION, isSelected: true }, theme).box)!).borderTopColor;

  it('is drawn on the selected clip only', () => {
    expect(markOf(mount(OPTION).box)).toBeNull();
    cleanup();
    expect(markOf(mount({ ...OPTION, isSelected: true }).box)).not.toBeNull();
  });

  it("is the theme's selectedClipIndicatorColor, else the selected track's mark", () => {
    expect(colourOf({ selectedClipIndicatorColor: '#123456' })).toBe('rgb(18, 52, 86)');
    cleanup();
    expect(colourOf({ selectedTrackIndicatorColor: '#654321' })).toBe('rgb(101, 67, 33)');
    cleanup();
    expect(colourOf({ selectedTrackIndicatorColor: undefined })).toBe('rgb(0, 53, 122)');
  });
});

describe('the focus ring of a clip', () => {
  it("is inside the selected clip's mark, and is wider than a clip too narrow for it", () => {
    mount({ ...OPTION, isSelected: true });
    const css = [...document.querySelectorAll('style')]
      .map((style) => style.textContent ?? '')
      .join('\n');
    const insets = [...css.matchAll(/inset:\s*(\d+)px min\(\1px,\s*50% - ([34])px\)/g)];
    // The track's line and the mark: 2 + 2, and 2 + 5 in forced colours.
    expect(insets.map((each) => [each[1], each[2]])).toEqual([
      ['4', '4'],
      ['7', '3'],
    ]);
  });

  it("moves the clip's name off the ring", () => {
    const { box } = mount({ ...OPTION, isSelected: true, tabIndex: 0 });
    const name = box.querySelector('[data-clip-name]') as HTMLElement;
    expect(name.textContent).toBe('Kick');
    // Read from the rules: jsdom does not apply this one.
    const css = [...document.querySelectorAll('style')]
      .map((style) => style.textContent ?? '')
      .join('\n');
    expect(css).toMatch(
      new RegExp(
        String.raw`:focus-visible \[data-clip-name\]\s*\{\s*transform:\s*translateY\(${FOCUSED_CLIP_NAME_SHIFT}px\)`
      )
    );
  });
});
