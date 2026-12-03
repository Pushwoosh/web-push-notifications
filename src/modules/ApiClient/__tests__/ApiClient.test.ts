import { type Data } from '../../Data/Data';
import { ApiClient } from '../ApiClient';

const data = <Data><unknown>{
  getApiEntrypoint: jest.fn().mockResolvedValue('https://api.example/json/1.3/'),
  getApiToken: jest.fn().mockResolvedValue(''),
};
const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('ApiClient request init', () => {
  it('reports a keepalive request as sent once fetch has started, before its answer', async () => {
    const fetchMock = jest.fn().mockReturnValue(new Promise(() => undefined));
    globalThis.fetch = fetchMock;
    const onSent = jest.fn();

    void new ApiClient(data).inboxStatus(<never>{ inbox_code: '777', status: 6 }, { keepalive: true, onSent });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(fetchMock).toHaveBeenCalledWith('https://api.example/json/1.3/inboxStatus', expect.objectContaining({ keepalive: true }));
    expect(onSent).toHaveBeenCalledTimes(1);
  });
});
