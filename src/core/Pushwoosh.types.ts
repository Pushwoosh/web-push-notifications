import { type INotificationButton } from '../models/NotificationPayload.types';
import { type IRecommendationsConfig } from '../modules/Recommendations/Recommendations.types';
import { type ISubscribePopupConfig } from '../widgets/SubscribePopup/types/subscribe-popup';
import { type ISubscriptionWidgetParams, type ISubscriptionWidgetPublicApi } from '../widgets/SubscriptionWidget/types';
import { type IWebPlacementsConfig, type IWebPopupsConfig, type IWebPopupsPublicApi } from '../widgets/WebPopups/types';

/**
 * Widgets publish their programmatic interfaces here, keyed by widget name, so
 * a site can drive them from its own code. Every entry is optional, and when it
 * appears differs per widget: `webPopups` registers as soon as its bundle
 * loads, while `subscribePopup` and `subscriptionPrompt` register from inside
 * their run() and so stay absent when it returns early (already subscribed,
 * permission already decided).
 */
export interface IModuleRegistry {
  webPopups?: IWebPopupsPublicApi;
  subscribePopup?: {
    show(): void;
    hide(): void;
    toggle(isShown?: boolean): void;
  };
  subscriptionPrompt?: {
    show(): void;
    hide(): void;
  };
  subscriptionWidget?: ISubscriptionWidgetPublicApi;
  // Widgets are registered dynamically and some consumers read them untyped.
  [key: string]: any;
}

export type PushwooshApiResponse = {
  status_code: number;
  status_message: string;
  response?: any;
};

export type TPWPermission = 'denied' | 'granted' | 'default';

export interface IPWDriverAPIParams {
  hwid: string;
  pushToken?: string;
  publicKey?: string;
  authToken?: string;
}

export interface TPWAPIParams extends IPWDriverAPIParams {
  applicationCode: string;
  deviceType: number;
  deviceModel: string;
  language: string;
  userId?: string;
}

export interface TPWLastOpenMessage {
  messageHash?: string;
  expiry: number;
  url?: string;
}

export interface PushManager {
  permissionState(options: PushSubscriptionOptions): Promise<TPWPermission>;
}

export interface PushSubscription {
  unsubscribe(): Promise<boolean>;
  subscriptionId: string;
}

export interface IPWDriver {
  initWorker?(): Promise<any>;
  getPermission(): Promise<TPWPermission>;
  isSubscribed(): Promise<boolean>;
  askSubscribe(eventEmitter?: any): Promise<any>;
  unsubscribe(): Promise<any>;
  getAPIParams(): Promise<IPWDriverAPIParams>;
  onApiReady?(api: any): void;
  isNeedUnsubscribe?(): Promise<boolean>;
}

export interface ITooltipText {
  successSubscribe?: string;
  needSubscribe?: string;
  blockSubscribe?: string;
  alreadySubscribed?: string;
}

export interface ISubscribeWidget {
  enable: boolean;
  position?: string;
  bgColor?: string;
  bellColor?: string;
  shadow?: string;
  size?: string;
  indent?: string;
  zIndex?: string;
  tooltipText?: ITooltipText;
  buttonImage?: string;
  contentImages?: Record<string, string>;
}

export type IWidgetPosition = 'left' | 'right' | 'top' | 'bottom';

export interface IInboxWidget {
  enable: boolean;
  triggerId?: string;
  position?: IWidgetPosition;
  appendTo?: string;
  title?: string;
  bgColor?: string;
  textColor?: string;
  fontFamily?: string;
  borderRadius?: number;
  borderColor?: string;
  badgeBgColor?: string;
  badgeTextColor?: string;
  widgetWidth?: number;
  zIndex?: number;
  messageTitleColor?: string;
  timeTextColor?: string;
  emptyInboxTitle?: string;
  emptyInboxText?: string;
  emptyInboxIconUrl?: string;
  emptyInboxTitleColor?: string;
  emptyInboxTextColor?: string;
  legacyClassicCell?: boolean;
  unreadDotColor?: string;
  avatarBgColor?: string;
  avatarTextColor?: string;
  avatarSize?: number;
  mediaRadius?: number;
  slideCaptionColor?: string;
  slideScrimColor?: string;
  pagerDotActiveColor?: string;
  pagerDotColor?: string;
}

