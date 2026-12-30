import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';

export interface AuthUser {
  id: number;
  email: string;
  role: 'farmer' | 'admin';
  is_active: number;
  full_name: string;
  preferred_language: string;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

const SESSION_COOKIE_NAME = 'km_session';
const SESSION_DAYS = 14;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(userId: number): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)').run(
    tokenHash,
    userId,
    expiresAt
  );
  return rawToken;
}

export function deleteSession(tokenHash: string): void {
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function setSessionCookie(res: Response, rawToken: string): void {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

export function clearSessionCookie(res: Response): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
  );
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function extractToken(req: Request): { token: string | null; fromCookie: boolean } {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return { token: t, fromCookie: false };
  }
  const cookies = parseCookies(req.headers.cookie);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], fromCookie: true };
  }
  return { token: null, fromCookie: false };
}

function verifyCsrfOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;
  if (req.headers['x-requested-with']) return true;
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
    return Boolean(expectedHost) && originHost === expectedHost;
  } catch {
    return false;
  }
}

export function attachAuth(req: AuthedRequest, _res: Response, next: NextFunction): void {
  const { token, fromCookie } = extractToken(req);
  if (!token) {
    next();
    return;
  }
  if (fromCookie && !verifyCsrfOrigin(req)) {
    next();
    return;
  }

  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT s.token_hash, s.expires_at, u.id, u.email, u.role, u.is_active,
              COALESCE(p.full_name, '') as full_name,
              COALESCE(p.preferred_language, 'English') as preferred_language
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       LEFT JOIN farmer_profiles p ON p.user_id = u.id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (AuthUser & { token_hash: string; expires_at: string }) | undefined;

  if (!row || !row.is_active || new Date(row.expires_at).getTime() < Date.now()) {
    if (row) deleteSession(tokenHash);
    next();
    return;
  }

  req.user = {
    id: Number(row.id),
    email: String(row.email),
    role: row.role === 'admin' ? 'admin' : 'farmer',
    is_active: Number(row.is_active),
    full_name: String(row.full_name || ''),
    preferred_language: String(row.preferred_language || 'English'),
  };
  req.sessionTokenHash = tokenHash;
  next();
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access required.' });
    return;
  }
  next();
}

export function getAdminSetupState(): {
  hasEnvPasscode: boolean;
  hasAdminAccount: boolean;
  needsInitialClaim: boolean;
} {
  const hasEnvPasscode = Boolean(process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0);
  const adminRow = db.prepare("SELECT COUNT(*) as count FROM users WHERE role = 'admin'").get() as { count: number };
  const hasAdminAccount = Number(adminRow.count) > 0;
  return {
    hasEnvPasscode,
    hasAdminAccount,
    needsInitialClaim: !hasEnvPasscode && !hasAdminAccount,
  };
}
