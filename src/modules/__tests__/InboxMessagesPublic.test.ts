import { type IModuleRegistry } from '../../core/Pushwoosh.types';
import { type default as InboxMessagesModel } from '../../models/InboxMessages';
import { type IInboxMessage } from '../../models/InboxMessages.types';
import { type Api } from '../Api/Api';
import { type Data } from '../Data/Data';
import InboxMessagesPublic from '../InboxMessagesPublic';

function buildMessage(actionParams: object): IInboxMessage {
  return {
    inbox_id: 'abc123',
    order: '777',
    rt: '1790000000',
    send_date: '1789000000',
    title: 'Order shipped',
    text: 'Your order is on its way',
    image: 'https://cdn/icon.png',
    action_type: 1,
    action_params: JSON.stringify(actionParams),
    status: 1,
  };
}

function buildModule(
  message: IInboxMessage,
  moduleRegistry: IModuleRegistry = {},
  loadWebPopups: () => Promise<IModuleRegistry['webPopups']> = () => Promise.resolve(undefined),
) {
  const inboxModel = <InboxMessagesModel><unknown>{
    getMessage: jest.fn().mockResolvedValue(message),
    putMessage: jest.fn().mockResolvedValue(undefined),
  };
  const api = <Api><unknown>{ inboxStatus: jest.fn().mockResolvedValue(undefined) };

  return Object.assign(new InboxMessagesPublic(<Data>{}, api, inboxModel, moduleRegistry, loadWebPopups), { mocks: { api, inboxModel } });
}

function buildWebPopups(shown: boolean) {
  return <IModuleRegistry>{
    webPopups: <IModuleRegistry['webPopups']><unknown>{ show: jest.fn().mockResolvedValue(shown) },
  };
}

// `location.href` is non-configurable in jsdom, so it cannot be stubbed. jsdom
// instead reports every navigation attempt through the virtual console.
let navigationLog: jest.SpyInstance;

function navigationAttempts(): number {
  return navigationLog.mock.calls
    .filter((call) => String(call[0]).indexOf('Not implemented: navigation') !== -1)
    .length;
}

beforeEach(() => {
  navigationLog = jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  navigationLog.mockRestore();
});

