import { compareInboxBySendDate } from '@pushwoosh/websdk-common/inbox';

import {
  CONFIG_STYLES,
  COPY_TOAST_DURATION,
  DEFAULT_CONFIG,
  STYLE_PREFIX,
  SYNC_INTERVAL,
  TRIGGER_CONFIG_STYLES,
} from './constants';
import { isElementFixed } from './helpers';
import { type IInboxWidgetConfig, type TMessagesElementsType } from './inbox_widget.types';
import { renderInboxWidget } from './renderer';
import { type Pushwoosh } from '../../core/Pushwoosh';
import { applyStyleVariables } from '../../helpers/cssVariables';
import { isSafeUrl } from '../../helpers/url';
import { type IInboxMessagePublic } from '../../models/InboxMessages.types';

export class PWInboxWidget {
  pw: Pushwoosh;
  widget: HTMLElement;
  trigger: HTMLElement;
  list: HTMLElement;
  widgetParent: HTMLElement;
  count: number;
  messages: Array<IInboxMessagePublic>;
  messagesElements: TMessagesElementsType;
  readItems: Array<string>;
  isOpened: boolean;
  config: IInboxWidgetConfig;
  defaultMargin: number;
  isFixed: boolean;
  private lastSyncAt: number = 0;

  constructor(pw: Pushwoosh) {
    // Set Pushwoosh object
    this.pw = pw;

    const inboxWidgetConfig = this.pw.initParams.inboxWidget!;

    this.config = {
      ...DEFAULT_CONFIG,
      arrowBorderColor: inboxWidgetConfig.borderColor && inboxWidgetConfig.borderColor !== 'transparent'
        ? inboxWidgetConfig.borderColor
        : 'rgba(0,0,0,.1)',
      ...this.pw.initParams.inboxWidget,
    };

    this.updateInbox = this.updateInbox.bind(this);
    this.markVisibleItemsAsRead = this.markVisibleItemsAsRead.bind(this);
    this.onWidgetClickHandler = this.onWidgetClickHandler.bind(this);
    this.onTriggerClickHandler = this.onTriggerClickHandler.bind(this);
    this.onWindowScrollHandler = this.onWindowScrollHandler.bind(this);
    this.toggle = this.toggle.bind(this);
  }

  public async run() {
    // The CDN loader already skips this bundle when off; an npm site constructs the widget itself.
    if (this.pw.initParams.inboxWidget?.enable === false) {
      return;
    }

    this.initTrigger();
    this.updateInbox();
    this.addListeners();
  }

  public toggle(isOpened?: boolean) {
    const openWidget = typeof isOpened === 'undefined'
      ? !this.isOpened
      : isOpened;

    if (openWidget) {
      this.openWidget();
    } else {
      this.closeWidget();
    }
  }

  // set inbox widget to trigger element on page
  private initTrigger() {
    if (!this.pw.pwinbox) {
      throw new Error('Web inbox is not allowed.');
    }

    const trigger = document.getElementById(this.config.triggerId);

    if (!trigger) {
      throw new Error(`Pushwoosh: inbox trigger element #${this.config.triggerId} is not on the page. Add it, or change Trigger ID in the Pushwoosh Control Panel or inboxWidget.triggerId in the snippet.`);
    }

    this.trigger = trigger;
    this.trigger.classList.add('pw-inbox-trigger');

    // Init has just pulled the inbox itself, so the first bell open must not
    // fetch the whole thing again seconds later.
    this.lastSyncAt = Date.now();

    this.defaultMargin = 12;
    this.messagesElements = {};
    this.messages = [];
    this.readItems = [];
    this.updateCounter(0);
    this.isOpened = false;

    this.renderWidget();

    this.isFixed = isElementFixed(this.trigger);
  }

  private renderWidget() {
    this.widget = document.createElement('div');
    this.widget.id = 'pwInboxWidget';
    this.widget.className = 'pw-inbox-widget';
    this.widget.classList.toggle('pw-open', this.isOpened);
    this.widget.classList.toggle('pw-inbox-widget--legacy-cell', this.config.legacyClassicCell);

    this.widgetParent = document.querySelector(this.config.appendTo) || document.body;

    this.widgetParent.appendChild(this.widget);
    this.applyStyleVariables();
    this.renderWidgetInner();
  }

