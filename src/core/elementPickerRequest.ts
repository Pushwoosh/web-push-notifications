export type ElementPickerMode = 'click' | 'embedded';

export type ElementPickerRequest = {
  nonce: string;
  mode: ElementPickerMode;
};

const HASH_PARAM = 'pw-picker';
const STORAGE_KEY = 'pushwoosh.elementPicker';
const NONCE_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

// The Control Panel's "Select element" button opens the site with `#pw-picker=<nonce>[:embedded]`.
function parseHash(hash: string): ElementPickerRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const [nonce = '', mode] = (params.get(HASH_PARAM) ?? '').split(':');
  if (!NONCE_PATTERN.test(nonce)) {
    return null;
  }

  return { nonce, mode: mode === 'embedded' ? 'embedded' : 'click' };
}

function stripHashParam(win: Window): void {
  const params = new URLSearchParams(win.location.hash.replace(/^#/, ''));
  params.delete(HASH_PARAM);
  const rest = params.toString();
  win.history.replaceState(win.history.state, '', `${win.location.pathname}${win.location.search}${rest ? `#${rest}` : ''}`);
}

/** The pending element picker request of this tab: from the URL on the first page, then from sessionStorage. */
export function takeElementPickerRequest(win: Window = window): ElementPickerRequest | null {
  const fromHash = parseHash(win.location.hash);
  if (fromHash) {
    // The marketer may walk the site to the page with the element, so the request outlives navigation.
    try {
      win.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(fromHash));
    } catch {
      // Without storage the picker still runs on this page.
    }
    stripHashParam(win);

    return fromHash;
  }

  try {
    const stored = JSON.parse(win.sessionStorage.getItem(STORAGE_KEY) ?? 'null') as ElementPickerRequest | null;

    return stored && NONCE_PATTERN.test(stored.nonce) ? stored : null;
  } catch {
    return null;
  }
}

export function endElementPickerRequest(win: Window = window): void {
  try {
    win.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing stored.
  }
}
