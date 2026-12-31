import { Accessibility, AutoScroller } from '@dnd-kit/dom';
import type { Plugins } from '@dnd-kit/abstract';
import { EDGE_SCROLL_STEP, EDGE_SCROLL_ZONE } from '@waveform-playlist/core';
import { InstantScroll } from './instantScroll';

/** The numbers `<daw-editor>` scrolls by near an edge (core's `createEdgeScroll`). */
const EDGE_SCROLL = AutoScroller.configure({
  acceleration: EDGE_SCROLL_STEP,
  threshold: EDGE_SCROLL_ZONE,
});

/**
 * dnd-kit's default plugins for the library's drag providers: its scroll near
 * an edge with core's numbers, on a page with smooth scrolling too, and no
 * `Accessibility` plugin (#1112). No package registers a keyboard sensor,
 * and the plugin told every activator how to drag it with the keyboard
 * (Space and the arrow keys), made each one a button and a toggle
 * (`aria-pressed`) and set the deprecated `aria-grabbed`; a draggable with
 * no handle, a clip without a header, became a nameless button. Its live
 * region announced a pointer drag in English with internal draggable ids
 * ("Picked up draggable item clip/…"), text an app cannot supply. The parts
 * write the attributes they need themselves: the clip header and the trim and
 * annotation edge handles are out of the Tab order and of the accessibility
 * tree (the keyboard reaches the clip's or the annotation's box), the reorder
 * grip is a native button.
 */
export const dragPlugins = (defaults: Plugins): Plugins => [
  ...defaults
    .filter((plugin) => plugin !== Accessibility)
    .map((plugin) => (plugin === AutoScroller ? EDGE_SCROLL : plugin)),
  InstantScroll,
];
