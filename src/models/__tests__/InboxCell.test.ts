import { INBOX_MAX_CAROUSEL_SLIDES as MAX_CAROUSEL_SLIDES } from '@pushwoosh/websdk-common/inbox';

import {
  getButtons,
  getCustomData,
  getHeroUrl,
  getIconUrl,
  getValidSlides,
  parseUserData,
} from '../InboxCell';
import { type IInboxUserData } from '../InboxCell.types';

describe('parseUserData', () => {
  it('accepts the object form used by getInboxMessages', () => {
    expect(parseUserData({ u: { displayType: 'banner' } })).toEqual({ displayType: 'banner' });
  });

  it('accepts the JSON string form used on the push path', () => {
    expect(parseUserData({ u: '{"displayType":"carousel"}' })).toEqual({ displayType: 'carousel' });
  });

  it('returns an empty object for absent, malformed or non-object values', () => {
    expect(parseUserData({})).toEqual({});
    expect(parseUserData({ u: '' })).toEqual({});
    expect(parseUserData({ u: 'not json' })).toEqual({});
    expect(parseUserData({ u: 'null' })).toEqual({});
    expect(parseUserData({ u: 42 })).toEqual({});
  });
});

describe('getValidSlides', () => {
  it('drops slides with no image and maps wire names to public ones', () => {
    const slides = getValidSlides({
      carousel: [
        { image: 'https://cdn/1.jpg', title: 'One', url: 'https://shop/1' },
        { title: 'no image' },
        { image: 'https://cdn/2.jpg' },
      ],
    });

    expect(slides).toEqual([
      { imageUrl: 'https://cdn/1.jpg', caption: 'One', link: 'https://shop/1' },
      { imageUrl: 'https://cdn/2.jpg', caption: '', link: '' },
    ]);
  });

  it('drops a slide link that has no scheme, as the iOS SDK does', () => {
    const [slide] = getValidSlides({ carousel: [{ image: 'https://cdn/1.jpg', url: '/orders' }] });

    expect(slide.link).toBe('');
  });

  it('drops a slide link whose scheme runs script', () => {
    const urls = ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>alert(1)</script>'];

    urls.forEach((url) => {
      const [slide] = getValidSlides({ carousel: [{ image: 'https://cdn/1.jpg', url }] });

      expect(slide.link).toBe('');
    });
  });

  it('keeps a deep link scheme', () => {
    const [slide] = getValidSlides({ carousel: [{ image: 'https://cdn/1.jpg', url: 'myapp://orders/42' }] });

    expect(slide.link).toBe('myapp://orders/42');
  });

  it(`caps the carousel at ${MAX_CAROUSEL_SLIDES} slides, like the sending pipeline`, () => {
    const carousel = Array.from({ length: 9 }, (_item, index) => ({ image: `https://cdn/${index}.jpg` }));

    expect(getValidSlides({ carousel })).toHaveLength(MAX_CAROUSEL_SLIDES);
  });

  it('survives a missing or malformed carousel', () => {
    expect(getValidSlides({})).toEqual([]);
    expect(getValidSlides(<IInboxUserData><unknown>{ carousel: 'nope' })).toEqual([]);
  });
});

describe('getHeroUrl', () => {
  it('prefers action_params.b, the only hero source for web', () => {
    expect(getHeroUrl({ b: 'https://cdn/hero.jpg' }, { image: 'https://cdn/u.png' }, 'https://cdn/icon.png'))
      .toBe('https://cdn/hero.jpg');
  });

  it('falls back to the message image and then to the one inside u', () => {
    expect(getHeroUrl({}, {}, 'https://cdn/icon.png')).toBe('https://cdn/icon.png');
    expect(getHeroUrl({}, { image: 'https://cdn/u.png' }, '')).toBe('https://cdn/u.png');
    expect(getHeroUrl({}, {}, '')).toBe('');
  });
});

describe('getIconUrl', () => {
  it('takes the message image first and never the banner', () => {
    expect(getIconUrl({ image: 'https://cdn/u.png' }, 'https://cdn/icon.png')).toBe('https://cdn/icon.png');
    expect(getIconUrl({ image: 'https://cdn/u.png' }, '')).toBe('https://cdn/u.png');
    expect(getIconUrl({}, '')).toBe('');
  });
});

