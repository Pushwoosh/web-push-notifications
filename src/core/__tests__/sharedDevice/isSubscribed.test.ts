/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, isInvitedToSubscribe } from './browser';

const APP = 'AAAAA-BBBBB';
const OTHER_APP = 'CCCCC-DDDDD';
const ON = { sharedDevice: { enable: true } };

describe('shared device: init → isSubscribed', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, ON);
    browser.backend.setWebSdkConfig(OTHER_APP, ON);
  });

  async function visit(url: string, application = APP) {
    const page = await browser.open(url);
    await page.init({ applicationCode: application });

    return { hwid: await page.pw.getHWID(), isSubscribed: await page.pw.isSubscribed() };
  }

  async function subscribeOn(url: string, application = APP) {
    browser.setPermission(url, 'granted');

    return visit(url, application);
  }

  it.each([
    ['https://shop.example.com/', 'https://blog.example.com/'],
    ['https://shop.example.com/', 'https://example.com/'],
    ['https://shop.example.co.uk/', 'https://blog.example.co.uk/'],
  ])('is subscribed on %s and then on %s when the shared device is', async (first, second) => {
    expect((await subscribeOn(first)).isSubscribed).toBe(true);

    expect((await visit(second)).isSubscribed).toBe(true);
  });

  it('is not subscribed when neither the shared device nor the site is', async () => {
    await visit('https://shop.example.com/');

    expect((await visit('https://blog.example.com/')).isSubscribed).toBe(false);
  });

  it('is subscribed where the shared device came unsubscribed from another site and this one was subscribed', async () => {
    browser.backend.setWebSdkConfig(APP, {});
    await subscribeOn('https://shop.example.com/');

    browser.backend.setWebSdkConfig(APP, ON);
    await visit('https://blog.example.com/');
    await visit('https://shop.example.com/');

    expect((await visit('https://blog.example.com/')).isSubscribed).toBe(true);
  });

  it('is not subscribed on a shared hosting site next to a subscribed one', async () => {
    await subscribeOn('https://shop.vercel.app/');

    expect((await visit('https://blog.vercel.app/')).isSubscribed).toBe(false);
  });

  it('is not subscribed in another application on the same root domain', async () => {
    await subscribeOn('https://shop.example.com/', APP);

    expect((await visit('https://blog.example.com/', OTHER_APP)).isSubscribed).toBe(false);
  });

  it('is not subscribed on another site once the feature is off', async () => {
    await subscribeOn('https://shop.example.com/');
    await visit('https://blog.example.com/');

    browser.backend.setWebSdkConfig(APP, {});

    expect((await visit('https://blog.example.com/')).isSubscribed).toBe(false);
  });

  it('asks instead of subscribing quietly where the shared subscription is gone', async () => {
    const shop = await subscribeOn('https://shop.example.com/');
    browser.backend.device(APP, shop.hwid)!.pushToken = undefined;
    browser.setPermission('https://blog.example.com/', 'granted');
    const tokensBefore = browser.backend.callsOf('registerDevice').filter((request) => request.push_token).length;

    const blog = await visit('https://blog.example.com/');

    expect(blog.isSubscribed).toBe(false);
    expect(browser.backend.callsOf('registerDevice').filter((request) => request.push_token)).toHaveLength(tokensBefore);
  });

  it('invites the visitor on a site without permission where the shared subscription is gone', async () => {
    const shop = await subscribeOn('https://shop.example.com/');
    browser.backend.device(APP, shop.hwid)!.pushToken = undefined;

    const blog = await browser.open('https://blog.example.com/');
    await blog.init({ applicationCode: APP });

    expect(await isInvitedToSubscribe(blog)).toBe(true);
  });

  it('does not subscribe quietly where the visitor grants permission after the shared subscription is gone', async () => {
    const shop = await subscribeOn('https://shop.example.com/');
    browser.backend.device(APP, shop.hwid)!.pushToken = undefined;
    const blog = await browser.open('https://blog.example.com/');
    await blog.init({ applicationCode: APP });
    const tokensBefore = browser.backend.callsOf('registerDevice').filter((request) => request.push_token).length;

    await browser.changePermission('granted');

    expect(await blog.pw.isSubscribed()).toBe(false);
    expect(browser.backend.callsOf('registerDevice').filter((request) => request.push_token)).toHaveLength(tokensBefore);
  });
});