export interface IInitParams {
  applicationCode: string;
  apiToken?: string;
  communicationEnabled?: boolean;
  serviceWorkerUrl?: string | null;
  safariWebsitePushID?: string;
  autoSubscribe?: boolean;
  /**
   * `false` turns the push part off (service worker, prompt, widgets), keeping popups and inbox.
   * Devices subscribed earlier are NOT unsubscribed: call `unsubscribe()` for that.
   */
  pushNotifications?: boolean;
  pushwooshUrl?: string;
  defaultNotificationImage?: string;
  defaultNotificationTitle?: string;
  logLevel?: string;
  userId?: string;
  email?: string;
  smsNumber?: string;
  whatsAppNumber?: string;
  scope?: string;
  tags?: { [key: string]: any };
  subscribeWidget?: ISubscribeWidget;
  inboxWidget?: IInboxWidget;
  subscribePopup?: ISubscribePopupConfig;
  /** The unified subscription widget; while its prompt or bell is on — or whenever the panel saved it — `subscribeWidget`, `subscribePopup` and the Subscription Prompt stay off. */
  subscriptionWidget?: ISubscriptionWidgetParams;
  webPopups?: IWebPopupsConfig;
  /** Journey web placements; rendered by the web popups widget, so `webPopups.enable: false` turns them off too. */
  webPlacements?: IWebPlacementsConfig;
  recommendations?: IRecommendationsConfig;
  webSDKPath?: string;
  unifiedPlatform?: boolean;
}

export interface INotificationOptions extends NotificationOptions {
  title: string;
  messageHash: string;
  openUrl: string;
  url?: string;
  buttonId?: string;
  inboxId: string;

  image?: string;
  code?: string;
  buttons?: INotificationButton[];
  customData?: { [key: string]: any };
  metaData?: { [key: string]: any };
  campaignCode?: string;
}

export type TPWCanWaitCallback = (f: any) => Promise<any> | any;

export interface IWorkerPushwooshGlobal {
  push(listener: ['onPush', TPWCanWaitCallback]): void;
  getListeners(eventName: string): TPWCanWaitCallback[];
  eventBus: any;
  api: any;
  initApi: any;
}

export interface IPWBroadcastClientsParams {
  type: string;
  payload: any;
}

export type TWriteType = 'error' | 'apirequest' | 'info';

export interface ILogger {
  setLevel(level: string): void;
  error(...args: any[]): void;
  info(...args: any[]): void;
  debug(...args: any[]): void;
  write(type: TWriteType, message: any, additional?: any): Promise<void>;
  isManualLevel(): boolean;
  [key: string]: any;
}

export type ListenerFn = (...args: Array<any>) => void | Promise<any>;

export type HandlerFn = (api: any, params?: any) => any;

export type TWorkerDriverParams = {
  eventEmitter?: any;
  scope?: string;
  applicationCode: string;
  serviceWorkerUrl: string | null;
  applicationServerPublicKey?: string;
};

export type TWorkerSafariDriverParams = {
  eventEmitter?: any;
  applicationCode: string;
  webSitePushID: string;
  pushwooshUrl: string;
};

export type TDoPushwooshMethod = (type: string, params: any, url?: string) => Promise<any>;

export type PWInput = PushOnReadyCallback | PushInitCallback | PushEventCallback;
export type PushOnReadyCallback = HandlerFn;
export type PushInitCallback = ['init', IInitParams];
export type PushEventCallback = [PWEvent, HandlerFn];
export type PWEvent =
  | 'onLoad'
  | 'onReady'
  | 'onSubscribe'
  | 'onUnsubscribe'
  | 'onRegister'
  | 'onSWInitError'
  | 'onPermissionPrompt'
  | 'onPermissionDenied'
  | 'onPermissionGranted'
  | 'onNotificationClick'
  | 'onPushDelivery'
  | 'onNotificationClose'
  | 'onChangeCommunicationEnabled'
  | 'onPutNewMessageToInboxStore'
  | 'onUpdateInboxMessages'
  | 'onShowNotificationPermissionDialog'
  | 'onHideNotificationPermissionDialog'
  | 'onShowSubscriptionWidget'
  | 'onHideSubscriptionWidget';
