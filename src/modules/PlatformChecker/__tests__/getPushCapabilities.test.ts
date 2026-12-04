import { getPushCapabilities } from '../getPushCapabilities';

const SAFARI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

const buildGlobal = (props: Record<string, unknown>) => <typeof globalThis><unknown>{ navigator: { userAgent: SAFARI_UA }, ...props };

describe('getPushCapabilities', () => {
  it('sees web push only with a service worker, PushManager and Notification', () => {
    const full = { navigator: { userAgent: SAFARI_UA, serviceWorker: {} }, PushManager: {}, Notification: {} };

    expect(getPushCapabilities(buildGlobal(full)).webPush).toBe(true);
    expect(getPushCapabilities(buildGlobal({ ...full, navigator: { userAgent: SAFARI_UA } })).webPush).toBe(false);
    expect(getPushCapabilities(buildGlobal({ navigator: { userAgent: SAFARI_UA, serviceWorker: {} }, Notification: {} })).webPush).toBe(false);
  });

  it('sees the legacy Safari path on window.safari alone, as before 3.117', () => {
    expect(getPushCapabilities(buildGlobal({ safari: { pushNotification: {} } })).safariLegacy).toBe(true);
    expect(getPushCapabilities(buildGlobal({ safari: {} })).safariLegacy).toBe(true);
    expect(getPushCapabilities(buildGlobal({})).safariLegacy).toBe(false);
  });

  it('needs Safari in the user agent next to window.safari', () => {
    const chromeUA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0';

    expect(getPushCapabilities(buildGlobal({ safari: {}, navigator: { userAgent: chromeUA } })).safariLegacy).toBe(false);
  });
});
