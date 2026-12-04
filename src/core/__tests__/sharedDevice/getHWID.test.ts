/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser } from './browser';

const APP = 'AAAAA-BBBBB';
const OTHER_APP = 'CCCCC-DDDDD';
const ON = { sharedDevice: { enable: true } };

describe('shared device: init → getHWID', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, ON);
    browser.backend.setWebSdkConfig(OTHER_APP, ON);
  });

  async function visit(url: string, application = APP): Promise<string> {
    const page = await browser.open(url);
    await page.init({ applicationCode: application });

    return page.pw.getHWID();
  }

  it('makes the device of the first site shared when there is none', async () => {
    const blog = await visit('https://blog.example.com/');
    const shop = await visit('https://shop.example.com/');

    expect(shop).toBe(blog);
  });

  it('makes a site device subscribed before the feature shared over an unsubscribed one', async () => {
    browser.backend.setWebSdkConfig(APP, {});
    browser.setPermission('https://shop.example.com/', 'granted');
    const subscribedShop = await visit('https://shop.example.com/');

    browser.backend.setWebSdkConfig(APP, ON);
    await visit('https://blog.example.com/');

    expect(await visit('https://shop.example.com/')).toBe(subscribedShop);
    expect(await visit('https://blog.example.com/')).toBe(subscribedShop);
  });

  it('does not share a device between sites of a shared hosting', async () => {
    const shop = await visit('https://shop.vercel.app/');
    const blog = await visit('https://blog.vercel.app/');

    expect(blog).not.toBe(shop);
  });

  it('does not share a device between applications on one root domain', async () => {
    const shop = await visit('https://shop.example.com/', APP);
    const blog = await visit('https://blog.example.com/', OTHER_APP);

    expect(blog).not.toBe(shop);
  });

  it('gives a site that was on the shared device its own one once the feature is off', async () => {
    browser.setPermission('https://shop.example.com/', 'granted');
    const shop = await visit('https://shop.example.com/');
    expect(await visit('https://blog.example.com/')).toBe(shop);

    browser.backend.setWebSdkConfig(APP, {});

    expect(await visit('https://blog.example.com/')).not.toBe(shop);
  });
});
