import {
  entryKind,
  validDate,
  validateBackup,
  type Classification,
  type Entry,
  type Ledger,
  type OpenFinanceAccount,
} from "./finance.ts";

export type PluggyNormalizedTransaction = {
  id: string;
  itemId: string;
  accountId: string;
  institution: string;
  accountName: string;
  format: "account" | "card";
  date: string;
  description: string;
  amountCents: number;
  type?: "DEBIT" | "CREDIT";
  status?: string;
  installmentNumber?: number;
  totalInstallments?: number;
};

export type PluggySyncPayload = {
  syncedAt: string;
  dateFrom: string;
  dateTo: string;
  items: {
    id: string;
    connectorName: string;
    status: string;
    lastUpdatedAt?: string;
  }[];
  accounts: OpenFinanceAccount[];
  transactions: PluggyNormalizedTransaction[];
};

export type PluggyStatusResponse = {
  configured: boolean;
  missing: string[];
  itemCount: number;
  defaultSyncFrom?: string;
};

export type PluggyMergeResult = {
  ledger: Ledger;
  addedVisible: number;
  addedHiddenPayments: number;
  ignoredCardPayments: number;
  skippedDuplicates: number;
  skippedCsvOverlap: number;
  skippedPending: number;
  targetMonth?: string;
};

const normalized = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();

const KNOWN_INSTITUTIONS: [RegExp, string][] = [
  [/\bnubank\b|\bnu pagamentos\b|\bnu financeira\b|\bnuconta\b/, "Nubank"],
  [/\bbradesco\b|\bnext\b/, "Bradesco"],
  [/\bitau\b|\buniclass\b/, "Itaú"],
  [/\bsantander\b/, "Santander"],
  [/\bbanco do brasil\b|\bourocard\b/, "Banco do Brasil"],
  [/\bbanco inter\b|\binter\b/, "Inter"],
  [/\bcaixa\b/, "Caixa"],
  [/\bc6\b/, "C6 Bank"],
  [/\bbtg\b/, "BTG Pactual"],
  [/\bxp\b/, "XP"],
  [/\bpicpay\b/, "PicPay"],
  [/\bmercado pago\b/, "Mercado Pago"],
];

export function detectKnownInstitution(text: string): string | null {
  const norm = normalized(text);
  for (const [pattern, label] of KNOWN_INSTITUTIONS) {
    if (pattern.test(norm)) return label;
  }
  return null;
}

export function inferInstitutionName(
  connectorName: string,
  accountName?: string,
  marketingName?: string,
): string {
  const cleanConnector = connectorName.trim();
  const normConnector = normalized(cleanConnector);
  if (
    cleanConnector &&
    normConnector !== "meupluggy" &&
    normConnector !== "meu pluggy"
  )
    return cleanConnector;

  return (
    detectKnownInstitution(`${marketingName ?? ""} ${accountName ?? ""}`) ??
    (marketingName?.trim() || accountName?.trim() || "Meu Pluggy")
  );
}

export function formatAccountSubtype(
  subtype?: string,
  format?: "account" | "card",
): string {
  switch (subtype?.toUpperCase()) {
    case "CHECKING_ACCOUNT":
      return "Conta corrente";
    case "SAVINGS_ACCOUNT":
      return "Poupança";
    case "CREDIT_CARD":
      return "Cartão de crédito";
    default:
      return format === "card" ? "Cartão" : "Conta";
  }
}

export function formatMaskedNumber(num?: string): string {
  const clean = (num ?? "").trim();
  if (!clean) return "";
  const maskedCard = clean.match(/^(?:x+|\*+)\s*(\d{4})$/i);
  if (maskedCard) return `xxxx ${maskedCard[1]}`;
  if (/^\d{4}$/.test(clean)) return `xxxx ${clean}`;
  return clean;
}

const UPPER_ACRONYMS = new Set(["XP", "C6", "BTG", "PJ", "MEI", "VIP", "BRB"]);
const LOWER_WORDS = new Set(["de", "da", "do", "dos", "das", "e"]);

