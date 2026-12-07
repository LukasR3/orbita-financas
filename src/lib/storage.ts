import { emptyLedger, validateBackup, type Ledger } from "./finance";

export type StorageMode = "cloud" | "local";

export type StoredLedger = {
  mode: StorageMode;
  revision: number;
  data: Ledger;
};

export class UnauthorizedError extends Error {
  constructor(message = "Senha necessária para acessar seus dados.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}

type LocalStored = { revision: number; data: Ledger };

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open("orbita-financas", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("ledger");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () =>
      reject(
        new Error(
          "Não foi possível abrir os dados. Verifique as permissões de armazenamento do navegador.",
        ),
      );
    r.onblocked = () =>
      reject(new Error("Feche outras abas desta aplicação e tente novamente."));
  });
}

export async function readLocalLedger(): Promise<LocalStored> {
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const r = db.transaction("ledger").objectStore("ledger").get("current");
      r.onsuccess = () => {
        try {
          const v = r.result as LocalStored | undefined;
          resolve(
            v
              ? { revision: v.revision, data: validateBackup(v.data) }
              : { revision: 0, data: emptyLedger() },
          );
        } catch (e) {
          reject(e);
        }
      };
      r.onerror = () =>
        reject(new Error("Falha ao ler os dados. Recarregue a página."));
    });
  } finally {
    db.close();
  }
}

export async function writeLocalLedger(
  data: Ledger,
  revision: number,
): Promise<number> {
  const validated = validateBackup(data);
  const db = await open();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("ledger", "readwrite"),
        store = tx.objectStore("ledger");
      let conflict = false;
      const r = store.get("current");
      r.onsuccess = () => {
        if ((r.result?.revision ?? 0) !== revision) {
          conflict = true;
          tx.abort();
        } else {
          store.put({ data: validated, revision: revision + 1 }, "current");
        }
      };
      tx.oncomplete = () => resolve(revision + 1);
      tx.onabort = tx.onerror = () =>
        reject(
          new Error(
            conflict
              ? "Os dados mudaram em outra aba. Recarregue a página antes de salvar."
              : "Não foi possível salvar. Verifique o espaço e as permissões do navegador. Seus dados anteriores foram preservados.",
          ),
        );
    });
  } finally {
    db.close();
  }
}

export async function readLedger(): Promise<StoredLedger> {
  const res = await fetch("/api/ledger", { cache: "no-store" });
  if (res.status === 401) {
    throw new UnauthorizedError();
  }
  const body = (await res.json().catch(() => null)) as
    | { mode?: StorageMode; revision?: number; data?: unknown; error?: string }
    | null;
  if (!res.ok) {
    throw new Error(
      body?.error || "Não foi possível carregar os dados do banco Neon.",
    );
  }
  if (body?.mode === "cloud") {
    return {
      mode: "cloud",
      revision: Number(body.revision ?? 0),
      data: validateBackup(body.data),
    };
  }
  const local = await readLocalLedger();
  return { mode: "local", ...local };
}

export async function writeLedger(
  data: Ledger,
  revision: number,
  mode: StorageMode = "local",
): Promise<number> {
  if (mode === "local") {
    return writeLocalLedger(data, revision);
  }
  const validated = validateBackup(data);
  const res = await fetch("/api/ledger", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ revision, data: validated }),
  });
  if (res.status === 401) {
    throw new UnauthorizedError();
  }
  const body = (await res.json().catch(() => null)) as
    | { revision?: number; error?: string }
    | null;
  if (!res.ok) {
    throw new Error(
      body?.error || "Não foi possível salvar no banco Neon. Tente novamente.",
    );
  }
  return Number(body?.revision ?? revision + 1);
}
