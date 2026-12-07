import { detectBrowser } from './detectBrowser';
import { getFormFactor } from './getFormFactor';
import { getPushCapabilities } from './getPushCapabilities';
import { type IEnvironment, type IPushCapabilities } from './PlatformChecker.types';

export function detectEnvironment(global: typeof globalThis): IEnvironment {
  return {
    browser: detectBrowser(global.navigator),
    capabilities: getPushCapabilities(global),
    formFactor: getFormFactor(global.navigator),
  };
}

export function canReceivePush(capabilities: IPushCapabilities): boolean {
  return capabilities.webPush || capabilities.safariLegacy;
}
