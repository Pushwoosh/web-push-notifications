import { type WebPopupFormValues } from '@pushwoosh/websdk-common/web-popups';

import {
  type MultiRegisterDeviceRequest,
  type PushDevice,
  type WebPushPlatformData,
} from './Api.types';
import * as CONSTANTS from '../../core/constants';
import { createStuckAwareWait, v4 } from '../../core/functions';
import { type EventBus } from '../../core/modules/EventBus';
import { getPagePath } from '../../helpers/pagePath';
import { type TPushPermissionStatus } from '../../services/PushService/pushPermissionStatus';
import { type WebPlacement, type WebPlacementAction, type WebPopup } from '../../widgets/WebPopups/types';
import { ApiClient, type IRequestInit } from '../ApiClient/ApiClient';
import {
  type IMapResponse,
  type IRequest,
} from '../ApiClient/ApiClient.types';
import { Data } from '../Data/Data';
import { type TPlatform } from '../PlatformChecker/PlatformChecker.types';
import { type ISdkUsageReport } from '../SdkUsage/SdkUsage';

export class Api {
  private readonly data: Data;
  private readonly apiClient: ApiClient;
  private readonly eventBus: EventBus;
  private readonly getIsCommunicationDisabled: () => boolean | undefined;
  // Read from init params, not from the store: a store that keeps nothing is
  // exactly when the userId is the only identity left.
  private readonly getInitUserId: () => string | undefined;
  private readonly getPushPermissionStatus: () => TPushPermissionStatus | undefined;
  private ensureDeviceRegisteredPromise: Promise<boolean> | null = null;
  private checkDevicePromise: Promise<IMapResponse['checkDevice']> | null = null;
  private registerDevicePromise: Promise<IMapResponse['registerDevice']> | null = null;
  // Not the stored registration status: that one is per site, outlives the visit and may be stale.
  private hwidRegisteredWithToken?: string;
  private reportingPushPermissionStatus?: TPushPermissionStatus;
  private readonly waitForRegisterDevice = createStuckAwareWait(CONSTANTS.SUBSCRIPTION_WAIT_TIMEOUT_MS);

  constructor(
    eventBus: EventBus,
    data: Data = new Data(),
    apiClient: ApiClient = new ApiClient(),
    getIsCommunicationDisabled: () => boolean | undefined = () => false,
    getInitUserId: () => string | undefined = () => undefined,
    getPushPermissionStatus: () => TPushPermissionStatus | undefined = () => undefined,
  ) {
    this.eventBus = eventBus;
    this.data = data;
    this.apiClient = apiClient;
    this.getIsCommunicationDisabled = getIsCommunicationDisabled;
    this.getInitUserId = getInitUserId;
    this.getPushPermissionStatus = getPushPermissionStatus;
  }

  // Memoised per page like ensureDeviceRegistered: init alone asked for the same
  // device twice. Every call that changes the device on the server drops it.
  public async checkDevice(): Promise<IMapResponse['checkDevice']> {
    if (!this.checkDevicePromise) {
      this.checkDevicePromise = this.requestCheckDevice()
        .catch((error) => {
          this.checkDevicePromise = null;
          throw error;
        });
    }

    return this.checkDevicePromise;
  }

  private async requestCheckDevice(): Promise<IMapResponse['checkDevice']> {
    const params = await this.getRequestParams();

    return await this.apiClient.checkDevice(params);
  }

  /** The page moved to another device: what it knew about the previous one says nothing about this one. */
  public forgetDeviceStatus(): void {
    this.checkDevicePromise = null;
    localStorage.removeItem(CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS);
  }

