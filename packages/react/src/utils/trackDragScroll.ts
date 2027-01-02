import { AutoScroller } from '@dnd-kit/dom';
import { EDGE_SCROLL_ZONE } from '@waveform-playlist/core';

interface Manager {
  readonly registry: {
    readonly plugins: { get(plugin: typeof AutoScroller): AutoScroller | undefined };
  };
}

/**
 * A track goes up and down: its drag does not scroll the timeline sideways at an edge,
 * as in `<daw-editor>`. The track names are in the timeline's left part, where it would
 * at once. Call it as the drag starts, before dnd-kit's `AutoScroller` has looked at
 * its options; returns what puts them back.
 */
export function scrollUpAndDownOnly({ registry }: Manager): () => void {
  const autoScroller = registry.plugins.get(AutoScroller);
  if (!autoScroller) return () => {};
  const { options } = autoScroller;
  const { threshold = EDGE_SCROLL_ZONE } = options ?? {};
  const y = typeof threshold === 'number' ? threshold : threshold.y;
  const upAndDown = { ...options, threshold: { x: 0, y } };
  autoScroller.options = upAndDown;
  return () => {
    // Not over what the provider has set since.
    if (autoScroller.options === upAndDown) autoScroller.options = options;
  };
}
