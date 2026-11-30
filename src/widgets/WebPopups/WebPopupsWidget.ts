import {
  collectWebPopupFormCodes, webPopupExpired, webPopupHasForm, type WebPopupColorSchemePref, type WebPopupParams,
} from '@pushwoosh/websdk-common/web-popups';

import { clickMatchesSelector, isClickWebPopup, watchClicks } from './clickTrigger';
import {
  PLACEMENT_ORDER, POPUP_HOST_Z_INDEX, QUEUE_GAP_MS, WEB_POPUPS_LOG_PREFIX, WEB_POPUPS_WIDGET_NAMESPACE,
} from './constants';
import {
  createChoiceSubmitHandler, createFormValuesSubmitHandler, createRatingSubmitHandler, createSubscribeHandler,
} from './deviceSubmitApi';
import { renderEmbeddedWebPopup } from './embeddedRenderer';
import { EmbeddedWebPopups, isEmbeddedWebPopup } from './EmbeddedWebPopups';
import { isExitIntentWebPopup, watchExitIntent } from './exitIntent';
import { listenForContentClicks } from './interactions';
import { createProductsHost, webPopupProductsAvailable } from './productsHost';
import { matchesPushPermission } from './pushPermissionCondition';
import {
  parseWebPopupContent, renderWebPopup, unmountWebPopup, type WebPopupDeviceHandlers, type WebPopupSubmitHandlers,
} from './renderer';
import { isScrollWebPopup, scrollThreshold, watchScrollDepth } from './scrollDepth';
import { recordSubscriptionFormView } from './subscriptionFormApi';
import {
  type IWebPopupsPublicApi, type PageRule, type VisibleWebPopup, type WebPlacement, type WebPlacementAction, type WebPopup,
  type WebPopupEntry, type WebPopupHideReason, type WebPopupShowTrigger, type WebPopupsPublicState,
} from './types';
import { Logger } from '../../core/logger';
import { type Pushwoosh } from '../../core/Pushwoosh';
import { getPagePath } from '../../helpers/pagePath';

export class WebPopupsWidget implements IWebPopupsPublicApi {
  private readonly pw: Pushwoosh;

  private isRecurringVisitor = false;

  /** Every popup the server returned, keyed by code. Never pruned. */
  private readonly entries = new Map<string, WebPopupEntry>();

  /** Contents shown by their own code, outside of any campaign; never auto-displayed. */
  private readonly contentEntries = new Map<string, WebPopupEntry>();

  /** Journey placements of this page load, keyed by hash; never mixed into the campaigns above. */
  private readonly placementEntries = new Map<string, WebPopupEntry>();

  /** Arrival sequence of each placement: the newer one wins a priority tie. */
  private readonly placementSeq = new Map<string, number>();

  private placementCounter = 0;

  /** Closed by the visitor; a pull answered before the server saw the dismiss must not bring them back. */
  private readonly dismissedPlacements = new Set<string>();

  /** SHOW is reported once per placement per page load. */
  private readonly shownPlacements = new Set<string>();

  /** The application has placements, or a postEvent response brought some: pull them on every navigation. */
  private placementsActive = false;

  /** Codes whose delay has elapsed or scroll depth is reached, waiting for the display slot. */
  private readonly queue: Array<string> = [];

  /** The single popup on screen, if any. */
  private visible: VisibleWebPopup | null = null;

  private drainTimeoutId: number | null = null;

  private autoShowEnabled = true;

  private colorScheme: WebPopupColorSchemePref = 'auto';

  private isNavigationSubscribed = false;
  private stopClickWatch: (() => void) | null = null;
  private badClickSelectors = new Set<string>();

  private openPopupsCount = 0;

  private bodyOverflowBeforeLock: string | null = null;

  /** Built once from `pw`: the device-API side of the choice/rating slots. */
  private readonly submitHandlers: WebPopupDeviceHandlers;

  /** EMBEDDED campaigns: blocks inside page elements, outside the popup pipeline. */
  private readonly embedded: EmbeddedWebPopups;

  // Declared before readyPromise on purpose: the Promise executor runs
  // synchronously inside that field initialiser.
  private readyResolve!: () => void;

  private readonly readyPromise = new Promise<void>((resolve) => {
    this.readyResolve = resolve;
  });

  constructor(pw: Pushwoosh) {
    this.pw = pw;
    this.submitHandlers = {
      onSubmitChoice: createChoiceSubmitHandler(pw),
      onSubmitRating: createRatingSubmitHandler(pw),
      products: createProductsHost(pw.recommendations),
    };
    this.embedded = new EmbeddedWebPopups({
      matchesPage: (popup) => this.checkSoftCondition(popup),
      render: (container, params, entry) => {
        this.listenForInteractions(container, entry);
        renderEmbeddedWebPopup(
          container, params, this.handlersFor(entry), this.colorScheme,
          () => this.embedded.removeWhere((other) => other === entry),
          entry.placement?.dismissible ? () => this.dismissPlacement(entry) : undefined,
        );
      },
      unmount: unmountWebPopup,
      recordVisit: (entry) => this.recordVisit(entry),
      recordImpression: (code) => this.recordImpression(code),
      recordFormViews: (code, params) => this.recordSubscriptionFormViews(code, params),
      dispatchShown: (code, trigger) => this.pw.dispatchEvent('show-web-popup', { code, trigger }),
      dismiss: (entry) => this.dismissPlacement(entry),
    });

    // Registered before run() so a site can call show() from its very first
    // Pushwoosh.push() callback; every public method awaits readyPromise.
    pw.moduleRegistry.webPopups = this;
  }

