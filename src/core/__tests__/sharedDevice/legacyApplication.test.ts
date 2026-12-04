/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, type IPage, isInvitedToSubscribe } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';

describe('shared device: init on a legacy application', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
  });

  async function visit(url: string): Promise<IPage> {
    const page = await browser.open(url);
    await page.init({ applicationCode: APP });

    return page;
  }

  it('keeps the sites on the shared device when the server hands the feature among the modules', async () => {
    browser.backend.setWebSdkModules(APP, { sharedDevice: { enable: true } });
    browser.setPermission(SHOP, 'granted');
    const shared = await (await visit(SHOP)).pw.getHWID();

    const blog = await visit(BLOG);

    expect(await blog.pw.getHWID()).toBe(shared);
    expect(await isInvitedToSubscribe(blog)).toBe(false);
  });

  it('gives each site a device of its own when the modules lack the feature', async () => {
    browser.backend.setWebSdkModules(APP, {});
    browser.setPermission(SHOP, 'granted');
    const shop = await (await visit(SHOP)).pw.getHWID();

    const blog = await visit(BLOG);

    expect(await blog.pw.getHWID()).not.toBe(shop);
  });
});
