import { INBOX_WIDGET_CSS } from '@pushwoosh/websdk-common/inbox';

import { type Pushwoosh } from '../../../core/Pushwoosh';
import { readCssVariableUsages } from '../../../helpers/__tests__/cssVariableUsage';
import { formatStyleVariable } from '../../../helpers/cssVariables';
import { type IInboxMessagePublic } from '../../../models/InboxMessages.types';
import {
  CONFIG_STYLES, COPY_TOAST_DURATION, DEFAULT_CONFIG, STYLE_PREFIX, SYNC_INTERVAL,
} from '../constants';
import { PWInboxWidget } from '../InboxWidget';

function buildCarouselMessage(): IInboxMessagePublic {
  return {
    code: 'abc123',
    title: 'Order shipped',
    message: 'Your order is on its way',
    imageUrl: 'https://cdn/icon.png',
    iconUrl: 'https://cdn/icon.png',
    heroUrl: '',
    layout: 'carousel',
    carousel: [
      { imageUrl: 'https://cdn/1.jpg', caption: 'One', link: '' },
      { imageUrl: 'https://cdn/2.jpg', caption: 'Two', link: '' },
    ],
    customData: {},
    webPopupCode: '',
    buttons: [],
    sendDate: new Date().toISOString(),
    type: 0,
    link: '/',
    isRead: false,
    isActionPerformed: false,
  };
}

function buildWidget(messages: Array<IInboxMessagePublic>, config: object = {}) {
  const pwinbox = {
    loadMessages: jest.fn().mockResolvedValue(messages),
    unreadMessagesCount: jest.fn().mockResolvedValue(messages.length),
    readMessagesWithCodes: jest.fn().mockResolvedValue(undefined),
    deleteMessagesWithCodes: jest.fn().mockResolvedValue(undefined),
    performActionForMessageWithCode: jest.fn().mockResolvedValue(undefined),
    reportButtonClick: jest.fn().mockResolvedValue(undefined),
    syncMessages: jest.fn().mockResolvedValue(undefined),
  };

  const pw = <Pushwoosh><unknown>{
    pwinbox,
    initParams: { inboxWidget: { enable: true, triggerId: 'pwInbox', ...config } },
    push: jest.fn(),
    dispatchEvent: jest.fn(),
  };

  document.body.innerHTML = '<button id="pwInbox"></button>';

  return { widget: new PWInboxWidget(pw), pwinbox, pw };
}