  public async run(): Promise<void> {
    const { pw } = this;

    try {
      // The CDN loader already skips this bundle when off; an npm site constructs the widget itself.
      if (pw.initParams.webPopups?.enable === false) {
        Logger.info(`${WEB_POPUPS_LOG_PREFIX} switched off by webPopups.enable, skipping`);

        return;
      }

      this.autoShowEnabled = pw.initParams.webPopups?.autoShow !== false;
      this.colorScheme = pw.initParams.webPopups?.colorScheme ?? 'auto';

      // Nothing to show, so nothing to register a device for. Absent feature
      // (older backend) keeps the previous behaviour; `finally` still runs.
      const features = await pw.data.getFeatures();
      const hasCampaigns = features?.['popup_forms']?.['enabled'] !== false;
      const buffered = this.acceptPlacements();
      this.placementsActive = this.placementsAllowed() && (features?.['web_placements']?.['enabled'] === true || buffered.length > 0);

      if (!hasCampaigns && !this.placementsActive) {
        Logger.debug(`${WEB_POPUPS_LOG_PREFIX} application has no active popup forms, skipping automatic display`);

        return;
      }

      await pw.api.ensureDeviceRegistered();

      this.isRecurringVisitor = await pw.data.getIsRecurringVisitor();

      const webPopups = hasCampaigns ? await pw.api.getPopupForms() : [];

      Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Received ${webPopups.length} popup(s) from server:`, webPopups.map((webPopup) => webPopup.code));

      webPopups.forEach((popup, order) => {
        this.entries.set(popup.code, this.createEntry('campaign', popup, order));
      });

      // Strong conditions gate AUTOMATIC display only — they are recorded, not
      // used as a load gate. Content is prefetched for every popup targeted at
      // this visitor, including trigger_type=API ones, so show() is instant;
      // popups that failed a strong condition or frequency are fetched lazily by show().
      await Promise.allSettled(Array.from(this.entries.values()).map(async (entry) => {
        entry.passedStrongConditions = this.checkStrongCondition(entry.popup);
        // A storage failure caps the popup; it must not cost an EMBEDDED its content.
        entry.passedFrequency = await this.checkCanBeShownByFrequencyCondition(entry.popup).catch(() => false);
        if (this.shouldPrefetchContent(entry)) {
          await this.ensureContent(entry);
        }
      }));

      const loaded = this.loadedCodes();
      Logger.debug(`${WEB_POPUPS_LOG_PREFIX} ${loaded.length} popup(s) passed strong conditions and loaded:`, loaded);

      this.subscribeToNavigation();
      this.subscribeToPushPermission();
      this.renderForCurrentPage();
      this.watchClickTriggers();

      if (this.placementsActive) {
        await this.pullPlacements(buffered);
      }

      await pw.data.setIsRecurringVisitor(true);
    } finally {
      // show() must never hang, even if run() blew up half way.
      this.readyResolve();
      pw.dispatchEvent('web-popups-ready', {});
    }
  }

  /* ------------------------------------------------------------------ *
   * Public API — Pushwoosh.moduleRegistry.webPopups
   * ------------------------------------------------------------------ */

  /**
   * Show a popup now past every display condition but the push permission status (and a POPUP's expired countdown).
   * Never rejects: resolves false and logs why. The full contract is in public/index.d.ts.
   */
  public async show(code: string): Promise<boolean> {
    await this.readyPromise;

    // Campaigns first: journey points saved before the switch to contents still carry campaign codes.
    const entry = this.entries.get(code) ?? this.getContentEntry(code);
    const isEmbedded = entry.kind === 'campaign' && isEmbeddedWebPopup(entry.popup);

    if (!isEmbedded && this.visible?.code === code) {
      return true;
    }

    // After the visible check: a popup on screen stays whatever the status. A content has no condition.
    if (!matchesPushPermission(this.pw, entry.popup)) {
      Logger.debug(`${WEB_POPUPS_LOG_PREFIX} show("${code}"): the visitor's push permission does not match the campaign`);
      return false;
    }

    // Awaited BEFORE preempting so close() and present() run in the same task:
    // otherwise the browser paints the moment between two modal popups with the
    // body scroll lock released.
    const content = await this.ensureContent(entry);
    if (!content) {
      Logger.error(new Error('Web popup content unavailable'), `${WEB_POPUPS_LOG_PREFIX} show("${code}"): content unavailable`);
      return false;
    }

    // A form submits under a campaign code; opened by its content code it would fail on Submit.
    if (entry.kind === 'content' && webPopupHasForm(content)) {
      Logger.error(new Error('Web popup form needs a campaign'), `${WEB_POPUPS_LOG_PREFIX} show("${code}"): a form content is shown by a campaign only`);
      return false;
    }

    if (entry.productsEmpty) {
      Logger.debug(`${WEB_POPUPS_LOG_PREFIX} show("${code}"): its products block has nothing to show`);
      return false;
    }

    // A block goes into its page element: it neither takes nor frees the popup display slot.
    if (isEmbedded) {
      return this.embedded.show(entry, content);
    }

    // The automatic pipeline may have shown this very popup while we awaited;
    // re-presenting it would double-count the impression.
    if (this.visible?.code === code) {
      return true;
    }

    // show() deliberately ignores the page rules — but not an expired
    // countdown: the offer is over however the popup was triggered.
    if (!this.checkNotExpired(entry)) {
      return false;
    }

    if (this.visible) {
      Logger.debug(`${WEB_POPUPS_LOG_PREFIX} show("${code}") preempting "${this.visible.code}"`);
      // The preempted popup is finished with, not requeued: it already recorded
      // its impression and did its frequency bookkeeping.
      this.visible.close('preempted');
    }

    // Drop this popup's own armed timer / queue slot so the automatic pipeline
    // does not show it a second time.
    this.detachFromAutoPipeline(entry);

    this.present(entry, 'api');
    return true;
  }

