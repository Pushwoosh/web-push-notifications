import { type ISharedDeviceState, SharedDeviceRecord } from './SharedDeviceRecord';
import { v4 } from '../../core/functions';
import { type EventBus } from '../../core/modules/EventBus';
import { type Api } from '../Api/Api';
import { type Data } from '../Data/Data';

/** Picks the device a site works with: its own, or the one shared by the subdomains of its root domain. */
export class SharedDevice {
  private readonly data: Data;
  private readonly api: Api;
  private readonly isPermissionGranted: () => boolean;
  private record: SharedDeviceRecord | null = null;
  // The origin whose push subscription a registration carries: tokens and permissions are kept per origin.
  private readonly origin = location.origin;

  constructor(eventBus: EventBus, data: Data, api: Api, isPermissionGranted: () => boolean) {
    this.data = data;
    this.api = api;
    this.isPermissionGranted = isPermissionGranted;

    eventBus.addEventHandler('register', () => this.update({
      subscribed: true,
      manualUnsubscribed: false,
      askToSubscribe: false,
      tokenOrigin: this.origin,
    }));
    eventBus.addEventHandler('change-user-id', ({ userId }) => this.update({ userId }));
  }

  /** Runs once the application config is known, before anything reports the device. */
  public async choose(applicationCode: string, isEnabled: boolean, siteUserId?: string, isExcluded = false): Promise<void> {
    this.record = isEnabled ? SharedDeviceRecord.forApplication(applicationCode) : null;

    if (!this.record) {
      await this.leave(applicationCode, isExcluded);
      return;
    }

    const hwid = await this.data.getHwid();
    const shared = await this.readShared(hwid);

    if (shared && (shared.hwid === hwid || shared.subscribed)) {
      await this.join(shared, siteUserId);
      return;
    }

    const isOwnSubscribed = await this.isOwnDeviceSubscribed();

    // Read again: a site in another tab may have subscribed the shared device while this one was on the network.
    const latest = await this.readShared(hwid);
    if (latest && (latest.subscribed || !isOwnSubscribed)) {
      await this.join(latest, siteUserId);
      return;
    }

    // Before join, which keeps it too: getOwnUserId below must return a sign-in an earlier release stored.
    await this.data.keepOwnUserId();

    await this.join({
      hwid,
      subscribed: isOwnSubscribed,
      manualUnsubscribed: !isOwnSubscribed && await this.data.getStatusManualUnsubscribed(),
      // Only when the record is made: on a later visit the site that made it cannot be told from a neighbour, whose sign-in stays its own.
      userId: latest?.userId ?? siteUserId ?? (await this.data.getOwnUserId() || undefined),
      tokenOrigin: isOwnSubscribed ? this.origin : undefined,
    }, siteUserId);
  }

  public isSubscribed(): boolean {
    return !!this.record?.read()?.subscribed;
  }

  // A token this site holds from before it joined says nothing about the one the shared device holds.
  public mayDropSubscription(): boolean {
    return !this.record || this.record.read()?.tokenOrigin === this.origin;
  }

  // Only a site that holds a push token can have subscribed its own device.
  private async isOwnDeviceSubscribed(): Promise<boolean> {
    return await this.hasPushToken() && await this.api.checkDeviceSubscribeForPushNotifications(false);
  }

  private async hasPushToken(): Promise<boolean> {
    return !!(await this.data.getTokens())?.pushToken;
  }

  private async holdsOwnSubscription(shared: ISharedDeviceState): Promise<boolean> {
    return !!shared.subscribed && shared.tokenOrigin !== this.origin && await this.hasPushToken();
  }

  // A merge drops the site's own subscription, so it goes only into one the server still holds;
  // a dropped one counts as gone, and the subscribed device of the site becomes shared instead.
  private async readShared(hwid: string): Promise<ISharedDeviceState | null> {
    const shared = this.record!.read();

    if (shared && shared.hwid !== hwid && await this.holdsOwnSubscription(shared) && !await this.api.isDeviceSubscribed(shared.hwid)) {
      return { ...shared, subscribed: false, askToSubscribe: true };
    }

    return shared;
  }

  // Pushes then go over the shared subscription alone, and a renewal of this one cannot push it out.
  // The permission stays as the visitor set it; the token goes last, so a visit cut short before it merges again.
  private async dropOwnSubscription(): Promise<void> {
    const registration = await navigator.serviceWorker?.getRegistration(await this.data.getServiceWorkerUrl());
    await (await registration?.pushManager.getSubscription())?.unsubscribe();

    await this.data.setTokens({});
  }

