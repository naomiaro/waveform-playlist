// @vitest-environment jsdom
//
// #686: nothing on the annotation path is a fixed value. A click on a default
// row chooses the annotation (not while a field of it is being edited, not on
// an action button); and the colour of the active row is a theme key. (The
// checkboxes are in annotationControls.test.tsx.)
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { ThemeProvider, type DefaultTheme } from 'styled-components';
import { describe, it, expect, afterEach, vi } from 'vitest';
import type { AnnotationData } from '@waveform-playlist/core';
import { AnnotationText } from '../components/AnnotationText';
import { createAnnotationStore } from '@waveform-playlist/core';
import { DragDropProvider } from '@dnd-kit/react';
import { AnnotationBox } from '../components/AnnotationBox';

const ANNOTATIONS: AnnotationData[] = [
  { id: 'a', start: 0, end: 1, lines: ['first'] },
  { id: 'b', start: 1, end: 2, lines: ['second'] },
];

afterEach(() => {
  cleanup();
});

describe('a click on a default row of the list (#686)', () => {
  it('chooses the annotation', () => {
    const onClick = vi.fn();
    const { getByText } = render(
      <AnnotationText annotations={ANNOTATIONS} onAnnotationClick={onClick} />
    );
    fireEvent.click(getByText('second'));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(onClick).toHaveBeenCalledWith(ANNOTATIONS[1]);
    // The time range is part of the row too.
    fireEvent.click(getByText('0:00.000 - 0:01.000'));
    expect(onClick).toHaveBeenLastCalledWith(ANNOTATIONS[0]);
  });

  it('Ctrl+click on a Mac, which opens the context menu, chooses nothing, in the list and on a box', () => {
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    const onClick = vi.fn();
    const { getByText, getByRole } = render(
      <>
        <AnnotationText annotations={ANNOTATIONS} onAnnotationClick={onClick} />
        <DragDropProvider>
          <AnnotationBox
            annotationId="a"
            annotationIndex={0}
            startPosition={10}
            endPosition={50}
            onClick={onClick}
          />
        </DragDropProvider>
      </>
    );
    fireEvent.click(getByText('second'), { ctrlKey: true });
    fireEvent.click(getByRole('option'), { ctrlKey: true });
    expect(onClick).not.toHaveBeenCalled();
    platform.mockReturnValue('Win32');
    fireEvent.click(getByText('second'), { ctrlKey: true });
    fireEvent.click(getByRole('option'), { ctrlKey: true });
    expect(onClick).toHaveBeenCalledTimes(2);
    platform.mockRestore();
  });

  it('does not choose it from a field that is being edited', () => {
    const onClick = vi.fn();
    const { getByText } = render(
      <AnnotationText
        annotations={ANNOTATIONS}
        editable
        store={createAnnotationStore(ANNOTATIONS)}
        onAnnotationClick={onClick}
      />
    );
    fireEvent.click(getByText('second')); // the text field
    fireEvent.click(getByText('b')); // the id field
    expect(onClick).not.toHaveBeenCalled();
    // Outside the two fields the row still answers.
    fireEvent.click(getByText('0:01.000 - 0:02.000'));
    expect(onClick).toHaveBeenCalledWith(ANNOTATIONS[1]);
  });

  it('does not choose it from an action button', () => {
    const onClick = vi.fn();
    const action = vi.fn();
    const { getAllByTitle } = render(
      <AnnotationText
        annotations={ANNOTATIONS}
        editable
        controls={[{ text: 'x', title: 'Remove', action }]}
        onAnnotationClick={onClick}
        store={createAnnotationStore(ANNOTATIONS)}
      />
    );
    fireEvent.click(getAllByTitle('Remove')[1]);
    expect(action).toHaveBeenCalledTimes(1);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('the colour of the active row (#686)', () => {
  const activeRow = (container: HTMLElement) =>
    container.querySelector('[role="gridcell"][aria-selected="true"]') as HTMLElement;

  it('is #ff9800 without a theme', () => {
    const { container } = render(
      <AnnotationText annotations={ANNOTATIONS} activeAnnotationId="a" />
    );
    expect(getComputedStyle(activeRow(container)).borderLeftColor).toBe('rgb(255, 152, 0)');
  });

  it("is the theme's annotationTextItemActiveColor", () => {
    const { container } = render(
      <ThemeProvider theme={{ annotationTextItemActiveColor: 'rgb(1, 2, 3)' } as DefaultTheme}>
        <AnnotationText annotations={ANNOTATIONS} activeAnnotationId="a" />
      </ThemeProvider>
    );
    expect(getComputedStyle(activeRow(container)).borderLeftColor).toBe('rgb(1, 2, 3)');
  });
});

describe('the focus ring of a text field and a button in a row', () => {
  it("is 3 px in the theme's text colour, as every control's", () => {
    const { container } = render(
      <ThemeProvider theme={{ textColor: 'rgb(1, 2, 3)' } as DefaultTheme}>
        <AnnotationText
          annotations={ANNOTATIONS}
          editable
          controls={[{ title: 'Remove', text: 'x', action: () => undefined }]}
          store={createAnnotationStore(ANNOTATIONS)}
        />
      </ThemeProvider>
    );
    const fields = [...container.querySelectorAll<HTMLElement>('[contenteditable="true"], button')];
    expect(new Set(fields.map((field) => field.tagName)).size).toBe(3);
    for (const field of fields) {
      field.focus();
      expect(document.activeElement).toBe(field);
      // jsdom keeps the shorthand as written.
      expect(getComputedStyle(field).outline).toBe('3px solid rgb(1, 2, 3)');
    }
  });
});

describe('the colours of a box come from its colour prop (#686)', () => {
  // jsdom does not compute `color-mix`, so the rule itself is read.
  const rules = () =>
    [...document.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n') +
    [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
      .join('\n');

  it('the border of a box, and the glow of the active one', () => {
    render(
      <DragDropProvider>
        <AnnotationBox
          annotationId="a"
          annotationIndex={0}
          startPosition={0}
          endPosition={50}
          color="rgb(4, 5, 6)"
          isActive
        />
        <AnnotationBox
          annotationId="b"
          annotationIndex={1}
          startPosition={50}
          endPosition={90}
          color="rgb(4, 5, 6)"
        />
      </DragDropProvider>
    );
    const css = rules();
    expect(css).toContain('color-mix(in srgb, rgb(4, 5, 6) 40%, transparent)');
    expect(css).toContain('color-mix(in srgb, rgb(4, 5, 6) 20%, transparent)');
    expect(css).toMatch(/border:\s*2px solid rgb\(4, 5, 6\)/);
  });
});

describe('the options an action is called with (#686)', () => {
  it('are the latest ones, and a change of them renders no row', () => {
    const rendered: string[] = [];
    const action = vi.fn();
    const controls = [{ text: 'x', title: 'Act', action }];
    const store = createAnnotationStore(ANNOTATIONS);
    const renderItem = ({ annotation }: { annotation: AnnotationData }) => {
      rendered.push(annotation.id);
      return <span>{annotation.id}</span>;
    };
    const ui = (config: { linkEndpoints: boolean; continuousPlay: boolean }, custom: boolean) => (
      <AnnotationText
        annotations={ANNOTATIONS}
        editable
        controls={controls}
        annotationListConfig={config}
        store={store}
        renderAnnotationItem={custom ? renderItem : undefined}
      />
    );
    // With counting rows: a new options object renders none of them.
    const counted = render(ui({ linkEndpoints: false, continuousPlay: false }, true));
    rendered.length = 0;
    counted.rerender(ui({ linkEndpoints: true, continuousPlay: false }, true));
    expect(rendered).toEqual([]);
    counted.unmount();

    // With the default rows: the action gets the options of the latest render.
    const view = render(ui({ linkEndpoints: false, continuousPlay: false }, false));
    view.rerender(ui({ linkEndpoints: true, continuousPlay: true }, false));
    fireEvent.click(view.getAllByTitle('Act')[0]);
    expect(action).toHaveBeenCalledTimes(1);
    expect(action.mock.calls[0][3]).toEqual({ linkEndpoints: true, continuousPlay: true });
  });
});
