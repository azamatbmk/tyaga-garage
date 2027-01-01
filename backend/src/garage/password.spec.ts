import { hashPassword, verifyPassword } from './password.js';
import { sessionCookie, clearSessionCookie } from './session-cookie.js';

describe('session protection', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('rejects malformed or truncated stored hashes', () => {
    const hash = hashPassword('test-password');
    expect(verifyPassword('test-password', hash)).toBe(true);
    expect(verifyPassword('test-password', hash.slice(0, -1))).toBe(false);
    expect(verifyPassword('test-password', hash + '$extra')).toBe(false);
    expect(verifyPassword('test-password', 'scrypt$!$!')).toBe(false);
  });

  it('sets secure cookies for production, including logout', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(sessionCookie('test')).toContain('; Secure');
    expect(clearSessionCookie()).toContain('Max-Age=0; Secure');
  });
});