export function formatCardDisplayName(name: string): string {
  const clean = name.trim().replace(/\s+/g, " ");
  if (!clean) return "Cartão";
  const isAllUpper = clean === clean.toLocaleUpperCase("pt-BR");
  const isAllLower = clean === clean.toLocaleLowerCase("pt-BR");
  if (!isAllUpper && !isAllLower) return clean;

  return clean
    .split(" ")
    .map((word, index) => {
      const upper = word.toLocaleUpperCase("pt-BR");
      if (UPPER_ACRONYMS.has(upper)) return upper;
      const lower = word.toLocaleLowerCase("pt-BR");
      if (index > 0 && LOWER_WORDS.has(lower)) return lower;
      return lower.charAt(0).toLocaleUpperCase("pt-BR") + lower.slice(1);
    })
    .join(" ");
}

export type InstitutionBankGroup = {
  institution: string;
  totalBalance: number;
  sharePct: number;
  accounts: OpenFinanceAccount[];
};

export function groupBankAccounts(accounts: OpenFinanceAccount[]): {
  totalBalance: number;
  groups: InstitutionBankGroup[];
} {
  const bankAccounts = accounts.filter((acc) => acc.format === "account");
  const totalBalance = bankAccounts.reduce((sum, acc) => sum + acc.balance, 0);
  const byInst = new Map<string, OpenFinanceAccount[]>();
  for (const acc of bankAccounts) {
    const list = byInst.get(acc.institution) ?? [];
    list.push(acc);
    byInst.set(acc.institution, list);
  }
  const groups: InstitutionBankGroup[] = Array.from(byInst.entries())
    .map(([institution, list]) => {
      const sorted = [...list].sort(
        (a, b) => b.balance - a.balance || a.name.localeCompare(b.name, "pt-BR"),
      );
      const groupTotal = sorted.reduce((sum, acc) => sum + acc.balance, 0);
      const sharePct =
        totalBalance > 0
          ? Number(((groupTotal / totalBalance) * 100).toFixed(1))
          : 0;
      return {
        institution,
        totalBalance: groupTotal,
        sharePct,
        accounts: sorted,
      };
    })
    .sort(
      (a, b) =>
        b.totalBalance - a.totalBalance ||
        a.institution.localeCompare(b.institution, "pt-BR"),
    );
  return { totalBalance, groups };
}

export function summarizeCreditCards(accounts: OpenFinanceAccount[]): {
  totalBalance: number;
  totalLimit: number;
  hasLimit: boolean;
  utilizationPct: number | null;
  cards: OpenFinanceAccount[];
} {
  const cards = accounts
    .filter((acc) => acc.format === "card")
    .sort(
      (a, b) => b.balance - a.balance || a.name.localeCompare(b.name, "pt-BR"),
    );
  const totalBalance = cards.reduce((sum, acc) => sum + acc.balance, 0);
  const totalLimit = cards.reduce(
    (sum, acc) => sum + (acc.creditLimit ?? 0),
    0,
  );
  const hasLimit = totalLimit > 0;
  const utilizationPct = hasLimit
    ? Math.round((totalBalance / totalLimit) * 100)
    : null;
  return { totalBalance, totalLimit, hasLimit, utilizationPct, cards };
}

export type CardBillStatus =
  | "paid"
  | "zero"
  | "overdue"
  | "due_soon"
  | "upcoming"
  | "open";

export type CardBillSummary = {
  card: OpenFinanceAccount;
  dueDate?: string;
  closingDate?: string;
  hasMonthBill: boolean;
  billAmount: number;
  committedBalance: number;
  futureInstallmentsBalance: number;
  paidAmount: number;
  remainingToPay: number;
  minimumPayment?: number;
  availableLimit?: number;
  utilizationPct: number | null;
  dueInDays: number | null;
  status: CardBillStatus;
  badgeLabel: string;
  billsCount: number;
};