  private applyStyleVariables() {
    applyStyleVariables(this.widget, STYLE_PREFIX, CONFIG_STYLES, this.config);
    applyStyleVariables(this.trigger, STYLE_PREFIX, TRIGGER_CONFIG_STYLES, this.config);
  }

  private renderWidgetInner() {
    this.widget.classList.toggle('pw-inbox-widget--empty', this.messages.length === 0);

    renderInboxWidget(this.widget, this.messages, this.config, {
      onMessageClick: (code) => this.performMessageAction(code),
      onMessageRemove: (code) => this.removeMessages([code]),
      onButtonClick: (code, index) => this.performButtonAction(code, index),
      onSlideLinkClick: (code, link) => {
        if (isSafeUrl(link)) {
          document.location.href = link;
        } else {
          this.performMessageAction(code);
        }
      },
    });

    this.list = this.widget.querySelector('.pw-inbox_list') || document.createElement('ul');
    this.messagesElements = {};
    this.widget.querySelectorAll<HTMLElement>('[data-pw-inbox-message-id]').forEach((element) => {
      this.messagesElements[element.getAttribute('data-pw-inbox-message-id') || ''] = element;
    });
  }

  private updateCounter(count: number) {
    this.count = count;
    this.trigger.setAttribute('data-pw-count', `${this.count}`);
    this.trigger.classList.toggle('pw-empty', this.count === 0);
  }

  private updateInboxMessages(messages: Array<IInboxMessagePublic>) {
    this.messages = messages.sort(({ sendDate: sendDateOne }, { sendDate: sendDateTwo }) => compareInboxBySendDate(sendDateOne, sendDateTwo));
    this.renderWidgetInner();
  }

  openWidget() {
    this.isOpened = true;
    this.widget.classList.add('pw-open');
    this.syncMessages();
    document.addEventListener('click', this.onWidgetClickHandler);
    window.addEventListener('scroll', this.onWindowScrollHandler);
    window.addEventListener('resize', this.onWindowScrollHandler);
    this.markVisibleItemsAsRead();
    if (this.messages.length > 0) {
      this.list.addEventListener('scroll', this.markVisibleItemsAsRead);
    }
    this.positionWidget();
  }

  closeWidget() {
    this.isOpened = false;
    document.removeEventListener('click', this.onWidgetClickHandler);
    window.removeEventListener('scroll', this.onWindowScrollHandler);
    window.removeEventListener('resize', this.onWindowScrollHandler);
    this.updateReadStatus();
    if (this.messages.length > 0) {
      this.list.removeEventListener('scroll', this.markVisibleItemsAsRead);
    }
    this.widget.classList.remove('pw-open', 'pw-top', 'pw-bottom', 'pw-right', 'pw-left');
    this.widget.removeAttribute('style');
  }

  private positionWidget() {
    if (!this.isOpened) {
      return;
    }
    if (this.widgetParent === document.body) {
      this.defaultPlaceWidget();
    } else {
      this.customPlaceWidget();
    }
  }

  private customPlaceWidget() {
    const { position } = this.config;
    this.widgetParent.style.position = 'relative';
    this.widget.classList.add('pw-inbox-widget--inset');
    this.widget.classList.add(`pw-${position}`);
  }

  private defaultPlaceWidget() {
    const position = this.pw.initParams.inboxWidget!.position ? this.config.position : this.getDefaultPosition();

    const widgetRect = this.widget.getBoundingClientRect();
    if (!document.documentElement) {
      return;
    }
    const windowWidth = Math.max(document.documentElement.clientWidth, window.innerWidth || 0);
    const windowHeight = Math.max(document.documentElement.clientHeight, window.innerHeight || 0);

    if (widgetRect.width + (this.defaultMargin * 2) > windowWidth) {
      this.widget.style.width = `${windowWidth - (this.defaultMargin * 2)}px`;
    }
    if (widgetRect.height + 24 > windowHeight) {
      this.widget.style.height = `${windowHeight - (this.defaultMargin * 2)}px`;
    }

    switch (position) {
      case 'top': {
        this.alignWidgetTop();
        break;
      }
      case 'right': {
        this.alignWidgetRight();
        break;
      }
      case 'left': {
        this.alignWidgetLeft();
        break;
      }
      case 'bottom': {
        this.alignWidgetBottom();
        break;
      }
    }
  }

