import { type WebPlacement, type WebPopupHideReason, type WebPopupShowTrigger } from '../widgets/WebPopups/types';

export type EventPayload<Parameters extends Record<string, unknown>> = Parameters & Record<'eventId', string>;
export type EventHandler<Payload extends EventPayload<Record<string, unknown>>> = (payload: Payload) => void | Promise<void>;

export interface EventHandlerMap {
  /* system events handlers map */
  ready: EventHandler<EventPayload<Record<string, never>>>;
  'change-enabled-communication': EventHandler<EventPayload<{ isEnabled: boolean }>>;

  'communication-disabled': EventHandler<EventPayload<Record<string, never>>>;

  /* device events handlers map */
  register: EventHandler<EventPayload<Record<string, never>>>;
  // the server accepted a User ID different from the stored one
  'change-user-id': EventHandler<EventPayload<{ userId: string }>>;
  unregister: EventHandler<EventPayload<Record<string, never>>>;

  /* push notification events handlers map */
  'show-subscription-widget': EventHandler<EventPayload<Record<string, never>>>;
  'hide-subscription-widget': EventHandler<EventPayload<Record<string, never>>>;
  'show-notification-permission-dialog': EventHandler<EventPayload<Record<string, never>>>;
  'hide-notification-permission-dialog': EventHandler<EventPayload<{ permission: NotificationPermission }>>;
  'permission-default': EventHandler<EventPayload<Record<string, never>>>;
  'permission-denied': EventHandler<EventPayload<Record<string, never>>>;
  'permission-granted': EventHandler<EventPayload<Record<string, never>>>;
  'change-permission': EventHandler<EventPayload<{ permission: NotificationPermission }>>;
  'initialize-service-worker': EventHandler<EventPayload<Record<string, never>>>;
  'initialize-service-worker-error': EventHandler<EventPayload<{ error: Error }>>;
  subscribe: EventHandler<EventPayload<Record<string, never>>>;
  unsubscribe: EventHandler<EventPayload<Record<string, never>>>;
  'receive-push': EventHandler<EventPayload<{ notification: unknown }>>;
  'show-notification': EventHandler<EventPayload<{ notification: unknown }>>;
  'open-notification': EventHandler<EventPayload<{ notification: unknown }>>;
  'hide-notification': EventHandler<EventPayload<{ notification: unknown }>>;

  /* inbox events handlers map */
  'receive-inbox-message': EventHandler<EventPayload<{ message: unknown }>>;
  'update-inbox-messages': EventHandler<EventPayload<{ messages: unknown }>>;
  // A `custom` card button of the inbox widget was tapped; `data` is the button's payload.
  'click-inbox-button': EventHandler<EventPayload<{ messageCode: string; buttonId: string; data: Record<string, unknown> }>>;

  /* in-app events handlers map */
  'receive-in-app-code': EventHandler<EventPayload<{ code: string }>>;
  // Journey web placements a postEvent response carried; the web popups widget renders them.
  'receive-web-placements': EventHandler<EventPayload<{ placements: Array<WebPlacement> }>>;

  /* subscribe popup events */
  'subscribe-popup-ready': EventHandler<EventPayload<Record<string, never>>>;
  'subscribe-popup-show': EventHandler<EventPayload<Record<string, never>>>;
  'subscribe-popup-hide': EventHandler<EventPayload<Record<string, never>>>;
  'subscribe-popup-decline': EventHandler<EventPayload<Record<string, never>>>;
  'subscribe-popup-accept': EventHandler<EventPayload<Record<string, never>>>;

  /* web popups events */
  // Fired once the widget has loaded the popup list — the point from which
  // Pushwoosh.moduleRegistry.webPopups.show() acts immediately.
  'web-popups-ready': EventHandler<EventPayload<Record<string, never>>>;
  // `trigger` tells an automatic display from a show() call.
  'show-web-popup': EventHandler<EventPayload<{ code: string; trigger: WebPopupShowTrigger }>>;
  // `reason` distinguishes a user dismissal from hide() and from a popup being
  // closed to make room for a show() call.
  'hide-web-popup': EventHandler<EventPayload<{ code: string; reason: WebPopupHideReason }>>;
}

export type EventName = keyof EventHandlerMap;
