import {
  todayISO,
  validDate,
  type OpenFinanceAccount,
  type OpenFinanceBill,
} from "./finance";
import {
  detectKnownInstitution,
  inferInstitutionName,
  type PluggyNormalizedTransaction,
  type PluggyStatusResponse,
  type PluggySyncPayload,
} from "./open-finance";

const PLUGGY_API_BASE = "https://api.pluggy.ai";
const TOKEN_TTL_MS = 90 * 60 * 1000;

let tokenCache: { apiKey: string; expiresAt: number } | null = null;

type PluggyConfig = {
  clientId: string;
  clientSecret: string;
  itemIds: string[];
  syncFrom?: string;
};

type RawPluggyItem = {
  id: string;
  status?: string;
  executionStatus?: string;
  lastUpdatedAt?: string;
  nextAutoSyncAt?: string | null;
  connector?: { id?: number; name?: string };
};

type RawPluggyAccount = {
  id: string;
  itemId?: string;
  type?: string;
  subtype?: string;
  number?: string;
  name?: string;
  marketingName?: string;
  balance?: number;
  currencyCode?: string;
  creditData?: {
    creditLimit?: number;
    availableCreditLimit?: number;
    balanceDueDate?: string | null;
    balanceCloseDate?: string | null;
    minimumPayment?: number | null;
    brand?: string;
  };
};

type RawPluggyBill = {
  id?: string;
  dueDate?: string | null;
  billClosingDate?: string | null;
  totalAmount?: number | null;
  minimumPaymentAmount?: number | null;
  payments?: Array<{ amount?: number | null }> | null;
};

type RawPluggyTransaction = {
  id: string;
  description?: string;
  amount?: number;
  date?: string;
  type?: "DEBIT" | "CREDIT";
  status?: string;
  creditCardMetadata?: {
    installmentNumber?: number;
    totalInstallments?: number;
  };
};

function shiftDaysISO(dateISO: string, days: number): string {
  const date = new Date(dateISO + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function getPluggyConfig(): PluggyConfig {
  const clientId = (process.env.PLUGGY_CLIENT_ID ?? "").trim();
  const clientSecret = (process.env.PLUGGY_CLIENT_SECRET ?? "").trim();
  const itemIds = (process.env.PLUGGY_ITEM_IDS ?? "")
    .split(/[\s,;]+/)
    .map((id) => id.trim())
    .filter(Boolean);
  const rawSyncFrom = (process.env.PLUGGY_SYNC_FROM ?? "").trim();
  const syncFrom = validDate(rawSyncFrom) ? rawSyncFrom : undefined;
  return { clientId, clientSecret, itemIds, syncFrom };
}

export function getPluggyStatus(): PluggyStatusResponse {
  const cfg = getPluggyConfig();
  const missing: string[] = [];
  if (!cfg.clientId) missing.push("PLUGGY_CLIENT_ID");
  if (!cfg.clientSecret) missing.push("PLUGGY_CLIENT_SECRET");
  if (!cfg.itemIds.length) missing.push("PLUGGY_ITEM_IDS");
  return {
    configured: missing.length === 0,
    missing,
    itemCount: cfg.itemIds.length,
    defaultSyncFrom: cfg.syncFrom ?? shiftDaysISO(todayISO(), -60),
  };
}

async function getPluggyApiKey(cfg: PluggyConfig): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt) {
    return tokenCache.apiKey;
  }
  const res = await fetch(`${PLUGGY_API_BASE}/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      clientId: cfg.clientId,
      clientSecret: cfg.clientSecret,
    }),
    cache: "no-store",
  });
  if (!res.ok) {
    tokenCache = null;
    if (res.status === 401 || res.status === 403) {
      throw new Error(
        "Credenciais da Pluggy inválidas (Client ID ou Client Secret). Confira o arquivo .env.local.",
      );
    }
    throw new Error(`Falha ao autenticar na Pluggy (HTTP ${res.status}).`);
  }
  const body = (await res.json()) as { apiKey?: string };
  if (!body.apiKey) {
    throw new Error("A Pluggy não retornou uma chave de API válida.");
  }
  tokenCache = {
    apiKey: body.apiKey,
    expiresAt: Date.now() + TOKEN_TTL_MS,
  };
  return body.apiKey;
}

async function pluggyGet<T>(path: string, apiKey: string): Promise<T> {
  const url = path.startsWith("http") ? path : `${PLUGGY_API_BASE}${path}`;
  const res = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      "X-API-KEY": apiKey,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      tokenCache = null;
      throw new Error(
        "Sessão da Pluggy recusada (401/403). Verifique suas credenciais no .env.local.",
      );
    }
    if (res.status === 404) {
      throw new Error(
        "Item ou conta não encontrados na Pluggy (404). Confira o PLUGGY_ITEM_IDS.",
      );
    }
    throw new Error(`Erro na API da Pluggy (HTTP ${res.status}).`);
  }
  return (await res.json()) as T;
}

async function pluggyPatch<T>(
  path: string,
  apiKey: string,
  body: Record<string, unknown> = {},
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const url = path.startsWith("http") ? path : `${PLUGGY_API_BASE}${path}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      "Content-Type": "application/json",
      "X-API-KEY": apiKey,
    },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = (await res.json().catch(() => null)) as T | null;
  return { ok: res.ok, status: res.status, data };
}

