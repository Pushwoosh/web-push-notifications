export type TPlatformSafari = 10; // Safari platform code in Pushwoosh system
export type TPlatformChrome = 11; // Chrome platform code in Pushwoosh system
export type TPlatformFirefox = 12; // Firefox platform code in Pushwoosh system
export type TPlatform = TPlatformSafari | TPlatformChrome | TPlatformFirefox;

export type TFormFactor = 'MOBILE' | 'DESKTOP';

export type TBrowserName = 'opera' | 'edge' | 'firefox' | 'chrome' | 'safari' | 'unknown';

export interface IBrowserInfo {
  name: TBrowserName;
  // Browser name and major version, e.g. "Chrome 70": the device model reported to the server.
  model: string;
}

export interface IPushCapabilities {
  // Service worker with the Push API: Chrome, Firefox, Edge, Opera, Safari 16+.
  webPush: boolean;
  // window.safari.pushNotification: the APNs website push of macOS Safari.
  safariLegacy: boolean;
}

// What the SDK learned about the browser at startup; detected once, read everywhere.
export interface IEnvironment {
  browser: IBrowserInfo;
  capabilities: IPushCapabilities;
  formFactor: TFormFactor;
}
