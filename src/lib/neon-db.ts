import { neon } from "@neondatabase/serverless";
import { emptyLedger, validateBackup, type Ledger } from "./finance.ts";

export class LedgerConflictError extends Error {
  constructor(
    message = "Os dados mudaram em outro aparelho ou aba. Recarregue a página antes de salvar.",
  ) {
    super(message);
    this.name = "LedgerConflictError";
  }
}

export function isNeonConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function getSql() {
  const url = process.env.DATABASE_URL?.trim();
  if (!url) {
    throw new Error("DATABASE_URL não configurada.");
  }
  return neon(url);
}

let tableReadyPromise: Promise<void> | null = null;

async function ensureLedgerTable(): Promise<void> {
  if (!tableReadyPromise) {
    const sql = getSql();
    tableReadyPromise = (async () => {
      await sql`
        CREATE TABLE IF NOT EXISTS orbita_ledgers (
          id TEXT PRIMARY KEY,
          revision INTEGER NOT NULL DEFAULT 0,
          data JSONB NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `;
    })().catch((err) => {
      tableReadyPromise = null;
      throw err;
    });
  }
  await tableReadyPromise;
}

export async function readNeonLedger(): Promise<{
  revision: number;
  data: Ledger;
}> {
  await ensureLedgerTable();
  const sql = getSql();
  const rows = (await sql`
    SELECT revision, data
    FROM orbita_ledgers
    WHERE id = 'default'
    LIMIT 1
  `) as Array<{ revision: number; data: unknown }>;

  if (rows.length === 0) {
    return { revision: 0, data: emptyLedger() };
  }

  return {
    revision: Number(rows[0].revision),
    data: validateBackup(rows[0].data),
  };
}

export async function writeNeonLedger(
  data: Ledger,
  expectedRevision: number,
): Promise<number> {
  const validated = validateBackup(data);
  await ensureLedgerTable();
  const sql = getSql();
  const payload = JSON.stringify(validated);

  if (expectedRevision === 0) {
    const rows = (await sql`
      INSERT INTO orbita_ledgers (id, revision, data, updated_at)
      VALUES ('default', 1, ${payload}::jsonb, NOW())
      ON CONFLICT (id) DO NOTHING
      RETURNING revision
    `) as Array<{ revision: number }>;

    if (rows.length === 0) {
      throw new LedgerConflictError();
    }
    return Number(rows[0].revision);
  }

  const rows = (await sql`
    UPDATE orbita_ledgers
    SET revision = revision + 1,
        data = ${payload}::jsonb,
        updated_at = NOW()
    WHERE id = 'default' AND revision = ${expectedRevision}
    RETURNING revision
  `) as Array<{ revision: number }>;

  if (rows.length === 0) {
    throw new LedgerConflictError();
  }
  return Number(rows[0].revision);
}