  /**
   * Hide the visible popup, optionally only if it is the given one.
   * Returns false when nothing was hidden.
   */
  public hide(code?: string): boolean {
    if (!this.visible) {
      return false;
    }

    if (code !== undefined && this.visible.code !== code) {
      return false;
    }

    this.visible.close('api');
    return true;
  }

  /**
   * Hide the visible popup and dismiss everything still pending for this page
   * load. show() keeps working afterwards.
   */
  public hideAll(): boolean {
    const hadVisible = this.hide();

    this.entries.forEach((entry) => {
      if (entry.state !== 'waiting' && entry.state !== 'queued') {
        return;
      }

      this.detachFromAutoPipeline(entry);
      entry.state = 'done';
    });

    // After hide(), whose close() arms a drain for the next queued popup.
    this.cancelScheduledDrain();

    return hadVisible;
  }

  public isVisible(code?: string): boolean {
    if (!this.visible) {
      return false;
    }

    return code === undefined || this.visible.code === code;
  }

  public getVisibleCode(): string | null {
    return this.visible?.code ?? null;
  }

  public getAvailableCodes(): Array<string> {
    return Array.from(this.entries.keys());
  }

  public getState(): WebPopupsPublicState {
    const waiting: Array<string> = [];
    this.entries.forEach((entry, code) => {
      if (entry.state === 'waiting') {
        waiting.push(code);
      }
    });

    return {
      visible: this.getVisibleCode(),
      queued: [...this.queue],
      waiting,
      available: this.getAvailableCodes(),
    };
  }

  /* ---------------------------- Journey placements ---------------------------- */

  private placementsAllowed(): boolean {
    return this.pw.initParams.webPlacements?.enable !== false;
  }

  /** Takes over delivery from the core and returns what it buffered; an older core has neither hook. */
  private acceptPlacements(): Array<WebPlacement> {
    const { pw } = this;
    if (!this.placementsAllowed() || typeof pw.takeWebPlacements !== 'function') {
      return [];
    }

    pw.webPlacementsSink = (placements) => {
      this.receivePlacements(placements).catch((error) => {
        Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to render journey placements`);
      });
    };

    return pw.takeWebPlacements();
  }

  /** Placements a postEvent response released: shown at once, and the page starts pulling them. */
  private async receivePlacements(placements: Array<WebPlacement>): Promise<void> {
    await this.readyPromise;

    this.placementsActive = true;
    this.subscribeToNavigation();
    await this.syncPlacements(placements, false);
  }

  /** The server's queue for this user is the truth: a placement it no longer returns is taken off the page or the queue. */
  private async pullPlacements(extra: Array<WebPlacement> = []): Promise<void> {
    let pulled: Array<WebPlacement>;
    try {
      pulled = await this.pw.api.getWebPlacements();
    } catch (error) {
      Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to load journey placements`);
      await this.syncPlacements(extra, false);
      return;
    }

    await this.syncPlacements([...pulled, ...extra], true);
  }

  private async syncPlacements(placements: Array<WebPlacement>, authoritative: boolean): Promise<void> {
    const now = Date.now();
    const live = placements.filter((placement) => (
      placement.hash && placement.content_code && !this.dismissedPlacements.has(placement.hash) && !placementExpired(placement, now)
    ));

    if (authoritative) {
      const kept = new Set(live.map((placement) => placement.hash));
      this.placementEntries.forEach((entry, hash) => {
        // A popup already on screen is let to finish; one still waiting or queued goes with the block.
        if (!kept.has(hash) && (isEmbeddedWebPopup(entry.popup) || entry.state !== 'visible')) {
          this.dropPlacement(entry);
        }
      });
    }

    live.forEach((placement) => {
      if (this.placementEntries.has(placement.hash)) {
        return;
      }

      const entry = this.createEntry('placement', placementPopup(placement), PLACEMENT_ORDER);
      entry.placement = placement;
      this.placementEntries.set(placement.hash, entry);
      this.placementCounter += 1;
      this.placementSeq.set(placement.hash, this.placementCounter);
      this.scheduleExpiry(entry, now);
    });

    await this.renderPlacements();
  }

  private async renderPlacements(): Promise<void> {
    const pending = Array.from(this.placementEntries.values()).filter((entry) => entry.state !== 'done');

    await Promise.all(pending.map(async (entry) => {
      const content = await this.ensureContent(entry);
      // A form submits under a campaign code, and a placement has none.
      if (!content || webPopupHasForm(content)) {
        if (content) {
          Logger.error(new Error('Web popup form needs a campaign'), `${WEB_POPUPS_LOG_PREFIX} placement "${entry.popup.code}": a form content is shown by a campaign only`);
        }
        entry.state = 'done';
      }
    }));

    const ready = pending.filter((entry) => entry.state !== 'done' && entry.content && !entry.productsEmpty);
    this.renderPlacementBlocks(ready.filter((entry) => isEmbeddedWebPopup(entry.popup)));
    this.queuePlacementPopup(ready.filter((entry) => !isEmbeddedWebPopup(entry.popup)));
  }

  /** One placement per element: the highest priority, the newest on a tie. */
  private renderPlacementBlocks(entries: Array<WebPopupEntry>): void {
    const winners = new Map<string, WebPopupEntry>();
    entries.forEach((entry) => {
      const selector = entry.popup.css_selector ?? '';
      const current = winners.get(selector);
      if (!current || this.placementBeats(entry, current)) {
        winners.set(selector, entry);
      }
    });

    const shown = new Set(winners.values());
    this.embedded.removeWhere((entry) => entry.kind === 'placement' && !shown.has(entry));
    shown.forEach((entry) => {
      this.embedded.show(entry, entry.content!);
    });
  }

  /** At most one placement popup at a time takes the display slot, ahead of campaigns. */
  private queuePlacementPopup(entries: Array<WebPopupEntry>): void {
    const busy = entries.some((entry) => entry.state === 'queued' || entry.state === 'visible');
    const idle = entries.filter((entry) => entry.state === 'idle');
    if (busy || idle.length === 0) {
      return;
    }

    const best = idle.reduce((winner, entry) => (this.placementBeats(entry, winner) ? entry : winner));
    best.state = 'queued';
    this.insertIntoQueue(best);
    this.drain();
  }

  private placementBeats(entry: WebPopupEntry, other: WebPopupEntry): boolean {
    const rank = placementRank(entry.placement) - placementRank(other.placement);
    if (rank !== 0) {
      return rank > 0;
    }

    return (this.placementSeq.get(entry.popup.code) ?? 0) > (this.placementSeq.get(other.popup.code) ?? 0);
  }

  private scheduleExpiry(entry: WebPopupEntry, now: number): void {
    const deadline = placementDeadline(entry.placement);
    // setTimeout overflows past ~24.8 days; a placement lives a week at most.
    if (deadline === null || deadline - now > 2 ** 31 - 1) {
      return;
    }

    window.setTimeout(() => {
      if (entry.state !== 'visible') {
        this.dropPlacement(entry);
      }
    }, deadline - now);
  }

  private dropPlacement(entry: WebPopupEntry): void {
    this.embedded.removeWhere((other) => other === entry);
    this.detachFromAutoPipeline(entry);
    entry.state = 'done';
    this.placementEntries.delete(entry.popup.code);
  }

  private dismissPlacement(entry: WebPopupEntry): void {
    this.dismissedPlacements.add(entry.popup.code);
    this.dropPlacement(entry);
    this.trackPlacement(entry.popup.code, 'WEB_PLACEMENT_ACTION_DISMISS');
  }

  private onPlacementsNavigate(): void {
    if (!this.placementsActive) {
      return;
    }

    this.pullPlacements().catch((error) => {
      Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to refresh journey placements`);
    });
  }

  private trackPlacement(hash: string, action: WebPlacementAction): void {
    if (action === 'WEB_PLACEMENT_ACTION_SHOW') {
      if (this.shownPlacements.has(hash)) {
        return;
      }
      this.shownPlacements.add(hash);
    }

    // An npm core older than this CDN widget has no such call.
    if (typeof this.pw.api.trackWebPlacement !== 'function') {
      return;
    }

    this.pw.api.trackWebPlacement(hash, action).catch((error) => {
      Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to record ${action} for placement "${hash}"`);
    });
  }

