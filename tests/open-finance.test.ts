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
  inferPluggyCategory,
  institutionTheme,
  mergePluggySync,
  recategorizePluggyEntries,
  reclassifyOptions,
  reconcileOwnAccountTransfers,
  summarizeCardBillForMonth,
  summarizeCreditCards,
  summarizeOpenCardCycles,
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

test("importa compras PENDING de cartão na fatura aberta e preserva horários reais do MeuPluggy", () => {
  const initial = emptyLedger();
  const payload: PluggySyncPayload = {
    syncedAt: "2026-12-08T23:37:20.000Z",
    dateFrom: "2026-12-01",
    dateTo: "2026-12-08",
    items: [
      {
        id: "item-nu",
        connectorId: 200,
        connectorName: "MeuPluggy",
        status: "UPDATED",
        lastUpdatedAt: "2026-12-08T20:04:55.689Z",
        nextAutoSyncAt: "2026-12-09T20:04:55.689Z",
      },
      {
        id: "item-bra",
        connectorId: 200,
        connectorName: "MeuPluggy",
        status: "UPDATED",
        lastUpdatedAt: "2026-12-08T20:06:08.116Z",
        nextAutoSyncAt: "2026-12-09T20:06:08.116Z",
      },
    ],
    accounts: [
      {
        id: "acc-nu-card",
        itemId: "item-nu",
        institution: "Nubank",
        name: "gold",
        format: "card",
        balance: 853339,
        lastUpdatedAt: "2026-12-08T20:04:55.689Z",
      },
    ],
    transactions: [
      tx({
        id: "card-open-bill-1",
        itemId: "item-nu",
        accountId: "acc-nu-card",
        institution: "Nubank",
        accountName: "gold",
        format: "card",
        date: "2026-12-08",
        description: "Mercadolivre*Mercadol",
        amountCents: 26999,
        type: "DEBIT",
        status: "PENDING",
        installmentNumber: 2,
        totalInstallments: 10,
      }),
      tx({
        id: "card-open-bill-pay",
        itemId: "item-nu",
        accountId: "acc-nu-card",
        institution: "Nubank",
        accountName: "gold",
        format: "card",
        date: "2026-12-08",
        description: "Pagamento recebido",
        amountCents: -45677,
        type: "CREDIT",
        status: "PENDING",
      }),
      tx({
        id: "chk-pending-1",
        itemId: "item-bra",
        accountId: "acc-bra-chk",
        institution: "Bradesco",
        accountName: "Conta Corrente",
        format: "account",
        date: "2026-12-08",
        description: "Agendamento futuro",
        amountCents: -5000,
        type: "DEBIT",
        status: "PENDING",
      }),
    ],
  };

  let seq = 0;
  const merged = mergePluggySync(initial, payload, () => String(++seq));
  assert.equal(merged.addedVisible, 1);
  assert.equal(merged.ignoredCardPayments, 1);
  assert.equal(merged.skippedPending, 1);
  assert.equal(
    merged.ledger.entries[0].description,
    "Mercadolivre*Mercadol (2/10)",
  );
  assert.equal(merged.ledger.entries[0].classification, "card_purchase");
  assert.equal(merged.ledger.openFinance?.isMeuPluggy, true);
  assert.equal(
    merged.ledger.openFinance?.bankUpdatedAt,
    "2026-12-08T20:06:08.116Z",
  );
  assert.equal(
    merged.ledger.openFinance?.nextAutoSyncAt,
    "2026-12-09T20:04:55.689Z",
  );

  const restored = validateBackup(JSON.parse(JSON.stringify(merged.ledger)));
  assert.equal(restored.openFinance?.isMeuPluggy, true);
  assert.equal(
    restored.openFinance?.bankUpdatedAt,
    "2026-12-08T20:06:08.116Z",
  );
  assert.equal(
    restored.openFinance?.nextAutoSyncAt,
    "2026-12-09T20:04:55.689Z",
  );
});

