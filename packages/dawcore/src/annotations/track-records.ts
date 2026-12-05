/** What a track's observer reports, and the track's children. Internal. */
import { annotationProblemMessage } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import { mayStillBeParsing } from './parsing';
import type { ChildView, EntryRefusal } from './reconcile';

/** What the track needs from a `<daw-annotation>` child (the element implements it; tests use a stub). */
export interface AnnotationChild extends HTMLElement {
  /** The declaration; `id` is the id the element asks for (its `id` attribute, else its generated id). */
  declaredData(): AnnotationData;
  /** Sets or clears `:state(detached)`. */
  _setDetached(on: boolean): void;
}

function isAnnotationChild(node: Node | null): node is AnnotationChild {
  return (
    node instanceof Element &&
    node.localName === 'daw-annotation' &&
    // An element not upgraded yet has no declaration to read: it stays pending.
    typeof (node as Partial<AnnotationChild>).declaredData === 'function'
  );
}

/** The direct `<daw-annotation>` children of `host`, in DOM order (`:scope > daw-annotation`). */
export function annotationChildren(host: Element): AnnotationChild[] {
  return Array.from(host.children).filter(isAnnotationChild);
}

/** What `reconcile` sees of each child: the id it asks for, its declaration, the parsing test. */
export function childViews(host: Element, children: readonly AnnotationChild[]) {
  return children.map((element): ChildView<AnnotationChild> => {
    const declared = element.declaredData();
    const mayBeParsing = mayStillBeParsing(host, element);
    return { element, requestedId: declared.id, declared, mayBeParsing };
  });
}

/** The child of `host` that contains `node` (or is it); null when `node` is not inside `host`. */
function directChildOf(host: Node, node: Node): Node | null {
  let current: Node | null = node;
  while (current && current.parentNode !== host) current = current.parentNode;
  return current;
}

interface RecordSummary {
  /** Some record concerns this track (an entry, a removal, an id or a text change). */
  relevant: boolean;
  /** Direct annotation children whose text may have changed. */
  textChanged: Set<AnnotationChild>;
  /** Nodes removed from the track itself (a detached child leaving). */
  removed: Set<Node>;
}

/**
 * What the observer reports: added and removed nodes count only when they are
 * direct annotation children (whitespace and comments are ignored); an `id` record only
 * when its target is a direct annotation child; any other record whose target is inside
 * a direct annotation child is a text change of that child. Records are read by where
 * the nodes are now: a record about a node that left the track finds no child.
 */
export function summarizeRecords(host: Node, records: readonly MutationRecord[]): RecordSummary {
  const summary: RecordSummary = { relevant: false, textChanged: new Set(), removed: new Set() };
  for (const record of records) {
    if (record.type === 'attributes') {
      if (record.target.parentNode === host && isAnnotationChild(record.target)) {
        summary.relevant = true;
      }
    } else if (record.target === host) {
      const nodes = [...record.addedNodes, ...record.removedNodes];
      if (nodes.some((n) => n instanceof Element && n.localName === 'daw-annotation')) {
        summary.relevant = true;
      }
      for (const node of record.removedNodes) summary.removed.add(node);
      // An annotation back from elsewhere may have new text (its record went to that track).
      for (const node of record.addedNodes) {
        if (isAnnotationChild(node) && node.parentNode === host) summary.textChanged.add(node);
      }
    } else {
      const child = directChildOf(host, record.target);
      if (isAnnotationChild(child)) {
        summary.relevant = true;
        summary.textChanged.add(child);
      }
    }
  }
  return summary;
}

/** The holder's `id` attribute, else its 1-based position among the track's annotations. */
function describeHolder(host: Element, holder: Element): string {
  if (holder.id) return holder.id;
  return 'position ' + (annotationChildren(host).indexOf(holder as AnnotationChild) + 1);
}

/**
 * The judgement's warnings: one per refused element (its id held, or a rule of
 * the list broken), one per refused re-key target.
 */
export class RefusalWarnings {
  private readonly entries = new Set<Element>();
  private readonly rekeys = new WeakMap<Element, string>();

  constructor(private readonly host: Element) {}

  entry(element: Element, id: string, reason: EntryRefusal<Element>): void {
    if (this.entries.has(element)) return;
    this.entries.add(element);
    const why =
      'heldBy' in reason
        ? 'another <daw-annotation> in this track holds the id ("' +
          describeHolder(this.host, reason.heldBy) +
          '")'
        : annotationProblemMessage(reason.problem);
    console.warn('[dawcore] daw-annotation "' + id + '": ' + why + ' — not entered');
  }

  /** The element left the track: a later refusal warns again. */
  forget(element: Element): void {
    this.entries.delete(element);
  }

  rekey(element: Element, id: string, wanted: string, heldBy: Element): void {
    if (this.rekeys.get(element) === wanted) return;
    this.rekeys.set(element, wanted);
    console.warn(
      '[dawcore] daw-annotation "' +
        id +
        '": cannot take the id "' +
        wanted +
        '", another <daw-annotation> in this track holds it ("' +
        describeHolder(this.host, heldBy) +
        '") — the annotation keeps its id'
    );
  }
}
