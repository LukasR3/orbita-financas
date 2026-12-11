export const categories = [
  "Alimentação",
  "Moradia",
  "Transporte",
  "Saúde",
  "Lazer",
  "Compras",
  "Assinaturas",
  "Educação",
  "Salário",
  "Vale-alimentação",
  "Rendimentos",
  "Contas",
  "Freelance",
  "Outros",
] as const;
export type Category = { name: string; color: string };
const defaultColors = [
  "#eda6b4",
  "#c19cf3",
  "#8bbff1",
  "#83d7b5",
  "#dda5ef",
  "#f0b785",
  "#b5cc87",
  "#89d1d8",
  "#a7a3f0",
  "#d3bc83",
  "#e697cf",
  "#93bc9b",
  "#e5a890",
  "#aaa5b8",
];
export const categoryOptions = (data: Ledger): Category[] => [
  ...categories
    .filter((name) => !(data.hiddenCategories ?? []).includes(name))
    .map((name) => ({
      ...(data.categoryOverrides?.[name] ?? {
        name,
        color: defaultColors[categories.indexOf(name)],
      }),
    })),
  ...(data.customCategories ?? []),
];
export const classifications = [
  "account_income",
  "account_expense",
  "transfer_in",
  "transfer_out",
  "card_purchase",
  "card_refund",
  "card_payment",
  "card_payment_credit",
] as const;
export type Classification = (typeof classifications)[number];
export const classificationLabels: Record<Classification, string> = {
  account_income: "Renda na conta",
  account_expense: "Despesa na conta",
  transfer_in: "Transferência própria · entrada",
  transfer_out: "Transferência própria · saída",
  card_purchase: "Compra no cartão",
  card_refund: "Estorno no cartão",
  card_payment: "Pagamento da fatura · conta",
  card_payment_credit: "Pagamento/crédito registrado na fatura",
};
export type Invoice = {
  id: string;
  month: string;
  dueDate: string;
  inferred?: boolean;
};
export type ImportRecord = {
  id: string;
  hash: string;
  format: "account" | "card";
  createdAt: string;
  lines: number[];
  accountIds: string[];
};
export type CsvOrigin = {
  source?: "csv";
  importId: string;
  format: "account" | "card";
  line: number;
  externalId?: string;
};
export type PluggyOrigin = {
  source: "pluggy";
  externalId: string;
  itemId: string;
  accountId: string;
  institution: string;
  accountName: string;
  format: "account" | "card";
  pending?: boolean;
};
export type Origin = CsvOrigin | PluggyOrigin;
export type OpenFinanceBill = {
  id: string;
  dueDate: string;
  closingDate?: string;
  totalAmount: number;
  minimumPaymentAmount?: number;
  paidAmount?: number;
};
export type OpenFinanceAccount = {
  id: string;
  itemId: string;
  institution: string;
  name: string;
  format: "account" | "card";
  balance: number;
  subtype?: string;
  number?: string;
  brand?: string;
  creditLimit?: number;
  availableCreditLimit?: number;
  balanceDueDate?: string;
  balanceCloseDate?: string;
  minimumPayment?: number;
  bills?: OpenFinanceBill[];
  lastUpdatedAt?: string;
};
export type OpenFinanceState = {
  lastSyncedAt?: string;
  bankUpdatedAt?: string;
  nextAutoSyncAt?: string;
  isMeuPluggy?: boolean;
  ownerName?: string;
  syncFrom?: string;
  seenIds: string[];
  accounts: OpenFinanceAccount[];
};
export type Entry = {
  id: string;
  description: string;
  amount: number;
  date: string;
  category: string;
  type: "income" | "expense";
  status: "done" | "planned";
  recurring: boolean;
  endDate?: string;
  benefit?: boolean;
  classification?: Classification;
  invoiceId?: string;
  settlementId?: string;
  origin?: Origin;
};
export type Occurrence = Entry & { sourceId: string; key: string };
export type Ledger = {
  version: 2;
  invoices: Invoice[];
  imports: ImportRecord[];
  initialBalance: number;
  entries: Entry[];
  overrides: Record<string, Entry | null>;
  customCategories?: Category[];
  categoryOverrides?: Record<string, Category>;
  hiddenCategories?: string[];
  openFinance?: OpenFinanceState;
};
export const emptyLedger = (): Ledger => ({
  version: 2,
  invoices: [],
  imports: [],
  initialBalance: 0,
  entries: [],
  overrides: {},
});
function categoryBase(data: Ledger, name: string) {
  return categories.find(
    (base) =>
      !(data.hiddenCategories ?? []).includes(base) &&
      (data.categoryOverrides?.[base]?.name ?? base) === name,
  );
}
function categoryValid(category: Category) {
  return (
    category.name.trim() === category.name &&
    category.name.length > 0 &&
    category.name.length <= 40 &&
    /^#[0-9a-f]{6}$/i.test(category.color)
  );
}
function recategorize(data: Ledger, from: string, to: string): Ledger {
  return {
    ...data,
    entries: data.entries.map((entry) =>
      entry.category === from ? { ...entry, category: to } : entry,
    ),
    overrides: Object.fromEntries(
      Object.entries(data.overrides).map(([key, entry]) => [
        key,
        entry?.category === from ? { ...entry, category: to } : entry,
      ]),
    ),
  };
}
export function editCategory(data: Ledger, from: string, category: Category): Ledger {
  if (!categoryValid(category)) throw new Error("Informe nome e cor válidos para a categoria.");
  if (from === "Outros" && category.name !== "Outros")
    throw new Error("Outros é a categoria de apoio e não pode ser renomeada.");
  if (
    !categoryOptions(data).some((item) => item.name === from) ||
    categoryOptions(data).some(
      (item) =>
        item.name !== from &&
        item.name.toLocaleLowerCase("pt-BR") ===
          category.name.toLocaleLowerCase("pt-BR"),
    )
  )
    throw new Error("Categoria inexistente ou nome já utilizado.");
  const base = categoryBase(data, from);
  const next: Ledger = base
    ? {
        ...data,
        categoryOverrides: {
          ...data.categoryOverrides,
          [base]: category,
        },
      }
    : {
        ...data,
        customCategories: (data.customCategories ?? []).map((item) =>
          item.name === from ? category : item,
        ),
      };
  return validateBackup(recategorize(next, from, category.name));
}
export function deleteCategory(data: Ledger, name: string): Ledger {
  if (name === "Outros")
    throw new Error("Outros é a categoria de apoio e não pode ser excluída.");
  if (!categoryOptions(data).some((item) => item.name === name))
    throw new Error("Categoria inexistente.");
  const base = categoryBase(data, name);
  const next: Ledger = base
    ? {
        ...data,
        hiddenCategories: [...(data.hiddenCategories ?? []), base],
      }
    : {
        ...data,
        customCategories: (data.customCategories ?? []).filter(
          (item) => item.name !== name,
        ),
      };
  return validateBackup(recategorize(next, name, "Outros"));
}
export const money = (c: number) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    c / 100,
  );