test("pareia transferências próprias, reconcilia PENDING→POSTED e calcula próxima fatura em aberto", () => {
  const initial = emptyLedger();
  // Pré-existente no ledger (transferência própria já sincronizada antes + compra pendente de cartão)
  const preSync = mergePluggySync(
    initial,
    {
      syncedAt: "2026-12-07T15:00:00.000Z",
      dateFrom: "2026-11-25",
      dateTo: "2026-12-07",
      items: [
        { id: "item-bra", connectorId: 200, connectorName: "MeuPluggy", status: "UPDATED" },
        { id: "item-nu", connectorId: 200, connectorName: "MeuPluggy", status: "UPDATED" },
      ],
      accounts: [
        {
          id: "acc-bra",
          itemId: "item-bra",
          institution: "Bradesco",
          name: "Conta Corrente",
          format: "account",
          balance: 3500,
        },
        {
          id: "acc-nu",
          itemId: "item-nu",
          institution: "Nubank",
          name: "NuConta",
          format: "account",
          balance: 81498,
        },
        {
          id: "acc-nu-card",
          itemId: "item-nu",
          institution: "Nubank",
          name: "gold",
          format: "card",
          balance: 853339,
          bills: [
            {
              id: "bill-nu-12",
              dueDate: "2026-12-08",
              closingDate: "2026-12-01",
              totalAmount: 45677,
              paidAmount: 45677,
            },
          ],
        },
      ],
      transactions: [
        // Transferência própria com diferença de 1 dia (27/11 -> 28/11)
        tx({
          id: "bra-out-1",
          itemId: "item-bra",
          accountId: "acc-bra",
          institution: "Bradesco",
          accountName: "Conta Corrente",
          format: "account",
          date: "2026-11-27",
          description: "PIX ENVIADO - DES Lucas Rosa",
          amountCents: -583401,
          type: "DEBIT",
          status: "POSTED",
        }),
        tx({
          id: "nu-in-1",
          itemId: "item-nu",
          accountId: "acc-nu",
          institution: "Nubank",
          accountName: "NuConta",
          format: "account",
          date: "2026-11-28",
          description: "Transferência Recebida|LUCAS ROSA",
          amountCents: 583401,
          type: "CREDIT",
          status: "POSTED",
        }),
        // Gasto normal (sem par em outra conta)
        tx({
          id: "nu-exp-real",
          itemId: "item-nu",
          accountId: "acc-nu",
          institution: "Nubank",
          accountName: "NuConta",
          format: "account",
          date: "2026-12-03",
          description: "Transferência enviada|Carlos",
          amountCents: -25000,
          type: "DEBIT",
          status: "POSTED",
        }),
        // Compra PENDING no cartão
        tx({
          id: "card-pend-1",
          itemId: "item-nu",
          accountId: "acc-nu-card",
          institution: "Nubank",
          accountName: "gold",
          format: "card",
          date: "2026-12-06",
          description: "Mercadolivre",
          amountCents: 26999,
          type: "DEBIT",
          status: "PENDING",
          installmentNumber: 2,
          totalInstallments: 10,
        }),
      ],
    },
    (() => {
      let s = 0;
      return () => String(++s);
    })(),
  );

  assert.equal(preSync.pairedTransfers, 1);
  const bNov = balances(preSync.ledger, "2026-12-08", "2026-11");
  // Pareamento próprio não infla rendas nem gastos de novembro
  assert.equal(bNov.income, 0);
  assert.equal(bNov.expense, 0);

  // Simula uma entrada antiga ainda não pareada (transferência manual histórica antes desta regra)
  const legacyEntryOut = {
    ...preSync.ledger.entries.find((e) => e.origin?.source === "pluggy" && e.origin.externalId === "nu-exp-real")!,
    id: "legacy-1",
    amount: 3500,
    date: "2026-12-05",
    description: "Transferência enviada|LUCAS",
    origin: {
      source: "pluggy" as const,
      externalId: "legacy-ext-1",
      itemId: "item-nu",
      accountId: "acc-nu",
      institution: "Nubank",
      accountName: "NuConta",
      format: "account" as const,
    },
  };
  const withUnpaired = {
    ...preSync.ledger,
    entries: [...preSync.ledger.entries, legacyEntryOut],
    openFinance: {
      ...preSync.ledger.openFinance!,
      seenIds: [...preSync.ledger.openFinance!.seenIds, "legacy-ext-1"],
    },
  };

  // Sync 2: chega a outra ponta do PIX + mesma compra de cartão agora POSTED com ID novo + compra pós-fechamento + estorno
  const secondSync = mergePluggySync(
    withUnpaired,
    {
      syncedAt: "2026-12-08T20:10:00.000Z",
      dateFrom: "2026-11-25",
      dateTo: "2026-12-08",
      items: [
        { id: "item-bra", connectorId: 200, connectorName: "MeuPluggy", status: "UPDATED" },
        { id: "item-nu", connectorId: 200, connectorName: "MeuPluggy", status: "UPDATED" },
      ],
      accounts: preSync.ledger.openFinance!.accounts,
      transactions: [
        // Par de 05/12 chegando no Bradesco
        tx({
          id: "legacy-ext-in-2",
          itemId: "item-bra",
          accountId: "acc-bra",
          institution: "Bradesco",
          accountName: "Conta Corrente",
          format: "account",
          date: "2026-12-05",
          description: "PIX RECEBIDO - REM Lucas",
          amountCents: 3500,
          type: "CREDIT",
          status: "POSTED",
        }),
        // Versão POSTED com novo ID da mesma compra PENDING "Mercadolivre (2/10)"
        tx({
          id: "card-posted-new-id",
          itemId: "item-nu",
          accountId: "acc-nu-card",
          institution: "Nubank",
          accountName: "gold",
          format: "card",
          date: "2026-12-07",
          description: "Mercadolivre",
          amountCents: 26999,
          type: "DEBIT",
          status: "POSTED",
          installmentNumber: 2,
          totalInstallments: 10,
        }),
        // Nova compra pós-fechamento + estorno menor no cartão
        tx({
          id: "card-post-close-2",
          itemId: "item-nu",
          accountId: "acc-nu-card",
          institution: "Nubank",
          accountName: "gold",
          format: "card",
          date: "2026-12-04",
          description: "Farmácia",
          amountCents: 5000,
          type: "DEBIT",
          status: "POSTED",
        }),
        tx({
          id: "card-refund-1",
          itemId: "item-nu",
          accountId: "acc-nu-card",
          institution: "Nubank",
          accountName: "gold",
          format: "card",
          date: "2026-12-05",
          description: "Estorno Farmácia",
          amountCents: -1000,
          type: "CREDIT",
          status: "POSTED",
        }),
      ],
    },
    (() => {
      let s = 10;
      return () => String(++s);
    })(),
  );

  // Mercadolivre não duplicou! Reconciliou pendente -> posted
  assert.equal(secondSync.reconciledPending, 1);
  const mlEntries = secondSync.ledger.entries.filter((e) =>
    e.description.includes("Mercadolivre"),
  );
  assert.equal(mlEntries.length, 1);
  assert.equal(mlEntries[0].origin?.source, "pluggy");
  if (mlEntries[0].origin?.source === "pluggy") {
    assert.equal(mlEntries[0].origin.externalId, "card-posted-new-id");
    assert.equal(mlEntries[0].origin.pending, false);
  }

  // Novo par de transferência de 05/12 foi detectado em cima da entrada histórica
  assert.equal(secondSync.pairedTransfers, 1);
  const bDec = balances(secondSync.ledger, "2026-12-08", "2026-12");
  // Rendas: 0 (transfer_in de 35,00 não entra como renda);
  // Gastos: 250,00 (nu-exp-real) + 269,99 (Mercadolivre) + 50,00 (Farmácia) - 10,00 (estorno) = 559,99
  assert.equal(bDec.income, 0);
  assert.equal(bDec.expense, 25000 + 26999 + 5000 - 1000);

  // Ciclo aberto do cartão: compras após 01/12 (269,99 + 50,00 - 10,00 = 309,99)
  const openCycles = summarizeOpenCardCycles(
    secondSync.ledger.openFinance!.accounts,
    secondSync.ledger.entries,
  );
  assert.equal(openCycles["acc-nu-card"].amount, 30999);
  assert.equal(openCycles["acc-nu-card"].count, 3);
  assert.equal(openCycles["acc-nu-card"].sinceDate, "2026-12-01");

  // Chamada isolada em entradas já pareadas retorna 0 novos pares
  const noop = reconcileOwnAccountTransfers(secondSync.ledger.entries);
  assert.equal(noop.pairedTransfers, 0);

  // Backup round-trip válido com pending=false
  const roundTrip = validateBackup(JSON.parse(JSON.stringify(secondSync.ledger)));
  assert.equal(roundTrip.entries.length, secondSync.ledger.entries.length);
});

