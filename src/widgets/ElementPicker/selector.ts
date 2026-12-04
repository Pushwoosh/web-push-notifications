import { type ElementPickerMode } from '../../core/elementPickerRequest';

export type BuiltSelector = {
  selector: string;
  count: number;
};

const TEST_ATTRIBUTES = ['data-testid', 'data-test', 'data-test-id', 'data-qa', 'data-cy'];
const LABEL_ATTRIBUTES = ['aria-label', 'name', 'title', 'alt'];
const MAX_PATH_DEPTH = 12;
const MAX_TOKEN_LENGTH = 40;

// Framework and build-tool ids and classes change with every deploy: React `:r1:`, ember123, css-modules hashes.
const GENERATED_TOKEN = /\d{4,}|^\d|[:[\]/]|^(ember|react|radix|headlessui|mui|rc|ng|vue|svelte|css|sc|jsx|emotion)-|^[a-f0-9]{8,}$|[_-](?=[a-zA-Z]*\d)[a-zA-Z\d]{5,}$/i;

export function isStableToken(value: string): boolean {
  return value.length > 0 && value.length <= MAX_TOKEN_LENGTH && !GENERATED_TOKEN.test(value);
}

// The Control Panel's rule for an inline campaign: one compound of plain idents and [attr="word"], no void tags.
const SIMPLE_IDENT = '(?:--|-?[A-Za-z_])[\\w-]*';
const SIMPLE_SELECTOR = new RegExp(`^(?:[A-Za-z][A-Za-z0-9-]*)?(?:#${SIMPLE_IDENT}|\\.${SIMPLE_IDENT}|\\[${SIMPLE_IDENT}="[A-Za-z0-9_-]+"\\])*$`);
const VOID_TAGS = ['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr'];

export function isSimpleSelector(selector: string, element: Element): boolean {
  return SIMPLE_SELECTOR.test(selector) && !VOID_TAGS.includes(tagOf(element));
}

function escapeIdent(value: string): string {
  return typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
    ? CSS.escape(value)
    : value.replace(/[^a-zA-Z0-9_-]/g, (char) => `\\${char}`);
}

function attributeSelector(name: string, value: string): string {
  return `[${name}="${value.replace(/["\\]/g, '\\$&')}"]`;
}

// localName keeps the case of SVG tags (linearGradient), which a lowercased selector would not match.
function tagOf(element: Element): string {
  return element.localName;
}

function stableClasses(element: Element): Array<string> {
  return Array.from(element.classList).filter(isStableToken).slice(0, 3).map(escapeIdent);
}

/** Selectors of the element itself, most stable first; each is one compound selector without combinators. */
export function ownCandidates(element: Element): Array<string> {
  const tag = tagOf(element);
  const candidates: Array<string> = [];

  if (element.id && isStableToken(element.id)) {
    candidates.push(`#${escapeIdent(element.id)}`);
  }
  TEST_ATTRIBUTES.forEach((name) => {
    const value = element.getAttribute(name);
    if (value) {
      candidates.push(attributeSelector(name, value));
    }
  });
  LABEL_ATTRIBUTES.forEach((name) => {
    const value = element.getAttribute(name);
    if (value && value.length <= 80) {
      candidates.push(`${tag}${attributeSelector(name, value)}`);
    }
  });

  const href = tag === 'a' ? element.getAttribute('href') : null;
  if (href && href.length <= 100 && !/^javascript:/i.test(href)) {
    candidates.push(`a${attributeSelector('href', href)}`);
  }

  const classes = stableClasses(element);
  classes.forEach((name) => candidates.push(`${tag}.${name}`));
  if (classes.length > 1) {
    candidates.push(`${tag}.${classes[0]}.${classes[1]}`);
  }

  return candidates;
}

function matchesOnly(root: ParentNode, selector: string, element: Element): boolean {
  try {
    const matches = root.querySelectorAll(selector);

    return matches.length === 1 && matches[0] === element;
  } catch {
    return false;
  }
}

function countMatches(root: ParentNode, selector: string): number {
  try {
    return root.querySelectorAll(selector).length;
  } catch {
    return 0;
  }
}

function nthSegment(element: Element): string {
  const tag = tagOf(element);
  const siblings = element.parentElement ? Array.from(element.parentElement.children).filter((child) => tagOf(child) === tag) : [element];

  return siblings.length > 1 ? `${tag}:nth-of-type(${siblings.indexOf(element) + 1})` : tag;
}

// Walks up to the nearest ancestor with a unique selector of its own and joins the steps with `>`.
function pathSelector(element: Element, root: Document): string | null {
  const parts: Array<string> = [];

  for (let node: Element | null = element, depth = 0; node && depth < MAX_PATH_DEPTH; node = node.parentElement, depth += 1) {
    const current = node;
    const anchor = ownCandidates(current).find((candidate) => matchesOnly(root, candidate, current));
    if (anchor) {
      parts.unshift(anchor);
    } else {
      parts.unshift(current === root.body ? 'body' : nthSegment(current));
    }

    const selector = parts.join(' > ');
    if (matchesOnly(root, selector, element)) {
      return selector;
    }
    if (anchor || current === root.body) {
      break;
    }
  }

  return null;
}

/**
 * The most stable selector that matches only this element. `embedded` keeps to one compound selector,
 * the only form an inline campaign accepts, and returns null when the element has none.
 */
export function buildSelector(element: Element, mode: ElementPickerMode, root: Document = element.ownerDocument): BuiltSelector | null {
  const candidates = ownCandidates(element).filter((candidate) => mode === 'click' || isSimpleSelector(candidate, element));
  const own = candidates.find((candidate) => matchesOnly(root, candidate, element));
  if (own) {
    return { selector: own, count: 1 };
  }
  if (mode === 'embedded') {
    return null;
  }

  const path = pathSelector(element, root);

  return path ? { selector: path, count: 1 } : null;
}

/** A class selector shared by this element and its look-alikes ("every Add to cart button"), or null. */
export function buildSimilarSelector(element: Element, root: Document = element.ownerDocument): BuiltSelector | null {
  const tag = tagOf(element);
  const classes = stableClasses(element);
  const candidates = classes.length > 1
    ? [`${tag}.${classes[0]}.${classes[1]}`, ...classes.map((name) => `${tag}.${name}`)]
    : classes.map((name) => `${tag}.${name}`);

  for (const selector of candidates) {
    const count = countMatches(root, selector);
    if (count > 1 && element.matches(selector)) {
      return { selector, count };
    }
  }

  return null;
}
