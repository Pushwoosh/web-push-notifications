import {
  type WebPopupChoiceSubmitHandler, type WebPopupFormValuesSubmitHandler, type WebPopupRatingSubmitHandler,
  type WebPopupSubscribeResult,
} from '@pushwoosh/websdk-common/web-popups';

import { Logger } from '../../core/logger';
import { type Pushwoosh } from '../../core/Pushwoosh';

// The host side of the slots that talk to the device API: a choice becomes
// TAGS, a rating an EVENT, a subscribe button the permission prompt.

// A choice slot's picks appended to a LIST tag — additive by design: the slot
// resets its selection on every show, so it cannot express an un-pick.
export function createChoiceSubmitHandler(pw: Pushwoosh): WebPopupChoiceSubmitHandler {
  return async ({ slotKey, tagName, values }) => {
    try {
      // String operation + `value` is setTags' shape; the numeric TagValue in
      // Api.types.ts belongs to multiRegisterDevice and no-ops here.
      await pw.api.setTags({ [tagName]: { operation: 'append', value: values } }); // also writes EMAIL tags when the visitor has one
    } catch (error) {
      Logger.error(error, `Failed to write web popup choice "${slotKey}" to tag "${tagName}"`);
      throw error;
    }
  };
}

// The score as an event, scale alongside (4 of 5 stars is not 4 of 10 NPS). An
// in-app configured for this event can open over the popup; that's normal.
export function createRatingSubmitHandler(pw: Pushwoosh): WebPopupRatingSubmitHandler {
  return async ({ slotKey, eventName, score, scale }) => {
    try {
      await pw.api.postEvent(eventName, { score, scale, slotKey });
    } catch (error) {
      Logger.error(error, `Failed to post web popup rating "${slotKey}" as event "${eventName}"`);
      throw error;
    }
  };
}

// A `subscribe`-action button. Kept synchronous up to pw.subscribe() while the permission is
// 'default': Firefox only honours a permission request inside the click's own task.
export function createSubscribeHandler(pw: Pushwoosh, campaignCode?: string): () => Promise<WebPopupSubscribeResult> {
  return async () => {
    const permissionBefore = pw.driver?.getPermission() ?? 'default';
    // No prompt to keep in the click's task once granted, so the server is asked; a failed check
    // reads as "had a token": a subscription is never over-counted.
    const hadToken = permissionBefore === 'granted'
      && await pw.api.checkDeviceSubscribeForPushNotifications(false).catch(() => true);
    let isSubscribed = false;

    try {
      await pw.subscribe();
      isSubscribed = pw.isDeviceRegistered();
    } catch (error) {
      Logger.error(error, 'Failed to subscribe from a web popup');
    }

    // The permission is the answer either way: a failed registration after a
    // granted prompt must not read to the popup as a refusal.
    const permission = (pw.driver?.getPermission() ?? 'default') as WebPopupSubscribeResult;

    if (campaignCode && permissionBefore !== 'denied' && !hadToken && isSubscribed && permission === 'granted') {
      pw.api.recordPopupFormEvent(campaignCode, 4).catch((error) => {
        Logger.error(error, `Failed to record the push subscription of web campaign "${campaignCode}"`);
      });
    }

    return permission;
  };
}

// Values of a FORM content, sent under the code of the campaign that shows it. The server answers
// only OK or INVALID_EMAIL: the exact subscription state stays there, so an address can't be probed.
export function createFormValuesSubmitHandler(pw: Pushwoosh, campaignCode: string): WebPopupFormValuesSubmitHandler {
  return async (values) => {
    try {
      const response = await pw.api.submitPopupForm(campaignCode, values);

      if (response.result === 'OK') {
        return 'ok';
      }

      if (response.result === 'INVALID_EMAIL') {
        return 'invalid-email';
      }

      throw new Error(`Unexpected submitPopupForm result "${response.result}"`);
    } catch (error) {
      Logger.error(error, `Failed to submit the form of web campaign "${campaignCode}"`);
      throw error;
    }
  };
}
