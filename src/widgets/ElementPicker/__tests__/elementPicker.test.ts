import { takeElementPickerRequest } from '../../../core/elementPickerRequest';
import { ELEMENT_PICKER_MESSAGE_SOURCE, ElementPicker } from '../ElementPicker';

const NONCE = 'abcDEF123_-x';

function click(target: Element): MouseEvent {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true, composed: true });
  target.dispatchEvent(event);
  return event;
}

function toolbarButton(label: string): HTMLButtonElement {
  const host = document.documentElement.lastElementChild!;
  const button = Array.from(host.shadowRoot!.querySelectorAll('button')).find((b) => b.textContent === label);
  if (!button) {
    throw new Error(`no "${label}" button`);
  }
  return button;
}

describe('takeElementPickerRequest', () => {
  afterEach(() => {
    sessionStorage.clear();
    window.history.replaceState({}, '', '/');
  });

  it('reads the request from the URL, removes it and keeps it for the next pages', () => {
    window.history.replaceState({}, '', `/sale?x=1#tab=2&pw-picker=${NONCE}:embedded`);

    expect(takeElementPickerRequest()).toEqual({ nonce: NONCE, mode: 'embedded' });
    expect(window.location.hash).toBe('#tab=2');
    expect(window.location.search).toBe('?x=1');

    window.history.replaceState({}, '', '/other');
    expect(takeElementPickerRequest()).toEqual({ nonce: NONCE, mode: 'embedded' });
  });

  it('ignores a malformed nonce and a page opened without one', () => {
    window.history.replaceState({}, '', '/#pw-picker=<script>');
    expect(takeElementPickerRequest()).toBeNull();
    expect(takeElementPickerRequest()).toBeNull();
  });
});

describe('ElementPicker', () => {
  let opener: { postMessage: jest.Mock; closed: boolean };

  beforeEach(() => {
    document.body.innerHTML = '<a id="promo" href="#go">Promo</a><button class="buy">1</button><button class="buy">2</button>';
    opener = { postMessage: jest.fn(), closed: false };
    Object.defineProperty(window, 'opener', { value: opener, configurable: true });
    jest.spyOn(window, 'close').mockImplementation(() => undefined);
  });

  const pickers: Array<ElementPicker> = [];

  afterEach(() => {
    pickers.splice(0).forEach((picker) => picker.stop());
    jest.restoreAllMocks();
    sessionStorage.clear();
  });

  function start(mode: 'click' | 'embedded' = 'click'): void {
    const picker = new ElementPicker({ nonce: NONCE, mode }, () => 'APP-CODE');
    pickers.push(picker);
    picker.run();
  }

  it('says ready to the panel with the nonce and the application code', () => {
    start();

    expect(opener.postMessage).toHaveBeenCalledWith(
      { source: ELEMENT_PICKER_MESSAGE_SOURCE, type: 'ready', nonce: NONCE, applicationCode: 'APP-CODE', selector: undefined },
      '*',
    );
  });

  it('blocks the click on the page and sends the selector of the picked element', () => {
    start();

    const event = click(document.getElementById('promo')!);
    expect(event.defaultPrevented).toBe(true);

    toolbarButton('Use this selector').click();
    expect(opener.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'selected', selector: '#promo' }), '*');
    expect(window.close).toHaveBeenCalled();
  });

  it('switches to all similar elements', () => {
    start();

    click(document.querySelector('.buy')!);
    toolbarButton('All similar elements').click();
    toolbarButton('Use this selector').click();

    expect(opener.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'selected', selector: 'button.buy' }), '*');
  });

  it('offers no submit and no similar mode where they do not apply', () => {
    Object.defineProperty(window, 'opener', { value: null, configurable: true });
    start('embedded');

    click(document.getElementById('promo')!);
    expect(() => toolbarButton('Use this selector')).toThrow();
    expect(() => toolbarButton('All similar elements')).toThrow();
    expect(toolbarButton('Copy').disabled).toBe(false);
  });

  it('tells the panel it was cancelled and lets the page work again', () => {
    start();

    toolbarButton('Cancel').click();
    expect(opener.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'cancelled' }), '*');
    expect(click(document.getElementById('promo')!).defaultPrevented).toBe(false);
  });
});
