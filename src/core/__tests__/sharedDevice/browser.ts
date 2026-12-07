import { IDBFactory } from 'fake-indexeddb';

import { STORE_NAME_KEY_VALUE } from '../../../modules/storage/migrations/constants';
import { PWSubscribePopupWidget } from '../../../widgets/SubscribePopup';
import type { Pushwoosh as TPushwoosh } from '../../Pushwoosh';
import type { IInitParams } from '../../Pushwoosh.types';

// Every page load imports the whole SDK anew; on a busy machine a test of a few visits outgrows jest's 5 s.
jest.setTimeout(30_000);

declare const navigateTo: (url: string) => void;
declare const clearCookies: () => void;
declare const saveCookies: () => unknown;
declare const restoreCookies: (saved: unknown) => void;

type TApiRequest = Record<string, any>;

interface IServerDevice {
  pushToken?: string;
  userId?: string;
  tags: Record<string, unknown>;
}

/** Device API as the SDK sees it: one device per application and hwid, one push token and one owner per device. */
export class FakeBackend {
  public readonly calls: Array<{ method: string; request: TApiRequest }> = [];
  private readonly devices = new Map<string, IServerDevice>();
  private readonly configs = new Map<string, Record<string, unknown>>();
  private readonly modules = new Map<string, Record<string, unknown>>();
  private readonly events = new Map<string, string[]>();
  private readonly pending: Array<{ method: string; hwid: string; action: () => void }> = [];
  private readonly staleChecks = new Map<string, Record<string, unknown>>();
  private readonly heldAnswers = new Map<string, Promise<void>>();
  private isLagging = false;

  /** From now on the first checkDevice after a registerDevice answers as before it: the server has not written it yet. */
  public lagRegistrations(): void {
    this.isLagging = true;
  }

  /** Such calls reach the server at once, but the page hears the answers only after the returned release. */
  public holdAnswers(method: string): () => void {
    let release!: () => void;
    this.heldAnswers.set(method, new Promise((resolve) => {
      release = resolve;
    }));

    return () => {
      this.heldAnswers.delete(method);
      release();
    };
  }

  public answered(method: string): Promise<void> {
    return this.heldAnswers.get(method) ?? Promise.resolve();
  }

  /** Runs once, right before the first such call is answered: what another tab does while this page waits. */
  public beforeAnswer(method: string, hwid: string, action: () => void): void {
    this.pending.push({ method, hwid, action });
  }

  /** The Web SDK config a managed application saved in the panel. */
  public setWebSdkConfig(application: string, config: Record<string, unknown>): void {
    this.configs.set(application, config);
  }

  /** The keys of the Web SDK config the server hands to a legacy application, which gets no whole config. */
  public setWebSdkModules(application: string, modules: Record<string, unknown>): void {
    this.modules.set(application, modules);
  }

  /** Default events the application has on, such as PW_SiteOpened. */
  public setEvents(application: string, events: string[]): void {
    this.events.set(application, events);
  }

  public device(application: string, hwid: string): IServerDevice | undefined {
    return this.devices.get(`${application}:${hwid}`);
  }

  public hwids(application: string): string[] {
    return [...this.devices.keys()]
      .filter((key) => key.startsWith(`${application}:`))
      .map((key) => key.slice(application.length + 1));
  }

  public callsOf(method: string, hwid?: string): TApiRequest[] {
    return this.calls
      .filter((call) => call.method === method && (hwid === undefined || call.request.hwid === hwid))
      .map((call) => call.request);
  }

