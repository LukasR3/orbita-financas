import assert from "node:assert/strict";
import { test } from "node:test";
import { balances, emptyLedger, validateBackup, type OpenFinanceAccount } from "../src/lib/finance.ts";
import {
  classifyPluggyTransaction,
  daysBetweenISO,
  detectKnownInstitution,
  formatAccountSubtype,
  formatCardDisplayName,
  formatDueBadge,
  formatMaskedNumber,
  formatPluggyDescription,
  groupBankAccounts,
  inferInstitutionName,
  institutionTheme,
  mergePluggySync,
  reclassifyOptions,
  summarizeCardBillForMonth,
  summarizeCreditCards,
  summarizeOpenFinanceOverview,
  type PluggyNormalizedTransaction,
  type PluggySyncPayload,
} from "../src/lib/open-finance.ts";

const tx = (
  overrides: Partial<PluggyNormalizedTransaction> = {},
): PluggyNormalizedTransaction => ({
  id: "tx-1",
  itemId: "item-1",
  accountId: "acc-1",
  institution: "Nubank",
  accountName: "NuConta",
  format: "account",
  date: "2026-12-01",
  description: "Mercado Bom Preço",
  amountCents: -12550,
  type: "DEBIT",
  status: "POSTED",
  ...overrides,
});

test("inferInstitutionName identifica Nubank e Bradesco via MeuPluggy e preserva conectores diretos", () => {
  assert.equal(inferInstitutionName("Bradesco", "Conta Corrente"), "Bradesco");
  assert.equal(
    inferInstitutionName("MeuPluggy", "Conta", "Nu Pagamentos S.A."),
    "Nubank",
  );
  assert.equal(
    inferInstitutionName("MeuPluggy", "Bradesco Cartões", "Visa Infinite"),
    "Bradesco",
  );
  assert.equal(
    inferInstitutionName("MeuPluggy", "Itaú Uniclass", ""),
    "Itaú",
  );
  assert.equal(
    inferInstitutionName("MeuPluggy", "Conta Digital", "Banco Inter"),
    "Inter",
  );
  assert.equal(
    inferInstitutionName("MeuPluggy", "Carteira Principal", ""),
    "Carteira Principal",
  );
});

test("classifyPluggyTransaction classifica conta e cartão corretamente", () => {
  assert.equal(
    classifyPluggyTransaction(tx({ format: "account", type: "DEBIT", amountCents: -5000 })),
    "account_expense",
  );
  assert.equal(
    classifyPluggyTransaction(tx({ format: "account", type: "CREDIT", amountCents: 300000, description: "Salário" })),
    "account_income",
  );
  assert.equal(
    classifyPluggyTransaction(
      tx({
        format: "account",
        type: "DEBIT",
        amountCents: -85000,
        description: "Pagamento de fatura Nubank",
      }),
    ),
    "card_payment",
  );
  assert.equal(
    classifyPluggyTransaction(
      tx({
        format: "card",
        type: "DEBIT",
        amountCents: 19990,
        description: "Farmácia",
      }),
    ),
    "card_purchase",
  );
  assert.equal(
    classifyPluggyTransaction(
      tx({
        format: "card",
        type: "CREDIT",
        amountCents: -4500,
        description: "Estorno loja online",
      }),
    ),
    "card_refund",
  );
  assert.equal(
    classifyPluggyTransaction(
      tx({
        format: "card",
        type: "CREDIT",
        amountCents: -85000,
        description: "Pagamento recebido",
      }),
    ),
    "card_payment_credit",
  );
});

test("formatPluggyDescription adiciona parcela sem duplicar e trata descrição vazia", () => {
  assert.equal(
    formatPluggyDescription(
      tx({ description: "Notebook", installmentNumber: 3, totalInstallments: 10 }),
    ),
    "Notebook (3/10)",
  );
  assert.equal(
    formatPluggyDescription(
      tx({
        description: "Notebook 3/10",
        installmentNumber: 3,
        totalInstallments: 10,
      }),
    ),
    "Notebook 3/10",
  );
  assert.equal(
    formatPluggyDescription(tx({ description: "   " })),
    "Movimentação bancária",
  );
});

