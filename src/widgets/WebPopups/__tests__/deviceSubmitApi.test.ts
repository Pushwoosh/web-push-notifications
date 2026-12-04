import { type WebPopupFormValues } from '@pushwoosh/websdk-common/web-popups';

import { type Logger } from '../../../core/logger';
import { type EventBus } from '../../../core/modules/EventBus';
import { type Pushwoosh } from '../../../core/Pushwoosh';
import { Api } from '../../../modules/Api/Api';
import { ApiClient } from '../../../modules/ApiClient/ApiClient';
import { type Data } from '../../../modules/Data/Data';
import { createFormValuesSubmitHandler, createSubscribeHandler } from '../deviceSubmitApi';

const ENTRYPOINT = 'https://api.example.com/json/1.3/';

const VALUES: WebPopupFormValues = { email: 'visitor@example.com', tags: { City: 'Berlin' }, policyAccepted: true };

function buildData(): Data {
  return <Data><unknown>{
    getApiEntrypoint: jest.fn().mockResolvedValue(ENTRYPOINT),
    setApiEntrypoint: jest.fn().mockResolvedValue(undefined),
    getApiToken: jest.fn().mockResolvedValue(''),
    getApplicationCode: jest.fn().mockResolvedValue('AAAAA-BBBBB'),
    getHwid: jest.fn().mockResolvedValue('visitor-hwid'),
    getUserId: jest.fn().mockResolvedValue(''),
    getDeviceModel: jest.fn().mockResolvedValue('Chrome 153'),
    getDeviceType: jest.fn().mockResolvedValue(11),
    getLanguage: jest.fn().mockResolvedValue('en'),
    getSdkVersion: jest.fn().mockResolvedValue('3.97.0'),
  };
}

function submitterFor(campaignCode: string, isCommunicationDisabled = false) {
  const data = buildData();
  const apiClient = new ApiClient(data, <typeof Logger><unknown>{ write: jest.fn() });
  const api = new Api(<EventBus><unknown>{ dispatchEvent: jest.fn() }, data, apiClient, () => isCommunicationDisabled);

  return createFormValuesSubmitHandler(<Pushwoosh><unknown>{ api }, campaignCode);
}

// jsdom has no fetch Response; ApiClient reads only status, statusText and json().
function reply(status: number, body?: unknown): Response {
  return <Response><unknown>{
    status,
    statusText: '',
    json: async () => {
      if (body === undefined) {
        throw new SyntaxError('Unexpected end of JSON input');
      }
      return body;
    },
  };
}

const envelope = (response: unknown): Response => reply(200, { status_code: 200, status_message: 'OK', response });

const originalFetch = globalThis.fetch;
let fetchMock: jest.Mock;