describe('getCustomData', () => {
  it('keeps campaign keys and strips the cell contract', () => {
    const userData: IInboxUserData = {
      displayType: 'carousel',
      carousel: [{ image: 'https://cdn/1.jpg' }],
      image: 'https://cdn/icon.png',
      buttons: [{ title: 'Go', action: 'open', url: 'https://shop' }],
      screen: 'orders',
      orderId: 42,
    };

    expect(getCustomData(userData)).toEqual({ screen: 'orders', orderId: 42 });
  });

  it('is empty when the campaign sent nothing of its own', () => {
    expect(getCustomData({ displayType: 'banner' })).toEqual({});
    expect(getCustomData({})).toEqual({});
  });
});

describe('getButtons', () => {
  const COPY = {
    id: '0', title: 'Copy code', text_color: '#FFFFFF', bg_color: '#0E72E5', action: 'copy', copy_text: 'WEEKEND20',
  };

  it('maps the wire contract to public buttons, by position', () => {
    const buttons = getButtons({
      buttons: [
        COPY,
        { id: '1', title: 'Shop', action: 'open', url: 'https://shop/sale' },
        { id: '2', title: 'Ping', action: 'custom', data: { screen: 'promo' } },
      ],
    });

    expect(buttons).toEqual([
      { id: '0', title: 'Copy code', textColor: '#FFFFFF', bgColor: '#0E72E5', borderColor: '', action: 'copy', url: '', copyText: 'WEEKEND20', data: {} },
      { id: '1', title: 'Shop', textColor: '', bgColor: '', borderColor: '', action: 'open', url: 'https://shop/sale', copyText: '', data: {} },
      { id: '2', title: 'Ping', textColor: '', bgColor: '', borderColor: '', action: 'custom', url: '', copyText: '', data: { screen: 'promo' } },
    ]);
  });

  it('reads the contract v9 fields: border color, web link and data with open or copy', () => {
    const [open, copy] = getButtons({
      buttons: [
        {
          id: '0', title: 'Later', text_color: '#0e72e5', border_color: '#0e72e5', action: 'open', url: 'app://later',
          urls: { ios: 'shop://later', web: 'https://shop.example/later' }, data: { remind: true },
        },
        { id: '1', title: 'Copy', action: 'copy', copy_text: 'X', data: { promo: 'X' }, border_color: 'blue' },
      ],
    });

    expect(open).toMatchObject({ borderColor: '#0E72E5', url: 'https://shop.example/later', data: { remind: true } });
    expect(copy).toMatchObject({ borderColor: '', data: { promo: 'X' } });
  });

  it('falls back to url when urls.web is missing or unsafe, and ignores urls on a legacy item', () => {
    const [noWeb, badWeb, legacy] = getButtons({
      buttons: [
        { id: '0', title: 'A', action: 'open', url: 'https://a.example', urls: { ios: 'shop://a' } },
        { id: '1', title: 'B', action: 'open', url: 'https://b.example', urls: { web: 'javascript:alert(1)' } },
        { title: 'C', url: 'https://c.example', urls: { web: 'https://web.example' }, border_color: '#000000' },
      ],
    });

    expect([noWeb.url, badWeb.url, legacy.url, legacy.borderColor]).toEqual(['https://a.example', 'https://b.example', 'https://c.example', '']);
  });

  it('reads buttons from both forms of u', () => {
    const raw = { buttons: [COPY] };

    expect(getButtons(parseUserData({ u: raw }))).toEqual(getButtons(parseUserData({ u: JSON.stringify(raw) })));
    expect(getButtons(parseUserData({ u: JSON.stringify(raw) }))[0].copyText).toBe('WEEKEND20');
  });

  it('keeps three at most and takes the id from the payload', () => {
    const buttons = getButtons({ buttons: [{ ...COPY, id: '2' }, { ...COPY, id: '0' }, { ...COPY, id: '1' }, COPY] });

    expect(buttons.map((button) => button.id)).toEqual(['2', '0', '1']);
  });

  it('drops unlabeled items before counting, as the mobile SDKs do', () => {
    const buttons = getButtons({
      buttons: [{ id: '0', title: '' }, { id: '1', title: '  ' }, { id: '2', title: 'C' }, { title: 'D' }, { title: 'E' }, { title: 'F' }],
    });

    expect(buttons.map((button) => [button.id, button.title])).toEqual([['2', 'C'], ['1', 'D'], ['2', 'E']]);
  });

  it('gives an item without a valid id its position among the kept ones', () => {
    const ids = getButtons({ buttons: [{ title: 'A', id: 1 }, { title: 'B', id: '5' }, { title: 'C', id: '01' }] })
      .map((button) => button.id);

    expect(ids).toEqual(['0', '1', '2']);
  });

  it('drops colors that are not #RRGGBB or #RRGGBBAA', () => {
    const [bad, alpha] = getButtons({
      buttons: [{ id: '0', title: 'A', text_color: 'red', bg_color: '#fff' }, { id: '1', title: 'B', text_color: '#00000080', bg_color: 'url(x)' }],
    });

    expect([bad.textColor, bad.bgColor, alpha.textColor, alpha.bgColor]).toEqual(['', '', '#00000080', '']);
  });

  it('upper-cases colors, as the mobile SDKs report them', () => {
    const [button] = getButtons({ buttons: [{ id: '0', title: 'A', text_color: '#ffffff', bg_color: '#0e72e5cc' }] });

    expect([button.textColor, button.bgColor]).toEqual(['#FFFFFF', '#0E72E5CC']);
  });

  it('ignores the colors of a legacy item without a valid id', () => {
    const [button] = getButtons({ buttons: [{ title: 'A', text_color: '#FFFFFF', bg_color: '#0E72E5' }] });

    expect([button.textColor, button.bgColor]).toEqual(['', '']);
  });

  it('opens a legacy {title, url} item', () => {
    expect(getButtons({ buttons: [{ title: 'Read', url: 'myapp://orders' }] })[0])
      .toMatchObject({ action: 'open', url: 'myapp://orders' });
  });

  it('opens a legacy item with a url whatever its action, and hands one without a url to the site', () => {
    const [copy, custom] = getButtons({
      buttons: [{ title: 'A', action: 'copy', url: 'https://shop/sale' }, { title: 'B', action: 'custom', data: { x: 1 } }],
    });

    expect(copy).toMatchObject({ action: 'open', url: 'https://shop/sale' });
    expect(custom).toMatchObject({ action: 'custom', data: { action: 'custom', data: { x: 1 } } });
  });

  it('hands a legacy markRead with a url to the site, not to the url', () => {
    expect(getButtons({ buttons: [{ title: 'Done', action: 'markRead', url: 'https://shop' }] })[0])
      .toMatchObject({ action: 'custom', data: { action: 'markRead', url: 'https://shop' } });
  });

  it('hands a mobile-only or unknown action to the site with the rest of the item', () => {
    const [dismiss, future] = getButtons({
      buttons: [{ id: '0', title: 'Close', action: 'dismiss' }, { title: 'Later', action: 'snooze', minutes: 30 }],
    });

    expect(dismiss).toMatchObject({ action: 'custom', data: { action: 'dismiss' } });
    expect(future).toMatchObject({ action: 'custom', data: { action: 'snooze', minutes: 30 } });
  });

  it('drops a url whose scheme runs script or that has no scheme', () => {
    const urls = [
      'javascript:alert(1)', ' java\tscript:alert(1)', 'data:text/html,x', 'vbscript:x', 'file:///etc/passwd', '/relative',
      'intent://scan/#Intent;scheme=zxing;end', ' in\ttent://x',
    ];

    urls.forEach((url) => {
      expect(getButtons({ buttons: [{ title: 'Go', action: 'open', url }] })[0].url).toBe('');
    });
  });

  it('survives missing, malformed and non-object items', () => {
    expect(getButtons({})).toEqual([]);
    expect(getButtons({ buttons: 'nope' })).toEqual([]);
    expect(getButtons({ buttons: [null, 'x', { title: 'Go' }] }).map((button) => [button.id, button.title])).toEqual([['0', 'Go']]);
  });
});