  public handle(method: string, request: TApiRequest): Record<string, unknown> {
    this.calls.push({ method, request });

    const index = this.pending.findIndex((item) => item.method === method && item.hwid === request.hwid);
    if (index >= 0) {
      this.pending.splice(index, 1)[0].action();
    }

    const key = `${request.application}:${request.hwid}`;
    const known = this.devices.get(key);
    const ensure = (): IServerDevice => {
      if (!this.devices.has(key)) {
        this.devices.set(key, { tags: {}, userId: request.userId });
      }

      return this.devices.get(key)!;
    };

    switch (method) {
      case 'getConfig': {
        const config = this.configs.get(request.application);
        const modules = this.modules.get(request.application);
        const events = this.events.get(request.application) ?? [];

        return {
          features: {
            vapid_key: 'BAAA',
            web_vapid_configured: true,
            events,
            ...(config ? { web_sdk: config } : {}),
            ...(modules ? { web_sdk_modules: modules } : {}),
          },
        };
      }
      case 'checkDevice': {
        const stale = this.staleChecks.get(key);
        this.staleChecks.delete(key);

        return stale ?? { exist: !!known, push_token_exist: !!known?.pushToken };
      }
      case 'applicationOpen':
        ensure();
        return {};
      case 'registerDevice': {
        if (this.isLagging && !this.staleChecks.has(key)) {
          this.staleChecks.set(key, { exist: !!known, push_token_exist: !!known?.pushToken });
        }

        const device = ensure();
        // A registration without a token clears the stored one, as device-api does.
        device.pushToken = request.push_token || undefined;
        if (!(request.keep_user_id && known)) {
          device.userId = request.userId;
        }
        return {};
      }
      case 'unregisterDevice':
        if (known) {
          known.pushToken = undefined;
        }
        return {};
      case 'deleteDevice':
        this.devices.delete(key);
        return {};
      case 'registerUser':
        ensure().userId = request.userId;
        return {};
      case 'setTags':
        Object.assign(ensure().tags, request.tags);
        return {};
      case 'getInboxMessages':
        return { messages: [], deleted: [], new_inbox: 0, next: '' };
      default:
        return {};
    }
  }
}

class MemoryStorage {
  private readonly items = new Map<string, string>();

  public get length(): number {
    return this.items.size;
  }

  public clear(): void {
    this.items.clear();
  }

  public getItem(key: string): string | null {
    return this.items.has(key) ? this.items.get(key)! : null;
  }

  public key(index: number): string | null {
    return [...this.items.keys()][index] ?? null;
  }

  public removeItem(key: string): void {
    this.items.delete(key);
  }

  public setItem(key: string, value: string): void {
    this.items.set(key, String(value));
  }
}

interface ISiteState {
  origin: string;
  indexedDB: IDBFactory;
  localStorage: MemoryStorage;
  permission: NotificationPermission;
  answer: NotificationPermission;
  subscription: PushSubscription | null;
  permissionStatus?: EventTarget;
}

export interface IPage {
  readonly pw: TPushwoosh;
  init(params: object): Promise<void>;
}

export const settle = (ms = 50): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether the subscribe popup would invite the visitor on this page. */
export async function isInvitedToSubscribe(page: IPage): Promise<boolean> {
  delete page.pw.moduleRegistry.subscribePopup;
  await new PWSubscribePopupWidget(page.pw).run();

  return !!page.pw.moduleRegistry.subscribePopup;
}

/** One browser profile: a cookie jar for all sites, and storage, permission and push subscription per origin. */
export class FakeBrowser {
  public readonly backend = new FakeBackend();
  private readonly sites = new Map<string, ISiteState>();
  private current!: ISiteState;