  private entryByCode(code: string): WebPopupEntry | undefined {
    return this.entries.get(code) ?? this.placementEntries.get(code);
  }

  /* ------------------------------------------------------------------ *
   * Content loading
   * ------------------------------------------------------------------ */

  private createEntry(kind: WebPopupEntry['kind'], popup: WebPopup, order: number): WebPopupEntry {
    return {
      kind,
      popup,
      order,
      state: 'idle',
      content: null,
      loading: null,
      productsEmpty: false,
      passedStrongConditions: false,
      passedFrequency: false,
      timeoutId: null,
      stopTriggerWatch: null,
      visitRecorded: false,
    };
  }

  private getContentEntry(code: string): WebPopupEntry {
    let entry = this.contentEntries.get(code);
    if (!entry) {
      // Only `code` and the content code are read for a content: show() skips conditions, present() stats.
      entry = this.createEntry('content', {
        code,
        popup_form_content_code: code,
        device_type: 'ALL',
        visitors_type: 'ALL',
        matching_pages: [],
        delay: 0,
        frequency: 'EVERY_VISIT',
        trigger_type: 'API',
      }, -1);
      this.contentEntries.set(code, entry);
    }

    return entry;
  }

  /**
   * Resolve the entry's renderable content, fetching it at most once. A failed
   * fetch clears the memo so a later show() can retry.
   */
  private ensureContent(entry: WebPopupEntry): Promise<WebPopupParams | null> {
    if (entry.content) {
      return Promise.resolve(entry.content);
    }

    if (entry.loading) {
      return entry.loading;
    }

    entry.loading = this.loadContent(entry.popup)
      .then(async (content) => {
        // Settled before the content counts as loaded, so no display path sees it unchecked.
        entry.productsEmpty = !!content && !(await webPopupProductsAvailable(content, this.submitHandlers.products));
        entry.content = content;
        return content;
      })
      .catch((error) => {
        Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to load web popup "${entry.popup.code}"`);
        return null;
      })
      .finally(() => {
        if (!entry.content) {
          entry.loading = null;
        }
      });

    return entry.loading;
  }

  private async loadContent(webPopup: WebPopup): Promise<WebPopupParams | null> {
    const content = await this.pw.api.getPopupFormContent(webPopup.popup_form_content_code);
    const parsed = parseWebPopupContent(content.json);
    if (!parsed) {
      // Legacy / unknown format — this popup is broken and never shows.
      Logger.error(
        new Error('Unsupported popup content format'),
        `${WEB_POPUPS_LOG_PREFIX} Web popup "${webPopup.code}" content is not a supported {version, params} popup; skipping`,
      );
      return null;
    }

    return parsed;
  }

  // The one kind-specific gate at load: EMBEDDED has no frequency, so a capped POPUP is the only
  // eligible entry left to show() to fetch lazily.
  private shouldPrefetchContent(entry: WebPopupEntry): boolean {
    return entry.passedStrongConditions && (isEmbeddedWebPopup(entry.popup) || entry.passedFrequency);
  }

  private loadedCodes(): Array<string> {
    const codes: Array<string> = [];
    this.entries.forEach((entry, code) => {
      if (entry.content) {
        codes.push(code);
      }
    });
    return codes;
  }

  /* ------------------------------------------------------------------ *
   * Automatic display pipeline
   * ------------------------------------------------------------------ */

  private renderForCurrentPage(): void {
    this.releaseUnmatchedPending();

    const armed: Array<string> = [];
    this.entries.forEach((entry, code) => {
      if (this.canAutoDisplay(entry)) {
        this.arm(entry);
        armed.push(code);
      }
    });

    Logger.debug(
      `${WEB_POPUPS_LOG_PREFIX} ${armed.length} popup(s) selected for display on "${getPagePath()}":`,
      armed,
    );

    // Insurance: a no-op when something is visible or nothing is queued.
    this.drain();

    // EMBEDDED has no delay, frequency or countdown expiry: a block is part of the page, not an interruption.
    this.embedded.syncWithPage(this.entries.values(), (entry) => this.isAutoEligible(entry));
  }

  private canAutoDisplay(entry: WebPopupEntry): boolean {
    return !isEmbeddedWebPopup(entry.popup)
      && entry.state === 'idle'
      && this.isAutoEligible(entry)
      && entry.passedFrequency
      && this.checkNotExpired(entry);
  }

  /** What any kind needs to show by itself; kind-specific checks stay with the caller. */
  private isAutoEligible(entry: WebPopupEntry): boolean {
    return this.isAutoTrigger(entry.popup) && this.passesDisplayConditions(entry);
  }

  /** The conditions a popup shown without show() passes, whatever its trigger. */
  private passesDisplayConditions(entry: WebPopupEntry): boolean {
    return this.autoShowEnabled
      && entry.passedStrongConditions
      && entry.content !== null
      && !entry.productsEmpty
      && this.checkSoftCondition(entry.popup)
      && matchesPushPermission(this.pw, entry.popup);
  }

  /** What a waiting or queued popup must still pass: the page, the push permission and the countdown. */
  private isStillEligible(entry: WebPopupEntry): boolean {
    return !placementExpired(entry.placement, Date.now())
      && this.checkSoftCondition(entry.popup)
      && matchesPushPermission(this.pw, entry.popup)
      && this.checkNotExpired(entry);
  }

  private isAutoTrigger(webPopup: WebPopup): boolean {
    const trigger = webPopup.trigger_type;

    // Absent (older backend), PAGE_LOAD, SCROLL or EXIT_INTENT means automatic display.
    // Any other value — including one this SDK version does not know — counts
    // as API-only, so a future trigger kind never shows itself by accident.
    return !trigger || trigger === 'PAGE_LOAD' || trigger === 'SCROLL' || trigger === 'EXIT_INTENT';
  }

  /* ------------- CLICK trigger: outside the queue, every matching click opens the popup ------------- */

  private watchClickTriggers(): void {
    const hasClickPopups = Array.from(this.entries.values()).some((entry) => entry.kind === 'campaign' && isClickWebPopup(entry.popup));
    if (!hasClickPopups || this.stopClickWatch) {
      return;
    }

    this.stopClickWatch = watchClicks((event) => this.onTriggerClick(event));
  }

  private onTriggerClick(event: MouseEvent): void {
    // Whatever is on screen, ours or another campaign's, a click never opens a second popup over it.
    if (this.visible) {
      return;
    }

    const entry = Array.from(this.entries.values()).find((candidate) => this.isClickTarget(candidate, event));
    if (!entry) {
      return;
    }

    // The popup replaces what the element would do: a link must not navigate away from under it.
    event.preventDefault();
    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${entry.popup.code}" element clicked`);
    this.present(entry, 'auto');
  }

  private isClickTarget(entry: WebPopupEntry, event: MouseEvent): boolean {
    const { popup } = entry;
    const selector = popup.css_selector ?? '';
    if (entry.kind !== 'campaign' || !isClickWebPopup(popup) || !selector || isEmbeddedWebPopup(popup)) {
      return false;
    }

    if (!this.passesDisplayConditions(entry) || !this.checkNotExpired(entry)) {
      return false;
    }

    try {
      return clickMatchesSelector(event, selector);
    } catch (error) {
      // The selector comes from the dashboard/API verbatim; a broken one must not break the site's clicks.
      if (!this.badClickSelectors.has(popup.code)) {
        this.badClickSelectors.add(popup.code);
        Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${popup.code}": invalid css_selector "${selector}"; its clicks are ignored`, error);
      }
      return false;
    }
  }

  private arm(entry: WebPopupEntry): void {
    entry.state = 'waiting';
    this.recordVisit(entry);

    if (isScrollWebPopup(entry.popup)) {
      this.armScrollDepth(entry);
      return;
    }

    if (isExitIntentWebPopup(entry.popup)) {
      this.armExitIntent(entry);
      return;
    }

    this.armDelay(entry);
  }

  private armDelay(entry: WebPopupEntry): void {
    const { popup } = entry;

    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${popup.code}" armed for display in ${popup.delay}s`);

    entry.timeoutId = window.setTimeout(() => {
      entry.timeoutId = null;
      this.enqueueArmed(entry, 'delay elapsed');
    }, popup.delay * 1000);
  }

  private armScrollDepth(entry: WebPopupEntry): void {
    const { popup } = entry;
    const threshold = scrollThreshold(popup);

    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${popup.code}" armed for display at ${threshold}% scroll depth`);

    entry.stopTriggerWatch = watchScrollDepth(threshold, () => {
      entry.stopTriggerWatch = null;

      // Never show inside the arming pass: like armDelay(0), popups armed together keep the server order.
      entry.timeoutId = window.setTimeout(() => {
        entry.timeoutId = null;
        this.enqueueArmed(entry, 'scroll depth reached');
      }, 0);
    });
  }

  private armExitIntent(entry: WebPopupEntry): void {
    const { popup } = entry;
    const formFactor = this.pw.platformChecker.formFactor === 'MOBILE' ? 'MOBILE' : 'DESKTOP';

    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${popup.code}" armed for display on exit intent (${formFactor})`);

    entry.stopTriggerWatch = watchExitIntent(formFactor, () => {
      entry.stopTriggerWatch = null;
      this.enqueueArmed(entry, 'exit intent');
      return entry.state === 'visible';
    });
  }

  private enqueueArmed(entry: WebPopupEntry, reason: string): void {
    const { code } = entry.popup;

    entry.state = 'queued';
    this.insertIntoQueue(entry);

    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${code}" ${reason}; queued at position ${this.queue.indexOf(code) + 1} of ${this.queue.length}`);

    this.drain();
  }

  /**
   * VISIT is reported once per page load, when the popup is armed for the
   * current page — the same moment as before the queue existed.
   */
  private recordVisit(entry: WebPopupEntry): void {
    if (entry.visitRecorded || entry.kind !== 'campaign') {
      return;
    }

    entry.visitRecorded = true;
    this.pw.api.recordPopupFormEvent(entry.popup.code, 1).catch((error) => {
      Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to record web popup visit event for "${entry.popup.code}"`);
    });
  }

  /** Ordering: shorter delay first (SCROLL and EXIT_INTENT count as 0), then the order the server returned them. */
  private insertIntoQueue(entry: WebPopupEntry): void {
    const delay = queueDelay(entry.popup);

    const isAfter = (code: string): boolean => {
      const other = this.entryByCode(code);
      if (!other) {
        return false;
      }

      if (queueDelay(other.popup) !== delay) {
        return queueDelay(other.popup) > delay;
      }

      return other.order > entry.order;
    };

    const index = this.queue.findIndex(isAfter);
    if (index === -1) {
      this.queue.push(entry.popup.code);
      return;
    }

    this.queue.splice(index, 0, entry.popup.code);
  }

  /**
   * Return waiting and queued popups that stopped matching the page or the push permission, or whose countdown
   * passed, to `idle`; a returning visitor re-arms them with a full delay.
   */
  private releaseUnmatchedPending(): void {
    this.entries.forEach((entry) => {
      if (entry.state !== 'waiting' && entry.state !== 'queued') {
        return;
      }

      if (this.isStillEligible(entry)) {
        return;
      }

      this.detachFromAutoPipeline(entry);
      entry.state = 'idle';

      Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Released popup "${entry.popup.code}": page or push permission no longer matches, or its countdown passed`);
    });
  }

