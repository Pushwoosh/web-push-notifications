import { isLegacySafariPath, resolvePlatform } from '../resolvePlatform';

describe('isLegacySafariPath', () => {
  const base = { hasLegacySubscription: false, webVapidConfigured: true, unifiedPlatform: false };
  const modernSafari = { safariLegacy: true, webPush: true };

  it('is never taken without the legacy Safari API', () => {
    expect(isLegacySafariPath({ ...base, capabilities: { safariLegacy: false, webPush: true }, hasLegacySubscription: true })).toBe(false);
  });

  it('is the only path for Safari before 16', () => {
    expect(isLegacySafariPath({ ...base, capabilities: { safariLegacy: true, webPush: false }, unifiedPlatform: true })).toBe(true);
  });

  it('keeps a live legacy subscription', () => {
    expect(isLegacySafariPath({ ...base, capabilities: modernSafari, hasLegacySubscription: true, unifiedPlatform: true })).toBe(true);
  });

  it('takes a new subscriber to web push when the app has its own VAPID key or unifiedPlatform', () => {
    expect(isLegacySafariPath({ ...base, capabilities: modernSafari })).toBe(false);
    expect(isLegacySafariPath({ ...base, capabilities: modernSafari, webVapidConfigured: false, unifiedPlatform: true })).toBe(false);
  });

  it('keeps a new subscriber on the legacy path without either', () => {
    expect(isLegacySafariPath({ ...base, capabilities: modernSafari, webVapidConfigured: false })).toBe(true);
  });
});

describe('resolvePlatform', () => {
  it.each([
    [true, false, 'safari', 10],
    [true, true, 'safari', 10],
    [false, false, 'safari', 11],
    [false, false, 'chrome', 11],
    [false, false, 'edge', 11],
    [false, false, 'opera', 11],
    [false, false, 'unknown', 11],
    [false, false, 'firefox', 12],
    [false, true, 'firefox', 11],
  ] as const)('legacySafari=%s unifiedPlatform=%s %s gives %d', (legacySafari, unifiedPlatform, browser, platform) => {
    expect(resolvePlatform({ legacySafari, unifiedPlatform, browser })).toBe(platform);
  });
});
