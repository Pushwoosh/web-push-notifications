import { v4 } from '../../core/functions';

const PROBE_COOKIE = 'pw_root_domain_probe';

// `example.co.uk` for `shop.example.co.uk`, but the host itself on a shared hosting like `shop.vercel.app`:
// sites there belong to different owners. Null where no cookie spans subdomains.
export function findRootDomain(hostname: string): string | null {
  const labels = hostname.split('.');

  if (labels.length < 2 || /^[\d.]+$/.test(hostname) || hostname.includes(':')) {
    return null;
  }

  // The browser refuses a cookie on a public suffix, so it knows the suffix list we would otherwise ship.
  for (let start = labels.length - 2; start >= 0; start--) {
    const candidate = labels.slice(start).join('.');
    const value = v4();

    document.cookie = `${PROBE_COOKIE}=${value}; domain=${candidate}; path=/; SameSite=Lax`;

    if (document.cookie.split('; ').includes(`${PROBE_COOKIE}=${value}`)) {
      document.cookie = `${PROBE_COOKIE}=; domain=${candidate}; path=/; max-age=0; SameSite=Lax`;

      return candidate;
    }
  }

  return null;
}
