import { type Pushwoosh } from '../../../core/Pushwoosh';
import { renderWebPopup } from '../renderer';
import { type WebPopup } from '../types';
import { WebPopupsWidget } from '../WebPopupsWidget';

jest.mock('../renderer', () => ({
  parseWebPopupContent: jest.fn(() => ({ overlay: false })),
  renderWebPopup: jest.fn(),
  unmountWebPopup: jest.fn(),
}));

jest.mock('../embeddedRenderer', () => ({
  renderEmbeddedWebPopup: jest.fn(),
}));

jest.mock('@pushwoosh/websdk-common/web-popups', () => ({
  collectWebPopupFormCodes: jest.fn(() => []),
  collectWebPopupProductSlots: jest.fn(() => []),
  loadWebPopupProducts: jest.fn((host, slot) => host.load(slot)),
  webPopupExpired: jest.fn(() => false),
  webPopupHasForm: jest.fn(() => false),
}));

const EXIT: WebPopup = {
  code: 'EXIT-1',
  popup_form_content_code: 'CONTENT-1',
  device_type: 'ALL',
  visitors_type: 'ALL',
  matching_pages: [],
  delay: 5,
  frequency: 'EVERY_VISIT',
  trigger_type: 'EXIT_INTENT',
};

const VIEWPORT_HEIGHT = 800;

function buildPw(popupForms: Array<WebPopup>, formFactor: 'DESKTOP' | 'MOBILE') {
  return <Pushwoosh><unknown>{
    initParams: {},
    moduleRegistry: {},
    platformChecker: { formFactor },
    getPushPermissionStatus: jest.fn(() => 'not_determined'),
    addSdkEventHandler: jest.fn(),
    addEventHandler: jest.fn(),
    data: {
      getFeatures: jest.fn().mockResolvedValue({}),
      getIsRecurringVisitor: jest.fn().mockResolvedValue(false),
      setIsRecurringVisitor: jest.fn().mockResolvedValue(undefined),
      getShownWebPopups: jest.fn().mockResolvedValue([]),
      addShownWebPopup: jest.fn().mockResolvedValue(undefined),
      getHwid: jest.fn().mockResolvedValue('hwid'),
    },
    api: {
      ensureDeviceRegistered: jest.fn().mockResolvedValue(undefined),
      getPopupForms: jest.fn().mockResolvedValue(popupForms),
      getPopupFormContent: jest.fn().mockResolvedValue({ json: '{}' }),
      recordPopupFormEvent: jest.fn().mockResolvedValue(undefined),
    },
    dispatchEvent: jest.fn(),
  };
}

const nextMacrotask = (): Promise<void> => new Promise((resolve) => {
  setTimeout(resolve, 0);
});

const widgets: Array<WebPopupsWidget> = [];

async function start(formFactor: 'DESKTOP' | 'MOBILE', popupForms: Array<WebPopup> = [EXIT]): Promise<WebPopupsWidget> {
  const widget = new WebPopupsWidget(buildPw(popupForms, formFactor));
  widgets.push(widget);
  await widget.run();
  await nextMacrotask();
  return widget;
}

function mouseOut(clientY: number, relatedTarget: EventTarget | null = null): void {
  document.dispatchEvent(new MouseEvent('mouseout', { clientY, relatedTarget }));
}

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

let now = 0;

function scrollPageTo(scrollY: number, atMs: number): void {
  now = atMs;
  Object.defineProperty(window, 'scrollY', { value: scrollY, configurable: true });
  window.dispatchEvent(new Event('scroll'));
}

beforeEach(() => {
  Object.defineProperty(window, 'navigation', { value: new EventTarget(), configurable: true });
  Object.defineProperty(window, 'IntersectionObserver', { value: undefined, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: VIEWPORT_HEIGHT, configurable: true });
  Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  now = 0;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
});

afterEach(() => {
  widgets.splice(0).forEach((widget) => widget.hideAll());
  jest.restoreAllMocks();
  jest.clearAllMocks();
  document.body.innerHTML = '';
  window.history.replaceState({}, '', '/');
});