test("reclassifyOptions respeita origem conta vs cartão e existência de fatura", () => {
  const base = {
    id: "pluggy-1",
    description: "Pix enviado",
    amount: 10000,
    date: "2026-12-02",
    category: "Outros",
    type: "expense" as const,
    status: "done" as const,
    recurring: false,
    classification: "account_expense" as const,
    origin: {
      source: "pluggy" as const,
      externalId: "tx-1",
      itemId: "item-1",
      accountId: "acc-1",
      institution: "Bradesco",
      accountName: "Conta Corrente",
      format: "account" as const,
    },
  };
  assert.deepEqual(reclassifyOptions(base), [
    "account_expense",
    "transfer_out",
    "card_payment",
  ]);
  assert.deepEqual(
    reclassifyOptions({
      ...base,
      type: "income",
      classification: "account_income",
    }),
    ["account_income", "transfer_in"],
  );
  assert.deepEqual(
    reclassifyOptions({
      ...base,
      type: "income",
      classification: "card_refund",
      origin: { ...base.origin, format: "card" },
    }),
    ["card_refund"],
  );
});

test("mergePluggySync importa conta e cartão, ignora pendentes/duplicatas/CSV prévio e sobrevive ao backup", () => {
  const initial = {
    ...emptyLedger(),
    initialBalance: 100000,
    imports: [
      {
        id: "imp-csv",
        hash: "a".repeat(64),
        format: "account" as const,
        createdAt: "2026-12-01T10:00:00.000Z",
        lines: [2],
        accountIds: ["csv-ext-1"],
      },
    ],
    entries: [
      {
        id: "csv-imp-csv-2",
        description: "Supermercado CSV",
        amount: 12550,
        date: "2026-12-01",
        category: "Outros",
        type: "expense" as const,
        status: "done" as const,
        recurring: false,
        classification: "account_expense" as const,
        origin: {
          importId: "imp-csv",
          format: "account" as const,
          line: 2,
          externalId: "csv-ext-1",
        },
      },
    ],
  };

  const payload: PluggySyncPayload = {
    syncedAt: "2026-12-07T15:00:00.000Z",
    dateFrom: "2026-12-01",
    dateTo: "2026-12-07",
    items: [
      {
        id: "item-1",
        connectorName: "MeuPluggy",
        status: "UPDATED",
        lastUpdatedAt: "2026-12-07T14:55:00.000Z",
      },
    ],
    accounts: [
      {
        id: "acc-bra",
        itemId: "item-1",
        institution: "Bradesco",
        name: "Conta Corrente",
        format: "account",
        balance: 250000,
      },
      {
        id: "acc-nu-card",
        itemId: "item-1",
        institution: "Nubank",
        name: "Cartão Nubank",
        format: "card",
        balance: 45000,
      },
    ],
    transactions: [
      // Sobreposição com CSV existente (mesma data, valor e formato account)
      tx({
        id: "pluggy-dup-csv",
        institution: "Nubank",
        date: "2026-12-01",
        amountCents: -12550,
      }),
      // Renda na conta Bradesco
      tx({
        id: "pluggy-income-1",
        accountId: "acc-bra",
        institution: "Bradesco",
        accountName: "Conta Corrente",
        format: "account",
        date: "2026-12-03",
        description: "Pix recebido cliente",
        amountCents: 50000,
        type: "CREDIT",
      }),
      // Compra no cartão Nubank (parcelada)
      tx({
        id: "pluggy-card-1",
        accountId: "acc-nu-card",
        institution: "Nubank",
        accountName: "Cartão Nubank",
        format: "card",
        date: "2026-12-04",
        description: "Loja Tech",
        amountCents: 20000,
        type: "DEBIT",
        installmentNumber: 2,
        totalInstallments: 6,
      }),
      // Pagamento de fatura no extrato (oculta em Pontuais, reduz saldo)
      tx({
        id: "pluggy-bill-pay",
        accountId: "acc-bra",
        institution: "Bradesco",
        accountName: "Conta Corrente",
        format: "account",
        date: "2026-12-05",
        description: "Pagamento de fatura cartão",
        amountCents: -30000,
        type: "DEBIT",
      }),
      // Crédito de pagamento no cartão (ignorado para não duplicar)
      tx({
        id: "pluggy-bill-credit",
        accountId: "acc-nu-card",
        institution: "Nubank",
        accountName: "Cartão Nubank",
        format: "card",
        date: "2026-12-05",
        description: "Pagamento recebido",
        amountCents: -30000,
        type: "CREDIT",
      }),
      // Transação pendente (ignorada)
      tx({
        id: "pluggy-pending",
        date: "2026-12-07",
        amountCents: -1500,
        status: "PENDING",
      }),
    ],
  };

  let seq = 0;
  const res1 = mergePluggySync(initial, payload, () => String(++seq));
  assert.equal(res1.addedVisible, 2);
  assert.equal(res1.addedHiddenPayments, 1);
  assert.equal(res1.ignoredCardPayments, 1);
  assert.equal(res1.skippedCsvOverlap, 1);
  assert.equal(res1.skippedPending, 1);
  assert.equal(res1.targetMonth, "2026-12");
  assert.equal(res1.ledger.openFinance?.accounts.length, 2);

  // Saldo: 1000,00 - 125,50 (CSV) + 500,00 (Bradesco) - 300,00 (pag. fatura) = 1074,50
  // Gastos: 125,50 (CSV) + 200,00 (Cartão Nubank) = 325,50
  const b = balances(res1.ledger, "2026-12-07", "2026-12");
  assert.equal(b.current, 107450);
  assert.equal(b.expense, 32550);
  assert.equal(b.income, 50000);

  // Mesmo excluindo uma entrada sincronizada, seenIds impede reimportação na próxima sync
  const withoutCard = {
    ...res1.ledger,
    entries: res1.ledger.entries.filter(
      (e) =>
        !(e.origin?.source === "pluggy" && e.origin.externalId === "pluggy-card-1"),
    ),
  };
  const res2 = mergePluggySync(withoutCard, payload, () => String(++seq));
  assert.equal(res2.addedVisible, 0);
  assert.equal(res2.addedHiddenPayments, 0);
  assert.ok(res2.skippedDuplicates >= 4);

  // Round-trip de backup JSON válido
  const roundTrip = validateBackup(JSON.parse(JSON.stringify(res1.ledger)));
  assert.equal(roundTrip.openFinance?.accounts[0].institution, "Bradesco");
});

