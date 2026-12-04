import { INBOX_MAX_BUTTONS, INBOX_MAX_CAROUSEL_SLIDES, getInboxButtonColor } from '@pushwoosh/websdk-common/inbox';

import {
  type IInboxButtonRaw,
  type IInboxMessageButton,
  type IInboxMessageSlide,
  type IInboxSlideRaw,
  type IInboxUserData,
} from './InboxCell.types';
import { type IInboxMessageActionParams } from './InboxMessages.types';
import { isIntentUrl, isSafeAbsoluteUrl } from '../helpers/url';

// An object from `getInboxMessages`, a JSON string on the push path; both
// forms are accepted, as in the iOS SDK.
export function parseUserData(actionParams: IInboxMessageActionParams): IInboxUserData {
  const userData = actionParams?.u;

  if (!userData) {
    return {};
  }

  if (typeof userData === 'string') {
    try {
      return JSON.parse(userData) || {};
    } catch {
      return {};
    }
  }

  return typeof userData === 'object' ? <IInboxUserData>userData : {};
}

/** Slides we can draw: the ones with an image, at most {@link INBOX_MAX_CAROUSEL_SLIDES}. */
export function getValidSlides(userData: IInboxUserData): Array<IInboxMessageSlide> {
  const slides: Array<IInboxSlideRaw> = Array.isArray(userData.carousel) ? userData.carousel : [];

  return slides
    .filter((slide) => !!slide && !!slide.image)
    .slice(0, INBOX_MAX_CAROUSEL_SLIDES)
    .map((slide) => ({
      imageUrl: <string>slide.image,
      caption: slide.title || '',
      // Needs a scheme, as in the iOS SDK, and a scheme that is not script:
      // the widget assigns this straight to `location.href` on a tap.
      link: slide.url && isSafeAbsoluteUrl(slide.url) ? slide.url : '',
    }));
}

const DISPLAY_KEYS = ['id', 'title', 'text_color', 'bg_color', 'border_color'];

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function getButtonUrl(value: unknown): string {
  const url = asString(value);

  return url && isSafeAbsoluteUrl(url) && !isIntentUrl(url) ? url : '';
}

function getButtonColor(value: unknown, isLegacy: boolean): string {
  return isLegacy ? '' : (getInboxButtonColor(value) || '').toUpperCase();
}

function restOfItem(raw: IInboxButtonRaw): Record<string, unknown> {
  return Object.keys(raw)
    .filter((key) => DISPLAY_KEYS.indexOf(key) === -1)
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = raw[key];

      return acc;
    }, {});
}

// A legacy item (no valid id) comes from the app's own custom data: its colors are ignored and
// it opens its url or goes to the site as `custom`, as in the mobile SDKs.
function toButton(raw: IInboxButtonRaw, id: string, isLegacy: boolean): IInboxMessageButton {
  const webUrl = !isLegacy && isPlainObject(raw.urls) ? getButtonUrl(raw.urls.web) : '';
  const url = webUrl || getButtonUrl(raw.url);
  const button: IInboxMessageButton = {
    id,
    title: asString(raw.title),
    textColor: getButtonColor(raw.text_color, isLegacy),
    bgColor: getButtonColor(raw.bg_color, isLegacy),
    borderColor: getButtonColor(raw.border_color, isLegacy),
    action: 'custom',
    url,
    copyText: asString(raw.copy_text),
    data: isPlainObject(raw.data) ? raw.data : {},
  };

  if (isLegacy) {
    const isMobileOnly = raw.action === 'dismiss' || raw.action === 'markRead' || raw.action === 'markread';
    if (url && !isMobileOnly) {
      button.action = 'open';
    } else {
      button.data = restOfItem(raw);
    }
  } else if (raw.action === 'open' || raw.action === 'copy' || raw.action === 'custom') {
    button.action = raw.action;
  } else {
    button.data = restOfItem(raw);
  }

  return button;
}

const BUTTON_ID = /^[0-2]$/;

function hasTitle(raw: unknown): raw is IInboxButtonRaw {
  return isPlainObject(raw) && typeof raw.title === 'string' && raw.title.trim() !== '';
}

/** Labeled card buttons, at most {@link INBOX_MAX_BUTTONS}; id from the payload or the position, as in the mobile SDKs. */
export function getButtons(userData: IInboxUserData): Array<IInboxMessageButton> {
  const buttons: Array<unknown> = Array.isArray(userData.buttons) ? userData.buttons : [];

  return buttons
    .filter(hasTitle)
    .slice(0, INBOX_MAX_BUTTONS)
    .map((raw, position) => {
      const hasId = typeof raw.id === 'string' && BUTTON_ID.test(raw.id);

      return toButton(raw, hasId ? raw.id as string : String(position), !hasId);
    });
}

// Hero of the banner and captioned layouts. `b` is the campaign's `bannerUrl`
// and the only hero source for web; the avatar stands in when none was sent.
export function getHeroUrl(
  actionParams: IInboxMessageActionParams,
  userData: IInboxUserData,
  messageImage: string,
): string {
  return actionParams?.b || messageImage || userData.image || '';
}

/** Small round avatar of a cell: the message image, or the one inside `u`. */
export function getIconUrl(userData: IInboxUserData, messageImage: string): string {
  return messageImage || userData.image || '';
}

// The pipeline merges `customData` flat into `u`, so the contract keys are the
// only ones to strip.
export function getCustomData(userData: IInboxUserData): Record<string, unknown> {
  const contractKeys = ['displayType', 'carousel', 'buttons', 'image'];

  return Object.keys(userData)
    .filter((key) => contractKeys.indexOf(key) === -1)
    .reduce<Record<string, unknown>>((acc, key) => {
      acc[key] = userData[key];

      return acc;
    }, {});
}
