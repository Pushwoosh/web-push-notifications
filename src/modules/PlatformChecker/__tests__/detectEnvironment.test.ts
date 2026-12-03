import { canReceivePush, detectEnvironment } from '../detectEnvironment';
import { PlatformChecker } from '../PlatformChecker';

describe('detectEnvironment', () => {
  it('detects the browser, the push capabilities and the form factor once', () => {
    const environment = detectEnvironment(globalThis);

    expect(environment.browser.name).toBeDefined();
    expect(typeof environment.capabilities.webPush).toBe('boolean');
    expect(['MOBILE', 'DESKTOP']).toContain(environment.formFactor);
  });

  it('feeds the deprecated facade unchanged', () => {
    const environment = detectEnvironment(globalThis);
    const facade = new PlatformChecker(environment);

    expect(facade.browser).toBe(environment.browser);
    expect(facade.capabilities).toBe(environment.capabilities);
    expect(facade.formFactor).toBe(environment.formFactor);
    expect(facade.isAvailableNotifications).toBe(canReceivePush(environment.capabilities));
  });
});

describe('canReceivePush', () => {
  it.each([
    [{ webPush: true, safariLegacy: false }, true],
    [{ webPush: false, safariLegacy: true }, true],
    [{ webPush: false, safariLegacy: false }, false],
  ])('%p -> %p', (capabilities, expected) => {
    expect(canReceivePush(capabilities)).toBe(expected);
  });
});
