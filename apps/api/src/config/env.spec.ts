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
      RATE_LIMIT_PER_MINUTE: 300,
      TRUST_PROXY: false,
      STORAGE_DRIVER: 'local',
      LOCAL_STORAGE_DIR: '.storage',
      REDIS_URL: 'redis://localhost:6379',
    });
  });

  it('accepts redis:// and rediss:// URLs only for REDIS_URL (S10-7)', () => {
    expect(validateEnv({ ...base, REDIS_URL: 'rediss://cache.example:6380' }).REDIS_URL).toBe(
      'rediss://cache.example:6380',
    );
    expect(() => validateEnv({ ...base, REDIS_URL: 'http://localhost:6379' })).toThrow(/REDIS_URL/);
  });

  it('takes the default rate limit from RATE_LIMIT_PER_MINUTE within sensible bounds', () => {
    expect(validateEnv({ ...base, RATE_LIMIT_PER_MINUTE: '5000' }).RATE_LIMIT_PER_MINUTE).toBe(
      5000,
    );
    expect(() => validateEnv({ ...base, RATE_LIMIT_PER_MINUTE: '0' })).toThrow();
    expect(() => validateEnv({ ...base, RATE_LIMIT_PER_MINUTE: 'lots' })).toThrow();
  });

  it('trusts no proxy unless TRUST_PROXY names one, and refuses trusting everyone', () => {
    expect(validateEnv({ ...base, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(validateEnv({ ...base, TRUST_PROXY: 'loopback,10.0.0.0/8' }).TRUST_PROXY).toEqual([
      'loopback',
      '10.0.0.0/8',
    ]);
    expect(() => validateEnv({ ...base, TRUST_PROXY: 'true' })).toThrow(/TRUST_PROXY/);
    expect(() => validateEnv({ ...base, TRUST_PROXY: 'my-proxy' })).toThrow(/TRUST_PROXY/);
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

  it('requires Google Cloud Storage in production and a bucket for the gcs driver (S7-1)', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production' })).toThrow(
      /STORAGE_DRIVER must be gcs in production/,
    );
    expect(() => validateEnv({ ...base, STORAGE_DRIVER: 'gcs' })).toThrow(/GCS_BUCKET is required/);
    expect(
      validateEnv({
        ...base,
        NODE_ENV: 'production',
        STORAGE_DRIVER: 'gcs',
        GCS_BUCKET: 'dhiyora-files',
      }).GCS_BUCKET,
    ).toBe('dhiyora-files');
    // Empty values copied from .env.example mean "not set".
    const blank = validateEnv({
      ...base,
      STORAGE_SIGNING_SECRET: '',
      GCS_BUCKET: '',
      GCS_PROJECT_ID: '',
    });
    expect(blank.GCS_BUCKET).toBeUndefined();
    expect(blank.STORAGE_SIGNING_SECRET).toBeUndefined();
    expect(() => validateEnv({ ...base, STORAGE_SIGNING_SECRET: 'short' })).toThrow(
      /STORAGE_SIGNING_SECRET/,
    );
  });
});