describe('EXIT_INTENT trigger on a desktop', () => {
  it('waits, ignoring its delay, until the cursor leaves through the top edge', async () => {
    const widget = await start('DESKTOP');

    expect(widget.getState()).toMatchObject({ waiting: ['EXIT-1'], queued: [] });

    mouseOut(10);
    mouseOut(-1, document.body);
    expect(renderWebPopup).not.toHaveBeenCalled();

    mouseOut(0);
    expect(renderWebPopup).toHaveBeenCalledTimes(1);
  });

  it('does not react to the phone signals', async () => {
    await start('DESKTOP');

    setVisibility('hidden');
    setVisibility('visible');
    expect(renderWebPopup).not.toHaveBeenCalled();
  });

  it('stops listening after hideAll()', async () => {
    const widget = await start('DESKTOP');

    widget.hideAll();
    mouseOut(0);
    expect(renderWebPopup).not.toHaveBeenCalled();
  });
});

describe('EXIT_INTENT trigger on a phone', () => {
  it('shows when the visitor comes back from another tab, not when they leave', async () => {
    await start('MOBILE');

    setVisibility('hidden');
    expect(renderWebPopup).not.toHaveBeenCalled();

    setVisibility('visible');
    expect(renderWebPopup).toHaveBeenCalledTimes(1);
  });

  it('shows on a quick finger flick back to the first screen', async () => {
    await start('MOBILE');

    scrollPageTo(3000, 0);
    window.dispatchEvent(new Event('touchmove'));
    scrollPageTo(2000, 2000);
    expect(renderWebPopup).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('touchmove'));
    scrollPageTo(1000, 3000);
    expect(renderWebPopup).not.toHaveBeenCalled();

    window.dispatchEvent(new Event('touchend'));
    scrollPageTo(600, 3100);
    expect(renderWebPopup).toHaveBeenCalledTimes(1);
  });

  it('ignores the same flick without a touch, as a "back to top" button scrolls', async () => {
    await start('MOBILE');

    scrollPageTo(3000, 0);
    scrollPageTo(600, 100);
    expect(renderWebPopup).not.toHaveBeenCalled();
  });

  it('guards Back after the first tap and shows on it', async () => {
    await start('MOBILE');

    const pushState = jest.spyOn(window.history, 'pushState');
    const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    window.dispatchEvent(new Event('pointerdown'));
    window.dispatchEvent(new Event('touchstart'));
    expect(pushState).toHaveBeenCalledTimes(1);
    expect(window.history.state).toMatchObject({ __pwExitIntent: true });

    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    expect(renderWebPopup).toHaveBeenCalledTimes(1);
    expect(back).not.toHaveBeenCalled();
  });

  it('lets Back leave when nothing could be shown', async () => {
    const widget = await start('MOBILE', [EXIT, { ...EXIT, code: 'PAGE-1', trigger_type: 'PAGE_LOAD', delay: 0 }]);
    await nextMacrotask();
    expect(widget.getState().visible).toBe('PAGE-1');

    const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    window.dispatchEvent(new Event('pointerdown'));
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));

    expect(back).toHaveBeenCalledTimes(1);
  });

  it('ignores a popstate that did not leave the guard', async () => {
    await start('MOBILE');

    window.dispatchEvent(new Event('pointerdown'));
    window.history.pushState({ route: 'b' }, '', '/b');
    window.dispatchEvent(new PopStateEvent('popstate', { state: { route: 'b' } }));
    expect(renderWebPopup).not.toHaveBeenCalled();
  });

  it('takes its guard off the history when another signal fires first', async () => {
    await start('MOBILE');

    const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
    window.dispatchEvent(new Event('pointerdown'));
    setVisibility('hidden');
    setVisibility('visible');

    expect(renderWebPopup).toHaveBeenCalledTimes(1);
    expect(back).toHaveBeenCalledTimes(1);
  });

  it('pushes no guard without a gesture and ignores the cursor', async () => {
    const pushState = jest.spyOn(window.history, 'pushState');
    await start('MOBILE');

    mouseOut(0);
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    expect(pushState).not.toHaveBeenCalled();
    expect(renderWebPopup).not.toHaveBeenCalled();
  });

  it('shows once even when several signals fire', async () => {
    await start('MOBILE');

    window.dispatchEvent(new Event('pointerdown'));
    setVisibility('hidden');
    setVisibility('visible');
    window.dispatchEvent(new PopStateEvent('popstate', { state: {} }));

    expect(renderWebPopup).toHaveBeenCalledTimes(1);
  });
});