  private alignWidgetTop() {
    const triggerRect = this.trigger.getBoundingClientRect();
    const widgetRect = this.widget.getBoundingClientRect();
    if (!document.documentElement) {
      return;
    }
    const windowWidth = Math.max(document.documentElement.clientWidth, window.innerWidth || 0);
    const arrow: HTMLElement = this.widget.querySelector('.pw-inbox__arrow') || document.createElement('div');

    this.widget.classList.add('pw-top');

    let left = pageXOffset + triggerRect.left + Math.floor(triggerRect.width / 2) - Math.floor(widgetRect.width / 2);

    const isUnderLeft = left < pageXOffset;
    const isUnderRight = left + widgetRect.width > pageXOffset + windowWidth;

    if (isUnderLeft) {
      left = pageXOffset + this.defaultMargin;
    }
    if (isUnderRight) {
      left = pageXOffset + windowWidth - widgetRect.width - this.defaultMargin;
    }

    const top = pageYOffset + triggerRect.top - widgetRect.height;

    this.alignWidgetElement(left, top);
    arrow.style.left = `${triggerRect.left + Math.floor(triggerRect.width / 2) - left}px`;

    const topMargin = this.widget.getBoundingClientRect().top;
    const isUnderTop = topMargin < 0;
    if (isUnderTop) {
      const newHeight = this.widget.getBoundingClientRect().height + topMargin - this.defaultMargin;
      const newTop = this.widget.getBoundingClientRect().top - topMargin + this.defaultMargin;
      this.widget.style.height = `${newHeight}px`;
      this.widget.style.top = `${newTop}px`;
    }
  }

  private alignWidgetRight() {
    const triggerRect = this.trigger.getBoundingClientRect();
    const widgetRect = this.widget.getBoundingClientRect();
    if (!document.documentElement) {
      return;
    }
    const windowWidth = Math.max(document.documentElement.clientWidth, window.innerWidth || 0);
    const windowHeight = Math.max(document.documentElement.clientHeight, window.innerHeight || 0);
    const arrow: HTMLElement = this.widget.querySelector('.pw-inbox__arrow') || document.createElement('div');

    this.widget.classList.add('pw-right');

    let top = pageYOffset + triggerRect.top + Math.floor(triggerRect.height / 2) - Math.floor(widgetRect.height / 2);

    const isUnderTop = top < pageYOffset;
    const isUnderBottom = pageYOffset + windowHeight < top + widgetRect.height;

    if (isUnderTop) {
      top = pageYOffset + this.defaultMargin;
    }

    if (isUnderBottom) {
      top = pageYOffset + windowHeight - widgetRect.height - this.defaultMargin;
    }

    const left = pageXOffset + triggerRect.left + triggerRect.width;

    this.alignWidgetElement(left, top);
    arrow.style.top = `${triggerRect.top + Math.floor(triggerRect.height / 2) - top}px`;

    const rightMargin = windowWidth - this.widget.getBoundingClientRect().right;
    const isUnderRight = rightMargin < this.defaultMargin;
    if (isUnderRight) {
      const newWidth = this.widget.getBoundingClientRect().width + rightMargin - this.defaultMargin;
      this.widget.style.width = `${newWidth}px`;
    }
  }

  private alignWidgetLeft() {
    const triggerRect = this.trigger.getBoundingClientRect();
    const widgetRect = this.widget.getBoundingClientRect();
    if (!document.documentElement) {
      return;
    }
    const windowHeight = Math.max(document.documentElement.clientHeight, window.innerHeight || 0);
    const arrow: HTMLElement = this.widget.querySelector('.pw-inbox__arrow') || document.createElement('div');

    this.widget.classList.add('pw-left');

    let top = pageYOffset + triggerRect.top + Math.floor(triggerRect.height / 2) - Math.floor(widgetRect.height / 2);

    const isUnderTop = top < pageYOffset;
    const isUnderBottom = pageYOffset + windowHeight < top + widgetRect.height;

    if (isUnderTop) {
      top = pageYOffset + this.defaultMargin;
    }

    if (isUnderBottom) {
      top = pageYOffset + windowHeight - widgetRect.height - this.defaultMargin;
    }

    const left = pageXOffset + triggerRect.left - widgetRect.width;

    this.alignWidgetElement(left, top);
    arrow.style.top = `${triggerRect.top + Math.floor(triggerRect.height / 2) - top}px`;

    const leftMargin = this.widget.getBoundingClientRect().left;
    const isUnderLeft = leftMargin < 0;
    if (isUnderLeft) {
      const newWidth = this.widget.getBoundingClientRect().width + leftMargin - this.defaultMargin;
      const newLeft = this.widget.getBoundingClientRect().left - leftMargin;
      this.widget.style.width = `${newWidth}px`;
      this.widget.style.left = `${newLeft}px`;
    }
  }