  public async checkDeviceSubscribeForPushNotifications(useCache: boolean = true): Promise<boolean> {
    // get current subscription status from local storage
    let status = localStorage.getItem(CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS);

    // check need force update
    if (status === null || !useCache) {
      const { exist, push_token_exist } = await this.checkDevice();
      localStorage.setItem(
        CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS,
        (exist && push_token_exist)
          ? CONSTANTS.DEVICE_REGISTRATION_STATUS_REGISTERED
          : CONSTANTS.DEVICE_REGISTRATION_STATUS_UNREGISTERED,
      );

      status = localStorage.getItem(CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS);
    }

    return status === CONSTANTS.DEVICE_REGISTRATION_STATUS_REGISTERED;
  }

  // Bypasses the memoised check and the stored status: both describe the device the page is on, not this one.
  public async isDeviceSubscribed(hwid: string): Promise<boolean> {
    const { exist, push_token_exist } = await this.apiClient.checkDevice({ ...await this.getRequestParams(), hwid });

    return exist && push_token_exist;
  }

  // Memoised per page: inbox and web popups both need the device, and each
  // extra call would cost another checkDevice request. True = created here.
  public async ensureDeviceRegistered(): Promise<boolean> {
    if (this.getIsCommunicationDisabled()) {
      return false;
    }

    if (!this.ensureDeviceRegisteredPromise) {
      this.ensureDeviceRegisteredPromise = this.registerDeviceIfNotExist()
        .catch((error) => {
          this.ensureDeviceRegisteredPromise = null;
          throw error;
        });
    }

    return this.ensureDeviceRegisteredPromise;
  }

  // checkDevice may not see a registration this page made or still makes, and a tokenless one would erase its token;
  // a stuck one may land later, so nothing is sent then, as in reportPushPermissionStatus.
  private async registerDeviceIfNotExist(): Promise<boolean> {
    const { exist } = await this.checkDevice();

    if (exist) {
      return false;
    }

    if (this.registerDevicePromise && !await this.waitForRegisterDevice(this.registerDevicePromise)) {
      return false;
    }

    if (this.hwidRegisteredWithToken && this.hwidRegisteredWithToken === await this.data.getHwid()) {
      return false;
    }

    const pushPermissionStatus = this.getPushPermissionStatus();
    await this.apiClient.registerDevice({
      ...await this.getRequestParams(),
      push_permission_status: pushPermissionStatus,
      locale: await this.getLocale(),
    });
    this.checkDevicePromise = null;
    this.rememberReportedPushPermissionStatus(pushPermissionStatus);

    return true;
  }

  // Only for a device without a push token: registerDevice without push_token clears a stored one.
  public async reportPushPermissionStatus(isTokenDead = false): Promise<void> {
    const pushPermissionStatus = this.getPushPermissionStatus();
    if (
      !pushPermissionStatus
      || pushPermissionStatus === this.reportingPushPermissionStatus
      || pushPermissionStatus === localStorage.getItem(CONSTANTS.KEY_REPORTED_PUSH_PERMISSION_STATUS)
    ) {
      return;
    }

    this.reportingPushPermissionStatus = pushPermissionStatus;
    try {
      // a subscription in flight is marked REGISTERED only after its answer; a stuck one may still
      // land after a tokenless report and must not be overtaken, so the report is dropped instead
      if (this.registerDevicePromise && !await this.waitForRegisterDevice(this.registerDevicePromise)) {
        return;
      }
      if (this.getIsCommunicationDisabled() || (!isTokenDead && await this.checkDeviceSubscribeForPushNotifications())) {
        return;
      }

      await this.apiClient.registerDevice({
        ...await this.getRequestParams(),
        push_permission_status: pushPermissionStatus,
        locale: await this.getLocale(),
      });
      this.checkDevicePromise = null;
      this.rememberReportedPushPermissionStatus(pushPermissionStatus);
    } finally {
      if (this.reportingPushPermissionStatus === pushPermissionStatus) {
        this.reportingPushPermissionStatus = undefined;
      }
    }
  }

  public isPushPermissionStatusReported(): boolean {
    return this.getPushPermissionStatus() === localStorage.getItem(CONSTANTS.KEY_REPORTED_PUSH_PERMISSION_STATUS);
  }

