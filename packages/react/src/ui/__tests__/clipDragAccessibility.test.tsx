// @vitest-environment jsdom
//
// What a clip's drag parts say to assistive technology (#1112). No package
// registers a keyboard sensor, so no part may announce dnd-kit's keyboard
// instructions, and nothing may be a button without a name:
// - the container is never dnd-kit's activator (it held the header and the
//   trim handles, and was a nameless `role="button"`);
// - the header and the trim handles are for the pointer only: no role and no
//   Tab stop, whatever drag provider the clip is under (the box is the clip's
//   option, `clipOption.test.tsx`; #1113).
//
// dnd-kit's Accessibility plugin writes its attributes a frame after the
// elements register, and only where the attribute is missing. The tests
// under it first wait for the plugin to have written to an element the clip
// leaves to it (a control), so an absence they assert is not vacuous.
import '../../__tests__/jsdom-polyfills'; // must be first
import React from 'react';
import { render, cleanup, waitFor } from '@testing-library/react';
import { describe, it, expect, afterEach } from 'vitest';
import { DragDropProvider, useDraggable } from '@dnd-kit/react';
import { Accessibility, DragDropManager } from '@dnd-kit/dom';
import type { Plugins } from '@dnd-kit/abstract';
import { Clip } from '../components/Clip';
import { evenTime } from './helpers/evenTime';

afterEach(cleanup);

const withoutAccessibility = (defaults: Plugins): Plugins =>
  defaults.filter((plugin) => plugin !== Accessibility);

interface ClipOptions {
  id: string;
  showHeader?: boolean;
  isPlaceholder?: boolean;
}

function clip({ id, showHeader = true, isPlaceholder = false }: ClipOptions) {
  return (
    <Clip
      key={id}
      clipId={id}
      trackId="t1"
      trackIndex={0}
      clipIndex={0}
      name={`Clip ${id}`}
      startSample={0}
      durationSamples={48000}
      axis={evenTime(100)}
      showHeader={showHeader}
      isPlaceholder={isPlaceholder}
    />
  );
}

function parts(root: ParentNode, id: string) {
  const header = root.querySelector(
    `[data-clip-id="${id}"]:not([data-boundary-edge])`
  ) as HTMLElement | null;
  return {
    container: header?.closest('[data-clip-container]') as HTMLElement | null,
    header,
    handles: [
      ...root.querySelectorAll(`[data-boundary-edge][data-clip-id="${id}"]`),
    ] as HTMLElement[],
  };
}

/** A draggable of the provider the clip is under, all left to dnd-kit. */
const Control: React.FC<{ id?: string }> = ({ id = 'control' }) => {
  const { ref } = useDraggable({ id });
  return <div ref={ref} data-control={id} />;
};
const control = (root: ParentNode, id = 'control') =>
  root.querySelector(`[data-control="${id}"]`) as HTMLElement;

/** The plugin has written its description to the control: its other writes are done too. */
async function pluginHasRun(element: HTMLElement) {
  await waitFor(() => expect(element.getAttribute('aria-describedby')).toMatch(/^dnd-kit/));
}

const DND_KIT_ATTRIBUTES = [
  'role',
  'tabindex',
  'aria-roledescription',
  'aria-describedby',
  'aria-pressed',
];

function expectNoActivatorAttributes(element: HTMLElement) {
  for (const name of DND_KIT_ATTRIBUTES) {
    expect(element.hasAttribute(name), `${name} on the clip container`).toBe(false);
  }
}

function expectPointerOnly(part: HTMLElement) {
  expect(part.getAttribute('tabindex')).toBe('-1');
  expect(part.getAttribute('role')).toBe('none');
  expect(part.getAttribute('aria-roledescription')).toBe('');
  expect(part.getAttribute('aria-describedby')).toBe('');
  expect(part.hasAttribute('aria-pressed')).toBe(false);
}

function expectPointerOnlyHandle(handle: HTMLElement) {
  expectPointerOnly(handle);
  expect(handle.getAttribute('aria-hidden')).toBe('true');
}

