import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

const DB = { DATABASE_URL: 'postgres://x' };

describe('loadConfig', () => {
  it('uses defaults when only DATABASE_URL is set', () => {
    const c = loadConfig(DB);
    expect(c.PORT).toBe(3000);
    // Safe when nobody sets it (D-264).
    expect(c.COOKIE_SECURE).toBe(true);
    expect(loadConfig({ ...DB, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
    expect(c.ALLOWED_ORIGINS).toContain('http://localhost:5173');
  });

  it('requires DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });

  it('turns PORT into a number and rejects nonsense', () => {
    expect(loadConfig({ ...DB, PORT: '8080' }).PORT).toBe(8080);
    expect(() => loadConfig({ ...DB, PORT: 'abc' })).toThrow();
  });

  it('splits ALLOWED_ORIGINS on commas', () => {
    expect(
      loadConfig({ ...DB, ALLOWED_ORIGINS: 'https://a.dev, https://b.dev' }).ALLOWED_ORIGINS,
    ).toEqual(['https://a.dev', 'https://b.dev']);
  });
});
