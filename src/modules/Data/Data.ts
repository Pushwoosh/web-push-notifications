import { type SubscriptionWidgetHistory } from '@pushwoosh/websdk-common/subscription-widget';

import * as CONSTANTS from '../../core/constants';
import { keyValue } from '../../core/storage';
import { type TLoggerOutputLevels } from '../../helpers/pwlogger';
import { type IFeatureFlagsCache, type TFeatureFlagImpressions } from '../FeatureFlags/FeatureFlags.types';

const getKey = (key: string): string => `params.${key}`;

export class Data {
  private readonly store: typeof keyValue;

  constructor(store: typeof keyValue = keyValue) {
    this.store = store;
  }

  public async clearAll(): Promise<void> {
    const keys = [
      'applicationCode',
      'apiToken',
      'hwid',
      'sharedDeviceHwid',
      'deviceType',
      'deviceModel',
      'language',
      'languageWasChanged',
      'apiEntrypoint',
      'tokens',
      'applicationServerKey',
      'isVapidChanged',
      'webVapidConfigured',
      'webSitePushId',
      'defaultNotificationImage',
      'defaultNotificationTitle',
      'userId',
      'ownUserId',
      'userIdWasChanged',
      'email',
      'emailWasChanged',
      'isLastPermissionStatus',
      'isManualUnsubscribed',
      'isOwnManualUnsubscribed',
      'isCommunicationDisabled',
      'communicationEnabled',
      'isDropAllData',
      'sdkVersion',
      'serviceWorkerVersion',
      'serviceWorkerUrl',
      'serviceWorkerScope',
      'lastOpenMessage',
      'lastOpenApplicationTime',
      'features',
      'init',
      'inbox.lastRequestCode',
      'inbox.lastRequestTime',
      'inbox.newMessagesCount',
      'delayedEvent',
      'promptDisplayCount',
      'promptLastSeenTime',
      'logLevel',
      'shownWebPopups',
      'isRecurringVisitor',
      'featureFlags',
      'featureFlagImpressions',
    ];

    for (const key of keys) {
      await this.store.set(getKey(key), undefined);
    }
  }

  public async setApplicationCode(application: string): Promise<void> {
    await this.store.set(getKey('applicationCode'), application);
  }

  public async getApplicationCode(): Promise<string> {
    return this.store.get(getKey('applicationCode'));
  }

  public async setApiToken(token: string): Promise<string> {
    return await this.store.set(getKey('apiToken'), token);
  }

  public async getApiToken(): Promise<string> {
    return this.store.get(getKey('apiToken'));
  }

  public async setHwid(hwid: string): Promise<void> {
    await this.store.set(getKey('hwid'), hwid);
  }

  public async getHwid(): Promise<string> {
    return this.store.get(getKey('hwid'));
  }

  public async setSharedDeviceHwid(hwid: string | undefined): Promise<void> {
    await this.store.set(getKey('sharedDeviceHwid'), hwid);
  }

  public async getSharedDeviceHwid(): Promise<string | undefined> {
    return this.store.get(getKey('sharedDeviceHwid'));
  }

  public async setDeviceType(type: number): Promise<void> {
    await this.store.set(getKey('deviceType'), type);
  }

  public async getDeviceType(): Promise<number> {
    return this.store.get(getKey('deviceType'));
  }

  public async setFormFactor(formFactor: 'DESKTOP' | 'MOBILE'): Promise<void> {
    await this.store.set(getKey('formFactor'), formFactor);
  }

  public async getFormFactor(): Promise<'DESKTOP' | 'MOBILE'> {
    return this.store.get(getKey('formFactor'));
  }

  public async setDeviceModel(model: string): Promise<void> {
    await this.store.set(getKey('deviceModel'), model);
  }

  public async getDeviceModel(): Promise<string> {
    return this.store.get(getKey('deviceModel'));
  }

  public async setLanguage(language: string): Promise<void> {
    await this.store.set(getKey('language'), language);
  }

  public async getLanguage(): Promise<string> {
    return this.store.get(getKey('language'), 'en');
  }

  public async setStatusLanguageWasChanged(status: boolean): Promise<void> {
    await this.store.set(getKey('languageWasChanged'), status);
  }

  public async getStatusLanguageWasChanged(): Promise<boolean> {
    return this.store.get(getKey('languageWasChanged'), false);
  }

  public async setApiEntrypoint(url: string): Promise<void> {
    await this.store.set(getKey('apiEntrypoint'), url);
  }

