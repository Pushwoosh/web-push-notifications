import { type WebPopup } from './types';

// Upward speed, px per ms, that counts as a flick back to the top rather than reading upwards.
const FAST_SCROLL_UP_SPEED = 1.5;
// The flick must end within the first screen of the page.
const TOP_ZONE_SCREENS = 1;
// Momentum keeps a flick scrolling after the finger lifts; a scroll this long after any touch is the page's own.
const TOUCH_SCROLL_WINDOW_MS = 1000;
const TOUCH_EVENTS = ['touchstart', 'touchmove', 'touchend'] as const;
// A history entry pushed without a user gesture is skipped by Back in Chromium, so the guard waits for one.
const ACTIVATION_EVENTS = ['pointerdown', 'touchstart', 'keydown'] as const;
const GUARD_STATE_KEY = '__pwExitIntent';

export type ExitIntentFormFactor = 'DESKTOP' | 'MOBILE';

/** Returns whether a popup is now on screen: Back that showed nothing must still leave. */
export type ExitIntentHandler = () => boolean;

export const isExitIntentWebPopup = (popup: WebPopup): boolean => popup.trigger_type === 'EXIT_INTENT';

const asObject = (state: unknown): object | null => (typeof state === 'object' && state !== null ? state : null);

const isGuardState = (state: unknown): boolean => GUARD_STATE_KEY in (asObject(state) ?? {});

// Desktop: the cursor leaves the window through its top edge, towards the tabs and the address bar.
function watchCursorLeave(onExit: () => void): () => void {
  const onMouseOut = (event: MouseEvent): void => {
    if (event.relatedTarget === null && event.clientY <= 0) {
      onExit();
    }
  };

  document.addEventListener('mouseout', onMouseOut);
  return () => document.removeEventListener('mouseout', onMouseOut);
}

// Mobile: the visitor comes back from another tab or app — the popup waits until the page is visible again.
function watchTabSwitch(onExit: () => void): () => void {
  let left = false;

  const onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      left = true;
      return;
    }

    if (left) {
      onExit();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  return () => document.removeEventListener('visibilitychange', onVisibilityChange);
}

// Only a finger flick counts: a "back to top" button or the site's own scrollTo is not the visitor leaving.
function watchFastScrollUp(onExit: () => void): () => void {
  let lastY = window.scrollY;
  let lastTime = Date.now();
  let lastTouch = Number.NEGATIVE_INFINITY;

  const onTouch = (): void => {
    lastTouch = Date.now();
  };

  const onScroll = (): void => {
    const y = window.scrollY;
    const now = Date.now();
    const speed = (lastY - y) / Math.max(now - lastTime, 1);

    lastY = y;
    lastTime = now;

    const touchDriven = now - lastTouch <= TOUCH_SCROLL_WINDOW_MS;
    if (touchDriven && speed >= FAST_SCROLL_UP_SPEED && y <= window.innerHeight * TOP_ZONE_SCREENS) {
      onExit();
    }
  };

  TOUCH_EVENTS.forEach((type) => window.addEventListener(type, onTouch, { capture: true, passive: true }));
  window.addEventListener('scroll', onScroll, { passive: true });

  return () => {
    TOUCH_EVENTS.forEach((type) => window.removeEventListener(type, onTouch, true));
    window.removeEventListener('scroll', onScroll);
  };
}

// Browser and device Back both pop a guard entry pushed over the current one: the popup shows, the next Back leaves.
function watchBack(onExit: ExitIntentHandler): () => void {
  let guardHref: string | null = null;
  // Whether the entry the visitor is on is our guard; a popstate tells where they landed, not where they came from.
  let onGuard = false;

  const pushGuard = (): void => {
    removeActivationListeners();

    if (!isGuardState(window.history.state)) {
      const guardState = { ...asObject(window.history.state), [GUARD_STATE_KEY]: true };
      window.history.pushState(guardState, '', window.location.href);
    }

    guardHref = window.location.href;
    onGuard = true;
  };

  const onPopState = (event: PopStateEvent): void => {
    const leftGuard = onGuard && window.location.href === guardHref && !isGuardState(event.state);
    onGuard = isGuardState(event.state);

    if (!leftGuard) {
      return;
    }

    guardHref = null;
    if (!onExit()) {
      window.history.back();
    }
  };

  function removeActivationListeners(): void {
    ACTIVATION_EVENTS.forEach((type) => window.removeEventListener(type, pushGuard, true));
  }

  ACTIVATION_EVENTS.forEach((type) => window.addEventListener(type, pushGuard, { capture: true, passive: true }));
  window.addEventListener('popstate', onPopState);

  return () => {
    removeActivationListeners();
    window.removeEventListener('popstate', onPopState);

    // A guard left on top would make the visitor's next Back a no-op.
    if (guardHref !== null && isGuardState(window.history.state)) {
      window.history.back();
    }
  };
}

// Calls onExit once, on the first sign the visitor is leaving the page; returns the teardown of every listener.
export function watchExitIntent(formFactor: ExitIntentFormFactor, onExit: ExitIntentHandler): () => void {
  let stops: Array<() => void> = [];

  const stop = (): void => {
    stops.forEach((fn) => fn());
    stops = [];
  };

  const fire = (): boolean => {
    stop();
    return onExit();
  };

  stops = formFactor === 'MOBILE'
    ? [watchTabSwitch(fire), watchFastScrollUp(fire), watchBack(fire)]
    : [watchCursorLeave(fire)];

  return stop;
}
