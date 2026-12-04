import crypto from 'crypto';

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export function hashPasscode(passcode: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passcode, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPasscodeHash(passcode: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const keyBuf = Buffer.from(hexKey, 'hex');
    const derived = crypto.scryptSync(passcode, salt, 64);
    if (keyBuf.length !== derived.length) return false;
    return crypto.timingSafeEqual(keyBuf, derived);
  } catch {
    return false;
  }
}

export function verifyPlainPasscode(passcode: string, expected: string): boolean {
  const a = Buffer.from(passcode, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signAdminToken(secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({role: 'admin', exp: now + TOKEN_TTL_MS})).toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token: string, secret: string, now = Date.now()): boolean {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  if (!payload || !sig) return false;
  try {
    const expectedSig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return false;
    }
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return decoded && decoded.role === 'admin' && typeof decoded.exp === 'number' && decoded.exp > now;
  } catch {
    return false;
  }
}

export interface FirebaseIdTokenCheckResult {
  valid: boolean;
  email?: string;
  uid?: string;
  kid?: string;
  reason?: string;
}

export function extractJwtHeaderKid(idToken: string): string {
  if (!idToken || typeof idToken !== 'string') return '';
  const parts = idToken.split('.');
  if (parts.length !== 3 || !parts[0]) return '';
  try {
    const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as {
      kid?: unknown;
    };
    return typeof header.kid === 'string' ? header.kid.trim() : '';
  } catch {
    return '';
  }
}

export function verifyFirebaseIdTokenWithCerts(
  idToken: string,
  certsMap: Record<string, string>,
  expectedProjectId: string,
  expectedEmail: string,
  nowSec = Math.floor(Date.now() / 1000),
): FirebaseIdTokenCheckResult {
  if (!idToken || typeof idToken !== 'string') {
    return {valid: false, reason: 'Missing Firebase ID token.'};
  }
  const cleanProjectId = (expectedProjectId || '').trim();
  const cleanExpectedEmail = (expectedEmail || '').trim().toLowerCase();
  if (!cleanProjectId || !cleanExpectedEmail) {
    return {valid: false, reason: 'Firebase verification is not configured.'};
  }

  const parts = idToken.split('.');
  if (parts.length !== 3) {
    return {valid: false, reason: 'Malformed Firebase ID token.'};
  }
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) {
    return {valid: false, reason: 'Malformed Firebase ID token segments.'};
  }

  let header: {alg?: unknown; kid?: unknown};
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  } catch {
    return {valid: false, reason: 'Invalid token header.'};
  }

  if (header?.alg !== 'RS256' || typeof header?.kid !== 'string' || !header.kid.trim()) {
    return {valid: false, reason: 'Unsupported token algorithm or key ID.'};
  }

  const kid = header.kid.trim();
  const certPem = certsMap[kid];
  if (!certPem || typeof certPem !== 'string') {
    return {valid: false, kid, reason: 'Unknown Firebase signing key.'};
  }

  try {
    const publicKey = crypto.createPublicKey(certPem);
    const signedContent = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
    const signature = Buffer.from(sigB64, 'base64url');
    const verified = crypto.verify('RSA-SHA256', signedContent, publicKey, signature);
    if (!verified) {
      return {valid: false, kid, reason: 'Invalid Firebase token signature.'};
    }
  } catch {
    return {valid: false, kid, reason: 'Failed to verify Firebase token signature.'};
  }

  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    return {valid: false, kid, reason: 'Invalid token payload.'};
  }

  const expectedIssuer = `https://securetoken.google.com/${cleanProjectId}`;
  if (payload.aud !== cleanProjectId || payload.iss !== expectedIssuer) {
    return {valid: false, kid, reason: 'Token project or issuer mismatch.'};
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub) {
    return {valid: false, kid, reason: 'Missing Firebase user subject.'};
  }

  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : Infinity;
  if (exp <= nowSec) {
    return {valid: false, kid, reason: 'Firebase session expired. Please sign in again.'};
  }
  if (iat > nowSec + 300) {
    return {valid: false, kid, reason: 'Token issued-at timestamp is invalid.'};
  }

  if (payload.email_verified !== true || typeof payload.email !== 'string') {
    return {valid: false, kid, reason: 'Verified Google email is required.'};
  }
  const tokenEmail = payload.email.trim().toLowerCase();
  if (tokenEmail !== cleanExpectedEmail) {
    return {valid: false, kid, reason: `Only ${cleanExpectedEmail} can access this backend.`};
  }

  return {valid: true, email: tokenEmail, uid: sub, kid};
}

