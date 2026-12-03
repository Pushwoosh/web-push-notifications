import { type WebPopupColorSchemePref, type WebPopupParams } from '@pushwoosh/websdk-common/web-popups';

export type IWebPopupsConfig = {
  /**
   * `false` turns the widget off entirely: the bundle is never loaded. Defaults
   * to `true`, so web popups run unless the site opts out.
   */
  enable?: boolean;
  /** Which palette a dark-mode popup renders with; 'auto' (default) = the
   * visitor's OS setting, which a site with its own theme can override here. */
  colorScheme?: WebPopupColorSchemePref;
  /**
   * `false` turns off automatic display entirely: the SDK still loads the
   * popups but never shows one by itself, leaving the site to drive everything
   * through `Pushwoosh.moduleRegistry.webPopups.show(code)`. Defaults to `true`.
   *
   * This is the site-wide switch; the per-popup equivalent is the dashboard's
   * trigger setting (`WebPopup.trigger_type`).
   */
  autoShow?: boolean;
};

export type IWebPlacementsConfig = {
  /** `false` ignores the placements journeys queue for this visitor; campaigns are unaffected. Defaults to `true`. */
  enable?: boolean;
};

export type WebPlacementKind = 'WEB_PLACEMENT_KIND_POPUP' | 'WEB_PLACEMENT_KIND_EMBEDDED' | (string & {});

export type WebPlacementPriority = 'WEB_PLACEMENT_PRIORITY_LOW' | 'WEB_PLACEMENT_PRIORITY_MEDIUM' | 'WEB_PLACEMENT_PRIORITY_HIGH' | (string & {});

export type WebPlacementAction = 'WEB_PLACEMENT_ACTION_SHOW' | 'WEB_PLACEMENT_ACTION_CLICK' | 'WEB_PLACEMENT_ACTION_DISMISS';

/** A popup or inline block a journey queued for this user (post-event-api `WebPlacement`). */
export type WebPlacement = {
  /** Opaque id every show, click and dismiss is reported by. */
  hash: string;
  content_code: string;
  kind?: WebPlacementKind;
  css_selector?: string;
  width?: string;
  priority?: WebPlacementPriority;
  /** RFC 3339; absent means no deadline of its own. */
  expires_at?: string | null;
  dismissible?: boolean;
};

export type PageRuleOperator = 'EQUALS' | 'STARTS_WITH' | (string & {});

// A page rule: a path plus a match operator. Shared by the operator-aware
// Specified-pages include list and the exclude list.
export type PageRule = {
  path: string;
  operator: PageRuleOperator;
};

export type WebPopupTriggerType = 'PAGE_LOAD' | 'API' | 'SCROLL' | 'EXIT_INTENT' | 'CLICK' | (string & {});

// 'EMBEDDED' renders inside the element `css_selector` matches; absent (older backends)
// or unknown means 'POPUP'.
export type WebPopupDisplayKind = 'POPUP' | 'EMBEDDED' | (string & {});

export type WebPopup = {
  code: string;
  // The smart-blocks content this popup renders. Always present: a popup has
  // exactly one source.
  popup_form_content_code: string;
  device_type: 'ALL' | 'DESKTOP' | 'MOBILE';
  visitors_type: 'ALL' | 'NEW' | 'RECURRING';
  matching_pages: string[];
  // Operator-aware "Specified pages" include rules; preferred over matching_pages
  // when present. Absent on older backends.
  matching_page_rules?: PageRule[];
  excluded_pages?: PageRule[];
  delay: number;
  frequency: 'ONCE' | 'ONCE_PER_SESSION' | 'EVERY_VISIT';
  // 'PAGE_LOAD', 'SCROLL' (at scroll_depth) and 'EXIT_INTENT' (visitor about to leave) show automatically,
  // 'CLICK' on every click on an element css_selector matches, 'API' only on show(). Absent on older backends = automatic.
  trigger_type?: WebPopupTriggerType;
  // Scroll depth in percent a 'SCROLL' popup waits for. Absent on older backends.
  scroll_depth?: number;
  kind?: WebPopupDisplayKind;
  // EMBEDDED: the element the block renders into. POPUP with 'CLICK': the elements a click on which opens it.
  css_selector?: string;
  // Browser push permission the visitor must have: 'ALL' | 'DEFAULT' | 'GRANTED' | 'DENIED' | 'UNSUPPORTED'.
  // Absent (older backends), empty or unknown means 'ALL'.
  push_permission_status?: string;
};

/**
 * Where a popup is in the automatic display pipeline for the current page load.
 *
 * `idle` -> `waiting` (delay timer or scroll depth armed) -> `queued` (delay served or depth
 * reached, waiting for the display slot) -> `visible` -> `done`. Navigation can send a `waiting` or
 * `queued` popup back to `idle` when its page rules stop matching.
 */
export type WebPopupEntryState = 'idle' | 'waiting' | 'queued' | 'visible' | 'done';

/** Everything the widget knows about one popup, for the whole page load. */
export type WebPopupEntry = {
  /** 'content': a bare popup content code opened via show(), e.g. from the inbox; no campaign behind it.
   * 'placement': queued by a journey, keyed by its hash, reported through trackWebPlacement. */
  kind: 'campaign' | 'content' | 'placement';
  /** Set for kind 'placement' only. */
  placement?: WebPlacement;
  popup: WebPopup;
  /** Index in the server response — the ordering tiebreaker after `delay`. */
  order: number;
  state: WebPopupEntryState;
  /** Parsed content; null until fetched, or if the fetch/parse failed. */
  content: WebPopupParams | null;
  /** In-flight fetch, memoised so run() and show() never duplicate a request. */
  loading: Promise<WebPopupParams | null> | null;
  /** A `hideWhenEmpty` products slot came back empty: the content is not shown. */
  productsEmpty: boolean;
  /** device_type + visitors_type, evaluated exactly once in run(). */
  passedStrongConditions: boolean;
  /** Frequency capping, evaluated exactly once in run(); only POPUP obeys it. */
  passedFrequency: boolean;
  /** Armed delay timer while state === 'waiting'. */
  timeoutId: number | null;
  /** Removes the listeners of a waiting SCROLL or EXIT_INTENT popup. */
  stopTriggerWatch: (() => void) | null;
  /** VISIT already reported for this page load. */
  visitRecorded: boolean;
};

export type WebPopupHideReason = 'user' | 'api' | 'preempted';

export type WebPopupShowTrigger = 'auto' | 'api';

/** Handle to the single popup currently on screen. */
export type VisibleWebPopup = {
  code: string;
  host: HTMLElement;
  modal: boolean;
  /** Idempotent teardown. */
  close: (reason: WebPopupHideReason) => void;
};

export type WebPopupsPublicState = {
  /** Code of the popup on screen, if any. */
  visible: string | null;
  /** Delay served or scroll depth reached, waiting for the display slot. */
  queued: string[];
  /** Delay timer or scroll depth armed for the current page. */
  waiting: string[];
  /** Every code the server returned for this device. */
  available: string[];
};

/**
 * The programmatic surface exposed as `Pushwoosh.moduleRegistry.webPopups`.
 */
export interface IWebPopupsPublicApi {
  show(code: string): Promise<boolean>;
  hide(code?: string): boolean;
  hideAll(): boolean;
  isVisible(code?: string): boolean;
  getVisibleCode(): string | null;
  getAvailableCodes(): string[];
  getState(): WebPopupsPublicState;
}
