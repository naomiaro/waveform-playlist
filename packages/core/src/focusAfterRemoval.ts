/**
 * Where the focus goes when the item that holds it is removed (#1115), in
 * both editors: a track's row of controls, an annotation.
 */
import { composedParent, deepActiveElement, focusIsNowhere } from './holdFocus';

/**
 * The items that can take the focus when `focusedId` leaves a list, the best
 * first: the ones after it, in the order `before` the change, that are still
 * there, then the ones before it, the nearest first. Empty when `focusedId` is
 * still there or was never listed, and when no other item is left.
 */
export function focusAfterRemoval(
  focusedId: string,
  before: readonly string[],
  after: readonly string[]
): readonly string[] {
  const left = new Set(after);
  const index = before.indexOf(focusedId);
  if (index < 0 || left.has(focusedId)) return [];
  return [...before.slice(index + 1), ...before.slice(0, index).reverse()].filter((id) =>
    left.has(id)
  );
}

/** A control of a row as {@link controlsToTry} compares it. */
export interface ControlMark {
  readonly tag: string;
  /** What names it: `Remove track Kick`. */
  readonly label: string;
}

/** A row's spoken name and its controls, in order. */
export interface MarkedRow {
  readonly name: string;
  readonly controls: readonly ControlMark[];
}

/** `label` in one row and `other` in another are one text, but for the rows' names in it. */
function sameLabel(label: string, name: string, other: string, otherName: string): boolean {
  if (label === other) return true;
  if (name === '') return false;
  for (let at = label.indexOf(name); at >= 0; at = label.indexOf(name, at + 1)) {
    if (label.slice(0, at) + otherName + label.slice(at + name.length) === other) return true;
  }
  return false;
}

/** The control of `to` that is the one at `index` of `from`: its name, and its number among equals. */
function sameControl(from: MarkedRow, index: number, to: MarkedRow): number {
  const { tag, label } = from.controls[index];
  const equals = (mark: ControlMark) => mark.tag === tag && mark.label === label;
  const number = from.controls.slice(0, index).filter(equals).length;
  const matches = to.controls.flatMap((mark, i) =>
    mark.tag === tag && sameLabel(label, from.name, mark.label, to.name) ? [i] : []
  );
  return matches[Math.min(number, matches.length - 1)] ?? -1;
}

/**
 * The controls of `to` in the order the focus tries them, for a focus that was
 * on the control at `index` of `from` (-1: on none of them): the same control,
 * then, in a row made of the same elements, the one at the same place, then
 * the nearest one before it that `to` has too, then the nearest after it, then
 * the rest in order. Every control is in the list once.
 */
export function controlsToTry(from: MarkedRow, index: number, to: MarkedRow): readonly number[] {
  const all = to.controls.map((_, i) => i);
  if (index < 0) return all;
  const isSameShape =
    from.controls.length === to.controls.length &&
    from.controls.every((mark, i) => mark.tag === to.controls[i].tag);
  const before = from.controls.map((_, i) => i).slice(0, index);
  const after = from.controls.map((_, i) => i).slice(index + 1);
  const wanted = [
    sameControl(from, index, to),
    isSameShape ? index : -1,
    ...[...before.reverse(), ...after].map((i) => sameControl(from, i, to)),
  ];
  return [...new Set([...wanted.filter((i) => i >= 0), ...all])];
}

const FOCUSABLE =
  'a[href], area[href], button, input:not([type="hidden"]), select, textarea, summary, ' +
  'iframe, audio[controls], video[controls], [contenteditable], [tabindex]';

/** The children `element` draws: its shadow tree's, a slot's assigned elements, else its own. */
function drawnChildren(element: Element): readonly Element[] {
  if (element.shadowRoot) return [...element.shadowRoot.children];
  if (element.localName === 'slot') {
    const assigned = (element as HTMLSlotElement).assignedElements();
    if (assigned.length > 0) return assigned;
  }
  return [...element.children];
}

/** The controls drawn in `row`, in order, through shadow roots and slots. */
function controlsOf(row: Element): readonly HTMLElement[] {
  return drawnChildren(row).flatMap((child) => {
    // An element whose shadow root is closed may delegate the focus: it is tried itself.
    const isClosed = child.localName.includes('-') && !child.shadowRoot;
    const inside = controlsOf(child);
    return child.matches(FOCUSABLE) || isClosed ? [child as HTMLElement, ...inside] : inside;
  });
}