function isMeuPluggyItem(item: RawPluggyItem): boolean {
  if (item.connector?.id === 200) return true;
  const norm = (item.connector?.name ?? "").trim().toLowerCase();
  return norm === "meupluggy" || norm === "meu pluggy";
}

async function tryRefreshDirectItem(
  itemId: string,
  initialItem: RawPluggyItem,
  apiKey: string,
): Promise<RawPluggyItem> {
  // Itens proxy do MeuPluggy (connectorId 200) não aceitam PATCH /items/{id}
  if (isMeuPluggyItem(initialItem)) return initialItem;
  try {
    const patchRes = await pluggyPatch<RawPluggyItem>(
      `/items/${encodeURIComponent(itemId)}`,
      apiKey,
      {},
    );
    if (!patchRes.ok) return initialItem;
    let current = patchRes.data ?? initialItem;
    for (
      let attempt = 0;
      attempt < 4 && current.status === "UPDATING";
      attempt += 1
    ) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      current = await pluggyGet<RawPluggyItem>(
        `/items/${encodeURIComponent(itemId)}`,
        apiKey,
      );
    }
    return current;
  } catch {
    return initialItem;
  }
}

async function fetchPluggyBills(
  apiKey: string,
  accountId: string,
): Promise<OpenFinanceBill[]> {
  try {
    const res = await pluggyGet<{ results?: RawPluggyBill[] }>(
      `/bills?accountId=${encodeURIComponent(accountId)}`,
      apiKey,
    );
    const parsed: OpenFinanceBill[] = [];
    for (const raw of res.results ?? []) {
      const dueDate = String(raw.dueDate ?? "").slice(0, 10);
      const closingDate = String(raw.billClosingDate ?? "").slice(0, 10);
      if (
        !validDate(dueDate) ||
        typeof raw.totalAmount !== "number" ||
        !Number.isFinite(raw.totalAmount)
      ) {
        continue;
      }
      const totalAmount = Math.round(raw.totalAmount * 100);
      const minimumPaymentAmount =
        typeof raw.minimumPaymentAmount === "number" &&
        Number.isFinite(raw.minimumPaymentAmount) &&
        raw.minimumPaymentAmount >= 0
          ? Math.round(raw.minimumPaymentAmount * 100)
          : undefined;
      const paymentSum = (raw.payments ?? []).reduce((sum, p) => {
        if (typeof p.amount === "number" && Number.isFinite(p.amount) && p.amount > 0) {
          return sum + Math.round(p.amount * 100);
        }
        return sum;
      }, 0);
      parsed.push({
        id: String(raw.id || `${accountId}-${dueDate}`).slice(0, 160),
        dueDate,
        ...(validDate(closingDate) ? { closingDate } : {}),
        totalAmount,
        ...(minimumPaymentAmount !== undefined ? { minimumPaymentAmount } : {}),
        ...(paymentSum > 0 ? { paidAmount: paymentSum } : {}),
      });
    }
    return parsed
      .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
      .slice(0, 12);
  } catch {
    // Conectores que nao expoem /bills seguem usando balanceDueDate de creditData
    return [];
  }
}

