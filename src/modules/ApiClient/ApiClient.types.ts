import { type IServerInitParams, type IServerModules } from '../../core/resolveInitParams';
import { type IInboxMessage } from '../../models/InboxMessages.types';
import { type TPushPermissionStatus } from '../../services/PushService/pushPermissionStatus';
import { type WebPlacement, type WebPlacementAction, type WebPopup } from '../../widgets/WebPopups/types';
import { type MultiRegisterDeviceRequest } from '../Api/Api.types';

type TMethodCheckDevice = 'checkDevice';
type TMethodGetConfig = 'getConfig';
type TMethodApplicationOpen = 'applicationOpen';
type TMethodRegisterDevice = 'registerDevice';
type TMethodUnregisterDevice = 'unregisterDevice';
type TMethodDeleteDevice = 'deleteDevice';
type TMethodMessageDeliveryEvent = 'messageDeliveryEvent';
type TMethodPushStat = 'pushStat';
type TMethodSetTags = 'setTags';
type TMethodGetTags = 'getTags';
type TMethodRegisterUser = 'registerUser';
type TMethodRegisterEmail = 'registerEmail';
type TMethodRegisterEmailUser = 'registerEmailUser';
type TMethodRegisterSmsNumber = 'registerSmsNumber';
type TMethodRegisterWhatsappNumber = 'registerWhatsappNumber';
type TMethodGetPopupForms = 'getPopupForms';
type TMethodGetPopupFormContent = 'getPopupFormContent';
type TMethodRecordPopupFormEvent = 'recordPopupFormEvent';
type TMethodSubmitPopupForm = 'submitPopupForm';
type TMethodSetEmailTags = 'setEmailTags';
type TMethodPostEvent = 'postEvent';
type TMethodGetInboxMessages = 'getInboxMessages';
type TMethodInboxStatus = 'inboxStatus';
type TMethodMultiRegisterDevice = 'multiRegisterDevice';
type TMethodSdkUsage = 'sdkUsage';
type TMethodGetWebPlacements = 'getWebPlacements';
type TMethodTrackWebPlacement = 'trackWebPlacement';

export interface IRequest {
  application: string; // Pushwoosh application code.
  hwid: string; // Unique string to identify the device.
  userId: string; // The user ID to associate with event.
  device_type: number; // 10 - safari, 11 - chrome, 12 - firefox.
  device_model?: string; // browser version.
  timezone?: number; // Timezone offset in seconds for the device.
  language?: string; // Language locale of the device. Must be a lowercase two-letter code according to ISO-639-1 standard.
  v?: string; // Web SDK version.
}

export interface IRequestEmail extends Omit<IRequest, 'hwid' | 'device_type'> {
  email: string;
}

export interface IRequestSmsNumber extends Omit<IRequest, 'hwid' | 'device_type'> {
  number: string;
}

export interface IRequestWhatsappNumber extends Omit<IRequest, 'hwid' | 'device_type'> {
  number: string;
}

interface IRequestGetConfig extends IRequest {
  features: string[]; // array of features names.
}

interface IRequestGetPopupFormContent extends IRequest {
  code: string; // popup form content code
}

interface IRequestRecordPopupFormEvent extends IRequest {
  code: string; // campaign code (popup_forms.code)
  event: 1 | 2 | 3 | 4; // 1 - VISIT, 2 - IMPRESSION, 3 - INTERACTION, 4 - PUSH_SUBSCRIBE
  clickId?: string; // event 3 only: new per click, the server ignores it
}

interface IRequestSubmitPopupForm extends IRequest {
  code: string; // campaign code (popup_forms.code), not the content code
  email?: string; // absent when the form has no Email input
  tags: Record<string, unknown>; // tag name → value
  policy_accepted: boolean;
}

interface IRequestApplicationOpen extends IRequest {
  push_permission_status?: TPushPermissionStatus;
  locale?: string; // BCP 47, e.g. pt-BR; stored only for accounts with locale support.
}

