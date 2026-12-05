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
  /** For the animation loop: each registered element, with no array made. */
  forEachScrollContainer: (visit: (element: HTMLElement) => void) => void;
  /**
   * The documents the registered elements are in, as state: what listens for
   * their events (the zoom anchor) attaches there. The page's own document
   * while no view is registered, so the Document of a pop-out that was closed
   * is not held by listeners; empty only where there is no document (a server
   * render). A new array only when the set of documents changes.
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
function documentsOf(elements: ReadonlySet<HTMLElement>): readonly Document[] {
  if (elements.size === 0) return pageDocuments();
  const documents: Document[] = [];
  for (const element of elements) {
    if (!documents.includes(element.ownerDocument)) documents.push(element.ownerDocument);
  }
  return Object.freeze(documents);
}

const sameDocuments = (a: readonly Document[], b: readonly Document[]) =>
  a.length === b.length && a.every((d, i) => d === b[i]);

/**
 * The views' scrolling elements and the automatic-scroll setting of a
 * provider. Every view under the provider registers its element (#803); the
 * registry, the numbers and the cached list are refs, so a view joining or
 * leaving changes no context value. Views pass a stable ref callback: when
 * its identity changes, React calls the old cleanup and then the new
 * callback, and the view goes last.
 */
export function useScrollFollow(initialAutomaticScroll: boolean): ScrollFollow {
  const elementsRef = useRef<Set<HTMLElement>>(new Set());
  const listRef = useRef<readonly HTMLElement[] | null>(null);
  const numbersRef = useRef<WeakMap<HTMLElement, number>>(new WeakMap());
  const lastNumberRef = useRef(0);
  const documentsRef = useRef<readonly Document[]>(NO_DOCUMENTS);
  const [containerDocuments, setContainerDocuments] = useState<readonly Document[]>(() => {
    documentsRef.current = pageDocuments();
    return documentsRef.current;
  });
  const [isAutomaticScroll, setIsAutomaticScroll] = useState(initialAutomaticScroll);
  const isAutomaticScrollRef = useRef<boolean>(initialAutomaticScroll);

  // Set state only when the documents differ: a functional update that
  // returns the same value still renders the provider once.
  const updateDocuments = useCallback(() => {
    const next = documentsOf(elementsRef.current);
    if (sameDocuments(next, documentsRef.current)) return;
    documentsRef.current = next;
    setContainerDocuments(next);
  }, []);

  const getScrollContainers = useCallback(() => {
    if (!listRef.current) listRef.current = Object.freeze([...elementsRef.current]);
    return listRef.current;
  }, []);

  const registerScrollContainer = useCallback(
    (element: HTMLElement | null) => {
      if (!element) return undefined;
      if (!numbersRef.current.has(element)) {
        lastNumberRef.current += 1;
        numbersRef.current.set(element, lastNumberRef.current);
      }
      if (!elementsRef.current.has(element)) {
        elementsRef.current.add(element);
        listRef.current = null;
        updateDocuments();
      }
      return () => {
        if (!elementsRef.current.delete(element)) return;
        listRef.current = null;
        updateDocuments();
      };
    },
    [updateDocuments]
  );

  const getViewNumber = useCallback(
    (element: HTMLElement | null) => (element ? numbersRef.current.get(element) : undefined),
    []
  );

  const forEachScrollContainer = useCallback((visit: (element: HTMLElement) => void) => {
    elementsRef.current.forEach(visit);
  }, []);

  const setAutomaticScroll = useCallback((enabled: boolean) => {
    isAutomaticScrollRef.current = enabled;
    setIsAutomaticScroll(enabled);
  }, []);

  return {
    getScrollContainers,
    registerScrollContainer,
    getViewNumber,
    forEachScrollContainer,
    containerDocuments,
    isAutomaticScroll,
    isAutomaticScrollRef,
    setAutomaticScroll,
  };
}
