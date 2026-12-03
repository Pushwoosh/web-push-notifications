import { PlatformChecker } from '../../modules/PlatformChecker/PlatformChecker';
import { Pushwoosh } from '../Pushwoosh';

type TFlush = (send: jest.Mock) => void;

const flushUsage = (sdk: Pushwoosh, send: jest.Mock) => (<{ sdkUsage: { flush: TFlush } }><unknown>sdk).sdkUsage.flush(send);

describe('Pushwoosh.platformChecker', () => {
  beforeEach(() => localStorage.clear());

  it('still returns the facade and counts the read as deprecated usage', () => {
    const sdk = new Pushwoosh();
    const send = jest.fn().mockResolvedValue(undefined);

    expect(sdk.platformChecker).toBeInstanceOf(PlatformChecker);
    flushUsage(sdk, send);

    expect(send.mock.calls[0][0].deprecated_apis).toEqual(['platformChecker']);
  });

  it('reports nothing when the site never reads it', () => {
    const sdk = new Pushwoosh();
    const send = jest.fn().mockResolvedValue(undefined);

    flushUsage(sdk, send);

    expect(send.mock.calls[0][0].deprecated_apis).toEqual([]);
  });
});