  public async getApiEntrypoint(): Promise<string> {
    return this.store.get(getKey('apiEntrypoint'), CONSTANTS.DEFAULT_API_URL);
  }

  public async setTokens(tokens: any): Promise<void> {
    await this.store.set(getKey('tokens'), tokens);
  }

  public getTokens(): Promise<any> {
    return this.store.get(getKey('tokens'));
  }

  public async setApplicationServerKey(key: string): Promise<void> {
    await this.store.set(getKey('applicationServerKey'), key);
  }

  public async getApplicationServerKey(): Promise<string | undefined> {
    return this.store.get(getKey('applicationServerKey'));
  }

  public async setIsVapidChanged(status: boolean): Promise<void> {
    await this.store.set(getKey('isVapidChanged'), status);
  }

  public async getIsVapidChanged(): Promise<boolean> {
    return this.store.get(getKey('isVapidChanged'), false);
  }

  public async setWebVapidConfigured(status: boolean): Promise<void> {
    await this.store.set(getKey('webVapidConfigured'), status);
  }

  public async getWebVapidConfigured(): Promise<boolean> {
    return this.store.get(getKey('webVapidConfigured'), false);
  }

  public async setWebSitePushId(senderId: string): Promise<void> {
    await this.store.set(getKey('webSitePushId'), senderId);
  }

  public async getWebSitePushId(): Promise<string> {
    return this.store.get(getKey('webSitePushId'));
  }

  public async setDefaultNotificationImage(url?: string): Promise<void> {
    await this.store.set(getKey('defaultNotificationImage'), url);
  }

  public async getDefaultNotificationImage(): Promise<string> {
    return this.store.get(getKey('defaultNotificationImage'), CONSTANTS.DEFAULT_NOTIFICATION_IMAGE);
  }

  public async setDefaultNotificationTitle(text?: string): Promise<void> {
    await this.store.set(getKey('defaultNotificationTitle'), text);
  }

  public async getDefaultNotificationTitle(): Promise<string> {
    return this.store.get(getKey('defaultNotificationTitle'), CONSTANTS.DEFAULT_NOTIFICATION_TITLE);
  }

  public async setUserId(userId?: string | number | undefined): Promise<void> {
    const value = userId ? `${userId}` : undefined;

    await this.store.set(getKey('userId'), value);
    await this.store.set(getKey('ownUserId'), value);
  }

  public async getUserId(): Promise<string | undefined> {
    return this.store.get(getKey('userId'));
  }

  /** The owner of the shared device stands in for the user this site signed in, which is kept aside. */
  public async setUserIdFromSharedDevice(userId: string): Promise<void> {
    await this.store.set(getKey('userId'), userId);
  }

  public async getOwnUserId(): Promise<string | undefined> {
    return this.store.get(getKey('ownUserId'));
  }

  // Once, before the owner of the shared device first stands in: a sign-in an earlier release stored is this site's own.
  // None is kept as an empty string, or the owner standing in by the next visit would pass for the site's own.
  public async keepOwnUserId(): Promise<void> {
    if (await this.store.getStored(getKey('ownUserId')) === undefined) {
      await this.store.set(getKey('ownUserId'), (await this.getUserId()) ?? '');
    }
  }

  public async getFeatureFlags(): Promise<IFeatureFlagsCache | undefined> {
    return this.store.get(getKey('featureFlags'));
  }

  public async setFeatureFlags(cache: IFeatureFlagsCache | undefined): Promise<void> {
    await this.store.set(getKey('featureFlags'), cache);
  }

  public async getFeatureFlagImpressions(): Promise<TFeatureFlagImpressions> {
    return this.store.get(getKey('featureFlagImpressions'), {});
  }

  public async setFeatureFlagImpressions(impressions: TFeatureFlagImpressions): Promise<void> {
    await this.store.set(getKey('featureFlagImpressions'), impressions);
  }

  public async setStatusUserIdWasChanged(status: boolean): Promise<void> {
    await this.store.set(getKey('userIdWasChanged'), status);
  }

  public async getStatusUserIdWasChanged(): Promise<boolean> {
    return this.store.get(getKey('userIdWasChanged'), false);
  }

  public async setEmail(email?: string): Promise<void> {
    await this.store.set(getKey('email'), email ? `${email}` : undefined);
  }

  public async getEmail(): Promise<string | undefined> {
    return this.store.get(getKey('email'));
  }

