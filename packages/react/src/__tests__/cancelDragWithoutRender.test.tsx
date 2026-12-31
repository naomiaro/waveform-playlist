// The renderer that ends a drag at once stands in for one stop only (#615).
import { describe, expect, it, vi } from 'vitest';
import { cancelDragWithoutRender } from '../providerInternals/useClipDragsOfView';

/** What the cancel uses of dnd-kit's manager; its `stop` ends the drag in promises, as dnd-kit's. */
function dragging() {
  const renderer = { rendering: new Promise<void>(() => {}) };
  const status = { idle: false };
  const stop = vi.fn(() => {
    void manager.renderer.rendering.then(() =>
      manager.renderer.rendering.then(() => {
        status.idle = true;
      })
    );
  });
  const manager = { renderer, dragOperation: { status }, actions: { stop } };
  return { manager, renderer, status, cancel: () => cancelDragWithoutRender(manager as never) };
}

describe('cancelDragWithoutRender', () => {
  it.each([1, 2])(
    'called %s times in one commit: over at once, its own renderer back',
    async (n) => {
      const { manager, renderer, status, cancel } = dragging();
      for (let i = 0; i < n; i++) cancel();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(status.idle).toBe(true);
      expect(manager.renderer).toBe(renderer);
    }
  );
});