test("categoriza lançamentos Pluggy automaticamente, recategoriza histórico e aplica regra do titular sem contraparte", () => {
  assert.equal(
    inferPluggyCategory("iFood Delivery", "card_purchase"),
    "Alimentação",
  );
  assert.equal(
    inferPluggyCategory("Posto 3 Fazendas", "card_purchase"),
    "Transporte",
  );
  assert.equal(
    inferPluggyCategory("Dl *Uberrides", "card_purchase"),
    "Transporte",
  );
  assert.equal(
    inferPluggyCategory("ParkArt", "card_purchase"),
    "Transporte",
  );
  assert.equal(
    inferPluggyCategory("Shopee*Shpstecnologiae", "card_purchase"),
    "Compras",
  );
  assert.equal(
    inferPluggyCategory("Mercadolivre*Mercadol (2/10)", "card_purchase"),
    "Compras",
  );
  assert.equal(
    inferPluggyCategory("Claro Flex*Claro Flex", "card_purchase"),
    "Assinaturas",
  );
  assert.equal(
    inferPluggyCategory("Uam Ead", "card_purchase"),
    "Educação",
  );
  assert.equal(
    inferPluggyCategory("VENCIMENTO FUNCIONARIO", "account_income"),
    "Salário",
  );
  assert.equal(
    inferPluggyCategory("PIX ENVIADO Lucas", "transfer_out"),
    "Outros",
  );

  // Histórico antigo ainda em "Outros" + PIX sem contraparte sincronizada
  const initial = emptyLedger();
  const legacySeed = {
    ...initial,
    openFinance: {
      lastSyncedAt: "2026-12-08T18:00:00Z",
      ownerName: "Lucas Rosa da Silva",
      seenIds: ["ext-food", "ext-own-pix"],
      accounts: [],
    },
    entries: [
      {
        id: "e-food",
        description: "Superdia",
        amount: 1899,
        date: "2026-11-11",
        category: "Outros",
        type: "expense" as const,
        status: "done" as const,
        recurring: false,
        classification: "card_purchase" as const,
        origin: {
          source: "pluggy" as const,
          externalId: "ext-food",
          itemId: "item-1",
          accountId: "acc-1",
          institution: "Nubank",
          accountName: "gold",
          format: "card" as const,
        },
      },
      {
        id: "e-own",
        description: "Transferência enviada|LUCAS ROSA DA SILVA",
        amount: 41036,
        date: "2026-12-04",
        category: "Outros",
        type: "expense" as const,
        status: "done" as const,
        recurring: false,
        classification: "account_expense" as const,
        origin: {
          source: "pluggy" as const,
          externalId: "ext-own-pix",
          itemId: "item-1",
          accountId: "acc-2",
          institution: "Nubank",
          accountName: "NuConta",
          format: "account" as const,
        },
      },
    ],
  };

  const recat = recategorizePluggyEntries(legacySeed.entries);
  assert.equal(recat.categorizedCount, 1);
  assert.equal(recat.entries[0].category, "Alimentação");

  const synced = mergePluggySync(
    legacySeed,
    {
      syncedAt: "2026-12-08T22:00:00Z",
      dateFrom: "2026-12-01",
      dateTo: "2026-12-08",
      items: [],
      accounts: [],
      transactions: [],
    },
    () => "x",
  );
  assert.equal(synced.ledger.entries[0].category, "Alimentação");
  assert.equal(synced.pairedTransfers, 1);
  assert.equal(synced.ledger.entries[1].classification, "transfer_out");
  assert.equal(synced.ledger.openFinance?.ownerName, "Lucas Rosa da Silva");

  const bDec = balances(synced.ledger, "2026-12-08", "2026-12");
  assert.equal(bDec.expense, 0);

  const restored = validateBackup(JSON.parse(JSON.stringify(synced.ledger)));
  assert.equal(restored.openFinance?.ownerName, "Lucas Rosa da Silva");
});

