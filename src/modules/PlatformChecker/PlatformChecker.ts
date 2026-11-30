import { detectBrowser } from './detectBrowser';
import { getFormFactor } from './getFormFactor';
import { getPushCapabilities } from './getPushCapabilities';
import { type IBrowserInfo, type IPushCapabilities, type TFormFactor, type TPlatform } from './PlatformChecker.types';
import { resolvePlatform } from './resolvePlatform';

// Detects once at startup. Sites read Pushwoosh.platformChecker directly, so the old getters stay.
export class PlatformChecker {
  public readonly browser: IBrowserInfo;
  public readonly capabilities: IPushCapabilities;
  public readonly formFactor: TFormFactor;

  constructor(global: typeof globalThis) {
    this.browser = detectBrowser(global.navigator);
    this.capabilities = getPushCapabilities(global);
    this.formFactor = getFormFactor(global.navigator);
  }

  get isAvailableNotifications(): boolean {
    return this.capabilities.webPush || this.capabilities.safariLegacy;
  }

  /** @deprecated use capabilities.webPush */
  get isAvailableServiceWorker(): boolean {
    return this.capabilities.webPush;
  }

  /** @deprecated use capabilities.safariLegacy */
  get isSafari(): boolean {
    return this.capabilities.safariLegacy;
  }

  /** @deprecated use browser.name */
  get isOpera(): boolean {
    return this.browser.name === 'opera';
  }

  /** @deprecated use browser.name */
  get isEdge(): boolean {
    return this.browser.name === 'edge';
  }

  /** @deprecated use browser.model */
  get browserVersion(): string {
    return this.browser.model;
  }

  get isMobile(): boolean {
    return this.formFactor === 'MOBILE';
  }

  get isDesktop(): boolean {
    return this.formFactor === 'DESKTOP';
  }

  /** @deprecated the SDK resolves the platform with its init params */
  get platform(): TPlatform {
    return this.getPlatformType();
  }

  /** @deprecated the SDK resolves the platform with its init params */
  getPlatformType(): TPlatform {
    return resolvePlatform({ legacySafari: this.capabilities.safariLegacy, unifiedPlatform: false, browser: this.browser.name });
  }

  /** @deprecated use browser.model */
  getBrowserVersion(): string {
    return this.browser.model;
  }

  /** @deprecated use formFactor */
  getFormFactor(): TFormFactor {
    return this.formFactor;
  }
}
