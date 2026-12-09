import { requireApiAuth } from "@/lib/auth-server";
import { todayISO, validDate } from "@/lib/finance";
import { getPluggyStatus, syncPluggyFromServer } from "@/lib/pluggy-server";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const unauth = await requireApiAuth();
  if (unauth) return unauth;
  const status = getPluggyStatus();
  if (!status.configured) {
    return Response.json(
      {
        error: "Pluggy ainda não está configurado no .env.local.",
        configured: false,
      },
      { status: 503 },
    );
  }

  let body: { dateFrom?: unknown; dateTo?: unknown; refresh?: unknown } = {};
  try {
    const text = await request.text();
    if (text.trim()) body = JSON.parse(text) as typeof body;
  } catch {
    return Response.json(
      { error: "Corpo da requisição inválido." },
      { status: 400 },
    );
  }

  const today = todayISO();
  const dateTo =
    body.dateTo !== undefined ? String(body.dateTo) : today;
  if (!validDate(dateTo)) {
    return Response.json(
      { error: "Data final inválida. Use AAAA-MM-DD." },
      { status: 400 },
    );
  }

  const rawFrom =
    body.dateFrom !== undefined
      ? String(body.dateFrom)
      : (status.defaultSyncFrom ?? today);
  if (!validDate(rawFrom)) {
    return Response.json(
      { error: "Data inicial inválida. Use AAAA-MM-DD." },
      { status: 400 },
    );
  }

  const dateFrom = rawFrom > dateTo ? dateTo : rawFrom;

  const refresh = body.refresh === true;

  try {
    const payload = await syncPluggyFromServer({ dateFrom, dateTo, refresh });
    return Response.json(payload);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Não foi possível sincronizar com a Pluggy.";
    return Response.json({ error: message }, { status: 502 });
  }
}