  private rememberReportedPushPermissionStatus(pushPermissionStatus: TPushPermissionStatus | undefined): void {
    if (pushPermissionStatus) {
      localStorage.setItem(CONSTANTS.KEY_REPORTED_PUSH_PERMISSION_STATUS, pushPermissionStatus);
    }
  }

  public async getConfig(features: string[]): Promise<IMapResponse['getConfig']> {
    const params = await this.getRequestParams();

    return this.apiClient.getConfig({
      ...params,
      features,
    });
  }

  public async applicationOpen(): Promise<IMapResponse['applicationOpen']> {
    const params = await this.getRequestParams();

    // set do database latest sending time
    await this.data.setLastOpenApplicationTime(Date.now());

    const pushPermissionStatus = this.getPushPermissionStatus();
    const response = await this.apiClient.applicationOpen({
      ...params,
      push_permission_status: pushPermissionStatus,
      locale: await this.getLocale(),
    });
    this.rememberReportedPushPermissionStatus(pushPermissionStatus);

    return response;
  }

  public async registerDevice({ keepUserId = false }: { keepUserId?: boolean } = {}): Promise<IMapResponse['registerDevice']> {
    const registration = this.requestRegisterDevice(keepUserId);
    this.registerDevicePromise = registration;

    try {
      return await registration;
    } finally {
      if (this.registerDevicePromise === registration) {
        this.registerDevicePromise = null;
      }
    }
  }

  private async requestRegisterDevice(keepUserId: boolean): Promise<IMapResponse['registerDevice']> {
    // check communication disabled
    const isCommunicationDisabled = await this.data.getStatusCommunicationDisabled();

    // if communication disabled -> can't register device
    if (isCommunicationDisabled) {
      throw new Error(`Can't register device: Communication is disabled!`);
    }

    const params = await this.getRequestParams();
    const tokens = await this.data.getTokens();

    // if there is no pushToken -> user did not grant permission to send push notifications
    if (!tokens.pushToken) {
      throw new Error(`Can't register device: pushToken is not exist!`);
    }

    // register device into Pushwoosh
    const pushPermissionStatus = this.getPushPermissionStatus();
    const response = await this.apiClient.registerDevice({
      ...params,
      push_permission_status: pushPermissionStatus,
      locale: await this.getLocale(),
      page: getPagePath(),
      push_token: tokens.pushToken,
      auth_token: tokens.authToken,
      public_key: tokens.publicKey,
      ...(keepUserId ? { keep_user_id: true } : {}),
    });

    this.hwidRegisteredWithToken = params.hwid;
    this.checkDevicePromise = null;
    this.rememberReportedPushPermissionStatus(pushPermissionStatus);

    // set info to database, that the device IS NOT manual unsubscribed
    await this.data.setStatusManualUnsubscribed(false);

    // set info to local storage, that device is subscribed
    localStorage.setItem(CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS, CONSTANTS.DEVICE_REGISTRATION_STATUS_REGISTERED);

    // emit event
    this.eventBus.dispatchEvent('register', {});

    return response;
  }

  // Silent: the page is about to leave this device, and the visitor stays subscribed on the next one.
  public async unregisterDevice({ silent = false }: { silent?: boolean } = {}): Promise<IMapResponse['unregisterDevice']> {
    const params = await this.getRequestParams();
    const response = await this.apiClient.unregisterDevice(params);

    this.checkDevicePromise = null;

    if (silent) {
      return response;
    }

    // set info to local storage, that device is unsubscribed
    localStorage.setItem(CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS, CONSTANTS.DEVICE_REGISTRATION_STATUS_UNREGISTERED);

    // emit event
    this.eventBus.dispatchEvent('unsubscribe', {});

    return response;
  }