test("agrupa contas por banco, resume cartões e formata subtipos", () => {
  assert.equal(detectKnownInstitution("Nu Pagamentos S.A."), "Nubank");
  assert.equal(detectKnownInstitution("Banco Bradesco S.A."), "Bradesco");
  assert.equal(detectKnownInstitution("Desconhecido"), null);

  assert.equal(formatAccountSubtype("CHECKING_ACCOUNT", "account"), "Conta corrente");
  assert.equal(formatAccountSubtype("SAVINGS_ACCOUNT", "account"), "Poupança");
  assert.equal(formatAccountSubtype("CREDIT_CARD", "card"), "Cartão de crédito");
  assert.equal(formatMaskedNumber("xxxx9941"), "xxxx 9941");
  assert.equal(formatMaskedNumber("****1191"), "xxxx 1191");
  assert.equal(formatMaskedNumber("9941"), "xxxx 9941");
  assert.equal(formatMaskedNumber("0001-9"), "0001-9");
  assert.equal(formatMaskedNumber(""), "");

  assert.equal(institutionTheme("Nubank").short, "Nu");
  assert.equal(institutionTheme("Bradesco").short, "Br");

  assert.equal(formatCardDisplayName("gold"), "Gold");
  assert.equal(formatCardDisplayName("ELO GRAFITE PRIME"), "Elo Grafite Prime");
  assert.equal(formatCardDisplayName("Nubank Ultravioleta"), "Nubank Ultravioleta");
  assert.equal(formatCardDisplayName("CARTÃO XP VIP"), "Cartão XP VIP");
  assert.equal(formatCardDisplayName("   "), "Cartão");

  const accounts: OpenFinanceAccount[] = [
    {
      id: "bra-1",
      itemId: "item-bra",
      institution: "Bradesco",
      name: "Bradesco",
      format: "account",
      subtype: "CHECKING_ACCOUNT",
      number: "0001-9",
      balance: 3500,
    },
    {
      id: "bra-2",
      itemId: "item-bra",
      institution: "Bradesco",
      name: "Bradesco",
      format: "account",
      subtype: "SAVINGS_ACCOUNT",
      number: "0001-2",
      balance: 0,
    },
    {
      id: "nu-1",
      itemId: "item-nu",
      institution: "Nubank",
      name: "Nubank",
      format: "account",
      subtype: "CHECKING_ACCOUNT",
      number: "9988-1",
      balance: 81498,
    },
    {
      id: "card-bra",
      itemId: "item-bra",
      institution: "Bradesco",
      name: "ELO GRAFITE PRIME",
      format: "card",
      subtype: "CREDIT_CARD",
      number: "xxxx9941",
      balance: 209774,
      creditLimit: 500000,
      availableCreditLimit: 290226,
    },
    {
      id: "card-nu",
      itemId: "item-nu",
      institution: "Nubank",
      name: "gold",
      format: "card",
      subtype: "CREDIT_CARD",
      number: "xxxx1191",
      balance: 899016,
      creditLimit: 950000,
      availableCreditLimit: 50984,
    },
  ];

  const bankSummary = groupBankAccounts(accounts);
  assert.equal(bankSummary.totalBalance, 84998);
  assert.equal(bankSummary.groups.length, 2);
  assert.equal(bankSummary.groups[0].institution, "Nubank");
  assert.equal(bankSummary.groups[0].accounts.length, 1);
  assert.equal(bankSummary.groups[1].institution, "Bradesco");
  assert.equal(bankSummary.groups[1].accounts.length, 2);
  assert.equal(bankSummary.groups[1].totalBalance, 3500);

  const cardSummary = summarizeCreditCards(accounts);
  assert.equal(cardSummary.totalBalance, 1108790);
  assert.equal(cardSummary.totalLimit, 1450000);
  assert.equal(cardSummary.hasLimit, true);
  assert.equal(cardSummary.utilizationPct, 76);
  assert.equal(cardSummary.cards[0].name, "gold");

  // validateBackup preserva subtype, number, creditLimit, availableCreditLimit e faturas (bills)
  const cardAccountsWithBills: OpenFinanceAccount[] = [
    ...accounts.slice(0, 3),
    {
      ...accounts[3],
      brand: "Elo",
      balanceDueDate: "2026-12-10",
      minimumPayment: 31500,
      bills: [
        {
          id: "bill-bra-12",
          dueDate: "2026-12-10",
          totalAmount: 209774,
          minimumPaymentAmount: 31500,
        },
        {
          id: "bill-bra-11",
          dueDate: "2026-11-10",
          totalAmount: 185000,
          paidAmount: 185000,
        },
      ],
    },
    {
      ...accounts[4],
      brand: "Mastercard",
      balanceDueDate: "2026-12-20",
      bills: [
        {
          id: "bill-nu-12",
          dueDate: "2026-12-20",
          totalAmount: 899016,
          paidAmount: 200000,
        },
      ],
    },
  ];
  const ledger = emptyLedger();
  ledger.openFinance = {
    lastSyncedAt: "2026-12-07T18:00:00Z",
    seenIds: [],
    accounts: cardAccountsWithBills,
  };
  const restored = validateBackup(JSON.parse(JSON.stringify(ledger)));
  assert.equal(restored.openFinance?.accounts[0].subtype, "CHECKING_ACCOUNT");
  assert.equal(restored.openFinance?.accounts[3].creditLimit, 500000);
  assert.equal(restored.openFinance?.accounts[3].availableCreditLimit, 290226);
  assert.equal(restored.openFinance?.accounts[3].number, "xxxx9941");
  assert.equal(restored.openFinance?.accounts[3].balanceDueDate, "2026-12-10");
  assert.equal(restored.openFinance?.accounts[3].bills?.length, 2);
  assert.equal(restored.openFinance?.accounts[4].bills?.[0].paidAmount, 200000);

  // Cálculo de vencimento de faturas, faltante e saldo líquido após faturas
  assert.equal(daysBetweenISO("2026-12-07", "2026-12-10"), 3);
  assert.equal(daysBetweenISO("2026-12-07", "2026-12-05"), -2);
  assert.equal(formatDueBadge("2026-12-07", 0, "due_soon"), "Vence hoje · 07/12");
  assert.equal(formatDueBadge("2026-12-08", 1, "due_soon"), "Vence amanhã · 08/12");

  const braSummary = summarizeCardBillForMonth(
    cardAccountsWithBills[3],
    "2026-12",
    "2026-12-07",
  );
  assert.equal(braSummary.status, "due_soon");
  assert.equal(braSummary.dueInDays, 3);
  assert.equal(braSummary.badgeLabel, "Vence em 3d · 10/12");
  assert.equal(braSummary.remainingToPay, 209774);

  const paidMonthSummary = summarizeCardBillForMonth(
    cardAccountsWithBills[3],
    "2026-11",
    "2026-12-07",
  );
  assert.equal(paidMonthSummary.status, "paid");
  assert.equal(paidMonthSummary.remainingToPay, 0);
  assert.equal(paidMonthSummary.badgeLabel, "Fatura paga · 10/11");

  const ov = summarizeOpenFinanceOverview(
    cardAccountsWithBills,
    "2026-12",
    "2026-12-07",
  );
  assert.equal(ov.cardBills.length, 2);
  // Ordenado por vencimento mais próximo primeiro (Bradesco 10/12 antes de Nubank 20/12)
  assert.equal(ov.cardBills[0].card.institution, "Bradesco");
  assert.equal(ov.nextDue?.card.institution, "Bradesco");
  // Bradesco: 209774 + Nubank restante: (899016 - 200000) = 908790
  assert.equal(ov.monthBillsRemaining, 908790);
  // Em conta (84998) - faturas restantes (908790) = -823792
  assert.equal(ov.netAfterCards, -823792);
});

