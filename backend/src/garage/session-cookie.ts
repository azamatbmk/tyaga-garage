export const SESSION_COOKIE = 'tyaga_session';
export const SESSION_MAX_AGE_SEC = 60 * 60 * 12;

export function sessionCookie(id: string, maxAge = SESSION_MAX_AGE_SEC) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${id}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearSessionCookie() {
  return sessionCookie('', 0);
}

export function readSessionId(cookieHeader: string | undefined) {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const trimmed = part.trim();
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    if (trimmed.slice(0, eq) !== SESSION_COOKIE) continue;
    const value = trimmed.slice(eq + 1);
    if (!/^[A-Za-z0-9_-]{20,128}$/.test(value)) return null;
    return value;
  }
  return null;
}