describe('performActionForMessageWithCode', () => {
  it('refuses to navigate to a script url from a campaign', async () => {
    // `messageTypeFactory` calls anything not starting with "http" a deeplink,
    // so a javascript: url lands in exactly that branch.
    await buildModule(buildMessage({ l: 'javascript:alert(document.cookie)' }))
      .performActionForMessageWithCode('abc123');

    expect(navigationAttempts()).toBe(0);
  });

  it('refuses the obfuscated variants a browser would still run', async () => {
    const urls = ['  javascript:alert(1)', 'java\tscript:alert(1)', 'data:text/html,<script>alert(1)</script>'];

    for (const l of urls) {
      await buildModule(buildMessage({ l })).performActionForMessageWithCode('abc123');
    }

    expect(navigationAttempts()).toBe(0);
  });

  it('still follows an ordinary url and a deep link', async () => {
    await buildModule(buildMessage({ l: 'https://shop/orders' })).performActionForMessageWithCode('abc123');
    await buildModule(buildMessage({ l: 'myapp://orders/42' })).performActionForMessageWithCode('abc123');

    expect(navigationAttempts()).toBe(2);
  });

  it('opens the web popup instead of the link it ships with', async () => {
    const registry = buildWebPopups(true);

    await buildModule(buildMessage({ wp: 'AAAAA-BBBBB', l: 'https://shop/orders' }), registry)
      .performActionForMessageWithCode('abc123');

    expect(registry.webPopups!.show).toHaveBeenCalledWith('AAAAA-BBBBB');
    expect(navigationAttempts()).toBe(0);
  });

  it('falls back to the link when the popups widget refuses the code', async () => {
    await buildModule(buildMessage({ wp: 'AAAAA-BBBBB', l: 'https://shop/orders' }), buildWebPopups(false))
      .performActionForMessageWithCode('abc123');

    expect(navigationAttempts()).toBe(1);
  });

  it('falls back to the link when the popups widget is not loaded', async () => {
    await buildModule(buildMessage({ wp: 'AAAAA-BBBBB', l: 'https://shop/orders' }))
      .performActionForMessageWithCode('abc123');

    expect(navigationAttempts()).toBe(1);
  });

  it('loads the popups widget on tap when it is missing, then shows the popup', async () => {
    const registry: IModuleRegistry = {};
    const { webPopups } = buildWebPopups(true);
    const loadWebPopups = jest.fn(async () => {
      registry.webPopups = webPopups;

      return webPopups;
    });

    await buildModule(buildMessage({ wp: 'CONTENT-1', l: 'https://shop/orders' }), registry, loadWebPopups)
      .performActionForMessageWithCode('abc123');

    expect(loadWebPopups).toHaveBeenCalledTimes(1);
    expect(webPopups!.show).toHaveBeenCalledWith('CONTENT-1');
    expect(navigationAttempts()).toBe(0);
  });

  it('does not load the widget again when it is already there', async () => {
    const loadWebPopups = jest.fn();

    await buildModule(buildMessage({ wp: 'CONTENT-1' }), buildWebPopups(true), loadWebPopups)
      .performActionForMessageWithCode('abc123');

    expect(loadWebPopups).not.toHaveBeenCalled();
  });

  it('falls back to the link when the widget bundle fails to load', async () => {
    const failures = [jest.fn().mockResolvedValue(undefined), jest.fn().mockRejectedValue(new Error('network'))];

    for (const loadWebPopups of failures) {
      await buildModule(buildMessage({ wp: 'CONTENT-1', l: 'https://shop/orders' }), {}, loadWebPopups)
        .performActionForMessageWithCode('abc123');
    }

    expect(navigationAttempts()).toBe(2);
  });

  it('marks a web popup message opened', async () => {
    const message = buildMessage({ wp: 'AAAAA-BBBBB' });

    await buildModule(message, buildWebPopups(true)).performActionForMessageWithCode('abc123');

    expect(message.status).toBe(3);
  });

  it('marks the message opened even when the link is refused', async () => {
    const message = buildMessage({ l: 'javascript:alert(1)' });

    await buildModule(message).performActionForMessageWithCode('abc123');

    expect(message.status).toBe(3);
  });
});

describe('publicMessageBuilder layout', () => {
  const data = <Data><unknown>{
    getDefaultNotificationImage: jest.fn().mockResolvedValue('https://cdn/default.png'),
    getDefaultNotificationTitle: jest.fn().mockResolvedValue('Site name'),
  };

  async function layoutOf(actionParams: object, overrides: Partial<IInboxMessage> = {}) {
    const message = { ...buildMessage(actionParams), ...overrides };
    const module = new InboxMessagesPublic(data, <Api>{}, <InboxMessagesModel>{});

    return (await module.publicMessageBuilder(message)).layout;
  }

  it('draws the requested layout when it can render', async () => {
    expect(await layoutOf({ b: 'https://cdn/b.jpg', u: { displayType: 'captioned' } })).toBe('captioned');
    expect(await layoutOf({ u: { displayType: 'carousel', carousel: [{ image: 'https://cdn/1.jpg' }] } })).toBe('carousel');
  });

  it('lets the icon stand in as the hero of a requested banner', async () => {
    expect(await layoutOf({ u: { displayType: 'banner' } })).toBe('banner');
  });

  it('runs the heuristic on the campaign banner only, never on the icon', async () => {
    expect(await layoutOf({ b: 'https://cdn/b.jpg' })).toBe('captioned');
    expect(await layoutOf({ b: 'https://cdn/b.jpg' }, { title: '' })).toBe('banner');
    expect(await layoutOf({})).toBe('classic');
  });

  it('resolves before the default title stands in, so a titleless captioned degrades', async () => {
    expect(await layoutOf({ b: 'https://cdn/b.jpg', u: { displayType: 'captioned' } }, { title: '' })).toBe('classic');
  });
});