  private alignWidgetBottom() {
    const triggerRect = this.trigger.getBoundingClientRect();
    const widgetRect = this.widget.getBoundingClientRect();
    if (!document.documentElement) {
      return;
    }
    const windowWidth = Math.max(document.documentElement.clientWidth, window.innerWidth || 0);
    const windowHeight = Math.max(document.documentElement.clientHeight, window.innerHeight || 0);
    const arrow: HTMLElement = this.widget.querySelector('.pw-inbox__arrow') || document.createElement('div');

    this.widget.classList.add('pw-bottom');

    let left = pageXOffset + triggerRect.left + Math.floor(triggerRect.width / 2) - Math.floor(widgetRect.width / 2);

    const isUnderLeft = left < pageXOffset;
    const isUnderRight = left + widgetRect.width > pageXOffset + windowWidth;

    if (isUnderLeft) {
      left = pageXOffset + this.defaultMargin;
    }
    if (isUnderRight) {
      left = pageXOffset + windowWidth - widgetRect.width - 12;
    }

    const top = pageYOffset + triggerRect.top + triggerRect.height;

    this.alignWidgetElement(left, top);
    arrow.style.left = `${triggerRect.left + Math.floor(triggerRect.width / 2) - left}px`;

    const bottomRange = windowHeight - this.widget.getBoundingClientRect().bottom;
    const isUnderBottom = bottomRange < this.defaultMargin;
    if (isUnderBottom) {
      const newHeight = this.widget.getBoundingClientRect().height + bottomRange - this.defaultMargin;
      this.widget.style.height = `${newHeight}px`;
    }
  }

  private alignWidgetElement(left: number, top: number) {
    this.widget.style.left = `${left}px`;
    this.widget.style.top = `${top}px`;
  }

  private getDefaultPosition(): string {
    const { left, top, width, height } = this.trigger.getBoundingClientRect();
    if (!document.documentElement) {
      return '';
    }
    const windowWidth = Math.max(document.documentElement.clientWidth, window.innerWidth || 0);
    const windowHeight = Math.max(document.documentElement.clientHeight, window.innerHeight || 0);

    const antiMargins: { [key: string]: number } = {
      right: left,
      bottom: top,
      left: windowWidth - (left + width),
      top: windowHeight - (top + height),
    };

    const leastMargin = Math.min(left, top, antiMargins.left, antiMargins.top);

    let position = 'bottom';

    Object.keys(antiMargins).forEach((key) => {
      if (antiMargins[key] === leastMargin) {
        position = key;
      }
    });

    return position;
  }

  private addListeners() {
    this.trigger.addEventListener('click', this.onTriggerClickHandler);

    this.pw.push(['onPutNewMessageToInboxStore', () => {
      this.updateInbox();
    }]);
    this.pw.push(['onUpdateInboxMessages', () => {
      this.updateInbox();
    }]);
  }

  private markVisibleItemsAsRead() {
    if (this.messages.length === 0) {
      return;
    }
    const scrollTop = (this.list.clientHeight + this.list.scrollTop) - 50;
    Object.keys(this.messagesElements).forEach((code: string) => {
      // check message exists and user saw the message in viewport
      if (!this.messagesElements[code] || this.messagesElements[code].offsetTop > scrollTop) {
        return;
      }

      const message = this.messages.find((message: IInboxMessagePublic): boolean => message.code === code);

      // mark messages as read
      if (!!message && !message.isRead && !(this.readItems.indexOf(code) + 1)) {
        this.readItems.push(code);
      }
    });
  }

  private updateReadStatus() {
    // Taken and cleared in one step: the codes are reported once, and a long
    // session does not keep growing the array across every open/close cycle.
    const codes = this.readItems;
    this.readItems = [];

    this.pw.pwinbox.readMessagesWithCodes(codes).then(this.updateInbox);
  }