export const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export function validDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T12:00:00Z");
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function cents(value: string): number {
  const clean = value.trim().replace(/\s/g, "");
  if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(clean))
    throw new Error("Use um valor como 125,90, com até duas casas decimais.");
  const [whole, decimal = ""] = clean
    .replace(/\./g, "")
    .replace("-", "")
    .split(",");
  const n =
    (Number(whole) * 100 + Number(decimal.padEnd(2, "0"))) *
    (clean.startsWith("-") ? -1 : 1);
  if (!Number.isSafeInteger(n) || Math.abs(n) > 100_000_000_000)
    throw new Error("O valor máximo é R$ 1 bilhão.");
  return n;
}
export function monthShift(month: string, offset: number) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + offset, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export function monthEnd(month: string) {
  const [y, m] = month.split("-").map(Number);
  return `${month}-${new Date(y, m, 0).getDate()}`;
}
export function occurrences(data: Ledger, through: string): Occurrence[] {
  const result: Occurrence[] = [];
  for (const e of data.entries) {
    if (!e.recurring) {
      if (e.date <= through) result.push({ ...e, sourceId: e.id, key: e.id });
      continue;
    }
    for (
      let month = e.date.slice(0, 7);
      month <= through.slice(0, 7);
      month = monthShift(month, 1)
    ) {
      const date = `${month}-${String(Math.min(Number(e.date.slice(8)), Number(monthEnd(month).slice(8)))).padStart(2, "0")}`;
      if (e.endDate && date > e.endDate) break;
      const key = `${e.id}@${month}`,
        override = data.overrides[key];
      if (override === null) continue;
      const item = override ?? {
        ...e,
        date,
        status: date === e.date ? e.status : ("planned" as const),
      };
      if (item.date <= through) result.push({ ...item, sourceId: e.id, key });
    }
  }
  return result;
}
export const signed = (e: Entry) =>
  e.type === "income" ? e.amount : -e.amount;
