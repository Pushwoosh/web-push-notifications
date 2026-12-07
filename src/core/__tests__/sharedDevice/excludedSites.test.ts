/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser, type IPage, isInvitedToSubscribe, settle } from './browser';

const APP = 'AAAAA-BBBBB';
const SHOP = 'https://shop.example.com/';
const BLOG = 'https://blog.example.com/';
const BLOG_IN_CYRILLIC = 'xn--90aexm.xn--e1afmkfd.xn--p1ai';

describe('shared device: excluded sites', () => {
  let browser: FakeBrowser;

  beforeEach(() => {
    browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true, excludedSites: ['blog.example.com'] } });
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

  describe('init → getHWID, the subscribe popup', () => {
    it.each([
      BLOG,
      'https://www.blog.example.com/',
    ])('gives %s a device of its own and invites the visitor there', async (url) => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();

      const page = await visit(url);

      expect(await page.pw.getHWID()).not.toBe(shared);
      expect(await isInvitedToSubscribe(page)).toBe(true);
    });

    it.each([
      'https://m.blog.example.com/',
      'https://example.com/',
    ])('keeps %s on the shared device', async (url) => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();

      const page = await visit(url);

      expect(await page.pw.getHWID()).toBe(shared);
      expect(await isInvitedToSubscribe(page)).toBe(false);
    });

    it('excludes a site with a cyrillic domain listed in punycode', async () => {
      browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true, excludedSites: [BLOG_IN_CYRILLIC] } });
      const shared = await (await subscribe('https://магазин.пример.рф/')).pw.getHWID();

      const page = await visit('https://блог.пример.рф/');

      expect(await page.pw.getHWID()).not.toBe(shared);
      expect(await isInvitedToSubscribe(page)).toBe(true);
    });
  });

  describe('init → a subscription on the excluded site', () => {
    it('leaves the other sites inviting the visitor', async () => {
      await subscribe(BLOG);

      const shop = await visit(SHOP);

      expect(await isInvitedToSubscribe(shop)).toBe(true);
      expect(await shop.pw.isSubscribed()).toBe(false);
    });
  });

  describe('init with a userId / api.registerUser on the excluded site', () => {
    const signIns: Array<[string, (url: string, userId: string) => Promise<IPage>]> = [
      ['init with a userId', (url, userId) => visit(url, { userId })],
      ['registerUser', async (url, userId) => {
        const page = await visit(url);
        await page.pw.api.registerUser(userId);
        return page;
      }],
    ];

    it.each(signIns)('keeps the owner of the shared device after %s', async (_, signIn) => {
      const shared = await (await signIn(SHOP, 'u1')).pw.getHWID();

      const blog = await (await signIn(BLOG, 'u2')).pw.getHWID();

      expect(browser.backend.device(APP, shared)?.userId).toBe('u1');
      expect(browser.backend.device(APP, blog)?.userId).toBe('u2');
    });
  });

  describe('unsubscribe, setCommunicationEnabled(false), removeAllDeviceData on the excluded site', () => {
    const actions: Array<[string, (page: IPage) => Promise<unknown>]> = [
      ['unsubscribe', (page) => page.pw.unsubscribe()],
      ['setCommunicationEnabled(false)', (page) => page.pw.setCommunicationEnabled(false)],
      ['removeAllDeviceData', (page) => page.pw.removeAllDeviceData()],
    ];

    it.each(actions)('leaves the shared subscription alone after %s', async (_, action) => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      const blog = await subscribe(BLOG);
      expect(browser.deliveries(APP)).toBe(2);

      await action(blog);

      expect(browser.deliveries(APP)).toBe(1);
      expect(browser.backend.device(APP, shared)?.pushToken).toBe(browser.subscription(SHOP)?.endpoint);
      expect(browser.backend.callsOf('unregisterDevice', shared)).toHaveLength(0);
      expect(browser.backend.callsOf('deleteDevice', shared)).toHaveLength(0);

      await visit(BLOG);
      const shop = await visit(SHOP);

      expect(browser.deliveries(APP)).toBe(1);
      expect(await shop.pw.isSubscribed()).toBe(true);
    });
  });

  describe('init on a site that became excluded', () => {
    const exclude = (...sites: string[]) => browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true, excludedSites: sites } });
    const tokenRegistrations = () => browser.backend.callsOf('registerDevice').filter((request) => request.push_token).length;

    beforeEach(() => exclude());

    it('gives a site without permission a device of its own and invites the visitor there', async () => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      await visit(BLOG);

      exclude('blog.example.com');
      const blog = await visit(BLOG);

      expect(await blog.pw.getHWID()).not.toBe(shared);
      expect(await isInvitedToSubscribe(blog)).toBe(true);
      expect(browser.deliveries(APP)).toBe(1);
    });

    it('subscribes a granted site on a device of its own without asking', async () => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      await subscribe(BLOG);
      expect(browser.subscription(BLOG)).toBeNull();

      exclude('blog.example.com');
      const blog = await visit(BLOG);

      expect(await blog.pw.getHWID()).not.toBe(shared);
      expect(await isInvitedToSubscribe(blog)).toBe(false);
      expect(browser.deliveries(APP)).toBe(2);
    });

    it.each<NotificationPermission>([
      'default',
      'granted',
    ])('takes the shared subscription the site made away to its own device, shop permission %s', async (shopPermission) => {
      const shared = await (await subscribe(BLOG)).pw.getHWID();
      expect(await (await visit(SHOP)).pw.getHWID()).toBe(shared);

      exclude('blog.example.com');
      const blog = await visit(BLOG);
      browser.setPermission(SHOP, shopPermission);
      const tokensBefore = tokenRegistrations();
      const shop = await visit(SHOP);

      expect(await blog.pw.getHWID()).not.toBe(await shop.pw.getHWID());
      expect(browser.deliveries(APP)).toBe(1);
      expect(browser.backend.device(APP, shared)?.pushToken).toBeUndefined();
      expect(await shop.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
      expect(await isInvitedToSubscribe(shop)).toBe(shopPermission === 'default');
    });

    it('keeps the token of the device the site registers on its first visit while the server lags, with the inbox on', async () => {
      const shared = await (await subscribe(BLOG)).pw.getHWID();
      expect(await (await visit(SHOP)).pw.getHWID()).toBe(shared);

      exclude('blog.example.com');
      browser.backend.lagRegistrations();
      const blog = await (await visit(BLOG, { inboxWidget: { enable: true } })).pw.getHWID();

      expect(blog).not.toBe(shared);
      expect(browser.backend.device(APP, blog)?.pushToken).toBeDefined();
      expect(browser.backend.device(APP, blog)?.pushToken).toBe(browser.subscription(BLOG)?.endpoint);
      expect(browser.deliveries(APP)).toBe(1);
    });

    it('keeps the token of a subscription the visitor makes on the site while the inbox syncs and the server lags', async () => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      await visit(BLOG);

      exclude('blog.example.com');
      browser.backend.lagRegistrations();
      const blog = await visit(BLOG);
      const release = browser.backend.holdAnswers('registerDevice');
      const subscribing = blog.pw.subscribe();
      await settle();
      const syncing = blog.pw.pwinbox.syncMessages();
      await settle();
      release();
      await Promise.all([subscribing, syncing]);

      const hwid = await blog.pw.getHWID();
      expect(hwid).not.toBe(shared);
      expect(browser.backend.device(APP, hwid)?.pushToken).toBe(browser.subscription(BLOG)?.endpoint);
      expect(browser.deliveries(APP)).toBe(2);
    });

    it('subscribes a granted site that was told by the shared device to ask first', async () => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      browser.backend.device(APP, shared)!.pushToken = undefined;
      expect(await (await subscribe(BLOG)).pw.isSubscribed()).toBe(false);

      exclude('blog.example.com');
      const blog = await visit(BLOG);

      expect(await blog.pw.getHWID()).not.toBe(shared);
      expect(await blog.pw.isSubscribed()).toBe(true);
      expect(browser.deliveries(APP)).toBe(1);
    });

    it('keeps a manual unsubscribe the visitor made on the site', async () => {
      await subscribe(SHOP);
      await (await subscribe(BLOG)).pw.unsubscribe();
      const tokensBefore = tokenRegistrations();

      exclude('blog.example.com');
      const blog = await visit(BLOG);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });

    it('keeps a manual unsubscribe the visitor made before the shared device told the site to ask first', async () => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      await (await subscribe(BLOG)).pw.unsubscribe();
      browser.backend.device(APP, shared)!.pushToken = undefined;
      await visit(BLOG);
      const tokensBefore = tokenRegistrations();

      exclude('blog.example.com');
      const blog = await visit(BLOG);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });

    it.each([
      ['by this release', []],
      ['by a release without the feature', ['isOwnManualUnsubscribed']],
    ])('keeps a manual unsubscribe the visitor made before the site joined the subscribed shared device, stored %s', async (_, forgotten) => {
      exclude('blog.example.com');
      await subscribe(SHOP);
      await (await subscribe(BLOG)).pw.unsubscribe();
      await browser.forgetStored(BLOG, ...forgotten);

      exclude();
      await visit(BLOG);
      const tokensBefore = tokenRegistrations();

      exclude('blog.example.com');
      const blog = await visit(BLOG);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });

    it('keeps a refusal the visitor made after the shared device told the site to ask first', async () => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      browser.backend.device(APP, shared)!.pushToken = undefined;
      await (await subscribe(BLOG)).pw.setCommunicationEnabled(false);
      const tokensBefore = tokenRegistrations();

      exclude('blog.example.com');
      const blog = await visit(BLOG);
      await blog.pw.setCommunicationEnabled(true);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });

    it('keeps a manual unsubscribe the visitor made before the site joined the subscribed shared device and refused there', async () => {
      exclude('blog.example.com');
      await subscribe(SHOP);
      await (await subscribe(BLOG)).pw.unsubscribe();

      exclude();
      await (await visit(BLOG)).pw.setCommunicationEnabled(false);
      const tokensBefore = tokenRegistrations();

      exclude('blog.example.com');
      const blog = await visit(BLOG);
      await blog.pw.setCommunicationEnabled(true);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });

    it('keeps a manual unsubscribe the visitor made after the shared device told the site to ask first', async () => {
      const shared = await (await subscribe(SHOP)).pw.getHWID();
      browser.backend.device(APP, shared)!.pushToken = undefined;
      const asked = await subscribe(BLOG);
      await asked.pw.subscribe();
      await asked.pw.unsubscribe();
      const tokensBefore = tokenRegistrations();

      exclude('blog.example.com');
      const blog = await visit(BLOG);

      expect(await blog.pw.isSubscribed()).toBe(false);
      expect(tokenRegistrations()).toBe(tokensBefore);
    });
  });

  describe('init with a userId / api.registerUser → the owner of a site leaving the shared device', () => {
    const leaves: Array<[string, Record<string, unknown>]> = [
      ['the site became excluded', { sharedDevice: { enable: true, excludedSites: ['blog.example.com'] } }],
      ['the feature is off', { sharedDevice: { enable: false } }],
    ];

    const signIns: Array<[string, (url: string) => Promise<IPage>]> = [
      ['init with a userId', (url) => subscribe(url, { userId: 'u1' })],
      ['registerUser', async (url) => {
        const page = await subscribe(url);
        await page.pw.api.registerUser('u1');
        return page;
      }],
    ];

    // Blog has permission, so its new device reaches the server on this visit, not with the next hourly applicationOpen.
    const cases = leaves.flatMap(([leave, config]) => signIns.map(([signIn, run]) => [leave, signIn, config, run] as const));

    beforeEach(() => browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } }));

    it.each(cases)('leaves the sign-in made on another site on the shared device once %s, after %s', async (_, __, config, signIn) => {
      const shared = await (await signIn(SHOP)).pw.getHWID();
      expect(await (await subscribe(BLOG)).pw.getHWID()).toBe(shared);
      // By the second visit the owner already stands in for the user of the site.
      await visit(BLOG);

      browser.backend.setWebSdkConfig(APP, config);
      const blog = await (await visit(BLOG)).pw.getHWID();

      // A request with no user carries the hwid in its place.
      expect(blog).not.toBe(shared);
      expect(browser.backend.device(APP, blog)?.userId).toBe(blog);
      expect(browser.backend.device(APP, shared)?.userId).toBe('u1');
    });

    it.each(cases)('takes the sign-in made on the site to its own device once %s, after %s', async (_, __, config, signIn) => {
      await subscribe(SHOP);
      const shared = await (await signIn(BLOG)).pw.getHWID();

      browser.backend.setWebSdkConfig(APP, config);
      const blog = await (await visit(BLOG)).pw.getHWID();

      expect(blog).not.toBe(shared);
      expect(browser.backend.device(APP, blog)?.userId).toBe('u1');
    });

    it.each(leaves)('takes a sign-in an SDK release without the feature stored on the site to its own device once %s', async (_, config) => {
      browser.backend.setWebSdkConfig(APP, {});
      await (await visit(BLOG)).pw.api.registerUser('u1');
      await browser.forgetStored(BLOG, 'ownUserId');

      browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });
      await subscribe(SHOP, { userId: 'u0' });
      const shared = await (await visit(BLOG)).pw.getHWID();

      browser.backend.setWebSdkConfig(APP, config);
      const blog = await (await subscribe(BLOG)).pw.getHWID();

      expect(blog).not.toBe(shared);
      expect(browser.backend.device(APP, blog)?.userId).toBe('u1');
    });
  });

  describe('init after the site is no longer excluded', () => {
    it('joins the site to the shared device', async () => {
      await subscribe(SHOP);
      await subscribe(BLOG);
      expect(browser.deliveries(APP)).toBe(2);

      browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });
      const blog = await visit(BLOG);
      const shop = await visit(SHOP);

      expect(await blog.pw.getHWID()).toBe(await shop.pw.getHWID());
      expect(browser.deliveries(APP)).toBe(1);
    });
  });
});
