import { parseTrustProxy } from './trust-proxy.js';

describe('parseTrustProxy', () => {
  it('trusts nobody by default', () => {
    expect(parseTrustProxy('')).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy(' None ')).toBe(false);
  });

  it('accepts a hop count from 1 to 10', () => {
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('10')).toBe(10);
    expect(parseTrustProxy('0')).toBeNull();
    expect(parseTrustProxy('11')).toBeNull();
  });

  it('accepts addresses, ranges and Express keywords', () => {
    expect(parseTrustProxy('loopback')).toEqual(['loopback']);
    expect(parseTrustProxy('10.0.0.0/8, 192.168.1.5,fd00::/8, ::1')).toEqual([
      '10.0.0.0/8',
      '192.168.1.5',
      'fd00::/8',
      '::1',
    ]);
  });

  it('refuses trusting everyone and anything that is not an address', () => {
    expect(parseTrustProxy('true')).toBeNull();
    expect(parseTrustProxy('*')).toBeNull();
    expect(parseTrustProxy('localhost')).toBeNull();
    expect(parseTrustProxy('10.0.0.0/33')).toBeNull();
    expect(parseTrustProxy('::1/129')).toBeNull();
    expect(parseTrustProxy('10.0.0.1/8/2')).toBeNull();
    expect(parseTrustProxy('loopback,')).toBeNull();
  });
});
