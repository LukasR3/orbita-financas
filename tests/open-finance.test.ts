import assert from "node:assert/strict";
import { test } from "node:test";
import { balances, emptyLedger, validateBackup, type OpenFinanceAccount } from "../src/lib/finance.ts";
import {
  classifyPluggyTransaction,
  detectKnownInstitution,
  formatAccountSubtype,
  formatMaskedNumber,
  formatPluggyDescription,
  groupBankAccounts,
  inferInstitutionName,
  institutionTheme,
  mergePluggySync,
  reclassifyOptions,
  summarizeCreditCards,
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

  // validateBackup preserva subtype, number, creditLimit e availableCreditLimit
  const ledger = emptyLedger();
  ledger.openFinance = {
    lastSyncedAt: "2026-12-07T18:00:00Z",
    seenIds: [],
    accounts,
  };
  const restored = validateBackup(JSON.parse(JSON.stringify(ledger)));
  assert.equal(restored.openFinance?.accounts[0].subtype, "CHECKING_ACCOUNT");
  assert.equal(restored.openFinance?.accounts[3].creditLimit, 500000);
  assert.equal(restored.openFinance?.accounts[3].availableCreditLimit, 290226);
  assert.equal(restored.openFinance?.accounts[3].number, "xxxx9941");
});