  public async deleteDevice(): Promise<IMapResponse['deleteDevice']> {
    const params = await this.getRequestParams();

    const response = await this.apiClient.deleteDevice(params);

    this.checkDevicePromise = null;

    // set info to database, that the device IS manual unsubscribed
    await this.data.setStatusManualUnsubscribed(true);

    // set info to local storage, that device is unsubscribed
    localStorage.setItem(CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS, CONSTANTS.DEVICE_REGISTRATION_STATUS_UNREGISTERED);

    // emit event
    this.eventBus.dispatchEvent('unsubscribe', {});

    return response;
  }

  public async messageDeliveryEvent(hash: string, isTrackingLogOnFailure?: boolean, metaData: { [key: string]: any } = {}): Promise<IMapResponse['messageDeliveryEvent']> {
    const params = await this.getRequestParams();

    return await this.apiClient.messageDeliveryEvent({
      ...params,
      hash,
      metaData,
    });
  }

  public async pushStat(
    hash: string,
    isTrackingLogOnFailure?: boolean,
    metaData: { [key: string]: any } = {},
    buttonId?: string,
  ): Promise<IMapResponse['pushStat']> {
    const params = await this.getRequestParams();

    return await this.apiClient.pushStat({
      ...params,
      hash,
      metaData,
      ...(buttonId ? { button_id: buttonId } : {}),
    });
  }

