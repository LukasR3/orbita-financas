import { requireApiAuth } from "@/lib/auth-server";
import { validateBackup } from "@/lib/finance";
import {
  isNeonConfigured,
  LedgerConflictError,
  readNeonLedger,
  writeNeonLedger,
} from "@/lib/neon-db";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 5_500_000;

export async function GET() {
  const unauth = await requireApiAuth();
  if (unauth) return unauth;

  if (!isNeonConfigured()) {
    return Response.json({ mode: "local" });
  }

  try {
    const { revision, data } = await readNeonLedger();
    return Response.json({ mode: "cloud", revision, data });
  } catch (error) {
    console.error("Failed to read Neon ledger:", error);
    return Response.json(
      {
        error:
          "Não foi possível carregar os dados do banco Neon. Verifique a variável DATABASE_URL.",
      },
      { status: 503 },
    );
  }
}

export async function PUT(request: Request) {
  const unauth = await requireApiAuth();
  if (unauth) return unauth;

  if (!isNeonConfigured()) {
    return Response.json(
      { error: "Banco Neon não configurado." },
      { status: 503 },
    );
  }

  let text = "";
  try {
    text = await request.text();
  } catch {
    return Response.json(
      { error: "Falha ao ler o corpo da requisição." },
      { status: 400 },
    );
  }

  if (text.length > MAX_BODY_BYTES) {
    return Response.json(
      { error: "O conjunto de dados excede o limite de 5 MB." },
      { status: 413 },
    );
  }

  let body: { revision?: unknown; data?: unknown };
  try {
    body = JSON.parse(text) as { revision?: unknown; data?: unknown };
  } catch {
    return Response.json(
      { error: "Corpo da requisição não contém JSON válido." },
      { status: 400 },
    );
  }

  if (
    typeof body.revision !== "number" ||
    !Number.isInteger(body.revision) ||
    body.revision < 0
  ) {
    return Response.json(
      { error: "Revisão inválida ao salvar dados." },
      { status: 400 },
    );
  }

  let validated;
  try {
    validated = validateBackup(body.data);
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Estrutura de dados inválida.",
      },
      { status: 400 },
    );
  }

  try {
    const revision = await writeNeonLedger(validated, body.revision);
    return Response.json({ revision });
  } catch (error) {
    if (error instanceof LedgerConflictError) {
      return Response.json(
        { error: error.message, code: "CONFLICT" },
        { status: 409 },
      );
    }
    console.error("Failed to write Neon ledger:", error);
    return Response.json(
      { error: "Não foi possível salvar no banco Neon. Tente novamente." },
      { status: 503 },
    );
  }
}
