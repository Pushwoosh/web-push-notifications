/** @jest-environment ./jest/jsdomWithNavigation.js */
import { FakeBrowser } from './browser';

const APP = 'AAAAA-BBBBB';

describe('shared device: api.setTags', () => {
  it('sends user tags of a site without a userId as the owner of the shared device', async () => {
    const browser = new FakeBrowser();
    browser.backend.setWebSdkConfig(APP, { sharedDevice: { enable: true } });

    const shop = await browser.open('https://shop.example.com/');
    await shop.init({ applicationCode: APP, userId: 'u1' });
    const shared = await shop.pw.getHWID();

    const blog = await browser.open('https://blog.example.com/');
    await blog.init({ applicationCode: APP });
    await blog.pw.api.setTags({ Plan: 'gold' });

    expect(browser.backend.callsOf('setTags')).toEqual([
      expect.objectContaining({ hwid: shared, userId: 'u1', tags: { Plan: 'gold' } }),
    ]);
  });
});