  public async setTags(tags: { [key: string]: any }): Promise<IMapResponse['setTags']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }
    const { hwid, device_type, ...params } = await this.getRequestParams();
    const email = await this.data.getEmail();

    // set email tags in pushwoosh
    if (email) {
      await this.apiClient.setEmailTags({
        ...params,
        email,
        tags,
      });
    }

    return this.apiClient.setTags({
      ...params,
      hwid,
      device_type,
      tags,
    });
  }

  public async getTags(): Promise<IMapResponse['getTags']> {
    const params = await this.getRequestParams();

    return this.apiClient.getTags(params);
  }

  public async setLanguage(language: string): Promise<IMapResponse['setTags']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }

    await this.data.setLanguage(language);
    await this.data.setStatusLanguageWasChanged(true);

    return this.setTags({ Language: language });
  }

  public async setLocale(locale: string | null): Promise<void> {
    if (!locale) {
      await this.data.setLanguage(navigator.language);
      await this.data.setStatusLanguageWasChanged(false);
      return;
    }

    const canonical = canonicalLocale(locale.trim().replace(/_/g, '-'));
    if (!canonical) {
      return;
    }

    await this.data.setLanguage(canonical);
    await this.data.setStatusLanguageWasChanged(true);
  }

  public async getLocale(): Promise<string | undefined> {
    return canonicalLocale(await this.data.getLanguage()) || undefined;
  }

  public async registerUser(userId: string | number, isManual = true, deviceHwid?: string): Promise<IMapResponse['registerUser']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }
    const {
      hwid: pageHwid,
      device_type: _device_type,
      ...params
    } = await this.getRequestParams();
    const hwid = deviceHwid ?? pageHwid;
    const deviceType = await this.data.getDeviceType();

    const id = `${userId}`;
    const previousUserId = await this.data.getUserId();

    // register user in pushwoosh
    const response = await this.apiClient.registerUser({
      ...params,
      hwid,
      userId: id,
      ts_offset: -(new Date()).getTimezoneOffset() * 60,
      device_type: deviceType,
    });

    // set user id to database
    await this.data.setUserId(id);

    if (id && id !== previousUserId) {
      this.eventBus.dispatchEvent('change-user-id', { userId: id });
    }

    // set info to database that user id was change
    if (isManual) {
      await this.data.setStatusUserIdWasChanged(true);
    }

    return response;
  }

  public async registerEmail(email: string, isManual = true): Promise<IMapResponse['registerEmail']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return Promise.reject(new Error('Invalid Email format'));
    }
    const requestParams = await this.getIdentityRequestParams();

    // register user email in pushwoosh
    const response = await this.apiClient.registerEmail({
      ...requestParams,
      email,
      ts_offset: -(new Date()).getTimezoneOffset() * 60,
    });

    // set user email to database
    await this.data.setEmail(email);

    // set info to database that user email was change
    if (isManual) {
      await this.data.setStatusEmailWasChanged(true);
    }

    return response;
  }

  public async registerSmsNumber(number: string, isManual = true): Promise<IMapResponse['registerSmsNumber']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }
    if (!/^\+?[0-9]+$/.test(number)) {
      return Promise.reject(new Error('Invalid Phone number format: +1234567890'));
    }
    const { application, userId } = await this.getIdentityRequestParams();

    const response = await this.apiClient.registerDevice({
      application,
      userId,
      hwid: number,
      device_type: 18,
    });

    await this.data.setSmsNumber(number);

    if (isManual) {
      await this.data.setStatusSmsNumberWasChanged(true);
    }

    return response;
  }

  public async registerWhatsappNumber(number: string, isManual = true): Promise<IMapResponse['registerWhatsappNumber']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }
    if (!/^(whatsapp:)?\+?[0-9]+$/.test(number)) {
      return Promise.reject(new Error('Invalid WhatsApp number format: +1234567890'));
    }
    const { application, userId } = await this.getIdentityRequestParams();

    const response = await this.apiClient.registerDevice({
      application,
      userId,
      hwid: number,
      device_type: 21,
    });

    await this.data.setWhatsAppNumber(number);

    if (isManual) {
      await this.data.setStatusWhatsAppNumberWasChanged(true);
    }

    return response;
  }

  public async getPopupForms(): Promise<Array<WebPopup>> {
    if (this.getIsCommunicationDisabled()) {
      return [];
    }

    const response = await this.apiClient.getPopupForms(await this.getRequestParams());

    return response.popup_forms ?? [];
  }

  public async getPopupFormContent(code: string): Promise<IMapResponse['getPopupFormContent']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }

    return this.apiClient.getPopupFormContent({ ...await this.getRequestParams(), code });
  }

  public async recordPopupFormEvent(code: string, event: 1 | 2 | 3 | 4): Promise<IMapResponse['recordPopupFormEvent']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }

    const request = { ...await this.getRequestParams(), code, event };

    // device-api-v2 drops a body it saw in the last 10 s; a new clickId keeps the second click.
    return this.apiClient.recordPopupFormEvent(event === 3 ? { ...request, clickId: v4() } : request);
  }

  public async getWebPlacements(): Promise<Array<WebPlacement>> {
    if (this.getIsCommunicationDisabled()) {
      return [];
    }

    const response = await this.apiClient.getWebPlacements(await this.getRequestParams());

    return response?.web_placements ?? [];
  }

  // Not through postEvent: that one hands the last opened push's msgHash to the next event it sends.
  public async trackWebPlacement(hash: string, action: WebPlacementAction): Promise<IMapResponse['trackWebPlacement']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }

    return this.apiClient.trackWebPlacement({ ...await this.getRequestParams(), hash, action });
  }

  public async submitPopupForm(code: string, values: WebPopupFormValues): Promise<IMapResponse['submitPopupForm']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }

    return this.apiClient.submitPopupForm({
      ...await this.getRequestParams(),
      code,
      email: values.email,
      tags: values.tags,
      policy_accepted: values.policyAccepted,
    });
  }

  public async sdkUsage(report: ISdkUsageReport, init?: IRequestInit): Promise<IMapResponse['sdkUsage']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }
    const params = await this.getRequestParams();

    return this.apiClient.sdkUsage({ ...params, ...report }, init);
  }

  public async postEvent(event: string, attributes: { [key: string]: any }, init?: IRequestInit): Promise<IMapResponse['postEvent']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }
    const params = await this.getRequestParams();

    const date = new Date();
    const time = date.getTime();
    const timestampUTC = Math.floor(time / 1000);
    const timestampCurrent = timestampUTC - (date.getTimezoneOffset() / 60 * 3600);

    // if post event send after notification open:
    // need add message hash to event
    const lastOpenMessage = await this.data.getLastOpenMessage();

    if (lastOpenMessage && lastOpenMessage.expiry > Date.now()) {
      if (attributes['msgHash']) {
        return Promise.reject(new Error('attribute msgHash already defined'));
      }

      attributes = {
        ...attributes,
        msgHash: lastOpenMessage.messageHash,
      };
    }

    // remove last open message
    await this.data.setLastOpenMessage(undefined);

    const response = await this.apiClient.postEvent({
      ...params,
      event,
      timestampUTC,
      timestampCurrent,
      attributes,
    }, init);

    if (response && response.code) {
      this.eventBus.dispatchEvent('receive-in-app-code', {
        code: response.code,
      });
    }

    if (response?.web_placements?.length) {
      this.eventBus.dispatchEvent('receive-web-placements', {
        placements: response.web_placements,
      });
    }

    return response;
  }

  public async getInboxMessages(count: number = 0): Promise<IMapResponse['getInboxMessages']> {
    const params = await this.getRequestParams();

    const lastCode = await this.data.getInboxLastRequestCode();
    const lastRequestTime = await this.data.getInboxLastRequestTime();

    return this.apiClient.getInboxMessages({
      ...params,
      count,
      last_code: lastCode,
      last_request_time: lastRequestTime,
    });
  }

  public async inboxStatus(
    order: string,
    status: number,
    buttonId?: string,
    init?: IRequestInit,
  ): Promise<IMapResponse['inboxStatus']> {
    const params = await this.getRequestParams();

    return this.apiClient.inboxStatus({
      ...params,
      inbox_code: order,
      status,
      time: (new Date()).getTime(),
      ...(buttonId === undefined ? {} : { button_id: buttonId }),
    }, init);
  }

  public async multiRegisterDevice(request: Partial<MultiRegisterDeviceRequest>): Promise<IMapResponse['multiRegisterDevice']> {
    if (this.getIsCommunicationDisabled()) {
      return Promise.reject(new Error('Communication is disabled'));
    }

    const applicationCode = await this.data.getApplicationCode();
    const deviceModel = await this.data.getDeviceModel();
    const deviceType = await this.data.getDeviceType();
    const language = await this.data.getLanguage();
    const version = await this.data.getSdkVersion();
    const tokens = await this.data.getTokens();
    const hwid = await this.data.getHwid();

    // The push device is built from the hwid at the end of this method, by when
    // the local store already says the channels were registered.
    if (!request.push_devices && tokens.pushToken) {
      await this.requireHwid();
    }

    const fullRequest: MultiRegisterDeviceRequest = {
      application: applicationCode,
      ...request,
    };

    if (request.user_id) {
      fullRequest.user_id = String(request.user_id);
      const currentUserId = await this.data.getUserId();
      if (currentUserId !== fullRequest.user_id) {
        await this.data.setUserId(fullRequest.user_id);
        await this.data.setStatusUserIdWasChanged(true);
      }
    }

    if (request.email) {
      if (!/^\S+@\S+\.\S+$/.test(request.email)) {
        return Promise.reject(new Error('Invalid Email format'));
      }
      const currentEmail = await this.data.getEmail();
      if (currentEmail !== request.email) {
        await this.data.setEmail(request.email);
        await this.data.setStatusEmailWasChanged(true);
      }
    }

    if (request.sms_phone_number) {
      if (!/^\+?[0-9]+$/.test(request.sms_phone_number)) {
        return Promise.reject(new Error('Invalid Phone number format: +1234567890'));
      }
      const currentSmsNumber = await this.data.getSmsNumber();
      if (currentSmsNumber !== request.sms_phone_number) {
        await this.data.setSmsNumber(request.sms_phone_number);
        await this.data.setStatusSmsNumberWasChanged(true);
      }
    }

    if (request.whatsapp_phone_number) {
      if (!/^(whatsapp:)?\+?[0-9]+$/.test(request.whatsapp_phone_number)) {
        return Promise.reject(new Error('Invalid WhatsApp number format: +1234567890'));
      }
      const currentWhatsAppNumber = await this.data.getWhatsAppNumber();
      if (currentWhatsAppNumber !== request.whatsapp_phone_number) {
        await this.data.setWhatsAppNumber(request.whatsapp_phone_number);
        await this.data.setStatusWhatsAppNumberWasChanged(true);
      }
    }

    if (fullRequest.language) {
      await this.data.setLanguage(fullRequest.language);
      await this.data.setStatusLanguageWasChanged(true);
    } else {
      fullRequest.language = language;
    }

    if (!fullRequest.timezone) {
      const timezone = -(new Date()).getTimezoneOffset() * 60;
      fullRequest.timezone = String(timezone);
    }

    if (!fullRequest.push_devices && tokens.pushToken) {
      const pushDevice: PushDevice = {
        hwid: hwid,
        platform: deviceType as TPlatform,
        push_token: tokens.pushToken,
        sdk_version: version,
      };

      if (tokens.publicKey || tokens.authToken || deviceModel) {
        const webPushData: WebPushPlatformData = {};
        if (tokens.publicKey) webPushData.public_key = tokens.publicKey;
        if (tokens.authToken) webPushData.auth_token = tokens.authToken;
        if (deviceModel) webPushData.browser = deviceModel;
        pushDevice.platformData = webPushData;
      }

      fullRequest.push_devices = [pushDevice];
    }

    const response = await this.apiClient.multiRegisterDevice(fullRequest);

    if (fullRequest.push_devices?.length) {
      this.checkDevicePromise = null;

      await this.data.setStatusManualUnsubscribed(false);
      localStorage.setItem(CONSTANTS.KEY_DEVICE_REGISTRATION_STATUS, CONSTANTS.DEVICE_REGISTRATION_STATUS_REGISTERED);
      this.eventBus.dispatchEvent('register', {});
    }

    return response;
  }

  public async getParams() {
    const applicationCode = await this.data.getApplicationCode();
    const hwid = await this.data.getHwid();
    const apiParams = await this.data.getTokens();
    const initParams = await this.data.getInitParams();

    return {
      applicationCode,
      hwid,
      ...apiParams,
      ...initParams,
    };
  }

  // Single door for every hwid-bound request: the backend rejects a request
  // with no hwid, so it must not leave the SDK in the first place.
  private async getRequestParams(): Promise<IRequest> {
    const hwid = await this.requireHwid();
    const deviceType = await this.data.getDeviceType();
    const params = await this.getIdentityRequestParams();

    return {
      ...params,
      hwid: hwid,
      device_type: deviceType,
    };
  };

  // Email, SMS and WhatsApp are registered against the user, not the device, so
  // they take the same params without the hwid the store may not have.
  private async getIdentityRequestParams(): Promise<Omit<IRequest, 'hwid' | 'device_type'>> {
    const applicationCode = await this.data.getApplicationCode();
    const hwid = await this.data.getHwid();
    const userId = await this.data.getUserId() || this.getInitUserId();
    const deviceModel = await this.data.getDeviceModel();
    const language = await this.data.getLanguage();
    const version = await this.data.getSdkVersion();

    const timezone = -(new Date()).getTimezoneOffset() * 60;

    // Both empty means the request identifies nobody and the backend rejects it.
    if (!userId && !hwid) {
      throw new Error(CONSTANTS.IDENTITY_UNAVAILABLE_MESSAGE);
    }

    return {
      application: applicationCode,
      userId: userId || hwid,
      device_model: deviceModel,
      timezone: timezone,
      language: language,
      v: version,
    };
  }

  private async requireHwid(): Promise<string> {
    const hwid = await this.data.getHwid();

    if (!hwid) {
      throw new Error(CONSTANTS.HWID_UNAVAILABLE_MESSAGE);
    }

    return hwid;
  }
}

function canonicalLocale(tag: string): string {
  try {
    return tag ? Intl.getCanonicalLocales(tag)[0] ?? '' : '';
  } catch {
    return '';
  }
}
