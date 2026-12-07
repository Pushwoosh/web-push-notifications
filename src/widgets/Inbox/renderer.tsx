import { render } from 'preact';

import {
  InboxWidgetReader, type InboxWidgetAppearance, type InboxWidgetMessage,
} from '@pushwoosh/websdk-common/inbox';

import { type IInboxMessagePublic } from '../../models/InboxMessages.types';

/** Clicks the reader reports back; the widget owns the actions, this module only renders. */
export type InboxWidgetHandlers = {
  onMessageClick: (code: string) => void;
  onMessageRemove: (code: string) => void;
  onSlideLinkClick: (code: string, link: string) => void;
  onButtonClick: (code: string, index: number) => void;
};

// `heroUrl` already carries the icon fallback and `layout` is resolved, so the
// reader can only degrade it, never re-run the heuristic on the default title.
export const toInboxWidgetMessage = (message: IInboxMessagePublic): InboxWidgetMessage => ({
  code: message.code,
  title: message.title,
  body: message.message,
  iconUrl: message.iconUrl,
  bannerUrl: message.heroUrl,
  layoutType: message.layout,
  carousel: message.carousel,
  buttons: (message.buttons || []).map((button) => ({
    text: button.title,
    textColor: button.textColor,
    bgColor: button.bgColor,
    borderColor: button.borderColor,
    action: button.action,
    url: button.url,
    copyText: button.copyText,
    data: button.data,
  })),
  sendDate: message.sendDate,
  isRead: message.isRead,
  isActionPerformed: message.isActionPerformed,
});

export const renderInboxWidget = (
  container: HTMLElement,
  messages: Array<IInboxMessagePublic>,
  appearance: InboxWidgetAppearance,
  handlers: InboxWidgetHandlers,
): void => {
  render(
    <InboxWidgetReader
      mode="live"
      messages={messages.map(toInboxWidgetMessage)}
      appearance={appearance}
      onMessageClick={handlers.onMessageClick}
      onMessageRemove={handlers.onMessageRemove}
      onSlideLinkClick={handlers.onSlideLinkClick}
      onButtonClick={handlers.onButtonClick}
    />,
    container,
  );
};
