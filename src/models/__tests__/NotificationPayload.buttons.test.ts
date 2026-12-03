import { type Data } from '../../modules/Data/Data';
import NotificationPayload from '../NotificationPayload';

const data = <Data><unknown>{
  getDefaultNotificationImage: jest.fn().mockResolvedValue('icon.png'),
  getDefaultNotificationTitle: jest.fn().mockResolvedValue('Title'),
};

describe('notification buttons', () => {
  it('uses the button id as the action, so a tap reports which button it was', async () => {
    const payload = new NotificationPayload({
      body: 'Sale',
      buttons: '[{"id":"buy","title":"Buy","url":"https://shop.com"},{"title":"Later","url":"https://shop.com/later"}]',
    }, data);

    const { actions } = await payload.getShowNotificationOptions();

    expect(actions).toEqual([
      { id: 'buy', title: 'Buy', url: 'https://shop.com', action: 'buy' },
      { title: 'Later', url: 'https://shop.com/later', action: 'action-1' },
    ]);
  });
});