describe('PWInboxWidget', () => {
  it('stays off when inboxWidget.enable is false, as the CDN loader would', async () => {
    const { widget, pwinbox } = buildWidget([buildCarouselMessage()], { enable: false });
    await widget.run();

    expect(document.getElementById('pwInboxWidget')).toBeNull();
    expect(pwinbox.loadMessages).not.toHaveBeenCalled();
  });

  it('names the missing trigger element and where to change it', async () => {
    const { widget } = buildWidget([], { triggerId: 'siteBell' });

    await expect(widget.run()).rejects.toThrow('#siteBell is not on the page');
  });

  it('keeps the new classic cell by default', async () => {
    const { widget } = buildWidget([buildCarouselMessage()]);
    await widget.run();

    expect(document.getElementById('pwInboxWidget')!.classList.contains('pw-inbox-widget--legacy-cell')).toBe(false);
  });

  it('marks the widget legacy when legacyClassicCell is set', async () => {
    const { widget } = buildWidget([buildCarouselMessage()], { legacyClassicCell: true });
    await widget.run();

    expect(document.getElementById('pwInboxWidget')!.classList.contains('pw-inbox-widget--legacy-cell')).toBe(true);
  });

  it('does not refetch right after init, which has just pulled the inbox', async () => {
    const { widget, pwinbox } = buildWidget([buildCarouselMessage()]);
    await widget.run();
    await Promise.resolve();

    widget.toggle(true);

    expect(pwinbox.syncMessages).not.toHaveBeenCalled();
  });

  it('refreshes from the server once the throttle window has passed', async () => {
    jest.useFakeTimers();
    const { widget, pwinbox } = buildWidget([buildCarouselMessage()]);
    await widget.run();

    jest.advanceTimersByTime(SYNC_INTERVAL + 1);
    widget.toggle(true);

    expect(pwinbox.syncMessages).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('does not fire a second refresh while the throttle window is open', async () => {
    jest.useFakeTimers();
    const { widget, pwinbox } = buildWidget([buildCarouselMessage()]);
    await widget.run();

    jest.advanceTimersByTime(SYNC_INTERVAL + 1);
    widget.toggle(true);
    widget.toggle(false);
    widget.toggle(true);

    expect(pwinbox.syncMessages).toHaveBeenCalledTimes(1);
    jest.useRealTimers();
  });

  it('keeps opening the widget when the refresh rejects', async () => {
    const { widget, pwinbox } = buildWidget([buildCarouselMessage()]);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    pwinbox.syncMessages.mockRejectedValue(new Error('offline'));

    await widget.run();
    jest.useFakeTimers();
    jest.advanceTimersByTime(SYNC_INTERVAL + 1);
    widget.toggle(true);
    jest.useRealTimers();
    await Promise.resolve();

    expect(widget.isOpened).toBe(true);
    (<jest.Mock>console.error).mockRestore();
  });

  it('switches the carousel slide on a pager dot, without opening the message', async () => {
    const { widget, pwinbox } = buildWidget([buildCarouselMessage()]);
    await widget.run();
    await Promise.resolve();
    await Promise.resolve();

    widget.toggle(true);

    const item = document.querySelector('.pw-inbox_item')!;
    expect(item.querySelector('.pw-inbox_hero')!.getAttribute('src')).toBe('https://cdn/1.jpg');

    const secondDot = <HTMLElement>item.querySelectorAll('.pw-inbox_dot')[1];
    secondDot.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // Preact applies a state update on the next microtask.
    await Promise.resolve();

    expect(item.querySelector('.pw-inbox_hero')!.getAttribute('src')).toBe('https://cdn/2.jpg');
    expect(pwinbox.performActionForMessageWithCode).not.toHaveBeenCalled();
  });

  it('closes the panel when the message opens a web popup', async () => {
    const message = { ...buildCarouselMessage(), layout: <const>'classic', carousel: [], webPopupCode: 'AAAAA-BBBBB' };
    const { widget, pwinbox } = buildWidget([message]);
    await widget.run();
    await Promise.resolve();
    await Promise.resolve();

    widget.toggle(true);
    expect(widget.isOpened).toBe(true);

    (<HTMLElement>document.querySelector('.pw-inbox_item')).dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(pwinbox.performActionForMessageWithCode).toHaveBeenCalledWith('abc123');
    expect(widget.isOpened).toBe(false);
  });

  it('refuses to navigate to a script url in a slide link', async () => {
    const message = buildCarouselMessage();
    message.carousel[0].link = 'javascript:alert(document.cookie)';
    const { widget, pwinbox } = buildWidget([message]);
    const navigationLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await widget.run();
    await Promise.resolve();
    await Promise.resolve();

    widget.toggle(true);

    (<HTMLElement>document.querySelector('.pw-inbox_slide')).dispatchEvent(new MouseEvent('click', { bubbles: true }));

    const navigated = navigationLog.mock.calls
      .filter((call) => String(call[0]).indexOf('Not implemented: navigation') !== -1);

    expect(navigated).toHaveLength(0);
    // A dropped slide link is the same as no slide link: the tap performs the
    // message's own action, which is scheme-guarded in its turn.
    expect(pwinbox.performActionForMessageWithCode).toHaveBeenCalledWith('abc123');
    navigationLog.mockRestore();
  });

  it('removes a message from its remove icon, without opening it', async () => {
    const { widget, pwinbox } = buildWidget([buildCarouselMessage()]);
    await widget.run();
    await Promise.resolve();
    await Promise.resolve();

    widget.toggle(true);

    (<HTMLElement>document.querySelector('.pw-inbox_item-remove')).dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(pwinbox.deleteMessagesWithCodes).toHaveBeenCalledWith(['abc123']);
    expect(pwinbox.performActionForMessageWithCode).not.toHaveBeenCalled();
    expect(widget.isOpened).toBe(true);
  });

  it('renders campaign text as text, not markup', async () => {
    const message = { ...buildCarouselMessage(), layout: <const>'classic', carousel: [], title: '<img src=x onerror=alert(1)>' };
    const { widget } = buildWidget([message]);
    await widget.run();
    await Promise.resolve();
    await Promise.resolve();

    expect(document.querySelector('.pw-inbox_item img[src="x"]')).toBeNull();
    expect(document.querySelector('.pw-inbox_item-title')!.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('closes on a click outside the messages', async () => {
    const { widget } = buildWidget([buildCarouselMessage()]);
    await widget.run();
    await Promise.resolve();
    await Promise.resolve();

    widget.toggle(true);
    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(widget.isOpened).toBe(false);
  });

  it('remembers the chosen slide across a re-render', async () => {
    const { widget } = buildWidget([buildCarouselMessage()]);
    await widget.run();
    await Promise.resolve();
    await Promise.resolve();

    widget.toggle(true);

    const dot = <HTMLElement>document.querySelectorAll('.pw-inbox_dot')[1];
    dot.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // What `update-inbox-messages` triggers after a server refresh.
    (<{ updateInbox(): void }><unknown>widget).updateInbox();
    await Promise.resolve();
    await Promise.resolve();

    expect(document.querySelector('.pw-inbox_hero')!.getAttribute('src')).toBe('https://cdn/2.jpg');
  });
});

describe('PWInboxWidget card buttons', () => {
  const BUTTONS: IInboxMessagePublic['buttons'] = [
    { id: '0', title: 'Copy code', textColor: '#FFFFFF', bgColor: '#0E72E5', borderColor: '', action: 'copy', url: '', copyText: 'WEEKEND20', data: {} },
    { id: '1', title: 'Shop', textColor: '', bgColor: '', borderColor: '', action: 'open', url: 'https://shop/sale', copyText: '', data: {} },
    { id: '2', title: 'Ping', textColor: '', bgColor: '', borderColor: '', action: 'custom', url: '', copyText: '', data: { screen: 'promo' } },
  ];
  let consoleError: jest.SpyInstance;

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    consoleError.mockRestore();
    jest.useRealTimers();
  });

  function navigations(): number {
    return consoleError.mock.calls.filter((call) => String(call[0]).indexOf('Not implemented: navigation') !== -1).length;
  }

  async function open(buttons: IInboxMessagePublic['buttons'] = BUTTONS) {
    const message = { ...buildCarouselMessage(), layout: <const>'classic', carousel: [], buttons };
    const built = buildWidget([message]);
    await built.widget.run();
    await Promise.resolve();
    await Promise.resolve();
    built.widget.toggle(true);

    return built;
  }

  function tap(title: string) {
    const button = [...document.querySelectorAll<HTMLElement>('.pw-inbox_button')].find((element) => element.textContent === title)!;
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  }

  async function flush() {
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve();
    }
  }

  it('draws the buttons as text, with no markup from the campaign', async () => {
    await open([{ ...BUTTONS[2], title: '<img src=x onerror=alert(1)>' }]);

    expect(document.querySelector('.pw-inbox_buttons img')).toBeNull();
    expect(document.querySelector('.pw-inbox_button')!.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('copies the text, confirms it and reports the tap without opening the message', async () => {
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    jest.useFakeTimers();
    const { widget, pwinbox } = await open();

    tap('Copy code');
    await flush();

    expect(writeText).toHaveBeenCalledWith('WEEKEND20');
    expect(document.querySelector('.pw-inbox_toast')!.textContent).toBe('Copied');
    expect(pwinbox.reportButtonClick).toHaveBeenCalledWith('abc123', '0');
    expect(pwinbox.performActionForMessageWithCode).not.toHaveBeenCalled();
    expect(widget.isOpened).toBe(true);

    jest.advanceTimersByTime(COPY_TOAST_DURATION);
    expect(document.querySelector('.pw-inbox_toast')).toBeNull();
  });

  it('navigates an open button to its url after reporting the tap', async () => {
    const { pwinbox } = await open();

    tap('Shop');
    await flush();

    expect(pwinbox.reportButtonClick).toHaveBeenCalledWith('abc123', '1');
    expect(navigations()).toBe(1);
    expect(pwinbox.performActionForMessageWithCode).not.toHaveBeenCalled();
  });

  it('navigates only once the click reports are sent', async () => {
    const { pwinbox } = await open();
    let sent: () => void = () => undefined;
    pwinbox.reportButtonClick.mockReturnValue(new Promise<void>((resolve) => {
      sent = resolve;
    }));

    tap('Shop');
    await flush();
    expect(navigations()).toBe(0);

    sent();
    await flush();
    expect(navigations()).toBe(1);
  });

  it('refuses to navigate to a script url', async () => {
    const { pwinbox } = await open([{ ...BUTTONS[1], url: 'javascript:alert(document.cookie)' }]);

    tap('Shop');
    await flush();

    expect(navigations()).toBe(0);
    expect(pwinbox.reportButtonClick).toHaveBeenCalledWith('abc123', '1');
  });

  it('hands a custom button to the site as an event', async () => {
    const { pw, pwinbox } = await open();

    tap('Ping');
    await flush();

    expect(pw.dispatchEvent).toHaveBeenCalledWith('click-inbox-button', { messageCode: 'abc123', buttonId: '2', data: { screen: 'promo' } });
    expect(pwinbox.reportButtonClick).toHaveBeenCalledWith('abc123', '2');
    expect(navigations()).toBe(0);
  });

  it('hands the data of an open or copy button to the site as well, and still runs the action (contract v9)', async () => {
    const { pw } = await open([
      { ...BUTTONS[0], data: { promo: 'WEEKEND20' } },
      { ...BUTTONS[1], data: { screen: 'sale' } },
    ]);

    tap('Shop');
    await flush();
    expect(pw.dispatchEvent).toHaveBeenCalledWith('click-inbox-button', { messageCode: 'abc123', buttonId: '1', data: { screen: 'sale' } });
    expect(navigations()).toBe(1);
  });

  it('keeps an open or copy button without data off the site event', async () => {
    const { pw } = await open();

    tap('Shop');
    await flush();
    expect(pw.dispatchEvent).not.toHaveBeenCalledWith('click-inbox-button', expect.anything());
  });

  it('draws the border color of an outline button', async () => {
    await open([{ ...BUTTONS[1], title: 'Later', textColor: '#0E72E5', borderColor: '#0E72E5' }]);

    const button = [...document.querySelectorAll<HTMLElement>('.pw-inbox_button')].find((element) => element.textContent === 'Later')!;
    expect(button.style.boxShadow).toBe('inset 0 0 0 1px #0E72E5');
  });
});

describe('PWInboxWidget style variables', () => {
  const css = INBOX_WIDGET_CSS;

  function roots() {
    return {
      widget: document.getElementById('pwInboxWidget')!,
      trigger: document.getElementById('pwInbox')!,
    };
  }

  it('puts every configured style on the widget root, not on :root', async () => {
    const { widget } = buildWidget([]);
    await widget.run();

    const root = roots().widget;

    CONFIG_STYLES.forEach(({ name, type }) => {
      expect([name, root.style.getPropertyValue(`--${STYLE_PREFIX}-${name}`)])
        .toEqual([name, formatStyleVariable(type, DEFAULT_CONFIG[name])]);
    });

    expect(document.documentElement.getAttribute('style')).toBeNull();
  });

  it('sets the badge variables on the trigger, which lives outside the widget', async () => {
    const { widget } = buildWidget([], { badgeBgColor: '#010203' });
    await widget.run();

    expect(roots().trigger.style.getPropertyValue(`--${STYLE_PREFIX}-badgeBgColor`)).toBe('#010203');
  });

  it('has a setter for every variable the stylesheet reads', async () => {
    const { widget } = buildWidget([]);
    await widget.run();

    const { widget: root, trigger } = roots();
    const unset = [...new Set(readCssVariableUsages(css, STYLE_PREFIX).map((usage) => usage.name))]
      .filter((name) => !root.style.getPropertyValue(`--${STYLE_PREFIX}-${name}`)
        && !trigger.style.getPropertyValue(`--${STYLE_PREFIX}-${name}`));

    expect(unset).toEqual([]);
  });

  it('leaves an invalid colour unset, so the stylesheet fallback applies', async () => {
    const { widget } = buildWidget([], { bgColor: 'rgb(oops)' });
    await widget.run();

    expect(roots().widget.style.getPropertyValue(`--${STYLE_PREFIX}-bgColor`)).toBe('');
    expect(css).toContain(`var(--${STYLE_PREFIX}-bgColor, ${DEFAULT_CONFIG.bgColor})`);
  });

  it('leaves an invalid size unset rather than shipping a broken length', async () => {
    const { widget } = buildWidget([], { widgetWidth: '350px' });
    await widget.run();

    expect(roots().widget.style.getPropertyValue(`--${STYLE_PREFIX}-widgetWidth`)).toBe('');
  });

  it('keeps a rule-breaking string inside its own custom property', async () => {
    const { widget } = buildWidget([], { fontFamily: 'serif; position: fixed' });
    await widget.run();

    expect(roots().widget.style.position).toBe('');
  });
});