  public async setStatusEmailWasChanged(status: boolean): Promise<void> {
    await this.store.set(getKey('emailWasChanged'), status);
  }

  public async getStatusEmailWasChanged(): Promise<boolean> {
    return this.store.get(getKey('emailWasChanged'), false);
  }

  public async setSmsNumber(number?: string): Promise<void> {
    await this.store.set(getKey('smsNumber'), number ? `${number}` : undefined);
  }

  public async getSmsNumber(): Promise<string | undefined> {
    return this.store.get(getKey('smsNumber'));
  }

  public async setStatusSmsNumberWasChanged(status: boolean): Promise<void> {
    await this.store.set(getKey('smsNumberWasChanged'), status);
  }

  public async getStatusSmsNumberWasChanged(): Promise<boolean> {
    return this.store.get(getKey('smsNumberWasChanged'), false);
  }

  public async setWhatsAppNumber(number?: string): Promise<void> {
    await this.store.set(getKey('whatsAppNumber'), number ? `${number}` : undefined);
  }

  public async getWhatsAppNumber(): Promise<string | undefined> {
    return this.store.get(getKey('whatsAppNumber'));
  }

  public async setStatusWhatsAppNumberWasChanged(status: boolean): Promise<void> {
    await this.store.set(getKey('whatsAppNumberWasChanged'), status);
  }

  public async getStatusWhatsAppNumberWasChanged(): Promise<boolean> {
    return this.store.get(getKey('whatsAppNumberWasChanged'), false);
  }

  public async setLastPermissionStatus(status: NotificationPermission): Promise<void> {
    await this.store.set(getKey('isLastPermissionStatus'), status);
  }

  public async getLastPermissionStatus(): Promise<NotificationPermission | undefined> {
    return this.store.get(getKey('isLastPermissionStatus'));
  }

  public async setStatusManualUnsubscribed(status: boolean): Promise<void> {
    await this.store.set(getKey('isManualUnsubscribed'), status);
    await this.store.set(getKey('isOwnManualUnsubscribed'), status);
  }

  public getStatusManualUnsubscribed(): Promise<boolean> {
    return this.store.get(getKey('isManualUnsubscribed'), false);
  }

  /** The status of the shared device stands in for the one of this site, which is kept aside. */
  public async setStatusManualUnsubscribedFromSharedDevice(status: boolean): Promise<void> {
    await this.store.set(getKey('isManualUnsubscribed'), status);
  }

  public getOwnStatusManualUnsubscribed(): Promise<boolean> {
    return this.store.get(getKey('isOwnManualUnsubscribed'), false);
  }

  /** Once, before the shared device first stands in: a status an earlier release stored is this site's own. */
  public async keepOwnStatusManualUnsubscribed(): Promise<void> {
    if (await this.store.getStored(getKey('isOwnManualUnsubscribed')) === undefined) {
      await this.store.set(getKey('isOwnManualUnsubscribed'), await this.getStatusManualUnsubscribed());
    }
  }

  public async setStatusCommunicationDisabled(status: boolean): Promise<void> {
    await this.store.set(getKey('isCommunicationDisabled'), status);
  }

  public getStatusCommunicationDisabled(): Promise<boolean> {
    return this.store.get(getKey('isCommunicationDisabled'), false);
  }

  public async setCommunicationEnabled(status?: boolean): Promise<void> {
    await this.store.set(getKey('communicationEnabled'), status);
  }

  public getCommunicationEnabled(): Promise<boolean | undefined> {
    return this.store.getStored(getKey('communicationEnabled'));
  }

  public async setStatusDropAllData(status: boolean): Promise<void> {
    await this.store.set(getKey('isDropAllData'), status);
  }

  public getStatusDropAllData(): Promise<boolean> {
    return this.store.get(getKey('isDropAllData'), false);
  }

  public async setSdkVersion(version: string): Promise<void> {
    await this.store.set(getKey('sdkVersion'), version);
  }

  public async getSdkVersion(): Promise<string> {
    return this.store.get(getKey('sdkVersion'));
  }

  public async setServiceWorkerVersion(version: string): Promise<void> {
    await this.store.set(getKey('serviceWorkerVersion'), version);
  }

  public getServiceWorkerVersion(): Promise<string> {
    return this.store.get(getKey('serviceWorkerVersion'));
  }

  public async setServiceWorkerUrl(url?: string | null): Promise<void> {
    if (!url) {
      return;
    }

    await this.store.set(getKey('serviceWorkerUrl'), url);
  }

