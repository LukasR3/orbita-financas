import { isAuthEnabled, isRequestAuthorized } from "@/lib/auth-server";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({
    enabled: isAuthEnabled(),
    authenticated: await isRequestAuthorized(),
  });
}
