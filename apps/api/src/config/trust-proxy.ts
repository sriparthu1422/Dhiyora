import { isIP } from 'node:net';

/**
 * Which proxies in front of the API may say who the client is (`X-Forwarded-For`). Passed to
 * Express's `trust proxy`: `false` trusts nobody (the client is the address that connected), a
 * number trusts that many proxy hops, a list trusts those addresses, ranges and Express keywords.
 */
export type TrustProxy = false | number | string[];

const KEYWORDS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** `10.0.0.1`, `10.0.0.0/8`, `::1` or `fd00::/8`. */
function isAddressOrRange(value: string): boolean {
  const [address = '', prefix, extra] = value.split('/');
  const version = isIP(address);
  if (version === 0 || extra !== undefined) return false;
  if (prefix === undefined) return true;
  if (!/^\d{1,3}$/.test(prefix)) return false;
  return Number(prefix) <= (version === 4 ? 32 : 128);
}

/**
 * Reads `TRUST_PROXY`: `false` (or `none`), a hop count from 1 to 10, or a comma-separated list
 * of addresses, ranges and the keywords `loopback`, `linklocal` and `uniquelocal`. Returns null
 * for anything else. `true` (trust every proxy) is refused: any client could then choose its
 * own address and get around per-address rate limits.
 */
export function parseTrustProxy(raw: string): TrustProxy | null {
  const value = raw.trim().toLowerCase();
  if (value === '' || value === 'false' || value === 'none') return false;
  if (/^\d+$/.test(value)) {
    const hops = Number(value);
    return hops >= 1 && hops <= 10 ? hops : null;
  }
  const entries = value.split(',').map((entry) => entry.trim());
  return entries.every((entry) => KEYWORDS.has(entry) || isAddressOrRange(entry)) ? entries : null;
}