export function daysBetweenISO(fromISO: string, toISO: string): number {
  const fromMs = Date.parse(fromISO + "T12:00:00Z");
  const toMs = Date.parse(toISO + "T12:00:00Z");
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function formatDueBadge(
  dueDate: string | undefined,
  dueInDays: number | null,
  status: CardBillStatus,
): string {
  const ddmm = dueDate ? `${dueDate.slice(8, 10)}/${dueDate.slice(5, 7)}` : "";
  switch (status) {
    case "paid":
      return ddmm ? `Fatura paga · ${ddmm}` : "Fatura paga";
    case "zero":
      return ddmm ? `Fatura zerada · ${ddmm}` : "Fatura zerada";
    case "overdue":
      return ddmm ? `Vencida · ${ddmm}` : "Fatura vencida";
    case "due_soon": {
      const prefix =
        dueInDays === 0
          ? "Vence hoje"
          : dueInDays === 1
            ? "Vence amanhã"
            : `Vence em ${dueInDays}d`;
      return ddmm ? `${prefix} · ${ddmm}` : prefix;
    }
    case "upcoming":
      return dueInDays !== null && dueInDays <= 30
        ? `Vence em ${dueInDays}d · ${ddmm}`
        : ddmm
          ? `Vence ${ddmm}`
          : "Em aberto";
    default:
      return ddmm ? `Vence ${ddmm}` : "Fatura em aberto";
  }
}

export function summarizeCardBillForMonth(
  card: OpenFinanceAccount,
  month: string,
  today: string,
): CardBillSummary {
  const bills = card.bills ?? [];
  const monthBill = bills.find((b) => b.dueDate.startsWith(month));
  const dueMatchBill = card.balanceDueDate
    ? bills.find((b) => b.dueDate === card.balanceDueDate)
    : undefined;
  const upcomingBill = [...bills]
    .filter((b) => b.dueDate >= today)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate))[0];
  const chosenBill = monthBill ?? dueMatchBill ?? upcomingBill;
  const hasMonthBill = Boolean(chosenBill);

  const dueDate = chosenBill?.dueDate ?? card.balanceDueDate;
  const closingDate = chosenBill?.closingDate ?? card.balanceCloseDate;
  const billAmount = chosenBill?.totalAmount ?? card.balance;
  const committedBalance = card.balance;
  const futureInstallmentsBalance = hasMonthBill
    ? Math.max(0, card.balance - billAmount)
    : 0;
  const paidAmount = chosenBill?.paidAmount ?? 0;
  const remainingToPay = Math.max(0, billAmount - paidAmount);
  const minimumPayment = chosenBill?.minimumPaymentAmount ?? card.minimumPayment;
  const dueInDays = dueDate ? daysBetweenISO(today, dueDate) : null;

  let status: CardBillStatus = "open";
  if (hasMonthBill && billAmount === 0) {
    status = "zero";
  } else if (billAmount > 0 && paidAmount >= billAmount) {
    status = "paid";
  } else if (dueInDays !== null && dueInDays < 0 && remainingToPay > 0) {
    status = "overdue";
  } else if (
    dueInDays !== null &&
    dueInDays >= 0 &&
    dueInDays <= 5 &&
    remainingToPay > 0
  ) {
    status = "due_soon";
  } else if (dueInDays !== null && dueInDays > 5) {
    status = "upcoming";
  }

  const availableLimit =
    card.availableCreditLimit ??
    (card.creditLimit !== undefined
      ? Math.max(0, card.creditLimit - card.balance)
      : undefined);
  const utilizationPct =
    card.creditLimit !== undefined && card.creditLimit > 0
      ? Math.round((card.balance / card.creditLimit) * 100)
      : null;

  return {
    card,
    dueDate,
    closingDate,
    hasMonthBill,
    billAmount,
    committedBalance,
    futureInstallmentsBalance,
    paidAmount,
    remainingToPay,
    minimumPayment,
    availableLimit,
    utilizationPct,
    dueInDays,
    status,
    badgeLabel: formatDueBadge(dueDate, dueInDays, status),
    billsCount: bills.length,
  };
}

function billSortRank(status: CardBillStatus): number {
  if (status === "paid") return 2;
  if (status === "zero") return 1;
  return 0;
}

