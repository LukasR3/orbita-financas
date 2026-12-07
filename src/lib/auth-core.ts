import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE_NAME = "orbita_session";
export const SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

function sha256(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function deriveSigningKey(
  password: string,
  secretOverride?: string,
): Buffer {
  const base =
    secretOverride && secretOverride.length > 0 ? secretOverride : password;
  return sha256(`orbita-session-v1:${base}`);
}

export function verifyPasswordWithExpected(
  candidate: string,
  expected: string,
): boolean {
  if (!expected) return false;
  return timingSafeEqual(sha256(candidate), sha256(expected));
}

export function signSessionToken(
  signingKey: Buffer,
  nowMs = Date.now(),
): { token: string; maxAgeSeconds: number } {
  const expiresAt = Math.floor(nowMs / 1000) + SESSION_MAX_AGE_SECONDS;
  const payload = String(expiresAt);
  const sig = createHmac("sha256", signingKey).update(payload).digest("hex");
  return {
    token: `${payload}.${sig}`,
    maxAgeSeconds: SESSION_MAX_AGE_SECONDS,
  };
}

export function verifySessionTokenWithKey(
  token: string | undefined,
  signingKey: Buffer,
  nowMs = Date.now(),
): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return false;
  const payload = token.slice(0, dot);
  const sigHex = token.slice(dot + 1);
  if (!/^\d+$/.test(payload) || !/^[0-9a-f]{64}$/i.test(sigHex)) return false;

  const expiresAt = Number(payload);
  if (!Number.isSafeInteger(expiresAt) || expiresAt * 1000 <= nowMs) {
    return false;
  }

  const expectedHex = createHmac("sha256", signingKey)
    .update(payload)
    .digest("hex");
  const actualBuf = Buffer.from(sigHex, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (actualBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(actualBuf, expectedBuf);
}