  /** Clear an entry's armed timer, trigger listeners and queue slot, leaving its state to the caller. */
  private detachFromAutoPipeline(entry: WebPopupEntry): void {
    if (entry.timeoutId !== null) {
      window.clearTimeout(entry.timeoutId);
      entry.timeoutId = null;
    }

    if (entry.stopTriggerWatch !== null) {
      entry.stopTriggerWatch();
      entry.stopTriggerWatch = null;
    }

    const index = this.queue.indexOf(entry.popup.code);
    if (index !== -1) {
      this.queue.splice(index, 1);
    }
  }

  /** Show the head of the queue if the display slot is free. */
  private drain(): void {
    if (this.visible || this.drainTimeoutId !== null) {
      return;
    }

    const code = this.queue.shift();
    if (code === undefined) {
      return;
    }

    const entry = this.entryByCode(code);
    if (!entry || entry.state !== 'queued') {
      this.drain();
      return;
    }

    // The page, the push permission or the deadline may have changed between enqueue and the slot freeing up.
    if (!this.isStillEligible(entry)) {
      entry.state = 'idle';
      this.drain();
      return;
    }

    if (!entry.content) {
      entry.state = 'done';
      this.drain();
      return;
    }

    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Display slot free; showing "${code}"`);
    this.present(entry, 'auto');
  }

  private scheduleDrain(): void {
    if (this.drainTimeoutId !== null) {
      return;
    }

    this.drainTimeoutId = window.setTimeout(() => {
      this.drainTimeoutId = null;
      this.drain();
    }, QUEUE_GAP_MS);
  }

  private cancelScheduledDrain(): void {
    if (this.drainTimeoutId === null) {
      return;
    }

    window.clearTimeout(this.drainTimeoutId);
    this.drainTimeoutId = null;
  }

  /* ------------------------------------------------------------------ *
   * Rendering
   * ------------------------------------------------------------------ */

  private present(entry: WebPopupEntry, trigger: WebPopupShowTrigger): void {
    // A drain armed by the popup we are replacing must not fire behind us.
    this.cancelScheduledDrain();

    const { popup, content } = entry;
    if (!content) {
      entry.state = 'done';
      return;
    }

    // The host is pointer-transparent: the reader's overlay / popup box
    // re-enable pointer events themselves, so a corner banner without a
    // dim never blocks the page underneath.
    const host = document.createElement('div');
    host.id = `${WEB_POPUPS_WIDGET_NAMESPACE}-${popup.code}`;
    host.style.position = 'fixed';
    host.style.inset = '0';
    host.style.zIndex = String(POPUP_HOST_Z_INDEX);
    host.style.pointerEvents = 'none';
    document.body.appendChild(host);

    const shadow = host.attachShadow({ mode: 'open' });
    const container = document.createElement('div');
    shadow.appendChild(container);
    this.listenForInteractions(container, entry);

    // Only a dimmed (modal) popup locks the page scroll; banners and bars
    // leave the page usable.
    const modal = !!content.overlay;
    if (modal) {
      this.lockBodyScroll();
    }

    let closed = false;
    const close = (reason: WebPopupHideReason): void => {
      // Idempotent: the reader's overlay click and hide() can race.
      if (closed) {
        return;
      }
      closed = true;

      if (modal) {
        this.unlockBodyScroll();
      }

      unmountWebPopup(container);
      host.remove();

      if (this.visible?.code === popup.code) {
        this.visible = null;
      }
      entry.state = 'done';

      this.pw.dispatchEvent('hide-web-popup', { code: popup.code, reason });
      if (entry.kind === 'placement' && reason === 'user') {
        this.trackPlacement(popup.code, 'WEB_PLACEMENT_ACTION_DISMISS');
      }
      this.scheduleDrain();
    };

    this.visible = {
      code: popup.code, host, modal, close,
    };
    entry.state = 'visible';

    // The reader draws the whole chrome (overlay that closes on click,
    // placement, animation, the close button and close-action buttons).
    renderWebPopup(container, content, () => close('user'), this.handlersFor(entry), this.colorScheme);

    this.recordSubscriptionFormViews(popup.code, content);

    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${popup.code}" shown (trigger: ${trigger})`);