export function summarizeOpenFinanceOverview(
  accounts: OpenFinanceAccount[],
  month: string,
  today: string,
): {
  bankSummary: ReturnType<typeof groupBankAccounts>;
  cardSummary: ReturnType<typeof summarizeCreditCards>;
  cardBills: CardBillSummary[];
  monthBillsTotal: number;
  monthBillsRemaining: number;
  totalCommittedLimit: number;
  hasAnyRealBill: boolean;
  totalAvailableLimit: number;
  netAfterCards: number;
  nextDue: CardBillSummary | null;
} {
  const bankSummary = groupBankAccounts(accounts);
  const cardSummary = summarizeCreditCards(accounts);
  const cardBills = cardSummary.cards
    .map((card) => summarizeCardBillForMonth(card, month, today))
    .sort((a, b) => {
      const rankDiff = billSortRank(a.status) - billSortRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      if (a.dueDate && b.dueDate) return a.dueDate.localeCompare(b.dueDate);
      if (a.dueDate) return -1;
      if (b.dueDate) return 1;
      return b.billAmount - a.billAmount;
    });

  const monthBillsTotal = cardBills.reduce((sum, b) => sum + b.billAmount, 0);
  const monthBillsRemaining = cardBills.reduce(
    (sum, b) => sum + b.remainingToPay,
    0,
  );
  const totalCommittedLimit = cardSummary.totalBalance;
  const hasAnyRealBill = cardBills.some((b) => b.hasMonthBill);
  const totalAvailableLimit = cardBills.reduce(
    (sum, b) => sum + (b.availableLimit ?? 0),
    0,
  );
  const netAfterCards = bankSummary.totalBalance - monthBillsRemaining;
  const nextDue =
    cardBills.find(
      (b) =>
        b.status !== "paid" && b.status !== "zero" && b.dueDate !== undefined,
    ) ?? null;

  return {
    bankSummary,
    cardSummary,
    cardBills,
    monthBillsTotal,
    monthBillsRemaining,
    totalCommittedLimit,
    hasAnyRealBill,
    totalAvailableLimit,
    netAfterCards,
    nextDue,
  };
}

const INSTITUTION_THEMES: Record<
  string,
  { short: string; bg: string; fg: string }
> = {
  Nubank: { short: "Nu", bg: "#2b1646", fg: "#cfa6ff" },
  Bradesco: { short: "Br", bg: "#3b1422", fg: "#ff8499" },
  "Itaú": { short: "It", bg: "#382110", fg: "#ffa257" },
  Inter: { short: "In", bg: "#382110", fg: "#ff9b4a" },
  Santander: { short: "Sa", bg: "#3a151b", fg: "#ff858c" },
  "Banco do Brasil": { short: "BB", bg: "#332c11", fg: "#f2d255" },
  "C6 Bank": { short: "C6", bg: "#222229", fg: "#e2e2eb" },
  "BTG Pactual": { short: "BT", bg: "#152338", fg: "#82b8ff" },
  XP: { short: "XP", bg: "#252429", fg: "#f0d473" },
  Caixa: { short: "Cx", bg: "#15253d", fg: "#7cb4ff" },
  PicPay: { short: "PP", bg: "#143025", fg: "#5ce0a8" },
  "Mercado Pago": { short: "MP", bg: "#14293d", fg: "#6ec3ff" },
};

export function institutionTheme(name: string): {
  short: string;
  bg: string;
  fg: string;
} {
  const known = INSTITUTION_THEMES[name];
  if (known) return known;
  const trimmed = name.trim();
  const short = trimmed
    ? trimmed
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? "")
        .join("")
        .slice(0, 2) || "OF"
    : "OF";
  return { short, bg: "#221d2d", fg: "#d5c9e8" };
}

export function classifyPluggyTransaction(
  tx: PluggyNormalizedTransaction,
): Classification {
  const desc = normalized(tx.description);
  if (tx.format === "card") {
    const isDebit = tx.type ? tx.type === "DEBIT" : tx.amountCents > 0;
    if (isDebit) return "card_purchase";
    if (
      /pagamento.*(fatura|recebido)|pagto.*fatura|credito.*pagamento|fatura.*paga/.test(
        desc,
      )
    )
      return "card_payment_credit";
    return "card_refund";
  }

  const isCredit = tx.type ? tx.type === "CREDIT" : tx.amountCents > 0;
  if (isCredit) return "account_income";
  if (
    /pagamento.*(fatura|cartao)|pagto.*fatura|fatura.*(nubank|bradesco|cartao)/.test(
      desc,
    )
  )
    return "card_payment";
  return "account_expense";
}

export function formatPluggyDescription(
  tx: PluggyNormalizedTransaction,
): string {
  let desc = tx.description.trim() || "Movimentação bancária";
  if (
    Number.isInteger(tx.installmentNumber) &&
    Number.isInteger(tx.totalInstallments) &&
    (tx.installmentNumber ?? 0) > 0 &&
    (tx.totalInstallments ?? 0) > 1
  ) {
    const marker = `${tx.installmentNumber}/${tx.totalInstallments}`;
    if (!desc.includes(marker)) desc = `${desc} (${marker})`;
  }
  return desc.slice(0, 1000);
}