interface IRequestRegisterDevice extends IRequest {
  push_permission_status?: TPushPermissionStatus;
  locale?: string; // BCP 47, e.g. pt-BR; stored only for accounts with locale support.
  page?: string; // Decoded path of the page the visitor subscribed on, see getPagePath; sent only with a push token.
  push_token?: string; // Push token for the device.
  public_key?: string;
  auth_token?: string;
  keep_user_id?: boolean; // Keeps the current owner of an existing device instead of the userId of the request.
}

interface IRequestRegisterUser extends IRequest {
  ts_offset: number; // Timezone offset in seconds for the device. (aka timezone).
}

interface IRequestRegisterEmail extends IRequestEmail {
  tags?: { [key: string]: any }; // email tags
  ts_offset: number; // Timezone offset in seconds for the device. (aka timezone).
}

interface IRequestRegisterEmailUser extends IRequestEmail {
  ts_offset: number; // Timezone offset in seconds for the device. (aka timezone).
}

interface IRequestRegisterSmsNumber extends IRequestSmsNumber {
  ts_offset: number; // Timezone offset in seconds for the device. (aka timezone).
}

interface IRequestRegisterWhatsappNumber extends IRequestWhatsappNumber {
  ts_offset: number; // Timezone offset in seconds for the device. (aka timezone).
}

interface IRequestSetEmailTags extends IRequestEmail {
  tags: { [key: string]: any }; // email tags
}

interface IRequestPostEvent extends IRequest {
  event: string; // Event name.
  attributes?: { [key: string]: any };
  timestampUTC?: number; // Timestamp in UTC.
  timestampCurrent?: number; // Timestamp in local time.
}

interface IRequestMessageDeliveryEvent extends IRequest {
  hash: string; // message hash,
  metaData: { [key: string]: any }; // meta data
}

interface IRequestPushStat extends IRequest {
  hash: string; // message hash
  metaData: { [key: string]: any }; // meta data
  button_id?: string; // id of the tapped action button
}

interface IRequestSetTags extends IRequest {
  tags: {
    [key: string]: any;
  };
}

interface IRequestGetInboxMessages extends IRequest {
  userId: string; // use hwid or other custom string if no userId
  last_code: string; // For pagination purpose. "next" parameter from response. For first request send empty string
  count?: number; // optional, default messages count on page
  last_request_time: number; // for update new messages counter. UTC
}

interface IRequestInboxStatus extends IRequest {
  userId: string; // use hwid or other custom string if no userId
  inbox_code: string; // order. Ugly logic for fast development.
  time: number; // timestamp utc
  status: number;
  button_id?: string; // card button id, with status 6 only
  hash?: string; // ??
  device_type: number; // platform type from Pushwoosh system
}

type IResponse = void;

interface IResponseCheckDevice {
  exist: boolean; // exist device token
  push_token_exist: boolean; // exist push token
}

interface IResponseGetConfig {
  features: {
    vapid_key?: string;
    web_vapid_configured?: boolean;
    events?: string[];
    subscription_prompt?: {
      use_case: 'not-set' | 'default' | 'not-used';
    };
    web_sdk?: IServerInitParams;
    web_sdk_modules?: IServerModules;
  };
}

interface IResponseGetPopupForms {
  popup_forms: Array<WebPopup>;
}

interface IResponseGetPopupFormContent {
  code: string;
  json: string;
  html: string | null;
}

interface IResponseSubmitPopupForm {
  result: 'OK' | 'INVALID_EMAIL';
}

interface IResponseGetTags {
  result: {
    [key: string]: any;
  };
}

interface IRequestSdkUsage extends IRequest {
  init_keys: string[];
  events: string[];
  legacy_events: string[];
  deprecated_apis: string[];
}

interface IResponsePostEvent {
  code?: string;
  // Journey placements this event released; absent on backends without them.
  web_placements?: Array<WebPlacement>;
}

interface IRequestTrackWebPlacement extends IRequest {
  hash: string;
  action: WebPlacementAction;
}

