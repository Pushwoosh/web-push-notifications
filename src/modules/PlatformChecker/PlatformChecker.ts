import { canReceivePush } from './detectEnvironment';
import { type IBrowserInfo, type IEnvironment, type IPushCapabilities, type TFormFactor, type TPlatform } from './PlatformChecker.types';
import { resolvePlatform } from './resolvePlatform';

/** @deprecated undocumented facade kept for sites reading `Pushwoosh.platformChecker`; removed in the next major */
export class PlatformChecker {
  public readonly browser: IBrowserInfo;
  public readonly capabilities: IPushCapabilities;
  public readonly formFactor: TFormFactor;

  constructor(environment: IEnvironment) {
    this.browser = environment.browser;
    this.capabilities = environment.capabilities;
    this.formFactor = environment.formFactor;
  }

  /** @deprecated use Pushwoosh.isAvailableNotifications() */
  get isAvailableNotifications(): boolean {
    return canReceivePush(this.capabilities);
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