  // Opening the bell is the only refresh besides init: a standalone App Inbox
  // message rides a channel with no sender, so no push announces one.
  private syncMessages() {
    // getInboxMessages returns the whole inbox, with no paging on the server
    // side, so toggling the bell must not turn into a request per click.
    if (Date.now() - this.lastSyncAt < SYNC_INTERVAL) {
      return;
    }

    this.lastSyncAt = Date.now();

    this.pw.pwinbox.syncMessages().catch((error: unknown) => {
      // Not the SDK Logger: it drags `core/storage` in and costs this bundle
      // ~20 KiB. SubscriptionButton logs the same way for the same reason.
      console.error('Pushwoosh: cannot refresh the inbox on open', error);
    });
  }

  private updateInbox() {
    this.pw.pwinbox.loadMessages().then((messages: Array<IInboxMessagePublic>) => {
      this.updateInboxMessages(messages);
    });
    this.pw.pwinbox.unreadMessagesCount().then((count: number) => {
      this.updateCounter(count);
    });
  }

  private performMessageAction(code: string) {
    const message = this.messages.find((item: IInboxMessagePublic): boolean => item.code === code);

    // The popup is modal and locks body scroll, so the panel it was opened
    // from is left stranded under the overlay.
    if (message && message.webPopupCode) {
      this.toggle(false);
    }

    this.pw.pwinbox.performActionForMessageWithCode(code)
      .then(() => {
        this.updateInbox();
      });
  }

  // Only the button's action runs, the message's own does not; the tap is
  // reported as an open (once) plus status 6 with the button id.
  private async performButtonAction(code: string, index: number) {
    const message = this.messages.find((item: IInboxMessagePublic): boolean => item.code === code);
    const button = message?.buttons?.[index];
    if (!button) {
      return;
    }

    const reported = this.pw.pwinbox.reportButtonClick(code, button.id)
      .catch((error: unknown) => console.error('Pushwoosh: cannot report the inbox button click', error));

    // Contract v9: data sent with open/copy reaches the site too, before the action (open may leave the page).
    if (button.action !== 'custom' && Object.keys(button.data).length > 0) {
      this.pw.dispatchEvent('click-inbox-button', { messageCode: code, buttonId: button.id, data: button.data });
    }

    switch (button.action) {
      case 'open': {
        if (button.url && isSafeUrl(button.url)) {
          await reported;
          document.location.href = button.url;
          return;
        }
        break;
      }
      case 'copy': {
        this.copyText(button.copyText);
        break;
      }
      default: {
        this.pw.dispatchEvent('click-inbox-button', { messageCode: code, buttonId: button.id, data: button.data });
      }
    }

    await reported;
    this.updateInbox();
  }

  private copyText(text: string) {
    if (!text || !navigator.clipboard) {
      return;
    }

    navigator.clipboard.writeText(text)
      .then(() => this.showToast('Copied'))
      .catch((error: unknown) => console.error('Pushwoosh: cannot copy the inbox button text', error));
  }

  // On the body, not in the widget: the reader re-renders the widget's whole content.
  private showToast(text: string) {
    const toast = document.createElement('div');
    toast.className = 'pw-inbox_toast';
    toast.setAttribute('role', 'status');
    toast.textContent = text;
    Object.assign(toast.style, {
      position: 'fixed',
      left: '50%',
      bottom: '24px',
      transform: 'translateX(-50%)',
      padding: '8px 16px',
      borderRadius: '6px',
      background: 'rgba(0, 0, 0, 0.8)',
      color: '#fff',
      fontFamily: 'inherit',
      fontSize: '13px',
      zIndex: String(Number(this.config.zIndex) + 1),
    });
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), COPY_TOAST_DURATION);
  }

  private removeMessages(messages: Array<string>) {
    // Was `slice(indexOf(code), 1)`, which returns an empty array for any index
    // past 1 and so discarded every pending read code, not just this one.
    this.readItems = this.readItems.filter((code: string) => messages.indexOf(code) === -1);
    this.pw.pwinbox.deleteMessagesWithCodes(messages)
      .then(() => {
        this.updateInbox();
      });
  }

  // handlers

  private onTriggerClickHandler(event: MouseEvent) {
    event.stopPropagation();
    if (!event.target) {
      return;
    }

    this.toggle();
  }

  // Clicks inside a message are handled by the reader; any other click closes the widget.
  private onWidgetClickHandler(event: MouseEvent) {
    if (!event.target) {
      return;
    }

    if (!(<HTMLElement>event.target).closest('.pw-inbox_item')) {
      this.toggle();
    }
  }

  private onWindowScrollHandler() {
    if (this.isFixed && this.isOpened) {
      this.toggle();
      return;
    }
    this.positionWidget();
  }
}
