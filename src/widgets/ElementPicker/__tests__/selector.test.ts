import { buildSelector, buildSimilarSelector, isStableToken } from '../selector';

function mount(html: string): void {
  document.body.innerHTML = html;
}

function el(selector: string): Element {
  return document.querySelector(selector)!;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('stable tokens', () => {
  it.each(['promo', 'get-discount', 'header__cta', 'btn-primary'])('keeps %s', (token) => {
    expect(isStableToken(token)).toBe(true);
  });

  it.each([':r1:', 'ember1234', 'css-1x2y3z', 'sc-bdVaJa', 'button_a1B2c', '3col', 'a1b2c3d4e5', 'md:flex', 'w-[10px]'])('drops %s', (token) => {
    expect(isStableToken(token)).toBe(false);
  });
});

describe('buildSelector', () => {
  it('prefers a stable id', () => {
    mount('<header><a id="promo" class="btn" href="/sale">Sale</a></header>');

    expect(buildSelector(el('a'), 'click')).toEqual({ selector: '#promo', count: 1 });
  });

  it('skips a generated id for a test attribute', () => {
    mount('<button id=":r3:" data-testid="get-discount">Get</button><button>Other</button>');

    expect(buildSelector(el('button'), 'click')?.selector).toBe('[data-testid="get-discount"]');
  });

  it('uses the link target and a unique class', () => {
    mount('<nav><a href="/sale">Sale</a><a href="/new">New</a></nav><div class="gift-icon"></div><div class="other"></div>');

    expect(buildSelector(el('a[href="/sale"]'), 'click')?.selector).toBe('a[href="/sale"]');
    expect(buildSelector(el('.gift-icon'), 'click')?.selector).toBe('div.gift-icon');
  });

  it('builds the shortest unique path when the element has nothing unique', () => {
    mount('<div id="header"><ul><li><span>a</span></li><li><span>b</span></li></ul></div><span>c</span>');
    const target = document.querySelectorAll('#header span')[1];
    const result = buildSelector(target, 'click');

    expect(result?.selector).toBe('li:nth-of-type(2) > span');
    expect(document.querySelectorAll(result!.selector)).toEqual(expect.objectContaining({ length: 1, 0: target }));
  });

  it('keeps an inline target to one simple compound selector', () => {
    mount('<section><div class="slot"></div></section><a href="/x" class="cta x">x</a><a href="/x">y</a><div></div>');

    expect(buildSelector(el('.slot'), 'embedded')?.selector).toBe('div.slot');
    expect(buildSelector(el('section'), 'embedded')).toBeNull();
    expect(buildSelector(el('a.cta'), 'embedded')?.selector).toBe('a.cta');
  });
});

describe('buildSimilarSelector', () => {
  it('finds the class shared with look-alikes', () => {
    mount('<button class="add-to-cart" id="a1">A</button><button class="add-to-cart">B</button><button class="other">C</button>');

    expect(buildSimilarSelector(el('#a1'))).toEqual({ selector: 'button.add-to-cart', count: 2 });
  });

  it('returns null when no class is shared', () => {
    mount('<button class="unique">A</button><button>B</button>');

    expect(buildSimilarSelector(el('.unique'))).toBeNull();
  });
});

describe('buildSelector path anchoring', () => {
  it('stops at an ancestor with an id when the steps alone are ambiguous', () => {
    mount('<div id="header"><p><span>a</span></p></div><div><p><span>b</span></p></div>');

    expect(buildSelector(el('#header span'), 'click')?.selector).toBe('#header > p > span');
  });
});

describe('SVG elements', () => {
  it('keeps the case of SVG tags so the selector matches', () => {
    mount('<svg><defs><linearGradient class="brand"></linearGradient><linearGradient></linearGradient></defs></svg>');
    const result = buildSelector(document.querySelector('.brand')!, 'click');

    expect(result?.selector).toBe('linearGradient.brand');
    expect(document.querySelector(result!.selector)).toBe(document.querySelector('.brand'));
  });
});