async function fetchPluggyTransactions(
  apiKey: string,
  accountId: string,
  dateFrom: string,
  dateTo: string,
): Promise<RawPluggyTransaction[]> {
  const all: RawPluggyTransaction[] = [];
  let url = `/v2/transactions?accountId=${encodeURIComponent(accountId)}&dateFrom=${encodeURIComponent(dateFrom)}&dateTo=${encodeURIComponent(dateTo)}`;
  for (let page = 0; page < 20 && url; page += 1) {
    const data = await pluggyGet<{
      results?: RawPluggyTransaction[];
      next?: string | null;
    }>(url, apiKey);
    if (Array.isArray(data.results)) all.push(...data.results);
    if (!data.next) break;
    url = data.next.startsWith("http")
      ? data.next
      : data.next.startsWith("?")
        ? `/v2/transactions${data.next}`
        : data.next.startsWith("/")
          ? data.next
          : `/v2/transactions?${data.next}`;
  }
  return all;
}

export async function syncPluggyFromServer({
  dateFrom,
  dateTo,
  refresh = false,
}: {
  dateFrom: string;
  dateTo: string;
  refresh?: boolean;
}): Promise<PluggySyncPayload> {
  const cfg = getPluggyConfig();
  if (!cfg.clientId || !cfg.clientSecret || !cfg.itemIds.length) {
    throw new Error("Pluggy ainda não está configurado no .env.local.");
  }
  const apiKey = await getPluggyApiKey(cfg);

  const items: PluggySyncPayload["items"] = [];
  const accounts: OpenFinanceAccount[] = [];
  const transactions: PluggyNormalizedTransaction[] = [];

  for (const itemId of cfg.itemIds) {
    const initialItem = await pluggyGet<RawPluggyItem>(
      `/items/${encodeURIComponent(itemId)}`,
      apiKey,
    );
    const item = refresh
      ? await tryRefreshDirectItem(itemId, initialItem, apiKey)
      : initialItem;
    const connectorName = item.connector?.name?.trim() || "Meu Pluggy";
    items.push({
      id: item.id || itemId,
      ...(typeof item.connector?.id === "number"
        ? { connectorId: item.connector.id }
        : {}),
      connectorName,
      status: item.status || "UNKNOWN",
      ...(item.lastUpdatedAt ? { lastUpdatedAt: item.lastUpdatedAt } : {}),
      ...(item.nextAutoSyncAt ? { nextAutoSyncAt: item.nextAutoSyncAt } : {}),
    });

    const accountsRes = await pluggyGet<{ results?: RawPluggyAccount[] }>(
      `/accounts?itemId=${encodeURIComponent(itemId)}`,
      apiKey,
    );
    const rawAccounts = (accountsRes.results ?? []).filter(
      (acc) =>
        (acc.type === "BANK" || acc.type === "CREDIT") &&
        (!acc.currencyCode || acc.currencyCode === "BRL"),
    );

    const itemInstitution =
      detectKnownInstitution(connectorName) ??
      rawAccounts
        .map((acc) =>
          detectKnownInstitution(
            `${acc.marketingName ?? ""} ${acc.name ?? ""}`,
          ),
        )
        .find((found): found is string => Boolean(found));

    for (const acc of rawAccounts) {
      const format = acc.type === "CREDIT" ? "card" : "account";
      const accountName =
        acc.marketingName?.trim() ||
        acc.name?.trim() ||
        (format === "card" ? "Cartão de crédito" : "Conta corrente");
      const accountInstitution =
        detectKnownInstitution(
          `${acc.marketingName ?? ""} ${acc.name ?? ""}`,
        ) ??
        itemInstitution ??
        inferInstitutionName(connectorName, acc.name, acc.marketingName);
      const subtype = acc.subtype?.trim().slice(0, 80);
      const number = acc.number?.trim().slice(0, 80);
      const brand = acc.creditData?.brand?.trim().slice(0, 60);
      const creditLimit =
        typeof acc.creditData?.creditLimit === "number" &&
        Number.isFinite(acc.creditData.creditLimit) &&
        acc.creditData.creditLimit >= 0
          ? Math.round(acc.creditData.creditLimit * 100)
          : undefined;
      const availableCreditLimit =
        typeof acc.creditData?.availableCreditLimit === "number" &&
        Number.isFinite(acc.creditData.availableCreditLimit)
          ? Math.round(acc.creditData.availableCreditLimit * 100)
          : undefined;
      const rawDue = String(acc.creditData?.balanceDueDate ?? "").slice(0, 10);
      const balanceDueDate = validDate(rawDue) ? rawDue : undefined;
      const rawClose = String(acc.creditData?.balanceCloseDate ?? "").slice(
        0,
        10,
      );
      const balanceCloseDate = validDate(rawClose) ? rawClose : undefined;
      const minimumPayment =
        typeof acc.creditData?.minimumPayment === "number" &&
        Number.isFinite(acc.creditData.minimumPayment) &&
        acc.creditData.minimumPayment >= 0
          ? Math.round(acc.creditData.minimumPayment * 100)
          : undefined;
      const bills =
        format === "card" ? await fetchPluggyBills(apiKey, acc.id) : [];

      accounts.push({
        id: acc.id,
        itemId,
        institution: accountInstitution,
        name: accountName,
        format,
        balance: Math.round((acc.balance ?? 0) * 100),
        ...(subtype ? { subtype } : {}),
        ...(number ? { number } : {}),
        ...(brand ? { brand } : {}),
        ...(creditLimit !== undefined ? { creditLimit } : {}),
        ...(availableCreditLimit !== undefined ? { availableCreditLimit } : {}),
        ...(balanceDueDate ? { balanceDueDate } : {}),
        ...(balanceCloseDate ? { balanceCloseDate } : {}),
        ...(minimumPayment !== undefined ? { minimumPayment } : {}),
        ...(bills.length > 0 ? { bills } : {}),
        ...(item.lastUpdatedAt ? { lastUpdatedAt: item.lastUpdatedAt } : {}),
      });

      const rawTxs = await fetchPluggyTransactions(
        apiKey,
        acc.id,
        dateFrom,
        dateTo,
      );
      for (const tx of rawTxs) {
        const txDate = String(tx.date ?? "").slice(0, 10);
        transactions.push({
          id: String(tx.id ?? ""),
          itemId,
          accountId: acc.id,
          institution: accountInstitution,
          accountName,
          format,
          date: txDate,
          description: String(tx.description ?? ""),
          amountCents: Math.round((tx.amount ?? 0) * 100),
          ...(tx.type === "DEBIT" || tx.type === "CREDIT"
            ? { type: tx.type }
            : {}),
          ...(tx.status ? { status: String(tx.status) } : {}),
          ...(tx.creditCardMetadata?.installmentNumber
            ? { installmentNumber: tx.creditCardMetadata.installmentNumber }
            : {}),
          ...(tx.creditCardMetadata?.totalInstallments
            ? { totalInstallments: tx.creditCardMetadata.totalInstallments }
            : {}),
        });
      }
    }
  }

  return {
    syncedAt: new Date().toISOString(),
    dateFrom,
    dateTo,
    items,
    accounts,
    transactions,
  };
}