export const entryKind = (e: Entry): Classification =>
  e.classification ??
  (e.type === "income" ? "account_income" : "account_expense");
export function cashEffect(e: Entry) {
  if (e.benefit) return 0;
  const kind = entryKind(e);
  return ["card_purchase", "card_refund", "card_payment_credit"].includes(kind)
    ? 0
    : signed(e);
}
export function spendingEffect(e: Entry) {
  const k = entryKind(e);
  return ["account_expense", "card_purchase"].includes(k)
    ? e.amount
    : k === "card_refund"
      ? -e.amount
      : 0;
}
export function incomeEffect(e: Entry) {
  if (e.benefit) return 0;
  return entryKind(e) === "account_income" ? e.amount : 0;
}
export function invoiceBalance(
  data: Ledger,
  invoiceId: string,
  through = "2099-12-31",
) {
  const items = data.entries.filter(
    (e) => e.invoiceId === invoiceId && e.date <= through,
  );
  const charged = items.reduce(
    (a, e) =>
      a +
      (entryKind(e) === "card_purchase"
        ? e.amount
        : entryKind(e) === "card_refund"
          ? -e.amount
          : 0),
    0,
  );
  const groups = new Map<string, number>();
  for (const e of items.filter(
    (e) =>
      ["card_payment", "card_payment_credit"].includes(entryKind(e)) &&
      e.status === "done",
  ))
    groups.set(
      e.settlementId ?? e.id,
      Math.max(groups.get(e.settlementId ?? e.id) ?? 0, e.amount),
    );
  const paid = [...groups.values()].reduce((a, v) => a + v, 0);
  return {
    charged,
    paid,
    outstanding: Math.max(0, charged - paid),
    credit: Math.max(0, paid - charged),
  };
}
export function balances(data: Ledger, today: string, month: string) {
  const end = monthEnd(month),
    items = occurrences(data, today > end ? today : end);
  const current =
    data.initialBalance +
    items
      .filter((e) => e.status === "done" && e.date <= today)
      .reduce((a, e) => a + cashEffect(e), 0);
  const projected =
    data.initialBalance +
    items.filter((e) => e.date <= end).reduce((a, e) => a + cashEffect(e), 0);
  const monthly = items.filter((e) => e.date.startsWith(month));
  const total = (type: Entry["type"], status: Entry["status"]) =>
    monthly
      .filter((e) => e.status === status)
      .reduce(
        (a, e) => a + (type === "income" ? incomeEffect(e) : spendingEffect(e)),
        0,
      );
  return {
    current,
    projected,
    income: total("income", "done"),
    expense: total("expense", "done"),
    plannedIncome: total("income", "planned"),
    plannedExpense: total("expense", "planned"),
  };
}
function isEntry(value: unknown): value is Entry {
  if (!value || typeof value !== "object") return false;
  const e = value as Entry;
  return (
    typeof e.id === "string" &&
    /^[a-zA-Z0-9-]{1,80}$/.test(e.id) &&
    typeof e.description === "string" &&
    e.description.trim().length > 0 &&
    e.description.length <= 1000 &&
    Number.isSafeInteger(e.amount) &&
    e.amount > 0 &&
    e.amount <= 100_000_000_000 &&
    validDate(e.date) &&
    typeof e.category === "string" &&
    e.category.length > 0 &&
    e.category.length <= 40 &&
    ["income", "expense"].includes(e.type) &&
    ["done", "planned"].includes(e.status) &&
    typeof e.recurring === "boolean" &&
    (e.endDate === undefined || (validDate(e.endDate) && e.endDate >= e.date)) &&
    (e.benefit === undefined ||
      (typeof e.benefit === "boolean" && (!e.benefit || e.type === "income")))
  );
}
export function validateBackup(value: unknown): Ledger {
  const fail = (): never => {
    throw new Error(
      "Backup inválido. Confira a versão, os valores, as datas e as recorrências do arquivo.",
    );
  };
  if (!value || typeof value !== "object") return fail();
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1 && raw.version !== 2) return fail();
  const d = (
    raw.version === 1 ? { ...raw, version: 2, invoices: [], imports: [] } : raw
  ) as Ledger;
  if (
    d.version !== 2 ||
    !Number.isSafeInteger(d.initialBalance) ||
    Math.abs(d.initialBalance) > 100_000_000_000 ||
    !Array.isArray(d.entries) ||
    d.entries.length > 10000 ||
    !d.entries.every(isEntry) ||
    new Set(d.entries.map((e) => e.id)).size !== d.entries.length ||
    !d.overrides ||
    typeof d.overrides !== "object" ||
    Array.isArray(d.overrides) ||
    Object.keys(d.overrides).length > 50000
  )
    return fail();
  if (
    d.customCategories !== undefined &&
    (!Array.isArray(d.customCategories) ||
      d.customCategories.length > 200 ||
      !d.customCategories.every(
        (c) =>
          c &&
          typeof c.name === "string" &&
          c.name.trim() === c.name &&
          c.name.length > 0 &&
          c.name.length <= 40 &&
          typeof c.color === "string" &&
          /^#[0-9a-f]{6}$/i.test(c.color),
      ))
  )
    return fail();
  if (
    d.categoryOverrides !== undefined &&
    (!d.categoryOverrides ||
      typeof d.categoryOverrides !== "object" ||
      Array.isArray(d.categoryOverrides) ||
      Object.entries(d.categoryOverrides).some(
        ([key, value]) =>
          !categories.some((name) => name === key) ||
          (key === "Outros" && value?.name !== "Outros") ||
          !value ||
          typeof value.name !== "string" ||
          typeof value.color !== "string" ||
          !categoryValid(value),
      ))
  )
    return fail();
  if (
    d.hiddenCategories !== undefined &&
    (!Array.isArray(d.hiddenCategories) ||
      d.hiddenCategories.some(
        (name) =>
          typeof name !== "string" ||
          name === "Outros" ||
          !categories.some((base) => base === name),
      ) ||
      new Set(d.hiddenCategories).size !== d.hiddenCategories.length)
  )
    return fail();
  const names = categoryOptions(d).map((c) =>
    c.name.toLocaleLowerCase("pt-BR"),
  );
  if (new Set(names).size !== names.length) return fail();
  const allowed = new Set(categoryOptions(d).map((c) => c.name));
  if (d.entries.some((e) => !allowed.has(e.category))) return fail();
  for (const [key, e] of Object.entries(d.overrides)) {
    const [id, month, extra] = key.split("@"),
      source = d.entries.find((e) => e.id === id && e.recurring);
    if (
      extra ||
      !source ||
      !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month) ||
      month < source.date.slice(0, 7) ||
      (source.endDate && month > source.endDate.slice(0, 7))
    )
      return fail();
    if (
      e !== null &&
      (!isEntry(e) ||
        !allowed.has(e.category) ||
        e.id !== id ||
        e.recurring ||
        e.date.slice(0, 7) !== month)
    )
      return fail();
  }
  validateBankData(d);
  return structuredClone(d);
}
export function saveOccurrence(d: Ledger, o: Occurrence, e: Entry): Ledger {
  return o.key.includes("@")
    ? {
        ...d,
        overrides: { ...d.overrides, [o.key]: { ...e, recurring: false } },
      }
    : { ...d, entries: d.entries.map((x) => (x.id === o.sourceId ? e : x)) };
}
export function deleteOccurrence(d: Ledger, o: Occurrence): Ledger {
  return o.key.includes("@")
    ? { ...d, overrides: { ...d.overrides, [o.key]: null } }
    : { ...d, entries: d.entries.filter((e) => e.id !== o.id) };
}
export function monthsBetween(startMonth: string, endMonth: string): number {
  const [y1, m1] = startMonth.split("-").map(Number);
  const [y2, m2] = endMonth.split("-").map(Number);
  return (y2 - y1) * 12 + (m2 - m1);
}
export function installmentInfo(
  source: Entry,
  month: string,
): { current: number; total: number; endMonth: string } | null {
  if (!source.recurring || !source.endDate) return null;
  const startMonth = source.date.slice(0, 7);
  const endMonth = source.endDate.slice(0, 7);
  const total = monthsBetween(startMonth, endMonth) + 1;
  const current = monthsBetween(startMonth, month) + 1;
  if (total < 1 || current < 1 || current > total) return null;
  return { current, total, endMonth };
}
function withEndDate(entry: Entry, endDate?: string): Entry {
  const rest = { ...entry };
  delete rest.endDate;
  return endDate ? { ...rest, endDate } : rest;
}
function withBenefit(entry: Entry, benefit?: boolean): Entry {
  const rest = { ...entry };
  delete rest.benefit;
  return benefit && rest.type === "income" ? { ...rest, benefit: true } : rest;
}
export function saveRecurringFromMonth(
  data: Ledger,
  occurrence: Occurrence,
  updated: {
    description: string;
    amount: number;
    type: Entry["type"];
    category: string;
    endDate?: string;
    benefit?: boolean;
  },
  newId?: string,
): Ledger {
  const source = data.entries.find(
    (e) => e.id === occurrence.sourceId && e.recurring,
  );
  if (!source) throw new Error("Série fixa não encontrada.");
  const [, editMonth, extra] = occurrence.key.split("@");
  if (extra || !editMonth || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(editMonth))
    throw new Error("Parcela recorrente inválida.");
  const startMonth = source.date.slice(0, 7);
  if (
    updated.endDate !== undefined &&
    (!validDate(updated.endDate) || updated.endDate.slice(0, 7) < editMonth)
  )
    throw new Error(
      "O mês final deve ser igual ou posterior ao mês selecionado.",
    );
  const filterOverrides = (keepMonth: (month: string) => boolean) =>
    Object.fromEntries(
      Object.entries(data.overrides).filter(([key]) => {
        if (!key.startsWith(source.id + "@")) return true;
        const month = key.split("@")[1];
        return Boolean(month && keepMonth(month));
      }),
    );
  if (editMonth <= startMonth) {
    if (updated.endDate !== undefined && updated.endDate < source.date)
      throw new Error(
        "A data final deve ser igual ou posterior ao início da série.",
      );
    const next: Ledger = {
      ...data,
      entries: data.entries.map((e) =>
        e.id === source.id
          ? withBenefit(
              withEndDate(
                {
                  ...e,
                  description: updated.description,
                  amount: updated.amount,
                  type: updated.type,
                  category: updated.category,
                  recurring: true,
                },
                updated.endDate,
              ),
              updated.benefit,
            )
          : e,
      ),
      overrides: filterOverrides((m) => m < editMonth),
    };
    return validateBackup(next);
  }
  const prevEndDate = monthEnd(monthShift(editMonth, -1));
  const day = String(
    Math.min(Number(source.date.slice(8)), Number(monthEnd(editMonth).slice(8))),
  ).padStart(2, "0");
  const nextDate = `${editMonth}-${day}`;
  if (updated.endDate !== undefined && updated.endDate < nextDate)
    throw new Error(
      "A data final deve ser igual ou posterior ao mês selecionado.",
    );
  const nextSeries = withBenefit(
    withEndDate(
      {
        id: newId ?? crypto.randomUUID(),
        description: updated.description,
        amount: updated.amount,
        date: nextDate,
        category: updated.category,
        type: updated.type,
        status: "planned",
        recurring: true,
      },
      updated.endDate,
    ),
    updated.benefit,
  );
  const next: Ledger = {
    ...data,
    entries: [
      ...data.entries.map((e) =>
        e.id === source.id ? { ...e, endDate: prevEndDate } : e,
      ),
      nextSeries,
    ],
    overrides: filterOverrides((m) => m < editMonth),
  };
  return validateBackup(next);
}
export function endRecurringFromMonth(
  data: Ledger,
  occurrence: Occurrence,
): Ledger {
  const source = data.entries.find(
    (e) => e.id === occurrence.sourceId && e.recurring,
  );
  if (!source) throw new Error("Série fixa não encontrada.");
  const [, editMonth, extra] = occurrence.key.split("@");
  if (extra || !editMonth || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(editMonth))
    throw new Error("Parcela recorrente inválida.");
  const startMonth = source.date.slice(0, 7);
  if (editMonth <= startMonth) {
    const next: Ledger = {
      ...data,
      entries: data.entries.filter((e) => e.id !== source.id),
      overrides: Object.fromEntries(
        Object.entries(data.overrides).filter(
          ([key]) => !key.startsWith(source.id + "@"),
        ),
      ),
    };
    return validateBackup(next);
  }
  const prevEndDate = monthEnd(monthShift(editMonth, -1));
  const next: Ledger = {
    ...data,
    entries: data.entries.map((e) =>
      e.id === source.id ? { ...e, endDate: prevEndDate } : e,
    ),
    overrides: Object.fromEntries(
      Object.entries(data.overrides).filter(([key]) => {
        if (!key.startsWith(source.id + "@")) return true;
        const month = key.split("@")[1];
        return Boolean(month && month < editMonth);
      }),
    ),
  };
  return validateBackup(next);
}