describe('a clip under a drag provider that keeps dnd-kit’s Accessibility plugin', () => {
  it('the header and the trim handles get no role and no Tab stop from it', async () => {
    const view = render(
      <DragDropProvider manager={new DragDropManager()}>
        {clip({ id: 'a' })}
        <Control />
      </DragDropProvider>
    );
    const { header, handles } = parts(view.container, 'a');
    await pluginHasRun(control(view.container));
    expectPointerOnly(header!);
    expect(handles).toHaveLength(2);
    handles.forEach(expectPointerOnlyHandle);
  });

  it('the container of a clip with a header is not an activator', async () => {
    const view = render(
      <DragDropProvider manager={new DragDropManager()}>
        {clip({ id: 'a' })}
        <Control />
      </DragDropProvider>
    );
    const { container } = parts(view.container, 'a');
    await pluginHasRun(control(view.container));
    expectNoActivatorAttributes(container!);
  });

  it('the container of a clip without a header is not an activator', async () => {
    const view = render(
      <DragDropProvider manager={new DragDropManager()}>
        <Control />
        {clip({ id: 'bare', showHeader: false })}
      </DragDropProvider>
    );
    await pluginHasRun(control(view.container));
    const containers = [...view.container.querySelectorAll('[data-clip-container]')];
    expect(containers).toHaveLength(1);
    expectNoActivatorAttributes(containers[0] as HTMLElement);
  });

  it('the container of a clip that was a placeholder is not left an activator when it loads', async () => {
    const manager = new DragDropManager();
    const view = render(
      <DragDropProvider manager={manager}>
        <Control />
        {clip({ id: 'a', isPlaceholder: true })}
      </DragDropProvider>
    );
    await pluginHasRun(control(view.container));
    const loading = view.container.querySelector('[data-clip-container]') as HTMLElement;
    expectNoActivatorAttributes(loading);

    view.rerender(
      <DragDropProvider manager={manager}>
        <Control />
        {clip({ id: 'a' })}
        <Control id="late" />
      </DragDropProvider>
    );
    const { container } = parts(view.container, 'a');
    // Mounted with the change: the plugin has run after it.
    await pluginHasRun(control(view.container, 'late'));
    expect(container).toBe(loading);
    expectNoActivatorAttributes(container!);
  });

  it('the container of a clip whose dragging is turned off does not become an activator', async () => {
    const manager = new DragDropManager();
    const tree = (dragOff: boolean, extra?: React.ReactNode) => (
      <DragDropProvider manager={manager}>
        <Clip
          clipId="a"
          trackId="t1"
          trackIndex={0}
          clipIndex={0}
          name="Clip a"
          startSample={0}
          durationSamples={48000}
          axis={evenTime(100)}
          showHeader
          disableHeaderDrag={dragOff}
        />
        {extra}
      </DragDropProvider>
    );
    const view = render(tree(false, <Control />));
    const { container } = parts(view.container, 'a');
    await pluginHasRun(control(view.container));

    // A draggable mounted with the change: the plugin has run after it once its
    // description is there.
    view.rerender(tree(true, <Control key="late" id="late" />));
    await pluginHasRun(control(view.container, 'late'));
    expect(view.container.querySelector('[data-clip-id="a"]')).toBeNull();
    expectNoActivatorAttributes(container!);
  });
});

describe('a clip under a drag provider without the Accessibility plugin', () => {
  it('the header and the handles are for the pointer only', async () => {
    const view = render(
      <DragDropProvider plugins={withoutAccessibility}>{clip({ id: 'a' })}</DragDropProvider>
    );
    const { header, handles } = parts(view.container, 'a');
    expect(header!.textContent).toBe('Clip a');
    // A frame for anything that would write late.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expectPointerOnly(header!);
    handles.forEach(expectPointerOnlyHandle);
  });

  it('a press on a trim handle does not move focus to it', () => {
    const view = render(
      <DragDropProvider plugins={withoutAccessibility}>{clip({ id: 'a' })}</DragDropProvider>
    );
    const { handles } = parts(view.container, 'a');
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    handles[0].dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
  });
});

/**
 * A draggable with no provider: it registers with dnd-kit's default manager,
 * whose Accessibility plugin writes its description to it a frame later.
 */
const DefaultManagerControl: React.FC = () => {
  const { ref } = useDraggable({ id: 'default-manager-control' });
  return <div ref={ref} data-control />;
};

describe('a clip with no drag provider above it (#1112)', () => {
  it("hands no part to dnd-kit's default manager", async () => {
    const view = render(
      <>
        <DefaultManagerControl />
        {clip({ id: 'a' })}
        {clip({ id: 'bare', showHeader: false })}
      </>
    );
    await pluginHasRun(view.container.querySelector('[data-control]') as HTMLElement);
    const { container, header, handles } = parts(view.container, 'a');
    expectPointerOnly(header!);
    expect(header!.hasAttribute('aria-grabbed')).toBe(false);
    handles.forEach((handle) => expect(handle.hasAttribute('aria-grabbed')).toBe(false));
    expectNoActivatorAttributes(container!);
    const containers = view.container.querySelectorAll('[data-clip-container]');
    expectNoActivatorAttributes(containers[containers.length - 1] as HTMLElement);
  });

  it('hands its parts over under a provider mounted in the same commit', async () => {
    const manager = new DragDropManager();
    const view = render(<DragDropProvider manager={manager}>{clip({ id: 'a' })}</DragDropProvider>);
    const { container, header, handles } = parts(view.container, 'a');
    await waitFor(() => {
      const move = manager.registry.draggables.get('clip/t1/a');
      expect(move?.element).toBe(container);
      expect(move?.handle).toBe(header);
      expect(manager.registry.draggables.get('clip-boundary-left/t1/a')?.element).toBe(handles[0]);
      expect(manager.registry.draggables.get('clip-boundary-right/t1/a')?.element).toBe(handles[1]);
    });
  });
});
