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

const CLICK: WebPopup = {
  code: 'CLICK-1',
  popup_form_content_code: 'CONTENT-1',
  device_type: 'ALL',
  visitors_type: 'ALL',
  matching_pages: [],
  delay: 0,
  frequency: 'ONCE',
  trigger_type: 'CLICK',
  css_selector: '#promo, .gift',
};

function buildPw(popupForms: Array<WebPopup>, formFactor: 'DESKTOP' | 'MOBILE' = 'DESKTOP') {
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

async function start(popupForms: Array<WebPopup> = [CLICK]): Promise<{ widget: WebPopupsWidget; pw: Pushwoosh }> {
  const pw = buildPw(popupForms);
  const widget = new WebPopupsWidget(pw);
  widgets.push(widget);
  await widget.run();
  await nextMacrotask();
  return { widget, pw };
}

function click(target: Element): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  target.dispatchEvent(event);
  return event;
}

function mount(html: string): void {
  document.body.insertAdjacentHTML('beforeend', html);
}

beforeEach(() => {
  Object.defineProperty(window, 'navigation', { value: new EventTarget(), configurable: true });
  Object.defineProperty(window, 'IntersectionObserver', { value: undefined, configurable: true });
});

afterEach(() => {
  widgets.splice(0).forEach((widget) => {
    widget.hideAll();
    (widget as unknown as { stopClickWatch: (() => void) | null }).stopClickWatch?.();
  });
  jest.clearAllMocks();
  document.body.innerHTML = '';
  window.history.replaceState({}, '', '/');
});

describe('CLICK trigger', () => {
  it('does not show by itself and is not armed', async () => {
    const { widget } = await start();

    expect(renderWebPopup).not.toHaveBeenCalled();
    expect(widget.getState()).toMatchObject({ waiting: [], queued: [] });
  });

  it('opens on a click on a matching element or inside one, and blocks its default action', async () => {
    mount('<a id="promo" href="#go"><span id="label">Get a discount</span></a>');
    const { widget } = await start();

    const event = click(document.getElementById('label')!);

    expect(renderWebPopup).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
    expect(widget.getVisibleCode()).toBe('CLICK-1');
  });

  it('matches any selector of the list and elements rendered after load', async () => {
    await start();
    mount('<button class="gift">Gift</button>');

    click(document.querySelector('.gift')!);

    expect(renderWebPopup).toHaveBeenCalledTimes(1);
  });

  it('ignores clicks elsewhere and leaves them alone', async () => {
    mount('<a id="other" href="#go">Other</a>');
    await start();

    const event = click(document.getElementById('other')!);

    expect(renderWebPopup).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('opens again on every click, whatever the frequency', async () => {
    mount('<button id="promo">Promo</button>');
    const { widget, pw } = await start();

    click(document.getElementById('promo')!);
    widget.hide();
    click(document.getElementById('promo')!);

    expect(renderWebPopup).toHaveBeenCalledTimes(2);
    expect(pw.data.addShownWebPopup).not.toHaveBeenCalled();
  });

  it('does not open a second popup while one is on screen', async () => {
    mount('<button id="promo">Promo</button>');
    await start();

    click(document.getElementById('promo')!);
    const second = click(document.getElementById('promo')!);

    expect(renderWebPopup).toHaveBeenCalledTimes(1);
    expect(second.defaultPrevented).toBe(false);
  });

  it('follows the page rules', async () => {
    mount('<button id="promo">Promo</button>');
    await start([{ ...CLICK, matching_page_rules: [{ path: '/sale', operator: 'EQUALS' }] }]);

    click(document.getElementById('promo')!);
    expect(renderWebPopup).not.toHaveBeenCalled();
  });

  it('follows the device type', async () => {
    mount('<button id="promo">Promo</button>');
    await start([{ ...CLICK, device_type: 'MOBILE' }]);

    click(document.getElementById('promo')!);
    expect(renderWebPopup).not.toHaveBeenCalled();
  });

  it('ignores an invalid selector without breaking the click', async () => {
    mount('<a id="promo" href="#go">Promo</a>');
    await start([{ ...CLICK, css_selector: '#promo[' }]);

    const event = click(document.getElementById('promo')!);

    expect(renderWebPopup).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