test("separa fatura do mês do limite comprometido com parcelas futuras e fatura zerada", () => {
  const accounts: OpenFinanceAccount[] = [
    {
      id: "nu-chk",
      itemId: "item-nu",
      institution: "Nubank",
      name: "Nubank",
      format: "account",
      subtype: "CHECKING_ACCOUNT",
      balance: 81498,
    },
    {
      id: "bra-chk",
      itemId: "item-bra",
      institution: "Bradesco",
      name: "Bradesco",
      format: "account",
      subtype: "CHECKING_ACCOUNT",
      balance: 3500,
    },
    {
      id: "card-bra",
      itemId: "item-bra",
      institution: "Bradesco",
      name: "ELO GRAFITE PRIME",
      format: "card",
      subtype: "CREDIT_CARD",
      number: "xxxx9941",
      balance: 209774,
      creditLimit: 550000,
      availableCreditLimit: 340226,
      balanceDueDate: "2026-12-10",
      bills: [
        {
          id: "bill-bra-12",
          dueDate: "2026-12-10",
          closingDate: "2026-11-25",
          totalAmount: 0,
          minimumPaymentAmount: 0,
        },
      ],
    },
    {
      id: "card-nu",
      itemId: "item-nu",
      institution: "Nubank",
      name: "gold",
      format: "card",
      subtype: "CREDIT_CARD",
      number: "xxxx1191",
      balance: 899016,
      creditLimit: 900000,
      availableCreditLimit: 984,
      balanceDueDate: "2026-12-08",
      bills: [
        {
          id: "bill-nu-12",
          dueDate: "2026-12-08",
          closingDate: "2026-12-01",
          totalAmount: 45677,
          minimumPaymentAmount: 6851,
        },
      ],
    },
  ];

  const ledger = emptyLedger();
  ledger.openFinance = {
    lastSyncedAt: "2026-12-07T23:00:00Z",
    seenIds: [],
    accounts,
  };
  const restored = validateBackup(JSON.parse(JSON.stringify(ledger)));
  assert.equal(restored.openFinance?.accounts[3].bills?.[0].closingDate, "2026-12-01");

  const ov = summarizeOpenFinanceOverview(
    restored.openFinance!.accounts,
    "2026-12",
    "2026-12-07",
  );
  // Nubank tem fatura com valor (>0), então vem antes da fatura zerada do Bradesco
  assert.equal(ov.cardBills[0].card.institution, "Nubank");
  assert.equal(ov.cardBills[0].hasMonthBill, true);
  assert.equal(ov.cardBills[0].billAmount, 45677);
  assert.equal(ov.cardBills[0].committedBalance, 899016);
  assert.equal(ov.cardBills[0].futureInstallmentsBalance, 899016 - 45677);
  assert.equal(ov.cardBills[0].closingDate, "2026-12-01");
  assert.equal(ov.cardBills[0].badgeLabel, "Vence amanhã · 08/12");

  assert.equal(ov.cardBills[1].card.institution, "Bradesco");
  assert.equal(ov.cardBills[1].hasMonthBill, true);
  assert.equal(ov.cardBills[1].status, "zero");
  assert.equal(ov.cardBills[1].billAmount, 0);
  assert.equal(ov.cardBills[1].committedBalance, 209774);
  assert.equal(ov.cardBills[1].futureInstallmentsBalance, 209774);
  assert.equal(ov.cardBills[1].badgeLabel, "Fatura zerada · 10/12");

  assert.equal(ov.hasAnyRealBill, true);
  assert.equal(ov.monthBillsTotal, 45677);
  assert.equal(ov.monthBillsRemaining, 45677);
  assert.equal(ov.totalCommittedLimit, 1108790);
  assert.equal(ov.nextDue?.card.institution, "Nubank");
  // Em conta (849,98) - fatura do mês (456,77) = +393,21
  assert.equal(ov.netAfterCards, 84998 - 45677);
});
