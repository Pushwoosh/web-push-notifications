import { buildSelector, buildSimilarSelector, type BuiltSelector } from './selector';
import { type ElementPickerRequest, endElementPickerRequest } from '../../core/elementPickerRequest';

export const ELEMENT_PICKER_MESSAGE_SOURCE = 'pushwoosh-element-picker';

export type ElementPickerMessage = {
  source: typeof ELEMENT_PICKER_MESSAGE_SOURCE;
  type: 'ready' | 'selected' | 'cancelled';
  nonce: string;
  applicationCode: string;
  selector?: string;
};

const TOP_Z_INDEX = '2147483647';
const ACCENT = '#0b69ff';
const MAX_MATCH_BOXES = 50;
const BLOCKED_EVENTS = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'dblclick', 'submit'] as const;

type Button = { label: string; onClick: () => void; primary?: boolean; disabled?: boolean };

const PANEL_STYLE: Partial<CSSStyleDeclaration> = {
  position: 'fixed', left: '50%', bottom: '16px', transform: 'translateX(-50%)', maxWidth: 'calc(100vw - 32px)',
  boxSizing: 'border-box', padding: '12px 16px', borderRadius: '8px', background: '#1f2633', color: '#fff',
  font: '13px/1.4 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif', boxShadow: '0 4px 24px rgba(0, 0, 0, 0.3)',
};

