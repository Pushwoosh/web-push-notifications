import { type IPushCapabilities } from './PlatformChecker.types';

export function getPushCapabilities(global: typeof globalThis): IPushCapabilities {
  const userAgent = global.navigator?.userAgent ?? '';

  return {
    webPush: !!global.navigator?.serviceWorker && 'PushManager' in global && 'Notification' in global,
    // `window.safari` alone, as before 3.117: Apple exposes it without `pushNotification` on some
    // devices, and the platform code of a stored device must not change with the SDK build.
    safariLegacy: 'safari' in global && userAgent.includes('Safari'),
  };
}