function labelOf(control: Element): string {
  const root = control.getRootNode() as Document | ShadowRoot;
  const labelledBy = (control.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => (id ? root.getElementById?.(id)?.textContent : null) ?? '')
    .join(' ');
  const native = (control as HTMLInputElement).labels?.[0]?.textContent;
  const texts = [
    labelledBy,
    control.getAttribute('aria-label'),
    native,
    control.textContent,
    control.getAttribute('title'),
  ];
  return texts.map((text) => (text ?? '').trim()).find((text) => text !== '') ?? '';
}

const markRow = (row: Element, controls: readonly HTMLElement[]): MarkedRow => ({
  name: (row.getAttribute('aria-label') ?? '').trim(),
  controls: controls.map((control) => ({ tag: control.localName, label: labelOf(control) })),
});

/** `element` is `ancestor` or drawn inside it, through slots and shadow roots; inside `null` is nothing. */
function isInside(element: Element, ancestor: Element | null): boolean {
  let at: Element | null = element;
  while (at && at !== ancestor) at = at.assignedSlot ?? composedParent(at);
  return at !== null;
}

const MODIFIER_KEYS: readonly string[] = ['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'];

/**
 * A key still down from the removal does nothing on the control the focus
 * arrives at, until it is pressed again: an Enter held on a button that
 * removes its track would remove one track after another.
 */
function ignoreHeldKey(control: HTMLElement): void {
  const listening = new AbortController();
  const options = { signal: listening.signal, capture: true };
  const stop = () => listening.abort();
  const ignore = (event: KeyboardEvent) => {
    // A shortcut held down (Undo) goes on. An Enter is the one held from the
    // removal: Firefox repeats it, and clicks, with Control, Alt or Meta down.
    if (event.key !== 'Enter' && (event.ctrlKey || event.metaKey || event.altKey)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.repeat) ignore(event);
    // Shift pressed meanwhile does not release the key that is held.
    else if (!MODIFIER_KEYS.includes(event.key)) stop();
  };
  control.addEventListener('keydown', onKeyDown, options);
  // After a removal made on `keydown`, that key's own `keypress` comes here.
  control.addEventListener('keypress', ignore, options);
  // A Tab held later on goes through.
  control.addEventListener('blur', stop, options);
}

/** The `<input>`s that are buttons. */
const BUTTON_INPUT_TYPES: readonly string[] = ['button', 'submit', 'reset', 'image'];

function isButton(element: Element): boolean {
  if (element.tagName === 'BUTTON' || element.getAttribute('role') === 'button') return true;
  return (
    element.tagName === 'INPUT' && BUTTON_INPUT_TYPES.includes((element as HTMLInputElement).type)
  );
}

type ComposedPath = Partial<Pick<KeyboardEvent, 'composedPath'>>;

/**
 * An Enter held on a button repeats its click: the repeats are prevented, so
 * one press is one click. For a button whose repeat does harm: it adds,
 * removes, exports, downloads, starts something or flips a toggle (a step, as
 * a zoom, may repeat). It is the `keydown` handler of such a button, or of a
 * container of them, as a DOM listener or as React's `onKeyDown`.
 *
 * It acts on a `<button>`, an `<input>` of type `button`, `submit`, `reset` or
 * `image`, and an element with `role="button"`, also in an open shadow root in
 * the container. A repeat on anything else (a text field, a link) is left
 * alone, and so is one in a closed shadow root, which a container cannot see
 * into: put the handler on the button there.
 */
export function ignoreHeldEnter(
  event: Pick<KeyboardEvent, 'key' | 'repeat' | 'target' | 'preventDefault'> &
    ComposedPath & {
      /** React's event has no `composedPath` of its own. */
      readonly nativeEvent?: ComposedPath;
    }
): void {
  if (!event.repeat || event.key !== 'Enter') return;
  const path = event.composedPath?.() ?? event.nativeEvent?.composedPath?.();
  if (isButton((path?.[0] ?? event.target) as Element)) event.preventDefault();
}

/** The focus of a list of rows of controls: see {@link createRowFocus}. */
export interface RowFocus {
  /**
   * The focus came into the row of `id` (its `focusin`; React's `onFocus`,
   * which also a menu rendered through a portal reaches). `row` is a `group`
   * with an `aria-label`; `content` is what leaves the page with the item when
   * that is not the row itself (a `<daw-track>` drawn in a slot of it).
   */
  enter(id: string, row: Element, content?: Element): void;
  /**
   * The focus is still where {@link RowFocus.enter} saw it, or it is nowhere
   * because the page took that element out together with its row's content, or
   * because a drag moved the row.
   */
  isHeld(): boolean;
  /**
   * After the rows were drawn: when the item that held the focus is gone, the
   * focus goes to the same control of the item {@link focusAfterRemoval}
   * names, else to the nearest one that row has; a row that has none is
   * passed over; without any, to `fallback`. Never when the focus is somewhere
   * else by then. Ask `isHeld()` first.
   */
  move(
    before: readonly string[],
    after: readonly string[],
    rowOf: (id: string) => Element | null | undefined,
    fallback: HTMLElement | null | undefined
  ): void;
}

