/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, type IPage, isInvitedToSubscribe } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';
const NEWS = 'https://news.example.com/';
const ON = { sharedDevice: { enable: true } };

describe('shared device: merging devices subscribed before the feature', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
  });

  async function visit(url: string, params: object = {}): Promise<IPage> {
    const page = await browser.open(url);
    await page.init({ applicationCode: APP, ...params });

    return page;
  }

  async function subscribe(url: string, params: object = {}): Promise<IPage> {
    browser.setPermission(url, 'granted');

    return visit(url, params);
  }

  async function subscribeBeforeFeature(...urls: string[]): Promise<void> {
    browser.backend.setWebSdkConfig(APP, {});
    for (const url of urls) {
      await subscribe(url);
    }
    browser.backend.setWebSdkConfig(APP, ON);
  }

  describe('init → getHWID, isSubscribed', () => {
    it.each([
      [SHOP, BLOG],
      [BLOG, SHOP],
    ])('gives the visitor one device and one push after a visit to %s and then %s', async (first, second) => {
      await subscribeBeforeFeature(SHOP, BLOG);

      const firstPage = await visit(first);
      const firstHwid = await firstPage.pw.getHWID();
      const secondPage = await visit(second);

      expect(await secondPage.pw.getHWID()).toBe(firstHwid);
      expect(await secondPage.pw.isSubscribed()).toBe(true);
      expect(browser.subscription(second)).toBeNull();
      expect(browser.permission(second)).toBe('granted');
      expect(browser.deliveries(APP)).toBe(1);

      const again = await visit(first);
      expect(await again.pw.getHWID()).toBe(firstHwid);
      expect(await again.pw.isSubscribed()).toBe(true);
      expect(browser.deliveries(APP)).toBe(1);
    });

    it.each([
      [SHOP, BLOG, NEWS],
      [NEWS, SHOP, BLOG],
    ])('gives the visitor one push after a visit to %s, %s and %s', async (...order) => {
      await subscribeBeforeFeature(SHOP, BLOG, NEWS);

      const hwids = [];
      for (const url of order) {
        hwids.push(await (await visit(url)).pw.getHWID());
      }

      expect(new Set(hwids).size).toBe(1);
      expect(browser.deliveries(APP)).toBe(1);
    });

    it('pushes over the subscription a site made after the feature once the site subscribed before it joins', async () => {
      await subscribeBeforeFeature(SHOP);
      const blog = await subscribe(BLOG);
      const shared = await blog.pw.getHWID();

      const shop = await visit(SHOP);

      expect(await shop.pw.getHWID()).toBe(shared);
      expect(browser.backend.device(APP, shared)?.pushToken).toBe(browser.subscription(BLOG)?.endpoint);
      expect(browser.deliveries(APP)).toBe(1);
    });

    it('makes the subscribed device of the site shared when the server dropped the shared subscription', async () => {
      browser.backend.setWebSdkConfig(APP, {});
      const own = await (await subscribe(BLOG)).pw.getHWID();
      browser.backend.setWebSdkConfig(APP, ON);
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      browser.backend.device(APP, shared)!.pushToken = undefined;

      const blog = await visit(BLOG);

      expect(await blog.pw.getHWID()).toBe(own);
      expect(await blog.pw.isSubscribed()).toBe(true);
      expect(await isInvitedToSubscribe(blog)).toBe(false);
      expect(browser.subscription(BLOG)).not.toBeNull();
      expect(browser.deliveries(APP)).toBe(1);
      expect(await (await visit(SHOP)).pw.getHWID()).toBe(own);
    });
  });

  describe('init → device-api: the previous device', () => {
    it('unsubscribes the previous device of the joining site and leaves its tags behind', async () => {
      browser.backend.setWebSdkConfig(APP, {});
      await subscribe(SHOP);
      const blogBefore = await subscribe(BLOG);
      const blogOwn = await blogBefore.pw.getHWID();
      await blogBefore.pw.api.setTags({ Section: 'blog' });
      browser.backend.setWebSdkConfig(APP, ON);

      const shared = await (await visit(SHOP)).pw.getHWID();
      const blog = await browser.open(BLOG);
      const unsubscribed = jest.fn();
      blog.pw.addEventHandler('unsubscribe', unsubscribed);
      await blog.init({ applicationCode: APP });

      expect(browser.backend.device(APP, blogOwn)?.pushToken).toBeUndefined();
      expect(browser.backend.device(APP, shared)?.tags).not.toHaveProperty('Section');
      expect(unsubscribed).not.toHaveBeenCalled();
      expect(await blog.pw.isSubscribed()).toBe(true);
      expect(await (await visit(SHOP)).pw.isSubscribed()).toBe(true);
    });
  });

  describe('init with a userId / api.registerUser → the owner of the shared device', () => {
    // How a site signed the visitor in before the feature, and what it passes to init from then on.
    const signIns: Array<[string, (userId: string) => object, (page: IPage, userId: string) => Promise<unknown>]> = [
      ['init with a userId', (userId) => ({ userId }), async () => undefined],
      ['registerUser', () => ({}), (page, userId) => page.pw.api.registerUser(userId)],
    ];

    it.each(signIns)('hands the device of the first site to the user of the last one after %s', async (_, params, signIn) => {
      browser.backend.setWebSdkConfig(APP, {});
      await signIn(await subscribe(SHOP, params('u1')), 'u1');
      await signIn(await subscribe(BLOG, params('u2')), 'u2');
      browser.backend.setWebSdkConfig(APP, ON);

      const shared = await (await visit(SHOP, params('u1'))).pw.getHWID();
      const blog = await visit(BLOG, params('u2'));

      expect(await blog.pw.getHWID()).toBe(shared);
      expect(browser.backend.device(APP, shared)?.userId).toBe('u2');
      expect(browser.deliveries(APP, 'u2')).toBe(1);
      expect(browser.deliveries(APP, 'u1')).toBe(0);
      expect(await (await visit(NEWS)).pw.getUserId()).toBe('u2');
    });

    it.each(signIns)('hands the device over on the next visit when the tab of the last site closes mid-merge after %s', async (_, params, signIn) => {
      browser.backend.setWebSdkConfig(APP, {});
      await signIn(await subscribe(SHOP, params('u1')), 'u1');
      await signIn(await subscribe(BLOG, params('u2')), 'u2');
      browser.backend.setWebSdkConfig(APP, ON);

      const shared = await (await visit(SHOP, params('u1'))).pw.getHWID();
      const closed = browser.closeOnUnsubscribe(BLOG);
      void (await browser.open(BLOG)).init({ applicationCode: APP, ...params('u2') });
      await closed;

      const blog = await visit(BLOG, params('u2'));

      expect(await blog.pw.getHWID()).toBe(shared);
      expect(browser.subscription(BLOG)).toBeNull();
      expect(browser.backend.device(APP, shared)?.userId).toBe('u2');
      expect(browser.deliveries(APP, 'u2')).toBe(1);
      expect(browser.deliveries(APP, 'u1')).toBe(0);
      expect(await (await visit(NEWS)).pw.getUserId()).toBe('u2');
    });

    describe.each(signIns)('after %s', (_, params, signIn) => {
      it.each([
        [SHOP, BLOG],
        [BLOG, SHOP],
      ])('keeps the signed-in visitor the owner after a visit to %s and then %s with blog anonymous', async (first, second) => {
        browser.backend.setWebSdkConfig(APP, {});
        await signIn(await subscribe(SHOP, params('u1')), 'u1');
        await subscribe(BLOG);
        browser.backend.setWebSdkConfig(APP, ON);

        const shared = await (await visit(first, first === SHOP ? params('u1') : {})).pw.getHWID();
        await visit(second, second === SHOP ? params('u1') : {});

        expect(browser.backend.device(APP, shared)?.userId).toBe('u1');
      });

      it.each([
        ['passes no userId', {}],
        ['passes the same userId', { userId: 'u1' }],
      ])('signs the anonymous blog in as the visitor of the shop whose device becomes shared, when the shop %s', async (__, shopParams) => {
        browser.backend.setWebSdkConfig(APP, {});
        await signIn(await subscribe(SHOP, params('u1')), 'u1');
        await subscribe(BLOG);
        browser.backend.setWebSdkConfig(APP, ON);

        await visit(SHOP, shopParams);
        const blog = await visit(BLOG);
        await blog.pw.api.setTags({ Section: 'blog' });

        expect(await blog.pw.getUserId()).toBe('u1');
        expect(browser.backend.callsOf('setTags').map((request) => request.userId)).toEqual(['u1']);
      });
    });
  });

  describe('init with the feature off', () => {
    it('keeps the shared subscription when the visitor resets the permission of the merged site', async () => {
      await subscribeBeforeFeature(SHOP, BLOG);
      const shared = await (await visit(SHOP)).pw.getHWID();
      await visit(BLOG);

      browser.backend.setWebSdkConfig(APP, {});
      browser.setPermission(BLOG, 'default');
      await visit(BLOG);

      expect(browser.backend.callsOf('unregisterDevice', shared)).toHaveLength(0);
      expect(browser.backend.device(APP, shared)?.pushToken).toBe(browser.subscription(SHOP)?.endpoint);
      expect(browser.deliveries(APP)).toBe(1);
    });
  });

  describe('init on a site that joined the shared device without a merge', () => {
    it('drops the subscription the site kept and leaves the one the shared device holds', async () => {
      await subscribeBeforeFeature(SHOP, BLOG);
      const shared = await (await visit(SHOP)).pw.getHWID();

      // A version without merging moved the site onto the shared hwid and left its own subscription in place.
      const blog = await browser.open(BLOG);
      await blog.pw.data.setHwid(shared);
      const callsFrom = browser.backend.calls.length;
      await blog.init({ applicationCode: APP });

      expect(await blog.pw.getPushToken()).toBeFalsy();
      expect(browser.subscription(BLOG)).toBeNull();
      expect(browser.permission(BLOG)).toBe('granted');
      expect(browser.backend.calls.slice(callsFrom).filter((call) => call.method === 'unregisterDevice')).toHaveLength(0);
      expect(browser.deliveries(APP)).toBe(1);

      await visit(SHOP);

      expect(browser.subscription(SHOP)).not.toBeNull();
      expect(browser.deliveries(APP)).toBe(1);
    });
  });
});
