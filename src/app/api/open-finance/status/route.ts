import { requireApiAuth } from "@/lib/auth-server";
import { getPluggyStatus } from "@/lib/pluggy-server";

export const dynamic = "force-dynamic";

export async function GET() {
  const unauth = await requireApiAuth();
  if (unauth) return unauth;
  return Response.json(getPluggyStatus());
}
