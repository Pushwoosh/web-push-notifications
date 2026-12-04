import { findRootDomain } from './rootDomain';

// Chrome caps a cookie's lifetime at 400 days.
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export interface ISharedDeviceState {
  hwid: string;
  subscribed?: boolean;
  manualUnsubscribed?: boolean;
  // Retired or lost its subscription: no site subscribes it again until the visitor is asked.
  askToSubscribe?: boolean;
  userId?: string;
  tokenOrigin?: string;
}

/** The device every subdomain of one root domain uses for one application, and its owner, kept in a cookie they all see. */
export class SharedDeviceRecord {
  private readonly name: string;
  private readonly domain: string;

  private constructor(applicationCode: string, domain: string) {
    this.name = `pw_shared_device_${applicationCode}`;
    this.domain = domain;
  }

  /** Null where no cookie can span subdomains: an IP or a single-label host. */
  public static forApplication(applicationCode: string): SharedDeviceRecord | null {
    const domain = findRootDomain(location.hostname);

    return domain ? new SharedDeviceRecord(applicationCode, domain) : null;
  }

  public read(): ISharedDeviceState | null {
    const prefix = `${this.name}=`;
    const cookie = document.cookie.split('; ').find((item) => item.startsWith(prefix));

    if (!cookie) {
      return null;
    }

    try {
      const stored = JSON.parse(decodeURIComponent(cookie.slice(prefix.length)));

      if (typeof stored?.hwid !== 'string' || !stored.hwid) {
        return null;
      }

      return {
        hwid: stored.hwid,
        subscribed: stored.subscribed === true,
        manualUnsubscribed: stored.manualUnsubscribed === true,
        askToSubscribe: stored.askToSubscribe === true,
        userId: typeof stored.userId === 'string' && stored.userId ? stored.userId : undefined,
        tokenOrigin: typeof stored.tokenOrigin === 'string' && stored.tokenOrigin ? stored.tokenOrigin : undefined,
      };
    } catch {
      return null;
    }
  }

  public write(state: ISharedDeviceState): void {
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    const value = encodeURIComponent(JSON.stringify(state));

    document.cookie = `${this.name}=${value}; domain=${this.domain}; path=/; max-age=${MAX_AGE_SECONDS}; SameSite=Lax${secure}`;
  }
}