  // Written back on every visit: Safari caps a script cookie's lifetime at 7 days.
  private async join(shared: ISharedDeviceState, siteUserId?: string): Promise<void> {
    await this.data.keepOwnUserId();
    await this.data.keepOwnStatusManualUnsubscribed();

    const holdsOwnSubscription = await this.holdsOwnSubscription(shared);
    const isMerge = holdsOwnSubscription && shared.hwid !== await this.data.getHwid();
    // The user this site signed in itself: its userId may hold the owner of a shared device it was on before.
    const mergedUserId = isMerge ? siteUserId ?? await this.data.getOwnUserId() : undefined;

    let state = shared;

    // Before the steps a visit cut short cannot repeat; written here, as registerUser reports no change for the same userId.
    if (mergedUserId) {
      await this.api.registerUser(mergedUserId, false, shared.hwid);
      state = { ...state, userId: mergedUserId };
    }

    this.record!.write(state);

    // The previous hwid is kept nowhere, so its device is unsubscribed before the shared hwid replaces it.
    // A site that is on the shared hwid already cannot reach its previous device: that token just dies.
    if (isMerge) {
      await this.api.unregisterDevice({ silent: true });
    }

    if (holdsOwnSubscription) {
      await this.dropOwnSubscription();
    }

    await this.switchTo(shared.hwid);
    await this.data.setSharedDeviceHwid(shared.hwid);

    // A site that passes no userId works as the owner, its user tags included;
    // with no owner it gets back its own sign-in, not the owner of a shared device it was on before.
    if (!mergedUserId && !siteUserId) {
      if (shared.userId) {
        await this.data.setUserIdFromSharedDevice(shared.userId);
      } else {
        await this.data.setUserId(await this.data.getOwnUserId());
      }
    }

    // Gone since a site saw it: no site subscribes the device again on its own, the visitor is asked.
    if (shared.subscribed && !await this.api.checkDeviceSubscribeForPushNotifications(false)) {
      const gone = { subscribed: false, askToSubscribe: true };
      await this.update(gone);
      state = { ...state, ...gone };
    }

    await this.holdManualUnsubscribe(state);
  }

  public mustAskToSubscribe(): boolean {
    return !!this.record?.read()?.askToSubscribe;
  }

  // The flag hides the subscribe popup, so only a granted site, which would subscribe by itself, takes it from askToSubscribe.
  // An unsubscribed device that nobody unsubscribed by hand leaves this site's own manual unsubscribe in place.
  private async holdManualUnsubscribe(shared: ISharedDeviceState): Promise<void> {
    if (shared.askToSubscribe) {
      await this.data.setStatusManualUnsubscribedFromSharedDevice(this.isPermissionGranted());
    } else if (shared.subscribed || shared.manualUnsubscribed) {
      await this.data.setStatusManualUnsubscribedFromSharedDevice(!!shared.manualUnsubscribed);
    }
  }

  // The others start on a new empty device, so no site that remembers the old hwid makes it shared again;
  // nobody subscribes the new one unasked.
  public async retire(applicationCode: string): Promise<void> {
    const hwid = await this.data.getHwid();

    if (this.record?.read()?.hwid === hwid) {
      this.record.write({ hwid: `${applicationCode}_${v4()}`, askToSubscribe: true });
    }

    this.record = null;
  }

  // With the feature off, the site whose token the shared device holds stays on it, so the subscription it made goes on;
  // an excluded site takes that subscription away to a device of its own.
  private async leave(applicationCode: string, isExcluded: boolean): Promise<void> {
    const sharedHwid = await this.data.getSharedDeviceHwid();
    if (!sharedHwid) {
      return;
    }

    const isOnShared = sharedHwid === await this.data.getHwid();
    const holdsSharedSubscription = isOnShared && await this.hasPushToken();

    if (holdsSharedSubscription && isExcluded) {
      await this.dropSharedSubscription(applicationCode, sharedHwid);
    }

    if (isOnShared && (!holdsSharedSubscription || isExcluded)) {
      await this.switchTo(`${applicationCode}_${v4()}`);
      await this.data.setUserId(await this.data.getOwnUserId());
      await this.data.setStatusManualUnsubscribed(await this.data.getOwnStatusManualUnsubscribed());
    }

    await this.data.setSharedDeviceHwid(undefined);
  }

  // Marked as lost, as after a refusal: a neighbour with permission would otherwise subscribe the device unasked.
  private async dropSharedSubscription(applicationCode: string, sharedHwid: string): Promise<void> {
    await this.api.unregisterDevice({ silent: true });

    const record = SharedDeviceRecord.forApplication(applicationCode);
    const shared = record?.read();

    if (shared?.hwid === sharedHwid) {
      record!.write({ ...shared, subscribed: false, askToSubscribe: true, tokenOrigin: undefined });
    }
  }

  // The record is read after the await: another site may have replaced the shared device meanwhile.
  private async update(change: Partial<ISharedDeviceState>): Promise<void> {
    const hwid = await this.data.getHwid();
    const shared = this.record?.read();

    if (shared && shared.hwid === hwid) {
      this.record!.write({ ...shared, ...change });
    }
  }

  private async switchTo(hwid: string): Promise<void> {
    if (await this.data.getHwid() === hwid) {
      return;
    }

    await this.data.setHwid(hwid);
    this.api.forgetDeviceStatus();
  }
}
