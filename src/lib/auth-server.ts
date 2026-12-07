import { cookies } from "next/headers";
import {
  deriveSigningKey,
  SESSION_COOKIE_NAME,
  signSessionToken,
  verifyPasswordWithExpected,
  verifySessionTokenWithKey,
} from "./auth-core.ts";

export { SESSION_COOKIE_NAME };

export function isAuthEnabled(): boolean {
  return Boolean(
    process.env.ORBITA_PASSWORD && process.env.ORBITA_PASSWORD.length > 0,
  );
}

export function getSigningKey(): Buffer {
  return deriveSigningKey(
    process.env.ORBITA_PASSWORD ?? "",
    process.env.ORBITA_SESSION_SECRET,
  );
}

export function verifyPassword(candidate: string): boolean {
  return verifyPasswordWithExpected(
    candidate,
    process.env.ORBITA_PASSWORD ?? "",
  );
}

export function createSessionToken(): {
  token: string;
  maxAgeSeconds: number;
} {
  return signSessionToken(getSigningKey());
}

export async function isRequestAuthorized(): Promise<boolean> {
  if (!isAuthEnabled()) return true;
  const store = await cookies();
  const token = store.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionTokenWithKey(token, getSigningKey());
}

export async function requireApiAuth(): Promise<Response | null> {
  if (await isRequestAuthorized()) return null;
  return Response.json(
    {
      error: "Senha necessária para acessar seus dados.",
      code: "UNAUTHORIZED",
    },
    { status: 401 },
  );
}

export function isHttpsRequest(request: Request): boolean {
  if (request.url.startsWith("https://")) return true;
  const proto = request.headers.get("x-forwarded-proto");
  return proto?.split(",")[0]?.trim() === "https";
}
