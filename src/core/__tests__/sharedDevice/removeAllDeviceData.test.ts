/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, type IPage, isInvitedToSubscribe } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';
const ROOT = 'https://example.com/';

describe('shared device: removeAllDeviceData', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });
    browser.setPermission(SHOP, 'granted');
  });

  async function visit(url: string): Promise<IPage> {
    const page = await browser.open(url);
    await page.init({ applicationCode: APP });

    return page;
  }

  it('deletes the shared device, moves the others to a new one and leaves that one alone afterwards', async () => {
    const shared = await (await visit(SHOP)).pw.getHWID();

    await (await visit(BLOG)).pw.removeAllDeviceData();
    expect(browser.backend.callsOf('deleteDevice', shared)).toHaveLength(1);

    const shop = await visit(SHOP);
    const root = await visit(ROOT);
    const next = await shop.pw.getHWID();

    expect(next).not.toBe(shared);
    expect(await root.pw.getHWID()).toBe(next);
    expect(await shop.pw.isSubscribed()).toBe(false);
    expect(await root.pw.isSubscribed()).toBe(false);

    await (await visit(SHOP)).pw.subscribe();
    const callsFrom = browser.backend.calls.length;
    await visit(BLOG);

    expect(browser.backend.calls.slice(callsFrom).filter((call) => call.method === 'unregisterDevice')).toHaveLength(0);
    expect(browser.backend.device(APP, next)?.pushToken).toBeTruthy();
  });

  it('leaves a site without permission inviting the visitor to the new shared device', async () => {
    await visit(SHOP);
    await (await visit(BLOG)).pw.removeAllDeviceData();

    expect(await isInvitedToSubscribe(await visit(ROOT))).toBe(true);
  });
});