    // Popup form events take campaign codes only; a content opened from the
    // inbox is counted there, as the inbox open.
    if (entry.kind === 'campaign') {
      // A no-op on the automatic path, where the visit was recorded at arm time.
      this.recordVisit(entry);
      this.markAsShown(popup).catch((error) => {
        Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to mark web popup "${popup.code}" as shown`);
      });
    }
    if (entry.kind === 'placement') {
      this.trackPlacement(popup.code, 'WEB_PLACEMENT_ACTION_SHOW');
    }
    this.pw.dispatchEvent('show-web-popup', { code: popup.code, trigger });
  }

  private handlersFor(entry: WebPopupEntry): WebPopupSubmitHandlers {
    // Only a campaign counts its subscriptions: a placement or a content opened by its own code has no stats.
    const campaignCode = entry.kind === 'campaign' ? entry.popup.code : undefined;

    return {
      ...this.submitHandlers,
      onRequestSubscribe: createSubscribeHandler(this.pw, campaignCode),
      onSubmitFormValues: createFormValuesSubmitHandler(this.pw, entry.popup.code),
    };
  }

  // Embedded email-subscription forms count a view per showing — the
  // denominator of the form's conversion stats.
  private recordSubscriptionFormViews(code: string, content: WebPopupParams): void {
    const formCodes = collectWebPopupFormCodes(content);
    if (formCodes.length === 0) {
      return;
    }

    this.pw.data.getHwid()
      .then((hwid) => formCodes.forEach((formCode) => recordSubscriptionFormView(formCode, hwid)))
      .catch((error) => {
        Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to record subscription form views for web popup "${code}"`);
      });
  }

  /* ------------------------------------------------------------------ *
   * Scroll lock
   * ------------------------------------------------------------------ */

  private lockBodyScroll(): void {
    if (this.openPopupsCount === 0) {
      this.bodyOverflowBeforeLock = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    this.openPopupsCount += 1;
  }

  private unlockBodyScroll(): void {
    this.openPopupsCount = Math.max(0, this.openPopupsCount - 1);
    if (this.openPopupsCount === 0 && this.bodyOverflowBeforeLock !== null) {
      document.body.style.overflow = this.bodyOverflowBeforeLock;
      this.bodyOverflowBeforeLock = null;
    }
  }

  /* ------------------------------------------------------------------ *
   * Conditions
   * ------------------------------------------------------------------ */

  private subscribeToNavigation(): void {
    if (this.isNavigationSubscribed) {
      return;
    }

    this.isNavigationSubscribed = true;

    const onNavigate = (): void => {
      this.renderForCurrentPage();
      this.onPlacementsNavigate();
    };

    const nav = (window as Window & { navigation?: EventTarget }).navigation;
    if (nav && typeof nav.addEventListener === 'function') {
      nav.addEventListener('currententrychange', onNavigate);
      return;
    }

    window.addEventListener('popstate', onNavigate);
    window.addEventListener('hashchange', onNavigate);

    // Programmatic pushState/replaceState fires no event; poll location instead
    // of monkey-patching history so SPA routers stay untouched.
    let lastHref = window.location.href;
    window.setInterval(() => {
      if (window.location.href !== lastHref) {
        lastHref = window.location.href;
        onNavigate();
      }
    }, 500);
  }

  private subscribeToPushPermission(): void {
    const onChange = (): void => this.releaseByPushPermission();

    // An npm core older than this CDN widget has no addSdkEventHandler.
    if (typeof this.pw.addSdkEventHandler === 'function') {
      this.pw.addSdkEventHandler('change-permission', onChange);
      return;
    }

    this.pw.addEventHandler('change-permission', onChange);
  }

  // Only takes away: a campaign that starts to match waits for the next page, so nothing pops up after the dialog.
  private releaseByPushPermission(): void {
    this.releaseUnmatchedPending();
    this.embedded.removeWhere((entry) => !matchesPushPermission(this.pw, entry.popup));
  }

  private checkStrongCondition(webPopup: WebPopup): boolean {
    return this.checkCanBeShownByDeviceTypeCondition(webPopup)
      && this.checkCanBeShownByVisitorsTypeCondition(webPopup);
  }

  private checkSoftCondition(webPopup: WebPopup): boolean {
    return this.checkCanBeShownByMatchingPagesCondition(webPopup);
  }

  // A popup with a run-out 'hide-popup' countdown must not be shown at all —
  // asked HERE, at SHOW time, because a render already costs the impression.
  private checkNotExpired(entry: WebPopupEntry): boolean {
    if (!entry.content) {
      return true;
    }

    if (!webPopupExpired(entry.content, Date.now())) {
      return true;
    }

    Logger.debug(`${WEB_POPUPS_LOG_PREFIX} Popup "${entry.popup.code}" not shown: its countdown has passed`);
    return false;
  }

  private checkCanBeShownByDeviceTypeCondition(webPopup: WebPopup): boolean {
    const { device_type: deviceType } = webPopup;

    const formFactor = this.pw.platformChecker.formFactor;
    if (deviceType === 'ALL') {
      return true;
    }

    return deviceType === formFactor;
  }

  private async checkCanBeShownByFrequencyCondition(webPopup: WebPopup): Promise<boolean> {
    const { frequency, code } = webPopup;

    // The visitor asked for it: every click opens the popup, whatever the frequency.
    if (isClickWebPopup(webPopup)) {
      return true;
    }

    if (frequency === 'ONCE') {
      const shown = await this.pw.data.getShownWebPopups();
      return !shown.includes(code);
    }

    if (frequency === 'ONCE_PER_SESSION') {
      return sessionStorage.getItem(this.getSessionStorageKey(code)) === null;
    }

    return true;
  }

  private checkCanBeShownByMatchingPagesCondition(webPopup: WebPopup): boolean {
    const { matching_pages: matchingPages, matching_page_rules: matchingPageRules, excluded_pages: excludedPages } = webPopup;
    const path = getPagePath();

    // "Specified pages": operator-aware rules preferred, legacy exact list as fallback.
    if (matchingPageRules && matchingPageRules.length > 0) {
      return matchingPageRules.some((rule) => this.matchPageRule(path, rule));
    }

    if (matchingPages && matchingPages.length > 0) {
      return matchingPages.some((page) => Boolean(page) && page === path);
    }

    if (excludedPages && excludedPages.length > 0) {
      return !excludedPages.some((rule) => this.matchPageRule(path, rule));
    }

    return true;
  }

  private matchPageRule(path: string, rule: PageRule): boolean {
    // A null or empty rule path is skipped like an unknown operator: empty STARTS_WITH would match every page.
    if (!rule.path) {
      return false;
    }

    switch (rule.operator) {
      case 'EQUALS':
        return path === rule.path;
      case 'STARTS_WITH':
        return path.startsWith(rule.path);
      default:
        // Unknown operator: skip the rule (fail-open) rather than hide/crash.
        return false;
    }
  }

  private checkCanBeShownByVisitorsTypeCondition(webPopup: WebPopup): boolean {
    const { visitors_type: visitorsType } = webPopup;

    if (visitorsType === 'NEW') {
      return !this.isRecurringVisitor;
    }

    if (visitorsType === 'RECURRING') {
      return this.isRecurringVisitor;
    }

    return true;
  }

  private recordImpression(code: string): void {
    if (this.placementEntries.has(code)) {
      this.trackPlacement(code, 'WEB_PLACEMENT_ACTION_SHOW');
      return;
    }

    this.recordPopupShownEvent(code);
  }

  private recordPopupShownEvent(code: string): void {
    this.pw.api.recordPopupFormEvent(code, 2).catch((error) => {
      Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to record web popup shown event for "${code}"`);
    });
  }

  // Campaign stats, like VISIT and IMPRESSION: a content opened by its own code sends none.
  private listenForInteractions(container: HTMLElement, entry: WebPopupEntry): void {
    if (entry.kind === 'placement') {
      listenForContentClicks(container, () => {
        // A close button has already dismissed the placement by the time its click bubbles here: that is a DISMISS, not a CLICK.
        if (entry.state !== 'done') {
          this.trackPlacement(entry.popup.code, 'WEB_PLACEMENT_ACTION_CLICK');
        }
      });
      return;
    }

    if (entry.kind !== 'campaign') {
      return;
    }

    listenForContentClicks(container, () => {
      this.pw.api.recordPopupFormEvent(entry.popup.code, 3).catch((error) => {
        Logger.error(error, `${WEB_POPUPS_LOG_PREFIX} Failed to record web popup interaction for "${entry.popup.code}"`);
      });
    });
  }

  private async markAsShown(webPopup: WebPopup): Promise<void> {
    this.recordPopupShownEvent(webPopup.code);
    const { frequency, code } = webPopup;

    if (isClickWebPopup(webPopup)) {
      return;
    }

    if (frequency === 'ONCE') {
      await this.pw.data.addShownWebPopup(code);
      return;
    }

    if (frequency === 'ONCE_PER_SESSION') {
      sessionStorage.setItem(this.getSessionStorageKey(code), '1');
    }
  }

  private getSessionStorageKey(code: string): string {
    return `${WEB_POPUPS_WIDGET_NAMESPACE}.shown.${code}`;
  }
}

const PLACEMENT_RANKS: Record<string, number> = {
  WEB_PLACEMENT_PRIORITY_LOW: 1,
  WEB_PLACEMENT_PRIORITY_MEDIUM: 2,
  WEB_PLACEMENT_PRIORITY_HIGH: 3,
};

function placementRank(placement?: WebPlacement): number {
  return PLACEMENT_RANKS[placement?.priority ?? ''] ?? PLACEMENT_RANKS.WEB_PLACEMENT_PRIORITY_MEDIUM;
}

function placementDeadline(placement?: WebPlacement): number | null {
  const deadline = placement?.expires_at ? Date.parse(placement.expires_at) : NaN;

  return Number.isNaN(deadline) ? null : deadline;
}

function placementExpired(placement: WebPlacement | undefined, now: number): boolean {
  const deadline = placementDeadline(placement);

  return deadline !== null && deadline <= now;
}

// SCROLL and EXIT_INTENT popups are shown on a visitor action: whatever delay they carry is not read.
function queueDelay(popup: WebPopup): number {
  return isScrollWebPopup(popup) || isExitIntentWebPopup(popup) ? 0 : popup.delay;
}

/** Placements reuse the popup pipeline: no page rules, delay or frequency of their own. */
function placementPopup(placement: WebPlacement): WebPopup {
  return {
    code: placement.hash,
    popup_form_content_code: placement.content_code,
    device_type: 'ALL',
    visitors_type: 'ALL',
    matching_pages: [],
    delay: 0,
    frequency: 'EVERY_VISIT',
    trigger_type: 'API',
    kind: placement.kind === 'WEB_PLACEMENT_KIND_EMBEDDED' ? 'EMBEDDED' : 'POPUP',
    css_selector: placement.css_selector,
  };
}
