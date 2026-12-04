// Cell contract as it arrives on the wire. The control panel and rpc-v2 names
// never reach a device; messaging rewrites them into these on the way out.

/** Cell layout of an inbox message. */
export type TInboxLayoutClassic = 'classic';
export type TInboxLayoutCaptioned = 'captioned';
export type TInboxLayoutBanner = 'banner';
export type TInboxLayoutCarousel = 'carousel';
export type TInboxLayout =
  | TInboxLayoutClassic
  | TInboxLayoutCaptioned
  | TInboxLayoutBanner
  | TInboxLayoutCarousel;

/** One carousel slide inside `action_params.u`. */
export interface IInboxSlideRaw {
  image?: string;
  title?: string;
  url?: string;
}

/** One card button inside `action_params.u`; mobile-only legacy items may carry other actions and keys. */
export interface IInboxButtonRaw {
  id?: unknown;
  title?: unknown;
  text_color?: unknown;
  bg_color?: unknown;
  border_color?: unknown;
  action?: unknown;
  urls?: unknown;
  url?: unknown;
  copy_text?: unknown;
  data?: unknown;
  [key: string]: unknown;
}

/** Cell contract plus the campaign's custom data, merged flat by the pipeline. */
export interface IInboxUserData {
  displayType?: string;
  carousel?: Array<IInboxSlideRaw>;
  buttons?: unknown;
  image?: string;
  [key: string]: unknown;
}

/** One carousel slide of a public inbox message. */
export interface IInboxMessageSlide {
  imageUrl: string;
  /** Caption overlaid at the bottom of the slide; empty when the slide has none. */
  caption: string;
  /** Where a tap on the slide goes; empty when the slide has none, and the message action applies. */
  link: string;
}

/** What a tap on a card button does. */
export type TInboxButtonAction = 'open' | 'copy' | 'custom';

/** One card button of a public inbox message. */
export interface IInboxMessageButton {
  /** Button id from the payload, `"0"`..`"2"`; the position among the labeled buttons when the payload has none. Reported with the click. */
  id: string;
  title: string;
  /** `#RRGGBB` or `#RRGGBBAA`; empty for the default of the style. */
  textColor: string;
  /** `#RRGGBB` or `#RRGGBBAA`; empty draws the button as a link. */
  bgColor: string;
  /** `#RRGGBB` or `#RRGGBBAA` border; with no `bgColor` the button is an outline. Empty: no border. */
  borderColor: string;
  action: TInboxButtonAction;
  /** Target of an `open` button (`urls.web` when sent, else `url`); empty when none was sent or its scheme is unsafe. */
  url: string;
  /** Text a `copy` button puts on the clipboard. */
  copyText: string;
  /** Data passed to the `click-inbox-button` event: of a `custom` button, or sent with `open` / `copy`. */
  data: Record<string, unknown>;
}
