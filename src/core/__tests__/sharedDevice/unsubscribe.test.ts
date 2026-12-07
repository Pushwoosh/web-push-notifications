/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, type IPage } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';

describe('shared device: unsubscribe', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });
    browser.setPermission(SHOP, 'granted');
    browser.setPermission(BLOG, 'granted');
  });

  async function visit(url: string): Promise<IPage> {
    const page = await browser.open(url);
    await page.init({ applicationCode: APP });

    return page;
  }

  it.each([
    [SHOP, BLOG],
    [BLOG, SHOP],
  ])('on %s keeps %s from subscribing the shared device again by itself', async (where, other) => {
    await visit(SHOP);
    const page = await visit(where);
    expect(await page.pw.isSubscribed()).toBe(true);

    await page.pw.unsubscribe();
    const tokensBefore = browser.backend.callsOf('registerDevice').filter((request) => request.push_token).length;

    const next = await visit(other);

    expect(await next.pw.isSubscribed()).toBe(false);
    expect(browser.backend.callsOf('registerDevice').filter((request) => request.push_token)).toHaveLength(tokensBefore);
  });

  describe('made before the feature', () => {
    const tokenRegistrations = () => browser.backend.callsOf('registerDevice').filter((request) => request.push_token).length;

    beforeEach(async () => {
      browser.backend.setWebSdkConfig(APP, {});
      await (await visit(BLOG)).pw.unsubscribe();
      browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });
    });

    it('holds on the site and its neighbours once the site brings its device in', async () => {
      const tokensBefore = tokenRegistrations();

      const blog = await visit(BLOG);
      const shop = await visit(SHOP);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(await shop.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });

    it('holds on the site once it joins a device a site without permission brought in', async () => {
      const tokensBefore = tokenRegistrations();

      await visit('https://news.example.com/');
      const blog = await visit(BLOG);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });
  });
});
