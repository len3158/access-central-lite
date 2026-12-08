/**
 * DOM queries for component specs. Tests find elements by data-testid (or by role and aria
 * attributes), never by column position or by searching the whole page's text, so moving a
 * column or adding a sentence elsewhere doesn't break a test about something else.
 */

export function byTestId<T extends HTMLElement = HTMLElement>(root: ParentNode, id: string): T {
  const found = root.querySelector<T>(`[data-testid="${id}"]`);
  if (!found) {
    throw new Error(`No element with data-testid="${id}"`);
  }
  return found;
}

export function allByTestId<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  id: string,
): T[] {
  return [...root.querySelectorAll<T>(`[data-testid="${id}"]`)];
}

export function hasTestId(root: ParentNode, id: string): boolean {
  return root.querySelector(`[data-testid="${id}"]`) !== null;
}

/** The element's text with whitespace collapsed, as a reader sees it. */
export function textOf(el: Element): string {
  return el.textContent!.replace(/\s+/g, ' ').trim();
}

/** The text of the element with that data-testid inside root. */
export function textAt(root: ParentNode, id: string): string {
  return textOf(byTestId(root, id));
}
