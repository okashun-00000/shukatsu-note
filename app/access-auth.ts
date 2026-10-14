import { env } from 'cloudflare:workers';
import { headers } from 'next/headers';

export type AccessUser = {
  userId: string;
  displayName: string;
  email: string;
};

type AccessEnv = {
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
  DEV_USER_EMAIL?: string;
};
type Jwk = JsonWebKey & { kid?: string };

const JWT_HEADER = 'cf-access-jwt-assertion';
// Local tests send this to exercise the signed-out path while DEV_USER_EMAIL is set.
const DEV_ANONYMOUS_HEADER = 'x-dev-anonymous';
const KEY_TTL_MS = 60 * 60 * 1000;
let keyCache: { domain: string; fetchedAt: number; keys: Map<string, CryptoKey> } | undefined;

// Cloudflare Access sits in front of the Worker, but the JWT is still verified
// here so preview URLs or a misconfigured route never trust a forged header.
export async function getAccessUser(): Promise<AccessUser | null> {
  const cfg = env as unknown as AccessEnv;
  const requestHeaders = await headers();

  if (cfg.DEV_USER_EMAIL && !cfg.ACCESS_AUD) {
    if (requestHeaders.get(DEV_ANONYMOUS_HEADER)) return null;
    return toUser(cfg.DEV_USER_EMAIL);
  }

  const token = requestHeaders.get(JWT_HEADER);
  if (!cfg.ACCESS_TEAM_DOMAIN || !cfg.ACCESS_AUD) return reject('access env missing');
  if (!token) return reject('no access jwt header');
  const claims = await verify(token, cfg.ACCESS_TEAM_DOMAIN, cfg.ACCESS_AUD);
  // Service tokens carry no email; they authenticate through the mail-sync token instead.
  if (!claims) return null;
  if (typeof claims.email !== 'string') return reject('jwt has no email');
  return toUser(claims.email);
}

export async function requireAccessUser(): Promise<AccessUser> {
  const user = await getAccessUser();
  if (!user) throw new Error('Cloudflare Access の認証が必要です。');
  return user;
}

// Logs only the failure reason, never the token or its claims.
function reject(reason: string): null {
  console.warn(`[access-auth] ${reason}`);
  return null;
}

function toUser(email: string): AccessUser {
  const normalized = email.trim().toLowerCase();
  return { userId: normalized, displayName: normalized, email: normalized };
}

async function verify(token: string, teamDomain: string, aud: string): Promise<Record<string, unknown> | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return reject('malformed jwt');
  try {
    const header = JSON.parse(decodeText(parts[0])) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return reject(`unexpected jwt header alg=${header.alg}`);
    const key = await signingKey(teamDomain, header.kid);
    if (!key) return reject('signing key not found');
    const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, decodeBytes(parts[2]), signed))) return reject('bad signature');
    const claims = JSON.parse(decodeText(parts[1])) as Record<string, unknown>;
    const now = Math.floor(Date.now() / 1000);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (claims.iss !== `https://${teamDomain}`) return reject(`iss mismatch ${String(claims.iss)}`);
    if (!audiences.includes(aud)) return reject('aud mismatch');
    if (typeof claims.exp !== 'number' || claims.exp < now) return reject('expired');
    if (typeof claims.nbf === 'number' && claims.nbf > now + 60) return reject('not yet valid');
    return claims;
  } catch (error) {
    return reject(`verify error ${error instanceof Error ? error.message : 'unknown'}`);
  }
}

async function signingKey(teamDomain: string, kid: string): Promise<CryptoKey | undefined> {
  const fresh = keyCache?.domain === teamDomain && Date.now() - keyCache.fetchedAt < KEY_TTL_MS;
  // An unknown kid means Access rotated its keys, so refetch once.
  if (!fresh || !keyCache!.keys.has(kid)) {
    const response = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`);
    if (!response.ok) return keyCache?.keys.get(kid);
    const { keys } = (await response.json()) as { keys: Jwk[] };
    const imported = new Map<string, CryptoKey>();
    for (const jwk of keys) {
      if (!jwk.kid) continue;
      imported.set(jwk.kid, await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
    }
    keyCache = { domain: teamDomain, fetchedAt: Date.now(), keys: imported };
  }
  return keyCache!.keys.get(kid);
}

function decodeBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  return Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
}

function decodeText(value: string): string {
  return new TextDecoder().decode(decodeBytes(value));
}
