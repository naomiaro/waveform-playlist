/**
 * Whether an element is in the page and drawn: not removed, and not hidden by a
 * style of its own or of an element around it. A held key ends there with
 * nobody letting go of it, and one browser tells the element that it lost the
 * focus while another leaves the focus on it (#1113). True in a DOM that cannot
 * say (a test's), and in WebKit also inside an iframe that is itself hidden.
 */
export function isElementShown(element: Element): boolean {
  if (!element.isConnected) return false;
  // Not in every browser of the last years.
  return element.checkVisibility?.({ visibilityProperty: true }) ?? true;
}
