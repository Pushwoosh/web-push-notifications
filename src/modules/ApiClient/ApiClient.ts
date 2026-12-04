import { ApiRequestError } from './ApiClient.errors';
import { type TMethod, type IMapRequest, type IMapResponse } from './ApiClient.types';
import { getGlobal } from '../../core/functions';
import { Logger } from '../../core/logger';
import { Data } from '../Data/Data';

// keepalive lets a request outlive the page, but only once fetch has started: onSent tells the caller it has.
export type IRequestInit = { keepalive?: boolean; onSent?: () => void };

export class ApiClient {
  private readonly data: Data;
  private readonly logger: typeof Logger;

  constructor(
    data: Data = new Data(),
    logger: typeof Logger = Logger,
  ) {
    this.data = data;
    this.logger = logger;
  }

  public checkDevice(options: IMapRequest['checkDevice']): Promise<IMapResponse['checkDevice']> {
    return this.createRequest('checkDevice', options);
  }

  public getConfig(options: IMapRequest['getConfig']): Promise<IMapResponse['getConfig']> {
    return this.createRequest('getConfig', options);
  }

  public getPopupForms(options: IMapRequest['getPopupForms']): Promise<IMapResponse['getPopupForms']> {
    return this.createRequest('getPopupForms', options);
  }

  public getPopupFormContent(options: IMapRequest['getPopupFormContent']): Promise<IMapResponse['getPopupFormContent']> {
    return this.createRequest('getPopupFormContent', options);
  }

  public recordPopupFormEvent(options: IMapRequest['recordPopupFormEvent']): Promise<IMapResponse['recordPopupFormEvent']> {
    return this.createRequest('recordPopupFormEvent', options);
  }

  public submitPopupForm(options: IMapRequest['submitPopupForm']): Promise<IMapResponse['submitPopupForm']> {
    return this.createRequest('submitPopupForm', options);
  }

  public getWebPlacements(options: IMapRequest['getWebPlacements']): Promise<IMapResponse['getWebPlacements']> {
    return this.createRequest('getWebPlacements', options);
  }

  public trackWebPlacement(options: IMapRequest['trackWebPlacement']): Promise<IMapResponse['trackWebPlacement']> {
    return this.createRequest('trackWebPlacement', options);
  }

  public applicationOpen(options: IMapRequest['applicationOpen']): Promise<IMapResponse['applicationOpen']> {
    return this.createRequest('applicationOpen', options);
  }

  public registerDevice(options: IMapRequest['registerDevice']): Promise<IMapResponse['registerDevice']> {
    return this.createRequest('registerDevice', options);
  }

  public unregisterDevice(options: IMapRequest['unregisterDevice']): Promise<IMapResponse['unregisterDevice']> {
    return this.createRequest('unregisterDevice', options);
  }

  public deleteDevice(options: IMapRequest['deleteDevice']): Promise<IMapResponse['deleteDevice']> {
    return this.createRequest('deleteDevice', options);
  }

  public messageDeliveryEvent(options: IMapRequest['messageDeliveryEvent']): Promise<IMapResponse['messageDeliveryEvent']> {
    return this.createRequest('messageDeliveryEvent', options);
  }

  public pushStat(options: IMapRequest['pushStat']): Promise<IMapResponse['pushStat']> {
    return this.createRequest('pushStat', options);
  }

  public setTags(options: IMapRequest['setTags']): Promise<IMapResponse['setTags']> {
    return this.createRequest('setTags', options);
  }

  public getTags(options: IMapRequest['getTags']): Promise<IMapResponse['getTags']> {
    return this.createRequest('getTags', options);
  }

  public registerUser(options: IMapRequest['registerUser']): Promise<IMapResponse['registerUser']> {
    return this.createRequest('registerUser', options);
  }

  public registerEmail(options: IMapRequest['registerEmail']): Promise<IMapResponse['registerEmail']> {
    return this.createRequest('registerEmail', options);
  }

  public registerEmailUser(options: IMapRequest['registerEmailUser']): Promise<IMapResponse['registerEmailUser']> {
    return this.createRequest('registerEmailUser', options);
  }

  public setEmailTags(options: IMapRequest['setEmailTags']): Promise<IMapResponse['setEmailTags']> {
    return this.createRequest('setEmailTags', options);
  }

  public postEvent(options: IMapRequest['postEvent'], init?: IRequestInit): Promise<IMapResponse['postEvent']> {
    return this.createRequest('postEvent', options, init);
  }

  public getInboxMessages(options: IMapRequest['getInboxMessages']): Promise<IMapResponse['getInboxMessages']> {
    return this.createRequest('getInboxMessages', options);
  }

  public inboxStatus(options: IMapRequest['inboxStatus'], init?: IRequestInit): Promise<IMapResponse['inboxStatus']> {
    return this.createRequest('inboxStatus', options, init);
  }

  public multiRegisterDevice(options: IMapRequest['multiRegisterDevice']): Promise<IMapResponse['multiRegisterDevice']> {
    return this.createRequest('multiRegisterDevice', options);
  }

  public sdkUsage(options: IMapRequest['sdkUsage'], init?: IRequestInit): Promise<IMapResponse['sdkUsage']> {
    return this.createRequest('sdkUsage', options, init);
  }

  private async createRequest<T extends TMethod>(
    methodName: T,
    request: IMapRequest[T],
    init: IRequestInit = {},
  ): Promise<IMapResponse[T]> {
    const entrypoint = await this.data.getApiEntrypoint();
    const apiToken = await this.data.getApiToken();
    const url = entrypoint + methodName;

    const authRequestOptions = apiToken ? {
      headers: {
        Authorization: `Token ${apiToken}`,
        'Content-Type': 'text/plain;charset=UTF-8',
        Origin: getGlobal().location.origin,
      },
      credentials: 'include' as RequestCredentials,
    } : {};

    const sending = fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=UTF-8',
      },
      body: JSON.stringify({
        request,
      }),
      ...authRequestOptions,
      keepalive: init.keepalive,
    });
    init.onSent?.();
    const response = await sending;

    const result = await this.checkResponse(response);

    // reset api entrypoint if need
    if (result.base_url) {
      await this.data.setApiEntrypoint(result.base_url);
    }

    await this.logger.write(
      'apirequest',
      `${methodName} call with arguments: ${JSON.stringify(request)} to Pushwoosh has been successful. Result: ${JSON.stringify(result.response)}`,
    );

    return result.response as IMapResponse[T];
  }

  private async checkResponse(response: Response): Promise<any> {
    if (response.status !== 200) {
      let errorMessage = `status: ${response.status}. statusText: ${response.statusText}.`;
      let statusCode: number | undefined;

      try {
        const json = await response.json();

        // An application-level code arrives here too: the relaxed API answers
        // a rejected application code with HTTP 400 and status_code 210.
        if (json && typeof json.status_code === 'number') {
          statusCode = json.status_code;
        }

        if (json && json.status_message) {
          errorMessage += ` status_code: ${json.status_code}. status_message: ${json.status_message}.`;
        }
      } catch (_e) { /* empty */ }

      throw new ApiRequestError(errorMessage, statusCode);
    }

    const data = await response.json();

    if (data.status_code !== 200) {
      throw new ApiRequestError(
        `Error code: ${data.status_code}. Error text: ${data.status_message}`,
        typeof data.status_code === 'number' ? data.status_code : undefined,
      );
    }

    return data;
  }
}