function styled<K extends keyof HTMLElementTagNameMap>(tag: K, style: Partial<CSSStyleDeclaration>, text?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  Object.assign(element.style, style);
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

/** Highlights the element under the cursor and sends the selector of the clicked one back to the Control Panel. */
export class ElementPicker {
  private readonly host = styled('div', { position: 'fixed', inset: '0', zIndex: TOP_Z_INDEX, pointerEvents: 'none' });
  private readonly shadow = this.host.attachShadow({ mode: 'open' });
  private readonly hoverBox = this.box('2px solid');
  private readonly matchBoxes: Array<HTMLElement> = [];
  private readonly toolbar = styled('div', { ...PANEL_STYLE, pointerEvents: 'auto' });

  private hovered: Element | null = null;
  private picked: Element | null = null;
  private similar = false;
  private result: BuiltSelector | null = null;
  private stops: Array<() => void> = [];

  constructor(
    private readonly request: ElementPickerRequest,
    private readonly getApplicationCode: () => string,
    private readonly win: Window = window,
  ) {}

  public run(): void {
    this.shadow.append(this.hoverBox, this.toolbar);
    this.win.document.documentElement.appendChild(this.host);
    this.listen();
    this.render();
    this.post('ready');
  }

  private get connected(): boolean {
    return !!this.win.opener && !this.win.opener.closed;
  }

  private post(type: ElementPickerMessage['type'], selector?: string): void {
    if (!this.connected) {
      return;
    }
    const message: ElementPickerMessage = {
      source: ELEMENT_PICKER_MESSAGE_SOURCE, type, nonce: this.request.nonce, applicationCode: this.getApplicationCode(), selector,
    };
    // The message holds no secret and the opener's origin is not known here: the nonce is what the panel checks.
    this.win.opener.postMessage(message, '*');
  }

  private box(border: string): HTMLElement {
    return styled('div', {
      position: 'fixed', display: 'none', boxSizing: 'border-box', border: `${border} ${ACCENT}`,
      background: 'rgba(11, 105, 255, 0.08)', borderRadius: '2px', pointerEvents: 'none',
    });
  }

  private listen(): void {
    const isOwn = (event: Event): boolean => event.composedPath().includes(this.host);

    const onMove = (event: MouseEvent): void => {
      if (this.picked || isOwn(event)) {
        return;
      }
      this.hovered = event.target instanceof Element ? event.target : null;
      this.place();
    };

    const onBlocked = (event: Event): void => {
      if (isOwn(event)) {
        return;
      }
      // The site's links, forms and handlers must not act while the marketer points at them.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.type === 'click' && event.target instanceof Element) {
        this.pick(event.target);
      }
    };

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.picked) {
          this.unpick();
        } else {
          this.cancel();
        }
      }
      if (event.key === 'ArrowUp' && this.picked) {
        event.preventDefault();
        this.toParent();
      }
    };

    const onViewport = (): void => this.place();

    this.win.addEventListener('mousemove', onMove, true);
    BLOCKED_EVENTS.forEach((type) => this.win.addEventListener(type, onBlocked, true));
    this.win.addEventListener('keydown', onKey, true);
    this.win.addEventListener('scroll', onViewport, { capture: true, passive: true });
    this.win.addEventListener('resize', onViewport);

    this.stops.push(() => {
      this.win.removeEventListener('mousemove', onMove, true);
      BLOCKED_EVENTS.forEach((type) => this.win.removeEventListener(type, onBlocked, true));
      this.win.removeEventListener('keydown', onKey, true);
      this.win.removeEventListener('scroll', onViewport, true);
      this.win.removeEventListener('resize', onViewport);
    });
  }

  private pick(element: Element): void {
    this.picked = element;
    this.similar = false;
    this.compute();
  }

  private unpick(): void {
    this.picked = null;
    this.result = null;
    this.render();
    this.place();
  }

  private toParent(): void {
    const parent = this.picked?.parentElement;
    if (parent && parent !== this.win.document.documentElement) {
      this.pick(parent);
    }
  }

  private compute(): void {
    const element = this.picked;
    if (!element) {
      return;
    }
    this.result = this.similar ? buildSimilarSelector(element) : buildSelector(element, this.request.mode);
    this.render();
    this.place();
  }

  private place(): void {
    const target = this.picked ?? this.hovered;
    this.position(this.hoverBox, target);

    const matches = this.picked && this.result && this.result.count > 1
      ? Array.from(this.win.document.querySelectorAll(this.result.selector)).filter((element) => element !== this.picked).slice(0, MAX_MATCH_BOXES)
      : [];
    while (this.matchBoxes.length < matches.length) {
      const box = this.box('1px dashed');
      this.matchBoxes.push(box);
      this.shadow.insertBefore(box, this.toolbar);
    }
    this.matchBoxes.forEach((box, index) => this.position(box, matches[index] ?? null));
  }

  private position(box: HTMLElement, element: Element | null): void {
    if (!element) {
      box.style.display = 'none';
      return;
    }
    const rect = element.getBoundingClientRect();
    Object.assign(box.style, {
      display: 'block', top: `${rect.top}px`, left: `${rect.left}px`, width: `${rect.width}px`, height: `${rect.height}px`,
    });
  }

  private render(): void {
    this.toolbar.replaceChildren();

    if (!this.picked) {
      this.toolbar.append(
        styled('div', { fontWeight: '600' }, 'Pushwoosh: click the element on the page'),
        styled('div', { opacity: '0.75' }, 'Links and buttons do not work while you pick. Esc to cancel.'),
      );
      this.toolbar.append(this.buttons([{ label: 'Cancel', onClick: () => this.cancel() }]));
      return;
    }

    const { result } = this;
    const code = styled('code', {
      display: 'block', margin: '6px 0', padding: '6px 8px', borderRadius: '4px', background: 'rgba(255, 255, 255, 0.1)',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all', userSelect: 'all',
    }, result?.selector ?? '');

    this.toolbar.append(styled('div', { fontWeight: '600' }, result ? this.matchesText(result) : this.noSelectorText()));
    if (result) {
      this.toolbar.append(code);
    }
    if (result && !this.connected) {
      this.toolbar.append(styled('div', { opacity: '0.75' }, 'The Control Panel is not connected: copy the selector and paste it there.'));
    }

    const buttons: Array<Button> = [{ label: 'Parent ↑', onClick: () => this.toParent() }];
    if (this.request.mode === 'click') {
      buttons.push({ label: this.similar ? 'Only this element' : 'All similar elements', onClick: () => this.toggleSimilar() });
    }
    buttons.push(
      { label: 'Copy', onClick: () => this.copy(), disabled: !result },
      { label: 'Pick another', onClick: () => this.unpick() },
      { label: 'Cancel', onClick: () => this.cancel() },
    );
    if (this.connected) {
      buttons.unshift({ label: 'Use this selector', onClick: () => this.submit(), primary: true, disabled: !result });
    }
    this.toolbar.append(this.buttons(buttons));
  }

  private matchesText(result: BuiltSelector): string {
    return result.count > 1 ? `Matches ${result.count} elements` : 'Matches this element only';
  }

  private noSelectorText(): string {
    return this.similar
      ? 'No class is shared with similar elements: pick "Only this element"'
      : 'This element has no id, class or attribute to anchor a block: add an id to it on your site, or pick its parent';
  }

  private buttons(buttons: Array<Button>): HTMLElement {
    const row = styled('div', { display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' });
    buttons.forEach(({ label, onClick, primary, disabled }) => {
      const button = styled('button', {
        padding: '6px 12px', border: '0', borderRadius: '4px', font: 'inherit', cursor: disabled ? 'default' : 'pointer',
        background: primary ? ACCENT : 'rgba(255, 255, 255, 0.15)', color: '#fff', opacity: disabled ? '0.5' : '1',
      }, label);
      button.type = 'button';
      button.disabled = !!disabled;
      button.addEventListener('click', onClick);
      row.append(button);
    });
    return row;
  }

  private toggleSimilar(): void {
    this.similar = !this.similar;
    this.compute();
  }

  private copy(): void {
    const selector = this.result?.selector;
    if (selector) {
      void this.win.navigator.clipboard?.writeText(selector).catch(() => undefined);
    }
  }

  private submit(): void {
    if (!this.result) {
      return;
    }
    this.post('selected', this.result.selector);
    this.finish('Sent to the Control Panel. You can close this tab.');
  }

  private cancel(): void {
    this.post('cancelled');
    this.finish(null);
  }

  /** Removes the overlay and gives the page its clicks back; the request stays for the next page. */
  public stop(): void {
    this.stops.forEach((stop) => stop());
    this.stops = [];
    this.host.remove();
  }

  private finish(note: string | null): void {
    endElementPickerRequest(this.win);
    this.stop();

    // A tab the panel opened closes itself; a browser that refuses gets a note instead.
    this.win.close();
    if (note && !this.win.closed) {
      const toast = styled('div', { ...PANEL_STYLE, zIndex: TOP_Z_INDEX }, note);
      this.win.document.documentElement.appendChild(toast);
      this.win.setTimeout(() => toast.remove(), 5000);
    }
  }
}
