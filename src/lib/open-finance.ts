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
    connectorId?: number;
    connectorName: string;
    status: string;
    lastUpdatedAt?: string;
    nextAutoSyncAt?: string;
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
  reconciledPending: number;
  pairedTransfers: number;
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
  | "open_cycle"
  | "open";

export type CardBillSummary = {
  card: OpenFinanceAccount;
  dueDate?: string;
  closingDate?: string;
  hasMonthBill: boolean;
  isOpenCycle?: boolean;
  openCycleCount?: number;
  previousClosedBill?: {
    dueDate?: string;
    totalAmount: number;
    paidAmount: number;
    status: "paid" | "zero";
  };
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

function shiftMonthDate(isoDate: string, monthsDelta: number): string {
  const year = Number(isoDate.slice(0, 4));
  const monthIdx = Number(isoDate.slice(5, 7)) - 1 + monthsDelta;
  const day = Number(isoDate.slice(8, 10));
  const firstOfTarget = new Date(Date.UTC(year, monthIdx, 1, 12, 0, 0));
  const lastDayOfTarget = new Date(
    Date.UTC(
      firstOfTarget.getUTCFullYear(),
      firstOfTarget.getUTCMonth() + 1,
      0,
      12,
      0,
      0,
    ),
  ).getUTCDate();
  const clampedDay = Math.min(day, lastDayOfTarget);
  return new Date(
    Date.UTC(
      firstOfTarget.getUTCFullYear(),
      firstOfTarget.getUTCMonth(),
      clampedDay,
      12,
      0,
      0,
    ),
  )
    .toISOString()
    .slice(0, 10);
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
    case "open_cycle":
      return ddmm ? `Fatura aberta · ${ddmm}` : "Fatura aberta";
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
  openCycle?: { amount: number; count: number; sinceDate?: string },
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

  const isCurrentOrFutureMonth = month >= today.slice(0, 7);
  if (
    isCurrentOrFutureMonth &&
    (status === "paid" || status === "zero") &&
    openCycle &&
    openCycle.amount > 0
  ) {
    const nextDueDate = dueDate ? shiftMonthDate(dueDate, 1) : undefined;
    const nextClosingDate = closingDate
      ? shiftMonthDate(closingDate, 1)
      : undefined;
    const nextDueInDays = nextDueDate
      ? daysBetweenISO(today, nextDueDate)
      : null;
    return {
      card,
      dueDate: nextDueDate,
      closingDate: nextClosingDate,
      hasMonthBill: true,
      isOpenCycle: true,
      openCycleCount: openCycle.count,
      previousClosedBill: {
        dueDate,
        totalAmount: billAmount,
        paidAmount,
        status,
      },
      billAmount: openCycle.amount,
      committedBalance,
      futureInstallmentsBalance: Math.max(0, card.balance - openCycle.amount),
      paidAmount: 0,
      remainingToPay: openCycle.amount,
      minimumPayment: undefined,
      availableLimit,
      utilizationPct,
      dueInDays: nextDueInDays,
      status: "open_cycle",
      badgeLabel: formatDueBadge(nextDueDate, nextDueInDays, "open_cycle"),
      billsCount: bills.length,
    };
  }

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
  if (status === "paid") return 3;
  if (status === "zero") return 2;
  if (status === "open_cycle") return 1;
  return 0;
}

export function summarizeOpenFinanceOverview(
  accounts: OpenFinanceAccount[],
  month: string,
  today: string,
  entries?: Entry[],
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
  const openCycles = entries
    ? summarizeOpenCardCycles(cardSummary.cards, entries)
    : undefined;
  const cardBills = cardSummary.cards
    .map((card) =>
      summarizeCardBillForMonth(card, month, today, openCycles?.[card.id]),
    )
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

const OWN_TRANSFER_RE = /\b(pix|transferencia|ted|doc|transf)\b/;

const PLUGGY_EXPENSE_CATEGORY_RULES: [RegExp, string][] = [
  [
    /\b(mercadolivre|mercado livre|shopee|aliexpress|shein|amazon|magalu|magazine luiza|casas bahia|kabum|pichau|brecho|centauro|renner|riachuelo|nichele|kalunga)\b/,
    "Compras",
  ],
  [
    /\b(ifood|99food|rappi|supermercado|superdia|condor|angeloni|carrefour|assai|atacadao|mercado(?!\s*(?:livre|pago))|padaria|pao|cafeter\w*|gastronomia|restaurante|lanchonete|acai|adega|pizza\w*|hamburg\w*|trigo)\b/,
    "Alimentação",
  ],
  [
    /\b(uber(?:rides?)?|99app|99pop|cabify|posto|combustivel|gasolina|etanol|estacionamento|parkart|pedagio|sem parar|veloe|onibus|rodoviaria|mecanica)\b/,
    "Transporte",
  ],
  [
    /\b(claro|vivo|tim|netflix|spotify|youtube|amazon prime|disney|hbo|globoplay|icloud|google one|openai|chatgpt|xbox|playstation)\b/,
    "Assinaturas",
  ],
  [
    /\b(farmacia|drogaria|droga raia|drogasil|pague menos|panvel|unimed|hapvida|clinica|hospital|laboratorio|odonto|dentista|medico)\b/,
    "Saúde",
  ],
  [
    /\b(escola|faculdade|universidade|uam|ead|udemy|alura|livraria)\b/,
    "Educação",
  ],
  [
    /\b(cinema|ingresso|sympla|eventim|teatro|level up|zig)\b/,
    "Lazer",
  ],
  [
    /\b(copel|sanepar|sabesp|enel|cemig|celesc|energia|saneamento|internet|ipva|detran|darf)\b/,
    "Contas",
  ],
  [/\b(aluguel|condominio|imobiliaria|quintoandar|iptu)\b/, "Moradia"],
];

export function inferPluggyCategory(
  description: string,
  classification: Classification,
): string {
  if (
    [
      "transfer_in",
      "transfer_out",
      "card_payment",
      "card_payment_credit",
    ].includes(classification)
  ) {
    return "Outros";
  }

  const desc = normalized(description);
  if (!desc) return "Outros";

  if (classification === "account_income") {
    if (/\b(salario|vencimento|proventos|folha|ferias)\b/.test(desc)) {
      return "Salário";
    }
    if (
      /\b(vale[- ]?alimentacao|alelo|sodexo|pluxee|swile)\b/.test(desc)
    ) {
      return "Vale-alimentação";
    }
    if (/\b(rendimento|rentab\w*|juros|dividendo|cdb|rdb|tesouro)\b/.test(desc)) {
      return "Rendimentos";
    }
    return "Outros";
  }

  for (const [pattern, category] of PLUGGY_EXPENSE_CATEGORY_RULES) {
    if (pattern.test(desc)) return category;
  }
  return "Outros";
}

export function recategorizePluggyEntries(entries: Entry[]): {
  entries: Entry[];
  categorizedCount: number;
} {
  let categorizedCount = 0;
  const next = entries.map((e) => {
    if (e.origin?.source !== "pluggy" || e.category !== "Outros") return e;
    const inferred = inferPluggyCategory(e.description, entryKind(e));
    if (inferred === "Outros" || inferred === e.category) return e;
    categorizedCount += 1;
    return { ...e, category: inferred };
  });
  return { entries: next, categorizedCount };
}

export function reconcileOwnAccountTransfers(
  entries: Entry[],
  ownerName?: string,
): {
  entries: Entry[];
  pairedTransfers: number;
} {
  const next = [...entries];
  const expenses: { idx: number; entry: Entry; accountId: string }[] = [];
  const incomes: { idx: number; entry: Entry; accountId: string }[] = [];
  const normOwner = normalized(ownerName ?? "").replace(/\s+/g, " ");
  const hasOwnerRule =
    normOwner.length >= 6 && normOwner.split(" ").filter(Boolean).length >= 2;
  let pairedTransfers = 0;

  if (hasOwnerRule) {
    for (let i = 0; i < next.length; i += 1) {
      const e = next[i];
      if (e.origin?.source !== "pluggy" || e.origin.format !== "account") {
        continue;
      }
      const desc = normalized(e.description).replace(/\s+/g, " ");
      if (!OWN_TRANSFER_RE.test(desc) || !desc.includes(normOwner)) continue;
      if (e.classification === "account_expense") {
        next[i] = { ...e, classification: "transfer_out", category: "Outros" };
        pairedTransfers += 1;
      } else if (e.classification === "account_income") {
        next[i] = { ...e, classification: "transfer_in", category: "Outros" };
        pairedTransfers += 1;
      }
    }
  }

  for (let i = 0; i < next.length; i += 1) {
    const e = next[i];
    if (e.origin?.source !== "pluggy" || e.origin.format !== "account") {
      continue;
    }
    if (!OWN_TRANSFER_RE.test(normalized(e.description))) continue;
    if (e.classification === "account_expense") {
      expenses.push({ idx: i, entry: e, accountId: e.origin.accountId });
    } else if (e.classification === "account_income") {
      incomes.push({ idx: i, entry: e, accountId: e.origin.accountId });
    }
  }

  const pairs: { outIdx: number; inIdx: number; diff: number }[] = [];
  for (const outItem of expenses) {
    for (const inItem of incomes) {
      if (outItem.accountId === inItem.accountId) continue;
      if (outItem.entry.amount !== inItem.entry.amount) continue;
      const diff = Math.abs(
        daysBetweenISO(outItem.entry.date, inItem.entry.date),
      );
      if (diff <= 1) {
        pairs.push({ outIdx: outItem.idx, inIdx: inItem.idx, diff });
      }
    }
  }
  pairs.sort(
    (a, b) => a.diff - b.diff || a.outIdx - b.outIdx || a.inIdx - b.inIdx,
  );

  const matched = new Set<number>();
  for (const pair of pairs) {
    if (matched.has(pair.outIdx) || matched.has(pair.inIdx)) continue;
    matched.add(pair.outIdx);
    matched.add(pair.inIdx);
    next[pair.outIdx] = {
      ...next[pair.outIdx],
      classification: "transfer_out",
    };
    next[pair.inIdx] = {
      ...next[pair.inIdx],
      classification: "transfer_in",
    };
    pairedTransfers += 1;
  }

  return { entries: next, pairedTransfers };
}

export function summarizeOpenCardCycles(
  cards: OpenFinanceAccount[],
  entries: Entry[],
): Record<string, { amount: number; count: number; sinceDate?: string }> {
  const result: Record<
    string,
    { amount: number; count: number; sinceDate?: string }
  > = {};

  for (const card of cards) {
    if (card.format !== "card") continue;
    const sinceDate =
      [...(card.bills ?? [])]
        .sort((a, b) => b.dueDate.localeCompare(a.dueDate))
        .find((b) => Boolean(b.closingDate))?.closingDate ??
      card.balanceCloseDate;

    let net = 0;
    let count = 0;
    for (const e of entries) {
      if (
        e.origin?.source !== "pluggy" ||
        e.origin.format !== "card" ||
        e.origin.accountId !== card.id
      ) {
        continue;
      }
      const kind = entryKind(e);
      if (kind !== "card_purchase" && kind !== "card_refund") continue;
      const inOpenCycle =
        e.origin.pending === true ||
        (sinceDate !== undefined && e.date > sinceDate);
      if (!inOpenCycle) continue;
      net += kind === "card_purchase" ? e.amount : -e.amount;
      count += 1;
    }

    result[card.id] = {
      amount: Math.max(0, net),
      count,
      ...(sinceDate ? { sinceDate } : {}),
    };
  }

  return result;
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
  const workingEntries = [...data.entries];
  const newEntries: Entry[] = [];
  const months = new Map<string, number>();

  let addedVisible = 0;
  let addedHiddenPayments = 0;
  let ignoredCardPayments = 0;
  let skippedDuplicates = 0;
  let skippedCsvOverlap = 0;
  let skippedPending = 0;
  let reconciledPending = 0;

  for (const tx of payload.transactions) {
    const extId = tx.id.trim();
    const absAmount = Math.abs(Math.round(tx.amountCents));
    const isPending = tx.status?.toUpperCase() === "PENDING";
    const isPendingCard = tx.format === "card" && isPending;
    const isPendingAccountTx = tx.format !== "card" && isPending;
    if (
      !extId ||
      extId.length > 200 ||
      absAmount === 0 ||
      absAmount > 100_000_000_000 ||
      !validDate(tx.date) ||
      isPendingAccountTx
    ) {
      skippedPending += 1;
      continue;
    }

    if (seenIds.has(extId)) {
      skippedDuplicates += 1;
      continue;
    }

    const formattedDesc = formatPluggyDescription(tx);
    if (tx.format === "card" && !isPendingCard) {
      const targetDesc = normalized(formattedDesc);
      const pendingMatchIdx = workingEntries.findIndex(
        (entry) =>
          entry.origin?.source === "pluggy" &&
          entry.origin.format === "card" &&
          entry.origin.pending === true &&
          entry.origin.accountId === tx.accountId &&
          entry.amount === absAmount &&
          Math.abs(daysBetweenISO(entry.date, tx.date)) <= 2 &&
          normalized(entry.description) === targetDesc,
      );
      if (pendingMatchIdx !== -1) {
        const existing = workingEntries[pendingMatchIdx];
        if (existing.origin?.source === "pluggy") {
          seenIds.add(extId);
          workingEntries[pendingMatchIdx] = {
            ...existing,
            date: tx.date,
            origin: {
              ...existing.origin,
              externalId: extId,
              pending: false,
            },
          };
          reconciledPending += 1;
          continue;
        }
      }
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
      description: formattedDesc,
      amount: absAmount,
      date: tx.date,
      category: inferPluggyCategory(formattedDesc, classification),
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
        ...(isPendingCard ? { pending: true } : {}),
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

  const { entries: reconciledEntries, pairedTransfers } =
    reconcileOwnAccountTransfers(
      [...workingEntries, ...newEntries],
      data.openFinance?.ownerName,
    );
  const { entries: categorizedEntries } =
    recategorizePluggyEntries(reconciledEntries);

  const bankTimestamps = [
    ...payload.items.map((item) => item.lastUpdatedAt),
    ...payload.accounts.map((acc) => acc.lastUpdatedAt),
  ]
    .filter(
      (ts): ts is string =>
        typeof ts === "string" && Number.isFinite(Date.parse(ts)),
    )
    .sort((a, b) => Date.parse(b) - Date.parse(a));
  const nextAutoTimestamps = payload.items
    .map((item) => item.nextAutoSyncAt)
    .filter(
      (ts): ts is string =>
        typeof ts === "string" && Number.isFinite(Date.parse(ts)),
    )
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const isMeuPluggy = payload.items.some((item) => {
    const norm = normalized(item.connectorName);
    return (
      item.connectorId === 200 ||
      norm === "meupluggy" ||
      norm === "meu pluggy"
    );
  });

  const next: Ledger = {
    ...data,
    entries: categorizedEntries,
    openFinance: {
      lastSyncedAt: payload.syncedAt,
      ...(bankTimestamps[0] ? { bankUpdatedAt: bankTimestamps[0] } : {}),
      ...(nextAutoTimestamps[0]
        ? { nextAutoSyncAt: nextAutoTimestamps[0] }
        : {}),
      ...(payload.items.length > 0 ? { isMeuPluggy } : {}),
      ...(data.openFinance?.ownerName
        ? { ownerName: data.openFinance.ownerName }
        : {}),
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
    reconciledPending,
    pairedTransfers,
    targetMonth,
  };
}