interface IResponseGetWebPlacements {
  web_placements?: Array<WebPlacement>;
}

interface IResponseGetInboxMessages {
  messages: Array<IInboxMessage>;
  next: string; // pagination code
  deleted: Array<string>; // array of notifications codes deleted from cp
  new_inbox: number; // inbox messages created since last request time
}

export type TMethod =
  | TMethodCheckDevice
  | TMethodGetConfig
  | TMethodApplicationOpen
  | TMethodRegisterDevice
  | TMethodUnregisterDevice
  | TMethodDeleteDevice
  | TMethodMessageDeliveryEvent
  | TMethodPushStat
  | TMethodSetTags
  | TMethodGetTags
  | TMethodRegisterUser
  | TMethodRegisterEmail
  | TMethodRegisterEmailUser
  | TMethodRegisterSmsNumber
  | TMethodRegisterWhatsappNumber
  | TMethodGetPopupForms
  | TMethodGetPopupFormContent
  | TMethodRecordPopupFormEvent
  | TMethodSubmitPopupForm
  | TMethodSetEmailTags
  | TMethodPostEvent
  | TMethodGetInboxMessages
  | TMethodInboxStatus
  | TMethodMultiRegisterDevice
  | TMethodSdkUsage
  | TMethodGetWebPlacements
  | TMethodTrackWebPlacement;

export interface IMapRequest {
  checkDevice: IRequest;
  getConfig: IRequestGetConfig;
  applicationOpen: IRequestApplicationOpen;
  registerDevice: IRequestRegisterDevice;
  unregisterDevice: IRequest;
  deleteDevice: IRequest;
  messageDeliveryEvent: IRequestMessageDeliveryEvent;
  pushStat: IRequestPushStat;
  setTags: IRequestSetTags;
  getTags: IRequest;
  registerUser: IRequestRegisterUser;
  registerEmail: IRequestRegisterEmail;
  registerEmailUser: IRequestRegisterEmailUser;
  registerSmsNumber: IRequestRegisterSmsNumber;
  registerWhatsappNumber: IRequestRegisterWhatsappNumber;
  getPopupForms: IRequest;
  getPopupFormContent: IRequestGetPopupFormContent;
  recordPopupFormEvent: IRequestRecordPopupFormEvent;
  submitPopupForm: IRequestSubmitPopupForm;
  setEmailTags: IRequestSetEmailTags;
  postEvent: IRequestPostEvent;
  getInboxMessages: IRequestGetInboxMessages;
  inboxStatus: IRequestInboxStatus;
  multiRegisterDevice: MultiRegisterDeviceRequest;
  sdkUsage: IRequestSdkUsage;
  getWebPlacements: IRequest;
  trackWebPlacement: IRequestTrackWebPlacement;
}

export interface IMapResponse {
  checkDevice: IResponseCheckDevice;
  getConfig: IResponseGetConfig;
  applicationOpen: IRequest;
  registerDevice: IResponse;
  unregisterDevice: IResponse;
  deleteDevice: IResponse;
  messageDeliveryEvent: IResponse;
  pushStat: IResponse;
  setTags: IResponse;
  getTags: IResponseGetTags;
  registerUser: IResponse;
  registerEmail: IResponse;
  registerEmailUser: IResponse;
  registerSmsNumber: IResponse;
  registerWhatsappNumber: IResponse;
  getPopupForms: IResponseGetPopupForms;
  getPopupFormContent: IResponseGetPopupFormContent;
  recordPopupFormEvent: IResponse;
  submitPopupForm: IResponseSubmitPopupForm;
  setEmailTags: IResponse;
  postEvent: IResponsePostEvent;
  getInboxMessages: IResponseGetInboxMessages;
  inboxStatus: IResponse;
  multiRegisterDevice: IResponse;
  sdkUsage: IResponse;
  getWebPlacements: IResponseGetWebPlacements;
  trackWebPlacement: IResponse;
}