  public async getServiceWorkerUrl(): Promise<string> {
    return this.store.get(getKey('serviceWorkerUrl'), CONSTANTS.DEFAULT_SERVICE_WORKER_URL);
  }

  public async setServiceWorkerScope(scope?: string): Promise<void> {
    if (!scope) {
      return;
    }

    await this.store.set(getKey('serviceWorkerScope'), scope);
  }

  public async getServiceWorkerScope(): Promise<string> {
    return this.store.get(getKey('serviceWorkerScope'));
  }

  public async setLastOpenMessage(message: any): Promise<void> {
    await this.store.set(getKey('lastOpenMessage'), message);
  }

  public getLastOpenMessage(): Promise<any> {
    return this.store.get(getKey('lastOpenMessage'));
  }

  public async setLastOpenApplicationTime(time: number): Promise<void> {
    await this.store.set(getKey('lastOpenApplicationTime'), time);
  }

  public async getLastOpenApplicationTime(): Promise<number> {
    return this.store.get(getKey('lastOpenApplicationTime'));
  }

  public async setFeatures(features: any): Promise<void> {
    await this.store.set(getKey('features'), features);
  }

  public async getFeatures(): Promise<any> {
    return this.store.get(getKey('features'));
  }

  public async setInitParams(params: any): Promise<any> {
    await this.store.set(getKey('init'), params);
  }

  public async getInitParams(): Promise<any> {
    return this.store.get(getKey('init'));
  }

  public async setInboxLastRequestCode(lastCode: string): Promise<void> {
    await this.store.set(getKey('inbox.lastRequestCode'), lastCode);
  }

  public async getInboxLastRequestCode(): Promise<string> {
    return this.store.get(getKey('inbox.lastRequestCode'), '');
  }

  public async setInboxLastRequestTime(lastRequestTime: number): Promise<void> {
    await this.store.set(getKey('inbox.lastRequestTime'), lastRequestTime);
  }

  public async getInboxLastRequestTime(): Promise<number> {
    return this.store.get(getKey('inbox.lastRequestTime'), 0);
  }

  public async setInboxNewMessagesCount(count: number): Promise<void> {
    await this.store.set(getKey('inbox.newMessagesCount'), count);
  }

  public async getInboxNewMessagesCount(): Promise<number> {
    return this.store.get(getKey('inbox.newMessagesCount'), 0);
  }

  public async setDelayedEvent(event: any): Promise<void> {
    await this.store.set(getKey('delayedEvent'), event);
  }

  public getDelayedEvent(): Promise<any> {
    return this.store.get(getKey('delayedEvent'));
  }

  public async setPromptDisplayCount(count: number): Promise<void> {
    await this.store.set(getKey('promptDisplayCount'), count);
  }

  public async getPromptDisplayCount(): Promise<number> {
    return this.store.get(getKey('promptDisplayCount'), 0);
  }

  public async setPromptLastSeenTime(time: number): Promise<void> {
    await this.store.set(getKey('promptLastSeenTime'), time);
  }

  public async getPromptLastSeenTime(): Promise<number> {
    return this.store.get(getKey('promptLastSeenTime'), 0);
  }

  public async setSubscriptionWidgetHistory(history: SubscriptionWidgetHistory): Promise<void> {
    await this.store.set(getKey('subscriptionWidgetHistory'), history);
  }

  public async getSubscriptionWidgetHistory(): Promise<SubscriptionWidgetHistory> {
    return this.store.get(getKey('subscriptionWidgetHistory'), { shownCount: 0, lastShownAt: null });
  }

  public async setLogLevel(level: TLoggerOutputLevels): Promise<void> {
    await this.store.set(getKey('logLevel'), level);
  }

  public async getLogLevel(): Promise<TLoggerOutputLevels> {
    return this.store.get(getKey('logLevel'), 'error');
  }

  public async getShownWebPopups(): Promise<string[]> {
    return this.store.get(getKey('shownWebPopups'), []);
  }

  public async addShownWebPopup(code: string): Promise<void> {
    const shown = await this.getShownWebPopups();
    if (shown.includes(code)) {
      return;
    }

    shown.push(code);
    await this.store.set(getKey('shownWebPopups'), shown);
  }

  public async setIsRecurringVisitor(value: boolean): Promise<void> {
    await this.store.set(getKey('isRecurringVisitor'), value);
  }

  public async getIsRecurringVisitor(): Promise<boolean> {
    return this.store.get(getKey('isRecurringVisitor'), false);
  }
}