export function reclassifyOptions(entry: Entry): Classification[] {
  if (!entry.origin) return [];
  if (entry.origin.format === "card") {
    if (entryKind(entry) === "card_purchase") return ["card_purchase"];
    return entry.invoiceId
      ? ["card_refund", "card_payment_credit"]
      : ["card_refund"];
  }
  return entry.type === "income"
    ? ["account_income", "transfer_in"]
    : ["account_expense", "transfer_out", "card_payment"];
}

export function mergePluggySync(
  data: Ledger,
  payload: PluggySyncPayload,
  idFactory: () => string = () => crypto.randomUUID(),
): PluggyMergeResult {
  const seenIds = new Set(data.openFinance?.seenIds ?? []);
  for (const entry of data.entries) {
    if (entry.origin?.source === "pluggy") seenIds.add(entry.origin.externalId);
  }

  const csvEntries = data.entries.filter(
    (entry) => entry.origin && entry.origin.source !== "pluggy",
  );
  const newEntries: Entry[] = [];
  const months = new Map<string, number>();

  let addedVisible = 0;
  let addedHiddenPayments = 0;
  let ignoredCardPayments = 0;
  let skippedDuplicates = 0;
  let skippedCsvOverlap = 0;
  let skippedPending = 0;

  for (const tx of payload.transactions) {
    const extId = tx.id.trim();
    const absAmount = Math.abs(Math.round(tx.amountCents));
    if (
      !extId ||
      extId.length > 200 ||
      absAmount === 0 ||
      absAmount > 100_000_000_000 ||
      !validDate(tx.date) ||
      tx.status?.toUpperCase() === "PENDING"
    ) {
      skippedPending += 1;
      continue;
    }

    if (seenIds.has(extId)) {
      skippedDuplicates += 1;
      continue;
    }

    const csvOverlap = csvEntries.some((entry) => {
      const kind = entryKind(entry);
      const formatMatches =
        tx.format === "card"
          ? kind.startsWith("card_")
          : !kind.startsWith("card_");
      return formatMatches && entry.date === tx.date && entry.amount === absAmount;
    });
    if (csvOverlap) {
      seenIds.add(extId);
      skippedCsvOverlap += 1;
      continue;
    }

    const classification = classifyPluggyTransaction(tx);
    seenIds.add(extId);
    if (classification === "card_payment_credit") {
      ignoredCardPayments += 1;
      continue;
    }

    const incoming = [
      "account_income",
      "transfer_in",
      "card_refund",
    ].includes(classification);

    const id = "pluggy-" + idFactory();
    const entry: Entry = {
      id,
      description: formatPluggyDescription(tx),
      amount: absAmount,
      date: tx.date,
      category: "Outros",
      type: incoming ? "income" : "expense",
      status: "done",
      recurring: false,
      classification,
      origin: {
        source: "pluggy",
        externalId: extId,
        itemId: tx.itemId,
        accountId: tx.accountId,
        institution: tx.institution,
        accountName: tx.accountName,
        format: tx.format,
      },
    };
    newEntries.push(entry);

    if (classification === "card_payment") {
      addedHiddenPayments += 1;
    } else {
      addedVisible += 1;
      const month = tx.date.slice(0, 7);
      months.set(month, (months.get(month) ?? 0) + 1);
    }
  }

  const next: Ledger = {
    ...data,
    entries: [...data.entries, ...newEntries],
    openFinance: {
      lastSyncedAt: payload.syncedAt,
      syncFrom: payload.dateFrom,
      seenIds: [...seenIds],
      accounts: payload.accounts,
    },
  };

  const targetMonth = [...months.entries()].sort(
    (a, b) => b[1] - a[1] || b[0].localeCompare(a[0]),
  )[0]?.[0];

  return {
    ledger: validateBackup(next),
    addedVisible,
    addedHiddenPayments,
    ignoredCardPayments,
    skippedDuplicates,
    skippedCsvOverlap,
    skippedPending,
    targetMonth,
  };
}
