const WWW = /^www\./;

/** Only the listed host itself and its `www.` form: neither its subdomains nor its root domain. */
export function isExcludedSite(hostname: string, excludedSites: unknown): boolean {
  if (!Array.isArray(excludedSites)) {
    return false;
  }

  const site = hostname.toLowerCase().replace(WWW, '');

  return excludedSites.some((excluded) => typeof excluded === 'string' && excluded.toLowerCase().replace(WWW, '') === site);
}
