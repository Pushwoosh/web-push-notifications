/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser } from './browser';

const APP = 'AAAAA-BBBBB';
const ON = { sharedDevice: { enable: true } };

describe('shared device: init → device-api requests', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, ON);
  });

  async function visit(url: string): Promise<string> {
    const page = await browser.open(url);
    await page.init({ applicationCode: APP });

    return page.pw.getHWID();
  }

  async function subscribedShop(): Promise<string> {
    browser.setPermission('https://shop.example.com/', 'granted');

    return visit('https://shop.example.com/');
  }

  it.each(['default', 'denied'] as const)('leaves the shared subscription alone on a site where the permission is %s', async (permission) => {
    const shared = await subscribedShop();
    const callsFrom = browser.backend.calls.length;
    browser.setPermission('https://blog.example.com/', permission);

    expect(await visit('https://blog.example.com/')).toBe(shared);

    const fromBlog = browser.backend.calls.slice(callsFrom).filter((call) => call.request.hwid === shared);
    expect(fromBlog.filter((call) => call.method === 'unregisterDevice')).toHaveLength(0);
    expect(fromBlog.filter((call) => call.method === 'registerDevice' && !call.request.push_token)).toHaveLength(0);
    expect(fromBlog.filter((call) => ['not_determined', 'denied'].includes(call.request.push_permission_status))).toHaveLength(0);
    expect(browser.backend.device(APP, shared)?.pushToken).toBeTruthy();
  });

  it.each(['default', 'denied'] as const)('leaves the shared subscription alone on a site with an older token of its own and the permission %s', async (permission) => {
    browser.backend.setWebSdkConfig(APP, {});
    browser.setPermission('https://blog.example.com/', 'granted');
    await visit('https://blog.example.com/');

    browser.backend.setWebSdkConfig(APP, ON);
    const shared = await subscribedShop();
    const callsFrom = browser.backend.calls.length;
    browser.setPermission('https://blog.example.com/', permission);

    expect(await visit('https://blog.example.com/')).toBe(shared);

    const fromBlog = browser.backend.calls.slice(callsFrom).filter((call) => call.request.hwid === shared);
    expect(fromBlog.filter((call) => call.method === 'unregisterDevice')).toHaveLength(0);
    expect(browser.backend.device(APP, shared)?.pushToken).toBeTruthy();
  });

  it('lets the site drop the subscription it made while another site was asking about its own device', async () => {
    browser.backend.setWebSdkConfig(APP, {});
    browser.setPermission('https://blog.example.com/', 'granted');
    const blogOwn = await visit('https://blog.example.com/');
    browser.backend.device(APP, blogOwn)!.pushToken = undefined;
    browser.setPermission('https://blog.example.com/', 'default');

    browser.backend.setWebSdkConfig(APP, ON);
    await visit('https://shop.example.com/');
    const beforeShopSubscribes = browser.saveCookies();
    const shared = await subscribedShop();
    const afterShopSubscribes = browser.saveCookies();
    browser.restoreCookies(beforeShopSubscribes);

    // The shop tab writes its subscription while the blog page waits for the answer about its own device.
    browser.backend.beforeAnswer('checkDevice', blogOwn, () => browser.restoreCookies(afterShopSubscribes));
    expect(await visit('https://blog.example.com/')).toBe(shared);

    browser.setPermission('https://shop.example.com/', 'denied');
    await visit('https://shop.example.com/');

    expect(browser.backend.callsOf('unregisterDevice', shared)).toHaveLength(1);
  });

  it('reports the visit of a site that joins the shared device on the shared device', async () => {
    browser.backend.setEvents(APP, ['PW_SiteOpened']);
    browser.backend.setWebSdkConfig(APP, {});
    await visit('https://blog.example.com/');

    browser.backend.setWebSdkConfig(APP, ON);
    const shared = await subscribedShop();
    const callsFrom = browser.backend.calls.length;

    expect(await visit('https://blog.example.com/')).toBe(shared);

    const visits = browser.backend.calls.slice(callsFrom).filter((call) => call.method === 'postEvent');
    expect(visits.map((call) => call.request.hwid)).toEqual([shared]);
  });

  it('does not unsubscribe the shared device from another site once the feature is off', async () => {
    const shared = await subscribedShop();
    await visit('https://blog.example.com/');
    const callsFrom = browser.backend.calls.length;

    browser.backend.setWebSdkConfig(APP, {});
    await visit('https://blog.example.com/');

    expect(browser.backend.calls.slice(callsFrom).filter((call) => call.method === 'unregisterDevice' && call.request.hwid === shared)).toHaveLength(0);
  });
});
