import { type Pushwoosh } from '../../../core/Pushwoosh';
import { FALLBACK_COLOR } from '../../../helpers/cssColor';
import { PWSubscriptionButtonWidget } from '../index';

function createBell(bellColor: string, bellStrokeColor = '#08754f'): HTMLElement {
  const pw = <Pushwoosh><unknown>{
    environment: { capabilities: { webPush: true, safariLegacy: false } },
    initParams: { subscribeWidget: { enable: true, bellColor, bellStrokeColor } },
  };
  const widget = new PWSubscriptionButtonWidget(pw);

  return (widget as unknown as { createBell(): HTMLElement }).createBell();
}

describe('PWSubscriptionButtonWidget bell colour', () => {
  it.each([
    ['a quote that closes the style attribute', 'red"/><img src=x onerror="window.__bellXss=1">'],
    // CSSOM accepts any var() at parse time, so a fallback can carry markup past getValidColor.
    ['markup hidden in a var() fallback', 'var(--x, "/><img src=x onerror=alert(1)>")'],
  ])('keeps %s out of the DOM', (_, payload) => {
    const bell = createBell(payload, payload);

    expect(bell.querySelector('img')).toBeNull();
    expect(bell.querySelectorAll('path')).toHaveLength(2);
  });

  it('paints both shapes with a legitimate colour', () => {
    const bell = createBell('#00a2ff', 'white');

    bell.querySelectorAll('path').forEach((path) => {
      expect(path.style.fill).toBe('#00a2ff');
      expect(path.style.stroke).toBe('white');
    });
  });

  it('falls back when the colour is not one', () => {
    const bell = createBell('nonsense');

    bell.querySelectorAll('path').forEach((path) => {
      expect(path.style.fill).toBe(FALLBACK_COLOR);
    });
  });
});
