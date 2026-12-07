import { NextResponse } from "next/server";
import {
  createSessionToken,
  isAuthEnabled,
  isHttpsRequest,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "@/lib/auth-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isAuthEnabled()) {
    return NextResponse.json({ ok: true });
  }

  let body: { password?: unknown } = {};
  try {
    body = (await request.json()) as { password?: unknown };
  } catch {
    return NextResponse.json(
      { error: "Informe a senha para continuar." },
      { status: 400 },
    );
  }

  const candidate =
    typeof body.password === "string" ? body.password : String(body.password ?? "");
  if (!verifyPassword(candidate)) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return NextResponse.json({ error: "Senha incorreta." }, { status: 401 });
  }

  const { token, maxAgeSeconds } = createSessionToken();
  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: maxAgeSeconds,
  });
  return response;
}
