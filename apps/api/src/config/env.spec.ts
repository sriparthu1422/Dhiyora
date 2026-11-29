import { validateEnv } from './env.js';

describe('validateEnv', () => {
  const base = {
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/db',
    GOOGLE_CLIENT_ID: '123456789012-abcdef123.apps.googleusercontent.com',
  };

  it('applies defaults for optional values', () => {
    expect(validateEnv(base)).toEqual({
      NODE_ENV: 'development',
      API_PORT: 4000,
      WEB_ORIGIN: 'http://localhost:3000',
      DATABASE_URL: base.DATABASE_URL,
      GOOGLE_CLIENT_ID: base.GOOGLE_CLIENT_ID,
      SESSION_TTL_HOURS: 168,
      AUTH_TEST_MODE: false,
    });
  });

  it('coerces API_PORT from a string', () => {
    expect(validateEnv({ ...base, API_PORT: '5000' }).API_PORT).toBe(5000);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => validateEnv({ GOOGLE_CLIENT_ID: base.GOOGLE_CLIENT_ID })).toThrow(/DATABASE_URL/);
  });

  it('rejects a non-PostgreSQL DATABASE_URL', () => {
    expect(() => validateEnv({ ...base, DATABASE_URL: 'mysql://localhost/db' })).toThrow(
      /PostgreSQL/,
    );
  });

  it('rejects an unknown NODE_ENV', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });

  it('rejects a missing or malformed GOOGLE_CLIENT_ID', () => {
    expect(() => validateEnv({ DATABASE_URL: base.DATABASE_URL })).toThrow(/GOOGLE_CLIENT_ID/);
    expect(() => validateEnv({ ...base, GOOGLE_CLIENT_ID: 'my-client' })).toThrow(
      /GOOGLE_CLIENT_ID/,
    );
  });

  it('parses AUTH_TEST_MODE from a string', () => {
    expect(validateEnv({ ...base, AUTH_TEST_MODE: 'true' }).AUTH_TEST_MODE).toBe(true);
    expect(validateEnv({ ...base, AUTH_TEST_MODE: 'false' }).AUTH_TEST_MODE).toBe(false);
  });

  it('refuses AUTH_TEST_MODE in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', AUTH_TEST_MODE: 'true' })).toThrow(
      /AUTH_TEST_MODE must not be enabled in production/,
    );
  });

  it('bounds SESSION_TTL_HOURS', () => {
    expect(validateEnv({ ...base, SESSION_TTL_HOURS: '12' }).SESSION_TTL_HOURS).toBe(12);
    expect(() => validateEnv({ ...base, SESSION_TTL_HOURS: '0' })).toThrow(/SESSION_TTL_HOURS/);
  });
});
