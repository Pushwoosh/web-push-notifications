/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, type IPage } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';
const NEWS = 'https://news.example.com/';
const ROOT = 'https://example.com/';

describe('shared device: api.registerUser', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });
    browser.setPermission(SHOP, 'granted');
  });

  async function visit(url: string, params: object = {}): Promise<IPage> {
    const page = await browser.open(url);
    await page.init({ applicationCode: APP, ...params });

    return page;
  }

  const signIns: Array<[string, () => Promise<IPage>]> = [
    ['registerUser', async () => {
      const blog = await visit(BLOG);
      await blog.pw.api.registerUser('u1');
      return blog;
    }],
    ['init with a userId', () => visit(BLOG, { userId: 'u1' })],
  ];

  it.each(signIns)('makes u1 the owner of the shared device after %s on another subdomain', async (_, signIn) => {
    const shared = await (await visit(SHOP)).pw.getHWID();

    const blog = await signIn();
    expect(await blog.pw.getHWID()).toBe(shared);
    expect(browser.backend.hwids(APP)).toEqual([shared]);

    const callsFrom = browser.backend.calls.length;
    const shop = await visit(SHOP);

    expect(await shop.pw.getHWID()).toBe(shared);
    expect(await shop.pw.getUserId()).toBe('u1');
    expect(await shop.pw.isSubscribed()).toBe(true);

    const shopRequests = browser.backend.calls.slice(callsFrom).filter((call) => call.method !== 'getConfig');
    expect(shopRequests.length).toBeGreaterThan(0);
    shopRequests.forEach((call) => expect([call.method, call.request.userId]).toEqual([call.method, 'u1']));
  });

  // How a neighbour retires the shared device the anonymous blog took its owner from.
  const retirements: Array<[string, (page: IPage) => Promise<unknown>]> = [
    ['removeAllDeviceData', (page) => page.pw.removeAllDeviceData()],
    ['setCommunicationEnabled(false)', (page) => page.pw.setCommunicationEnabled(false)],
  ];

  it.each(retirements)('does not carry the owner of the retired shared device to the new one after %s on another subdomain', async (_, retire) => {
    await visit(SHOP, { userId: 'u1' });
    expect(await (await visit(BLOG)).pw.getUserId()).toBe('u1');

    await retire(await visit(NEWS));
    const blog = await visit(BLOG);
    const next = await blog.pw.getHWID();

    expect(await blog.pw.getUserId()).toBeUndefined();
    expect(browser.backend.device(APP, next)?.userId).not.toBe('u1');
    expect(browser.backend.callsOf('registerUser', next).map((request) => request.userId)).not.toContain('u1');
  });

  it.each(retirements)('does not hand the new shared device to the owner of the retired one after %s, when the blog merges into it', async (_, retire) => {
    browser.setPermission(BLOG, 'granted');
    browser.setPermission(ROOT, 'granted');
    await visit(BLOG);
    await visit(SHOP, { userId: 'u1' });
    expect(await (await visit(BLOG)).pw.getUserId()).toBe('u1');

    await retire(await visit(NEWS));
    await (await visit(ROOT)).pw.subscribe();
    const next = await (await visit(ROOT)).pw.getHWID();
    const blog = await visit(BLOG);

    expect(await blog.pw.getHWID()).toBe(next);
    expect(await blog.pw.getUserId()).toBeUndefined();
    expect(browser.backend.device(APP, next)?.userId).not.toBe('u1');
    expect(browser.backend.callsOf('registerUser', next).map((request) => request.userId)).not.toContain('u1');
  });
});
