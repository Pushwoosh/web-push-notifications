import { type IBrowserInfo, type TBrowserName } from './PlatformChecker.types';

type TNavigatorInfo = Pick<Navigator, 'userAgent' | 'appName' | 'appVersion'>;

// Order matters: Opera and Edge carry "Chrome/" too, and every Chromium browser carries "Safari/".
const BROWSER_PATTERNS: Array<[TBrowserName, RegExp]> = [
  ['opera', /\bOPR\/|Opera/],
  ['edge', /\bEdge?\//],
  ['firefox', /firefox/i],
  ['chrome', /\bChrome\/|\bCriOS\//],
  ['safari', /\bSafari\//],
];

function detectName(userAgent: string): TBrowserName {
  const found = BROWSER_PATTERNS.find(([, pattern]) => pattern.test(userAgent));

  return found ? found[0] : 'unknown';
}

// The model is stored per device on the server, so its format must not drift between releases.
function detectModel({ userAgent, appName, appVersion }: TNavigatorInfo): string {
  const opera = userAgent.match(/\bOPR\/(\d+)/);
  if (opera !== null) {
    return `Opera ${opera[1]}`;
  }

  const edge = userAgent.match(/\bEdge?\/(\d+)/);
  if (edge !== null) {
    return `Edge ${edge[1]}`;
  }

  const [, browser = '', major] = userAgent.match(/(opera|chrome|safari|firefox(?=\/))\/?\s*(\d+)/i) || [];
  const parts = major ? [browser, major] : [appName, appVersion, '-?'];

  const version = userAgent.match(/version\/([.\d]+)/i);
  if (version !== null) {
    parts.splice(1, 1, version[1]);
  }

  return parts.join(' ');
}

export function detectBrowser(navigator: TNavigatorInfo): IBrowserInfo {
  return {
    name: detectName(navigator.userAgent),
    model: detectModel(navigator),
  };
}
