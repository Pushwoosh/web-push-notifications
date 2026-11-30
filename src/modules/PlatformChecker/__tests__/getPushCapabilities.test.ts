import { getPushCapabilities } from '../getPushCapabilities';

const buildGlobal = (props: Record<string, unknown>) => <typeof globalThis><unknown>{ navigator: {}, ...props };

describe('getPushCapabilities', () => {
  it('sees web push only with a service worker, PushManager and Notification', () => {
    const full = { navigator: { serviceWorker: {} }, PushManager: {}, Notification: {} };

    expect(getPushCapabilities(buildGlobal(full)).webPush).toBe(true);
    expect(getPushCapabilities(buildGlobal({ ...full, navigator: {} })).webPush).toBe(false);
    expect(getPushCapabilities(buildGlobal({ navigator: { serviceWorker: {} }, Notification: {} })).webPush).toBe(false);
  });

  it('sees the legacy Safari API only when window.safari has pushNotification', () => {
    expect(getPushCapabilities(buildGlobal({ safari: { pushNotification: {} } })).safariLegacy).toBe(true);
    expect(getPushCapabilities(buildGlobal({ safari: {} })).safariLegacy).toBe(false);
    expect(getPushCapabilities(buildGlobal({})).safariLegacy).toBe(false);
  });
});
