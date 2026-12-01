import { type IPushCapabilities } from './PlatformChecker.types';

export function getPushCapabilities(global: typeof globalThis): IPushCapabilities {
  const { safari } = <{ safari?: Partial<Window['safari']> }><unknown>global;

  return {
    webPush: !!global.navigator?.serviceWorker && 'PushManager' in global && 'Notification' in global,
    safariLegacy: !!safari?.pushNotification,
  };
}