describe('reportButtonClick', () => {
  const calls = (api: Api) => (<jest.Mock>api.inboxStatus).mock.calls
    .map(([order, status, buttonId, init]) => [order, status, buttonId, init?.keepalive]);

  it('reports the message opened, then status 6 with the button id, without running its action', async () => {
    const message = buildMessage({ l: 'https://shop/orders', u: { buttons: [{ title: 'Go', url: 'https://shop' }] } });
    const module = buildModule(message);

    await module.reportButtonClick('abc123', '1');

    expect(calls(module.mocks.api)).toEqual([['777', 3, undefined, true], ['777', 6, '1', true]]);
    expect(module.mocks.inboxModel.putMessage).toHaveBeenCalledWith(expect.objectContaining({ status: 3 }));
    expect(navigationAttempts()).toBe(0);
  });

  it('reports the open once per message', async () => {
    const message = { ...buildMessage({}), status: <const>3 };
    const module = buildModule(message);

    await module.reportButtonClick('abc123', '0');

    expect(calls(module.mocks.api)).toEqual([['777', 6, '0', true]]);
    expect(module.mocks.inboxModel.putMessage).not.toHaveBeenCalled();
  });

  it('resolves once both requests are sent, without waiting for their answers', async () => {
    const module = buildModule(buildMessage({}));
    (<jest.Mock>module.mocks.api.inboxStatus).mockImplementation((_o, _s, _b, init: { onSent: () => void }) => {
      init.onSent();
      return new Promise(() => undefined);
    });

    await module.reportButtonClick('abc123', '1');

    expect(calls(module.mocks.api)).toEqual([['777', 3, undefined, true], ['777', 6, '1', true]]);
  });

  it('starts status 6 only after status 3 is sent', async () => {
    const module = buildModule(buildMessage({}));
    (<jest.Mock>module.mocks.api.inboxStatus).mockReturnValueOnce(new Promise(() => undefined));

    void module.reportButtonClick('abc123', '1');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(calls(module.mocks.api)).toEqual([['777', 3, undefined, true]]);
  });

  it('reports the open for a message that was only read', async () => {
    const message = { ...buildMessage({}), status: <const>2 };
    const module = buildModule(message);

    await module.reportButtonClick('abc123', '2');

    expect(calls(module.mocks.api)).toEqual([['777', 3, undefined, true], ['777', 6, '2', true]]);
  });
});

describe('publicMessageBuilder buttons', () => {
  const data = <Data><unknown>{
    getDefaultNotificationImage: jest.fn().mockResolvedValue(''),
    getDefaultNotificationTitle: jest.fn().mockResolvedValue('Site name'),
  };

  it('exposes the buttons of u, as an object or a JSON string, and keeps them out of customData', async () => {
    const u = { buttons: [{ id: '0', title: 'Copy', action: 'copy', copy_text: 'WEEKEND20' }], screen: 'promo' };
    const module = new InboxMessagesPublic(data, <Api>{}, <InboxMessagesModel>{});

    for (const form of [u, JSON.stringify(u)]) {
      const message = await module.publicMessageBuilder(buildMessage({ u: form }));

      expect(message.buttons).toEqual([expect.objectContaining({ id: '0', title: 'Copy', action: 'copy', copyText: 'WEEKEND20' })]);
      expect(message.customData).toEqual({ screen: 'promo' });
    }
  });

  it('has no buttons for a message without them', async () => {
    const module = new InboxMessagesPublic(data, <Api>{}, <InboxMessagesModel>{});

    expect((await module.publicMessageBuilder(buildMessage({}))).buttons).toEqual([]);
  });
});
