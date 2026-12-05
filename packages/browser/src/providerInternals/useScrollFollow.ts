import { useCallback, useRef, useState } from 'react';

/**
 * Scrolls so that the playhead is in the middle of the container. Whole
 * pixels: a fractional `scrollLeft` is rounded by the browser anyway, and not
 * always the same way from frame to frame, which shows as jitter.
 */
export function centrePlayhead(
  container: HTMLElement,
  time: number,
  sampleRate: number,
  samplesPerPixel: number
): void {
  const pixelPosition = (time * sampleRate) / samplesPerPixel;
  container.scrollLeft = Math.round(Math.max(0, pixelPosition - container.clientWidth / 2));
}

export interface ScrollFollow {
  /** The registered views' scrolling elements, in registration order (#803). */
  getScrollContainers: () => readonly HTMLElement[];
  /** Adds a view's element and returns its removal; a React 19 ref callback. */
  registerScrollContainer: (element: HTMLElement | null) => (() => void) | undefined;
  /** The number the provider gave an element on its first registration. */
  getViewNumber: (element: HTMLElement | null) => number | undefined;
  /**
   * The documents the registered elements are in, as state: what listens for
   * their events (the zoom anchor) attaches there. The page's own document
   * while no view is registered, so the Document of a pop-out that was closed
   * is not held by listeners; empty only where there is no document (a server
   * render). A new array only when the set of documents changes (not
   * its order): at once for a new element, otherwise a microtask after the
   * change.
   */
  containerDocuments: readonly Document[];
  isAutomaticScroll: boolean;
  /** For the animation loop: current without waiting for a render. */
  isAutomaticScrollRef: React.RefObject<boolean>;
  setAutomaticScroll: (enabled: boolean) => void;
}

/** The page's own document; null where there is none (a server render). */
const pageDocument = (): Document | null => (typeof document === 'undefined' ? null : document);

const NO_DOCUMENTS: readonly Document[] = Object.freeze([]);

/** The page's document alone, or none on a server. */
function pageDocuments(): readonly Document[] {
  const page = pageDocument();
  return page ? Object.freeze([page]) : NO_DOCUMENTS;
}

/** The distinct documents of the elements, in order; the page's when there are none. */
function documentsOf(elements: readonly HTMLElement[]): readonly Document[] {
  if (elements.length === 0) return pageDocuments();
  const documents: Document[] = [];
  for (const element of elements) {
    if (!documents.includes(element.ownerDocument)) documents.push(element.ownerDocument);
  }
  return Object.freeze(documents);
}

// As sets: the order of the documents decides nothing.
const sameDocuments = (a: readonly Document[], b: readonly Document[]) =>
  a.length === b.length && a.every((d) => b.includes(d));

const sameElements = (a: readonly HTMLElement[], b: readonly HTMLElement[]) =>
  a.length === b.length && a.every((element, i) => element === b[i]);

/**
 * The views' scrolling elements and the automatic-scroll setting of a
 * provider. Every view under the provider registers its element (#803); the
 * registry, the numbers and the cached list are refs, so a view joining or
 * leaving changes no context value.
 *
 * A registration or removal changes the list at once. The registry drops
 * the elements that left, and the documents are computed again from the
 * list, a microtask later (a new element's document is also added at once). React detaches and attaches an element in one
 * commit when a ref callback's identity changes (an inline callback), in
 * StrictMode and on a move; the element registered again before the
 * microtask keeps its place, and nothing renders. Settling the documents at
 * once would render the provider twice per such commit (out to the page's
 * document and back, for a view in an iframe), and endlessly where the view
 * renders with the provider.
 *
 * Each registration has its own removal, which acts once and only while it
 * is the element's current registration.
 */
export function useScrollFollow(initialAutomaticScroll: boolean): ScrollFollow {
  // In registration order; the value is the current registration.
  const elementsRef = useRef<Map<HTMLElement, object>>(new Map());
  // Removed, not yet settled: out of the list, still in `elementsRef`.
  const leavingRef = useRef<Set<HTMLElement>>(new Set());
  const listRef = useRef<readonly HTMLElement[]>(Object.freeze([]));
  const listStaleRef = useRef(false);
  const numbersRef = useRef<WeakMap<HTMLElement, number>>(new WeakMap());
  const lastNumberRef = useRef(0);
  const documentsRef = useRef<readonly Document[]>(NO_DOCUMENTS);
  const [containerDocuments, setContainerDocuments] = useState<readonly Document[]>(() => {
    documentsRef.current = pageDocuments();
    return documentsRef.current;
  });
  const [isAutomaticScroll, setIsAutomaticScroll] = useState(initialAutomaticScroll);
  const isAutomaticScrollRef = useRef<boolean>(initialAutomaticScroll);

  const getScrollContainers = useCallback(() => {
    if (listStaleRef.current) {
      listStaleRef.current = false;
      const leaving = leavingRef.current;
      const next = [...elementsRef.current.keys()].filter((element) => !leaving.has(element));
      // The same array when nothing changed (an element left and came back).
      if (!sameElements(next, listRef.current)) listRef.current = Object.freeze(next);
    }
    return listRef.current;
  }, []);

  // Of the listed elements (not those leaving). Set state only when the
  // documents differ: a functional update that returns the same value still
  // renders the provider once.
  const updateDocuments = useCallback(() => {
    const next = documentsOf(getScrollContainers());
    if (sameDocuments(next, documentsRef.current)) return;
    documentsRef.current = next;
    setContainerDocuments(next);
  }, [getScrollContainers]);

  // Every change settles: an element that re-attached may have moved to
  // another document, and one that joined may bring a document.
  const settle = useCallback(() => {
    for (const element of leavingRef.current) elementsRef.current.delete(element);
    leavingRef.current.clear();
    updateDocuments();
  }, [updateDocuments]);

  // One microtask per change; a settle with nothing left to do sets nothing.
  const changed = useCallback(() => {
    listStaleRef.current = true;
    queueMicrotask(settle);
  }, [settle]);

  const registerScrollContainer = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return undefined;
      if (!numbersRef.current.has(element)) {
        lastNumberRef.current += 1;
        numbersRef.current.set(element, lastNumberRef.current);
      }
      const registration = {};
      const joining = !elementsRef.current.has(element);
      leavingRef.current.delete(element);
      // A Map keeps the place of a key that is set again.
      elementsRef.current.set(element, registration);
      changed();
      // A new element's document is listened on at once (its first commit).
      if (joining) updateDocuments();
      return () => {
        if (elementsRef.current.get(element) !== registration) return;
        if (leavingRef.current.has(element)) return;
        leavingRef.current.add(element);
        changed();
      };
    },
    [changed, updateDocuments]
  );

  const getViewNumber = useCallback(
    (element: HTMLElement | null) => (element ? numbersRef.current.get(element) : undefined),
    []
  );

  const setAutomaticScroll = useCallback((enabled: boolean) => {
    isAutomaticScrollRef.current = enabled;
    setIsAutomaticScroll(enabled);
  }, []);

  return {
    getScrollContainers,
    registerScrollContainer,
    getViewNumber,
    containerDocuments,
    isAutomaticScroll,
    isAutomaticScrollRef,
    setAutomaticScroll,
  };
}
