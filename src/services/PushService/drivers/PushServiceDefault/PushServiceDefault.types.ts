export interface IPushServiceDefaultConfig {
  entrypoint?: string;
  // The service worker sees neither the shared record nor a user signed in on another subdomain.
  keepUserId?: boolean;
}
