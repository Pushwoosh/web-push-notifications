import { type WebPopup } from './types';

export const isClickWebPopup = (popup: WebPopup): boolean => popup.trigger_type === 'CLICK';

// Innermost first. composedPath() crosses open shadow roots, which closest() does not.
function clickedElements(event: Event): Array<Element> {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : [];
  if (path.length > 0) {
    return path.filter((node): node is Element => node instanceof Element);
  }

  const elements: Array<Element> = [];
  for (let node = event.target instanceof Element ? event.target : null; node; node = node.parentElement) {
    elements.push(node);
  }
  return elements;
}

/** Whether the click landed on an element matching the selector or inside one. Throws on an invalid selector. */
export function clickMatchesSelector(event: Event, selector: string): boolean {
  return clickedElements(event).some((element) => element.matches(selector));
}

// One capture listener for every CLICK popup: elements rendered later match too, and it runs before the site's own.
export function watchClicks(onClick: (event: MouseEvent) => void): () => void {
  document.addEventListener('click', onClick, true);
  return () => document.removeEventListener('click', onClick, true);
}