test("promove fatura atual em aberto quando a fechada do mês já foi paga ou zerada", () => {
  const accounts: OpenFinanceAccount[] = [
    {
      id: "chk-nu",
      itemId: "item-nu",
      institution: "Nubank",
      name: "NuConta",
      format: "account",
      balance: 3821,
    },
    {
      id: "card-nu",
      itemId: "item-nu",
      institution: "Nubank",
      name: "gold",
      format: "card",
      balance: 853339,
      creditLimit: 900000,
      availableCreditLimit: 46661,
      balanceDueDate: "2026-12-08",
      bills: [
        {
          id: "bill-nu-12",
          dueDate: "2026-12-08",
          closingDate: "2026-12-01",
          totalAmount: 45677,
          paidAmount: 45677,
        },
        {
          id: "bill-nu-11",
          dueDate: "2026-11-09",
          closingDate: "2026-11-01",
          totalAmount: 258623,
          paidAmount: 258623,
        },
      ],
    },
    {
      id: "card-bra",
      itemId: "item-bra",
      institution: "Bradesco",
      name: "ELO GRAFITE PRIME",
      format: "card",
      balance: 242226,
      creditLimit: 550000,
      availableCreditLimit: 307774,
      balanceDueDate: "2026-12-10",
      bills: [
        {
          id: "bill-bra-12",
          dueDate: "2026-12-10",
          closingDate: "2026-11-25",
          totalAmount: 0,
        },
      ],
    },
  ];

  const entries = [
    // Nubank PENDING do ciclo aberto somando R$ 1.287,02
    ...[36998, 15600, 30239, 16867, 1999, 26999].map((amount, idx) => ({
      id: `nu-p-${idx}`,
      description: `Compra Nu ${idx + 1}`,
      amount,
      date: "2026-12-06",
      category: "Compras",
      type: "expense" as const,
      status: "done" as const,
      recurring: false,
      classification: "card_purchase" as const,
      origin: {
        source: "pluggy" as const,
        externalId: `ext-nu-p-${idx}`,
        itemId: "item-nu",
        accountId: "card-nu",
        institution: "Nubank",
        accountName: "gold",
        format: "card" as const,
        pending: true,
      },
    })),
    // Bradesco PENDING do ciclo aberto somando R$ 417,78
    {
      id: "bra-p-1",
      description: "REEBOK",
      amount: 41778,
      date: "2026-12-07",
      category: "Compras",
      type: "expense" as const,
      status: "done" as const,
      recurring: false,
      classification: "card_purchase" as const,
      origin: {
        source: "pluggy" as const,
        externalId: "ext-bra-p-1",
        itemId: "item-bra",
        accountId: "card-bra",
        institution: "Bradesco",
        accountName: "ELO GRAFITE PRIME",
        format: "card" as const,
        pending: true,
      },
    },
  ];

  const ov = summarizeOpenFinanceOverview(
    accounts,
    "2026-12",
    "2026-12-10",
    entries,
  );

  assert.equal(ov.cardBills.length, 2);
  assert.equal(ov.cardBills[0].card.institution, "Nubank");
  assert.equal(ov.cardBills[0].status, "open_cycle");
  assert.equal(ov.cardBills[0].isOpenCycle, true);
  assert.equal(ov.cardBills[0].billAmount, 128702);
  assert.equal(ov.cardBills[0].openCycleCount, 6);
  assert.equal(ov.cardBills[0].dueDate, "2027-01-08");
  assert.equal(ov.cardBills[0].closingDate, "2027-01-01");
  assert.equal(ov.cardBills[0].badgeLabel, "Fatura aberta · 08/01");
  assert.equal(ov.cardBills[0].previousClosedBill?.status, "paid");
  assert.equal(ov.cardBills[0].previousClosedBill?.totalAmount, 45677);

  assert.equal(ov.cardBills[1].card.institution, "Bradesco");
  assert.equal(ov.cardBills[1].status, "open_cycle");
  assert.equal(ov.cardBills[1].isOpenCycle, true);
  assert.equal(ov.cardBills[1].billAmount, 41778);
  assert.equal(ov.cardBills[1].dueDate, "2027-01-10");
  assert.equal(ov.cardBills[1].closingDate, "2026-12-25");
  assert.equal(ov.cardBills[1].badgeLabel, "Fatura aberta · 10/01");
  assert.equal(ov.cardBills[1].previousClosedBill?.status, "zero");

  assert.equal(ov.monthBillsRemaining, 128702 + 41778);
  assert.equal(ov.nextDue?.card.institution, "Nubank");

  // Em mês histórico passado (nov/2026), mantém a fatura fechada paga sem promover ciclo aberto
  const ovNov = summarizeOpenFinanceOverview(
    accounts,
    "2026-11",
    "2026-12-10",
    entries,
  );
  const nuNov = ovNov.cardBills.find((b) => b.card.institution === "Nubank")!;
  assert.equal(nuNov.status, "paid");
  assert.equal(nuNov.isOpenCycle, undefined);
  assert.equal(nuNov.billAmount, 258623);
});