export function validateBankData(d: Ledger) {
  const fail = (): never => {
    throw new Error(
      "Backup inválido: faturas, classificações ou histórico de importações inconsistentes.",
    );
  };
  const id = (x: unknown) =>
    typeof x === "string" && /^[a-zA-Z0-9-]{1,100}$/.test(x);
  const str = (x: unknown, max = 160) =>
    typeof x === "string" && x.trim().length > 0 && x.length <= max;
  if (
    !Array.isArray(d.invoices) ||
    !Array.isArray(d.imports) ||
    d.invoices.length > 1200 ||
    d.imports.length > 10000
  )
    return fail();
  for (const i of d.invoices)
    if (
      !i ||
      !id(i.id) ||
      !/^20\d{2}-(0[1-9]|1[0-2])$/.test(i.month) ||
      !validDate(i.dueDate) ||
      (i.inferred !== undefined && typeof i.inferred !== "boolean")
    )
      return fail();
  if (
    new Set(d.invoices.map((i) => i.id)).size !== d.invoices.length ||
    new Set(d.invoices.map((i) => i.month)).size !== d.invoices.length
  )
    return fail();
  const accountIds = new Set<string>(),
    recordIds = new Set<string>(),
    fileLines = new Set<string>();
  for (const r of d.imports) {
    if (
      !r ||
      !id(r.id) ||
      recordIds.has(r.id) ||
      !["account", "card"].includes(r.format) ||
      typeof r.hash !== "string" ||
      !/^[a-f0-9]{64}$/.test(r.hash) ||
      typeof r.createdAt !== "string" ||
      !Number.isFinite(Date.parse(r.createdAt)) ||
      !Array.isArray(r.lines) ||
      r.lines.length > 10000 ||
      !r.lines.every((l) => Number.isInteger(l) && l >= 2) ||
      new Set(r.lines).size !== r.lines.length ||
      !Array.isArray(r.accountIds) ||
      !r.accountIds.every((x) => str(x)) ||
      (r.format === "card" && r.accountIds.length)
    )
      return fail();
    recordIds.add(r.id);
    for (const line of r.lines) {
      const key = r.hash + ":" + line;
      if (fileLines.has(key)) return fail();
      fileLines.add(key);
    }
    for (const external of r.accountIds) {
      if (accountIds.has(external)) return fail();
      accountIds.add(external);
    }
  }
  const pluggySeen = new Set<string>();
  if (d.openFinance !== undefined) {
    const of = d.openFinance;
    if (
      !of ||
      typeof of !== "object" ||
      Array.isArray(of) ||
      (of.lastSyncedAt !== undefined &&
        (typeof of.lastSyncedAt !== "string" ||
          !Number.isFinite(Date.parse(of.lastSyncedAt)))) ||
      (of.bankUpdatedAt !== undefined &&
        (typeof of.bankUpdatedAt !== "string" ||
          !Number.isFinite(Date.parse(of.bankUpdatedAt)))) ||
      (of.nextAutoSyncAt !== undefined &&
        (typeof of.nextAutoSyncAt !== "string" ||
          !Number.isFinite(Date.parse(of.nextAutoSyncAt)))) ||
      (of.isMeuPluggy !== undefined && typeof of.isMeuPluggy !== "boolean") ||
      (of.ownerName !== undefined &&
        (typeof of.ownerName !== "string" || of.ownerName.length > 120)) ||
      (of.syncFrom !== undefined && !validDate(of.syncFrom)) ||
      !Array.isArray(of.seenIds) ||
      of.seenIds.length > 50000 ||
      !of.seenIds.every((x) => str(x, 200)) ||
      new Set(of.seenIds).size !== of.seenIds.length ||
      !Array.isArray(of.accounts) ||
      of.accounts.length > 100 ||
      of.accounts.some(
        (a) =>
          !a ||
          typeof a !== "object" ||
          !str(a.id, 160) ||
          !str(a.itemId, 160) ||
          !str(a.institution, 120) ||
          !str(a.name, 160) ||
          !["account", "card"].includes(a.format) ||
          !Number.isSafeInteger(a.balance) ||
          Math.abs(a.balance) > 100_000_000_000 ||
          (a.subtype !== undefined && !str(a.subtype, 80)) ||
          (a.number !== undefined && !str(a.number, 80)) ||
          (a.brand !== undefined && !str(a.brand, 60)) ||
          (a.creditLimit !== undefined &&
            (!Number.isSafeInteger(a.creditLimit) ||
              a.creditLimit < 0 ||
              a.creditLimit > 100_000_000_000)) ||
          (a.availableCreditLimit !== undefined &&
            (!Number.isSafeInteger(a.availableCreditLimit) ||
              Math.abs(a.availableCreditLimit) > 100_000_000_000)) ||
          (a.balanceDueDate !== undefined && !validDate(a.balanceDueDate)) ||
          (a.balanceCloseDate !== undefined &&
            !validDate(a.balanceCloseDate)) ||
          (a.minimumPayment !== undefined &&
            (!Number.isSafeInteger(a.minimumPayment) ||
              a.minimumPayment < 0 ||
              a.minimumPayment > 100_000_000_000)) ||
          (a.bills !== undefined &&
            (!Array.isArray(a.bills) ||
              a.bills.length > 48 ||
              a.bills.some(
                (b) =>
                  !b ||
                  typeof b !== "object" ||
                  !str(b.id, 160) ||
                  !validDate(b.dueDate) ||
                  (b.closingDate !== undefined && !validDate(b.closingDate)) ||
                  !Number.isSafeInteger(b.totalAmount) ||
                  Math.abs(b.totalAmount) > 100_000_000_000 ||
                  (b.minimumPaymentAmount !== undefined &&
                    (!Number.isSafeInteger(b.minimumPaymentAmount) ||
                      b.minimumPaymentAmount < 0 ||
                      b.minimumPaymentAmount > 100_000_000_000)) ||
                  (b.paidAmount !== undefined &&
                    (!Number.isSafeInteger(b.paidAmount) ||
                      b.paidAmount < 0 ||
                      b.paidAmount > 100_000_000_000)),
              ))) ||
          (a.lastUpdatedAt !== undefined &&
            (typeof a.lastUpdatedAt !== "string" ||
              !Number.isFinite(Date.parse(a.lastUpdatedAt)))),
      )
    )
      return fail();
    for (const seenId of of.seenIds) pluggySeen.add(seenId);
  }
  const groups = new Map<string, Entry[]>(),
    entryExternal = new Set<string>(),
    originLines = new Set<string>(),
    pluggyExternal = new Set<string>();
  for (const e of [
    ...d.entries,
    ...Object.values(d.overrides).filter((e): e is Entry => e !== null),
  ]) {
    const kind = entryKind(e);
    if (
      e.classification !== undefined &&
      !classifications.includes(e.classification)
    )
      return fail();
    const incoming = [
      "account_income",
      "transfer_in",
      "card_refund",
      "card_payment_credit",
    ].includes(kind);
    if (
      e.classification &&
      ((incoming ? "income" : "expense") !== e.type || e.recurring)
    )
      return fail();
    const invoiceExists = d.invoices.some((i) => i.id === e.invoiceId);
    if (
      kind.startsWith("card_") &&
      (e.status !== "done" ||
        (e.invoiceId !== undefined && !invoiceExists) ||
        (kind === "card_payment_credit" && !invoiceExists))
    )
      return fail();
    if (!kind.startsWith("card_") && e.invoiceId !== undefined) return fail();
    if (e.origin) {
      if (e.origin.source === "pluggy") {
        const o = e.origin;
        if (
          e.recurring ||
          !e.classification ||
          !str(o.externalId, 200) ||
          !str(o.itemId, 160) ||
          !str(o.accountId, 160) ||
          !str(o.institution, 120) ||
          !str(o.accountName, 160) ||
          !["account", "card"].includes(o.format) ||
          (o.pending !== undefined && typeof o.pending !== "boolean") ||
          !pluggySeen.has(o.externalId) ||
          pluggyExternal.has(o.externalId)
        )
          return fail();
        pluggyExternal.add(o.externalId);
        if (
          o.format === "account" &&
          ["card_purchase", "card_refund", "card_payment_credit"].includes(kind)
        )
          return fail();
        if (
          o.format === "card" &&
          !["card_purchase", "card_refund", "card_payment_credit"].includes(kind)
        )
          return fail();
      } else {
        const o = e.origin,
          r = d.imports.find((r) => r.id === o.importId);
        if (
          (o.source !== undefined && o.source !== "csv") ||
          !r ||
          !["card", "account"].includes(o.format) ||
          o.format !== r.format ||
          !r.lines.includes(o.line) ||
          e.recurring ||
          !e.classification
        )
          return fail();
        const originKey = o.importId + ":" + o.line;
        if (originLines.has(originKey)) return fail();
        originLines.add(originKey);
        if (o.format === "account") {
          if (
            !str(o.externalId) ||
            !r.accountIds.includes(o.externalId!) ||
            entryExternal.has(o.externalId!)
          )
            return fail();
          entryExternal.add(o.externalId!);
          if (
            ["card_purchase", "card_refund", "card_payment_credit"].includes(
              kind,
            )
          )
            return fail();
        } else if (
          !["card_purchase", "card_refund", "card_payment_credit"].includes(
            kind,
          ) ||
          o.externalId !== undefined
        )
          return fail();
      }
    }
    if (e.settlementId !== undefined) {
      if (
        !id(e.settlementId) ||
        !["card_payment", "card_payment_credit"].includes(kind)
      )
        return fail();
      const g = groups.get(e.settlementId) ?? [];
      g.push(e);
      groups.set(e.settlementId, g);
    }
  }
  for (const group of groups.values()) {
    if (
      group.length > 2 ||
      new Set(group.map((e) => entryKind(e))).size !== group.length ||
      group.some(
        (e) =>
          e.amount !== group[0].amount || e.invoiceId !== group[0].invoiceId,
      )
    )
      return fail();
  }
}
