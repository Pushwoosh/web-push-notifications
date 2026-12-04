/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, type IPage } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';
const ROOT = 'https://example.com/';

describe('shared device: setCommunicationEnabled', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });
    browser.setPermission(SHOP, 'granted');
    browser.setPermission(ROOT, 'granted');
  });

  async function visit(url: string): Promise<IPage> {
    const page = await browser.open(url);
    await page.init({ applicationCode: APP });

    return page;
  }

  const tokenRegistrations = () => browser.backend.callsOf('registerDevice').filter((request) => request.push_token).length;

  it('retires the shared device on a refusal and lets a consent join the current one', async () => {
    const shared = await (await visit(SHOP)).pw.getHWID();

    await (await visit(BLOG)).pw.setCommunicationEnabled(false);
    expect(browser.backend.callsOf('unregisterDevice', shared)).toHaveLength(1);

    const tokensBefore = tokenRegistrations();
    const shop = await visit(SHOP);
    const root = await visit(ROOT);
    const next = await shop.pw.getHWID();

    expect(next).not.toBe(shared);
    expect(await root.pw.getHWID()).toBe(next);
    expect(await shop.pw.isSubscribed()).toBe(false);
    expect(await root.pw.isSubscribed()).toBe(false);
    expect(tokenRegistrations()).toBe(tokensBefore);

    await (await visit(SHOP)).pw.subscribe();
    const blog = await visit(BLOG);
    await blog.pw.setCommunicationEnabled(true);

    expect(await blog.pw.getHWID()).toBe(next);
    expect(await blog.pw.isSubscribed()).toBe(true);
  });

  it('takes a consent on a granted site that rides the shared subscription without a token of its own', async () => {
    browser.setPermission(BLOG, 'granted');
    const shared = await (await visit(SHOP)).pw.getHWID();
    const blog = await visit(BLOG);

    const changes: boolean[] = [];
    blog.pw.addEventHandler('change-enabled-communication', ({ isEnabled }) => {
      changes.push(isEnabled);
    });

    await blog.pw.setCommunicationEnabled(true);

    expect(changes).toEqual([true]);
    expect(browser.backend.callsOf('postEvent', shared).map((request) => request.event)).toContain('GDPRConsent');
    expect(await blog.pw.isSubscribed()).toBe(true);
  });
});