beforeEach(() => {
  fetchMock = jest.fn();
  globalThis.fetch = fetchMock;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('createFormValuesSubmitHandler', () => {
  it('sends the values under the campaign code with the visitor hwid and opens Success on OK', async () => {
    fetchMock.mockResolvedValue(envelope({ result: 'OK' }));

    await expect(submitterFor('CAMPAIGN-1')(VALUES)).resolves.toBe('ok');

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${ENTRYPOINT}submitPopupForm`);
    expect(JSON.parse(init.body).request).toMatchObject({
      application: 'AAAAA-BBBBB',
      hwid: 'visitor-hwid',
      device_type: 11,
      code: 'CAMPAIGN-1',
      email: 'visitor@example.com',
      tags: { City: 'Berlin' },
      policy_accepted: true,
    });
  });

  it('reports an invalid email', async () => {
    fetchMock.mockResolvedValue(envelope({ result: 'INVALID_EMAIL' }));

    await expect(submitterFor('CAMPAIGN-1')(VALUES)).resolves.toBe('invalid-email');
  });

  it.each([
    ['the campaign is not active or not a form', () => reply(200, { status_code: 210, status_message: 'failed precondition' })],
    ['the relaxed API refuses the request', () => reply(400, { status_code: 210, status_message: 'invalid argument' })],
    ['the campaign does not exist', () => reply(404)],
    ['the server fails', () => reply(500, {})],
    ['the result is unknown', () => envelope({ result: 'UNSPECIFIED' })],
  ])('rejects when %s', async (_case, response) => {
    fetchMock.mockResolvedValue(response());

    await expect(submitterFor('CAMPAIGN-1')(VALUES)).rejects.toThrow();
  });

  it('rejects when the network is down', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(submitterFor('CAMPAIGN-1')(VALUES)).rejects.toThrow('Failed to fetch');
  });

  it('sends nothing while communication is disabled', async () => {
    await expect(submitterFor('CAMPAIGN-1', true)(VALUES)).rejects.toThrow('Communication is disabled');

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('createSubscribeHandler', () => {
  type Permission = 'default' | 'granted' | 'denied';

  function subscriberPw({ before, after, hadToken = false, registers = true, subscribeFails = false }: {
    before: Permission; after: Permission; hadToken?: boolean | Error; registers?: boolean; subscribeFails?: boolean;
  }) {
    let permission = before;
    const pw = {
      driver: { getPermission: () => permission },
      isDeviceRegistered: jest.fn(() => registers),
      subscribe: jest.fn(async () => {
        permission = after;
        if (subscribeFails) {
          throw new Error('registerDevice failed');
        }
      }),
      api: {
        checkDeviceSubscribeForPushNotifications: jest.fn(() => (
          hadToken instanceof Error ? Promise.reject(hadToken) : Promise.resolve(hadToken)
        )),
        recordPopupFormEvent: jest.fn().mockResolvedValue({}),
      },
    };

    return pw;
  }

  const run = async (pw: ReturnType<typeof subscriberPw>, code?: string) => (
    createSubscribeHandler(<Pushwoosh><unknown>pw, code)()
  );

  it('counts a new subscriber who granted the prompt', async () => {
    const pw = subscriberPw({ before: 'default', after: 'granted' });

    expect(await run(pw, 'CAMPAIGN-1')).toBe('granted');
    expect(pw.api.recordPopupFormEvent).toHaveBeenCalledWith('CAMPAIGN-1', 4);
    // The prompt must stay in the click's task: no server check before it.
    expect(pw.api.checkDeviceSubscribeForPushNotifications).not.toHaveBeenCalled();
  });

  it('counts a visitor who unsubscribed by hand and came back by the button', async () => {
    const pw = subscriberPw({ before: 'granted', after: 'granted', hadToken: false });

    await run(pw, 'CAMPAIGN-1');

    expect(pw.api.checkDeviceSubscribeForPushNotifications).toHaveBeenCalledWith(false);
    expect(pw.api.recordPopupFormEvent).toHaveBeenCalledWith('CAMPAIGN-1', 4);
  });

  it.each([
    ['an existing subscriber', { before: 'granted', after: 'granted', hadToken: true }],
    ['a failed token check', { before: 'granted', after: 'granted', hadToken: new Error('offline') }],
    ['a dismissed prompt', { before: 'default', after: 'default' }],
    ['a refusal', { before: 'default', after: 'denied' }],
    ['a blocked permission', { before: 'denied', after: 'denied' }],
    ['a failed registration', { before: 'default', after: 'granted', subscribeFails: true }],
    ['a device left unregistered', { before: 'default', after: 'granted', registers: false }],
  ] as const)('does not count %s', async (_, state) => {
    const pw = subscriberPw(state);

    await run(pw, 'CAMPAIGN-1');

    expect(pw.api.recordPopupFormEvent).not.toHaveBeenCalled();
  });

  it('does not count without a campaign code', async () => {
    const pw = subscriberPw({ before: 'default', after: 'granted' });

    expect(await run(pw)).toBe('granted');
    expect(pw.api.recordPopupFormEvent).not.toHaveBeenCalled();
  });

  it('still answers granted to the popup when the registration fails', async () => {
    const pw = subscriberPw({ before: 'default', after: 'granted', subscribeFails: true });

    expect(await run(pw, 'CAMPAIGN-1')).toBe('granted');
  });
});