  constructor() {
    const current = (): ISiteState => this.current;
    const global = globalThis as any;

    // jsdom keeps one cookie jar per test file, and a new profile must not see the shared device of the last one.
    clearCookies();

    global.__VERSION__ = '3.0.0-test';
    global.PushManager = class {};
    global.Notification = class {
      static get permission(): NotificationPermission {
        return current().permission;
      }

      static async requestPermission(): Promise<NotificationPermission> {
        current().permission = current().answer;
        return current().permission;
      }
    };

    global.fetch = async (url: string, init: { body: string }) => {
      const method = url.split('/').pop()!;
      const { request } = JSON.parse(init.body);
      const response = this.backend.handle(method, request);
      await this.backend.answered(method);

      return { status: 200, json: async () => ({ status_code: 200, response }) };
    };

    const registration = {
      update: async () => undefined,
      pushManager: {
        getSubscription: async () => current().subscription,
        subscribe: async () => {
          current().subscription = this.pushSubscription(current());
          return current().subscription;
        },
      },
    };

    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: async () => registration,
        getRegistration: async () => registration,
        onmessage: null,
      },
    });

    // A status per query, so only the page open now hears a change.
    Object.defineProperty(navigator, 'permissions', {
      configurable: true,
      value: {
        query: async () => {
          current().permissionStatus = new EventTarget();
          return current().permissionStatus;
        },
      },
    });
  }

  /** Sets what the browser holds for an origin; `answer` is what the visitor picks in the permission dialog. */
  public setPermission(url: string, permission: NotificationPermission, answer: NotificationPermission = permission): void {
    const site = this.site(new URL(url).origin);
    site.permission = permission;
    site.answer = answer;
  }

  public permission(url: string): NotificationPermission {
    return this.site(new URL(url).origin).permission;
  }

  public subscription(url: string): PushSubscription | null {
    return this.site(new URL(url).origin).subscription;
  }

  /** How many times one push to the application, or to one of its users, reaches the visitor: once per device with a live token. */
  public deliveries(application: string, userId?: string): number {
    const live = [...this.sites.values()].map((site) => site.subscription?.endpoint).filter(Boolean);

    return this.backend.hwids(application)
      .map((hwid) => this.backend.device(application, hwid)!)
      .filter((device) => live.includes(device.pushToken) && (userId === undefined || device.userId === userId))
      .length;
  }

  /** The visitor closes the tab once its page starts to drop the push subscription of the site: that page goes no further. */
  public closeOnUnsubscribe(url: string): Promise<void> {
    const subscription = this.subscription(url)!;
    const unsubscribe = subscription.unsubscribe;

    return new Promise((resolve) => {
      subscription.unsubscribe = () => {
        subscription.unsubscribe = unsubscribe;
        resolve();

        return new Promise(() => undefined);
      };
    });
  }

  /** Drops keys the SDK stored for an origin, leaving its storage as a release that never wrote them would. */
  public async forgetStored(url: string, ...keys: string[]): Promise<void> {
    // Event handlers of the open page may still be writing.
    await settle();

    const request = this.site(new URL(url).origin).indexedDB.open('PUSHWOOSH_SDK_STORE');
    const database = await new Promise<IDBDatabase>((resolve) => {
      request.onsuccess = () => resolve(request.result);
    });

    const transaction = database.transaction(STORE_NAME_KEY_VALUE, 'readwrite');
    keys.forEach((key) => transaction.objectStore(STORE_NAME_KEY_VALUE).delete(`params.${key}`));

    await new Promise((resolve) => {
      transaction.oncomplete = resolve;
    });
    database.close();
  }

  /** The cookie jar of the whole profile, to be put back later. */
  public saveCookies(): unknown {
    return saveCookies();
  }

  public restoreCookies(saved: unknown): void {
    restoreCookies(saved);
  }

  /** The visitor changes the permission of the current site in the browser settings while its page is open. */
  public async changePermission(permission: NotificationPermission): Promise<void> {
    this.current.permission = permission;
    this.current.permissionStatus?.dispatchEvent(new Event('change'));
    await settle();
  }

  /** The browser renews the push subscription of the current site, if it has one, and tells its service worker. */
  public async renewPushSubscription(): Promise<PushSubscription | null> {
    const site = this.current;
    site.subscription = site.subscription && this.pushSubscription(site);

    await jest.isolateModulesAsync(async () => {
      await import('../../../service-worker');
    });

    let renewal: Promise<unknown> = Promise.resolve();
    const event = Object.assign(new Event('pushsubscriptionchange'), {
      newSubscription: site.subscription,
      waitUntil: (work: Promise<unknown>) => {
        renewal = work;
      },
    });

    dispatchEvent(event);
    await renewal;

    return site.subscription;
  }

  public async open(url: string): Promise<IPage> {
    const site = this.site(new URL(url).origin);
    this.current = site;

    navigateTo(url);
    (globalThis as any).indexedDB = site.indexedDB;
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: site.localStorage });

    // A page load starts the SDK from scratch: no module state survives from the previous page.
    let Pushwoosh!: typeof TPushwoosh;
    await jest.isolateModulesAsync(async () => {
      Pushwoosh = (await import('../../Pushwoosh')).Pushwoosh;
    });

    const pw = new Pushwoosh();

    return {
      pw,
      init: async (params) => {
        const settled = new Promise<void>((resolve) => {
          pw.addEventHandler('ready', () => resolve());
          pw.addEventHandler('communication-disabled', () => resolve());
        });

        pw.push(['init', { logLevel: 'none', ...params } as IInitParams]);
        await settled;
        await settle();
      },
    };
  }

  private site(origin: string): ISiteState {
    const known = this.sites.get(origin);
    if (known) {
      return known;
    }

    const created: ISiteState = {
      origin,
      indexedDB: new IDBFactory(),
      localStorage: new MemoryStorage(),
      permission: 'default',
      answer: 'granted',
      subscription: null,
    };
    this.sites.set(origin, created);

    return created;
  }

  private pushSubscription(site: ISiteState): PushSubscription {
    const key = new Uint8Array([1, 2, 3]).buffer;

    return {
      endpoint: `https://push.example/${encodeURIComponent(site.origin)}/${Math.random()}`,
      getKey: () => key,
      unsubscribe: async () => {
        site.subscription = null;
        return true;
      },
    } as unknown as PushSubscription;
  }
}
