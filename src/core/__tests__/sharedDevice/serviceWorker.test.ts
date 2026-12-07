/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';
const ON = { sharedDevice: { enable: true } };

describe('shared device: service worker on pushsubscriptionchange', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, ON);
    browser.setPermission(SHOP, 'granted');
  });

  it('registers the new push token and keeps the owner it cannot see', async () => {
    const shop = await browser.open(SHOP);
    await shop.init({ applicationCode: APP });
    const shared = await shop.pw.getHWID();

    const renewed = await browser.renewPushSubscription();

    const registrations = browser.backend.callsOf('registerDevice', shared);
    expect(registrations[registrations.length - 1]).toEqual(expect.objectContaining({
      push_token: renewed?.endpoint,
      keep_user_id: true,
    }));
  });

  it('keeps the shared subscription when the browser renews the subscription of a merged site', async () => {
    browser.backend.setWebSdkConfig(APP, {});
    browser.setPermission(BLOG, 'granted');
    for (const url of [SHOP, BLOG]) {
      await (await browser.open(url)).init({ applicationCode: APP });
    }
    browser.backend.setWebSdkConfig(APP, ON);

    const shop = await browser.open(SHOP);
    await shop.init({ applicationCode: APP });
    const shared = await shop.pw.getHWID();
    await (await browser.open(BLOG)).init({ applicationCode: APP });

    await browser.renewPushSubscription();

    expect(browser.subscription(BLOG)).toBeNull();
    expect(browser.backend.device(APP, shared)?.pushToken).toBe(browser.subscription(SHOP)?.endpoint);
    expect(browser.deliveries(APP)).toBe(1);
  });
});
