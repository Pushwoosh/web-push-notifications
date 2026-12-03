import { type TFormFactor } from './PlatformChecker.types';

type TNavigatorWithHints = Pick<Navigator, 'userAgent'> & { userAgentData?: { mobile?: boolean } };

// The userAgentData hint wins where the browser has it; the user agent is the fallback.
export function getFormFactor(navigator: TNavigatorWithHints): TFormFactor {
  const mobile = navigator.userAgentData?.mobile;

  if (typeof mobile === 'boolean') {
    return mobile ? 'MOBILE' : 'DESKTOP';
  }

  return /Mobi|Android|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ? 'MOBILE' : 'DESKTOP';
}
