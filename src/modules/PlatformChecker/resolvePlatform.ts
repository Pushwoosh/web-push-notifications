import { PLATFORM_CHROME, PLATFORM_FIREFOX, PLATFORM_SAFARI, UNIFIED_PLATFORM } from './PlatformChecker.constants';
import { type IPushCapabilities, type TBrowserName, type TPlatform } from './PlatformChecker.types';

interface ILegacySafariInput {
  capabilities: IPushCapabilities;
  hasLegacySubscription: boolean;
  webVapidConfigured: boolean;
  unifiedPlatform: boolean;
}

// A live legacy subscription keeps its APNs path; a new Safari subscriber takes the service
// worker only when the app has its own VAPID key, unless unifiedPlatform forces it.
export function isLegacySafariPath({ capabilities, hasLegacySubscription, webVapidConfigured, unifiedPlatform }: ILegacySafariInput): boolean {
  if (!capabilities.safariLegacy) {
    return false;
  }

  // Safari before 16 has no Web Push API, so the legacy path is the only one.
  if (!capabilities.webPush || hasLegacySubscription) {
    return true;
  }

  return !unifiedPlatform && !webVapidConfigured;
}

interface IPlatformInput {
  legacySafari: boolean;
  unifiedPlatform: boolean;
  browser: TBrowserName;
}

// The sender routes 10 to APNs, so only the legacy path gets it; Safari off it is a web push device.
export function resolvePlatform({ legacySafari, unifiedPlatform, browser }: IPlatformInput): TPlatform {
  if (legacySafari) {
    return PLATFORM_SAFARI;
  }

  if (unifiedPlatform) {
    return UNIFIED_PLATFORM;
  }

  return browser === 'firefox' ? PLATFORM_FIREFOX : PLATFORM_CHROME;
}