interface HeldFocus {
  readonly id: string;
  readonly element: HTMLElement;
  /** Null for a menu drawn elsewhere: once it is out, nothing tells a closed one from one gone with its row. */
  readonly content: Element | null;
  readonly row: MarkedRow;
  /** The control's place in the row; -1 when it is not known. */
  readonly index: number;
  /** The tree the row is in: what sees the focus, also when the row is out. */
  readonly scope: Node;
}

/**
 * Follows the focus in a list of rows of controls, one per item, and moves it
 * on when its item is removed (#1115; WCAG 2.4.3). One per drawn list.
 * `isDragged` names the row a drag is moving in the page now: a browser takes
 * the focus out of an element that is moved, and nobody has left that row.
 */
export function createRowFocus(isDragged: (id: string) => boolean = () => false): RowFocus {
  let held: HeldFocus | null = null;

  const takeFocus = (control: HTMLElement): boolean => {
    control.focus();
    const now = deepActiveElement(control);
    if (!now || !isInside(now, control)) return false;
    ignoreHeldKey(now as HTMLElement);
    return true;
  };

  /**
   * A focus that leaves its element for another one of the row is entered
   * again here: between two controls of one shadow tree no `focusin` leaves
   * that tree. One that leaves an element still in the page has left the row.
   *
   * `element.focus()` has moved the focus by the next microtask. A key or a
   * click has not: the browser runs the microtasks between `blur` and the new
   * focus, with the focus on `<body>`. `relatedTarget` says that one is coming.
   */
  const followOnBlur = (entered: HeldFocus, row: Element) => {
    const { id, element, content, scope } = entered;
    const settle = () => {
      const now = deepActiveElement(scope);
      // The window was left, not the element.
      if (now === element) return;
      element.removeEventListener('blur', onBlur);
      if (held !== entered) return;
      if (now && isInside(now, row)) enter(id, row, content ?? row);
      else if (!focusIsNowhere(scope)) held = null;
      else if (element.isConnected && !isDragged(id)) held = null;
    };
    const onBlur = ({ relatedTarget }: FocusEvent) =>
      // A browser may also send `blur` for an element being removed, before it is out.
      queueMicrotask(() => {
        if (!relatedTarget || !focusIsNowhere(scope)) return settle();
        // In the row: known as soon as it arrives, so that a removal made there finds it.
        if (isInside(relatedTarget as Element, row)) {
          relatedTarget.addEventListener('focusin', settle, { once: true });
        }
        // Elsewhere, a menu of the row included, which enters by itself: after the focus events.
        setTimeout(settle);
      });
    element.addEventListener('blur', onBlur);
  };

  const enter: RowFocus['enter'] = (id, row, content = row) => {
    const scope = row.getRootNode();
    const element = deepActiveElement(scope) as HTMLElement | null;
    if (!element) return;
    const last = held;
    if (isInside(element, row)) {
      const controls = controlsOf(row);
      const index = controls.findIndex((control) => control === element);
      held = { id, element, content, row: markRow(row, controls), index, scope };
    } else {
      // In a menu of the row, drawn elsewhere: the place is the control it was opened from.
      const known = last?.id === id ? last : null;
      held = {
        id,
        element,
        content: null,
        row: known?.row ?? markRow(row, controlsOf(row)),
        index: known?.index ?? -1,
        scope,
      };
    }
    followOnBlur(held, row);
  };

  return {
    enter,

    isHeld() {
      if (!held) return false;
      const { id, element, content, scope } = held;
      if (deepActiveElement(scope) === element) return true;
      return (
        (!element.isConnected || isDragged(id)) &&
        focusIsNowhere(scope) &&
        isInside(element, content)
      );
    },

    move(before, after, rowOf, fallback) {
      if (!held || after.includes(held.id)) return;
      const { id, element, row, index, scope } = held;
      held = null;
      // Of an earlier drawing: its removal was not one the focus follows.
      if (!before.includes(id)) return;
      // `element` itself: taken out of the drawing, it keeps the focus until the next frame.
      if (!focusIsNowhere(scope) && deepActiveElement(scope) !== element) return;
      for (const nextId of focusAfterRemoval(id, before, after)) {
        const next = rowOf(nextId);
        if (!next) continue;
        const controls = controlsOf(next);
        const order = controlsToTry(row, index, markRow(next, controls));
        if (order.some((i) => takeFocus(controls[i]))) return;
      }
      if (fallback) takeFocus(fallback);
    },
  };
}
