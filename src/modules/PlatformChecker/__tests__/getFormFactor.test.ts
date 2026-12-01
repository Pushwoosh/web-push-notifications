import { getFormFactor } from '../getFormFactor';

const DESKTOP_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

describe('getFormFactor', () => {
  it('trusts the userAgentData hint over the user agent', () => {
    expect(getFormFactor({ userAgent: DESKTOP_UA, userAgentData: { mobile: true } })).toBe('MOBILE');
    expect(getFormFactor({ userAgent: MOBILE_UA, userAgentData: { mobile: false } })).toBe('DESKTOP');
  });

  it('falls back to the user agent without the hint', () => {
    expect(getFormFactor({ userAgent: MOBILE_UA })).toBe('MOBILE');
    expect(getFormFactor({ userAgent: DESKTOP_UA, userAgentData: {} })).toBe('DESKTOP');
  });
});
