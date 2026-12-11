import assert from "node:assert/strict";
import { test } from "node:test";
import {
  balances,
  cashEffect,
  categoryOptions,
  cents,
  deleteCategory,
  deleteOccurrence,
  editCategory,
  emptyLedger,
  endRecurringFromMonth,
  incomeEffect,
  installmentInfo,
  monthEnd,
  monthsBetween,
  occurrences,
  saveOccurrence,
  saveRecurringFromMonth,
  validateBackup,
  validDate,
} from "../src/lib/finance.ts";
import type { Entry } from "../src/lib/finance.ts";
const entry = (overrides: Partial<Entry> = {}): Entry => ({
  id: "test",
  description: "Salário",
  amount: 100000,
  date: "2026-01-31",
  category: "Salário",
  type: "income",
  status: "done",
  recurring: false,
  ...overrides,
});
test("centavos exatos e formato brasileiro", () => {
  assert.equal(cents("1.234,56"), 123456);
  assert.equal(cents("0,10") + cents("0,20"), 30);
  assert.equal(cents("-12,9"), -1290);
  for (const s of ["1,234", "1e3", "NaN", "10.50", "", "1000000001"])
    assert.throws(() => cents(s));
});
test("saldo atual separa previsões e ignora realizados futuros; projeção inclui atrasados", () => {
  const d = {
    ...emptyLedger(),
    initialBalance: 50000,
    entries: [
      entry(),
      entry({
        id: "expense",
        type: "expense",
        amount: 30000,
        date: "2026-02-02",
      }),
      entry({
        id: "planned",
        amount: 20000,
        status: "planned",
        date: "2026-02-28",
      }),
      entry({
        id: "late",
        type: "expense",
        amount: 10000,
        status: "planned",
        date: "2026-01-20",
      }),
      entry({
        id: "future",
        amount: 99999,
        status: "planned",
        date: "2026-03-01",
      }),
    ],
  };
  const b = balances(d, "2026-02-15", "2026-02");
  assert.equal(b.current, 120000);
  assert.equal(b.projected, 130000);
  assert.equal(b.expense, 30000);
  assert.equal(b.plannedIncome, 20000);
});
test("recorrência usa último dia, volta ao dia original e só primeira parcela é realizada", () => {
  const d = { ...emptyLedger(), entries: [entry({ recurring: true })] };
  const items = occurrences(d, "2026-03-31");
  assert.deepEqual(
    items.map((e) => e.date),
    ["2026-01-31", "2026-02-28", "2026-03-31"],
  );
  assert.deepEqual(
    items.map((e) => e.status),
    ["done", "planned", "planned"],
  );
  assert.equal(balances(d, "2026-03-15", "2026-03").current, 100000);
  assert.equal(balances(d, "2026-03-15", "2026-03").projected, 300000);
});
test("ano bissexto e fim da recorrência inclusivo", () => {
  assert.equal(monthEnd("2024-02"), "2024-02-29");
  const d = {
    ...emptyLedger(),
    entries: [
      entry({ date: "2024-01-31", endDate: "2024-02-29", recurring: true }),
    ],
  };
  assert.equal(occurrences(d, "2025-12-31").length, 2);
  assert.equal(occurrences(d, "2025-12-31")[1].date, "2024-02-29");
});
test("realizar e editar parcela substitui previsão sem duplicar", () => {
  const d = { ...emptyLedger(), entries: [entry({ recurring: true })] };
  const feb = occurrences(d, "2026-02-28")[1];
  const updated = saveOccurrence(d, feb, {
    ...feb,
    amount: 120000,
    status: "done",
    recurring: false,
  });
  assert.equal(occurrences(updated, "2026-02-28").length, 2);
  assert.equal(balances(updated, "2026-02-28", "2026-02").current, 220000);
  assert.equal(balances(updated, "2026-02-28", "2026-02").projected, 220000);
  assert.equal(balances(updated, "2026-02-28", "2026-02").plannedIncome, 0);
  const restored = validateBackup(JSON.parse(JSON.stringify(updated)));
  assert.deepEqual(
    occurrences(restored, "2026-03-31").map((e) => e.amount),
    [100000, 120000, 100000],
  );
});
test("excluir parcela não a recria nem remove os próximos meses", () => {
  const d = { ...emptyLedger(), entries: [entry({ recurring: true })] };
  const next = deleteOccurrence(d, occurrences(d, "2026-02-28")[1]);
  assert.deepEqual(
    occurrences(next, "2026-03-31").map((e) => e.date),
    ["2026-01-31", "2026-03-31"],
  );
  assert.equal(balances(next, "2026-02-28", "2026-02").projected, 100000);
});
test("editar e excluir lançamento simples", () => {
  const d = { ...emptyLedger(), entries: [entry()] };
  const o = occurrences(d, "2026-02-28")[0];
  assert.equal(
    saveOccurrence(d, o, { ...o, amount: 200 }).entries[0].amount,
    200,
  );
  assert.equal(deleteOccurrence(d, o).entries.length, 0);
});
test("validação rejeita backup inválido, IDs duplicados e exceções órfãs", () => {
  assert.deepEqual(validateBackup(emptyLedger()), emptyLedger());
  for (const bad of [
    null,
    {},
    { ...emptyLedger(), version: 3 },
    { ...emptyLedger(), initialBalance: 0.1 },
    { ...emptyLedger(), entries: [entry(), entry()] },
    { ...emptyLedger(), entries: [entry({ amount: -1 })] },
    { ...emptyLedger(), entries: [entry({ date: "2026-02-30" })] },
    { ...emptyLedger(), overrides: { "missing@2026-01": null } },
    { ...emptyLedger(), entries: [entry({ category: "Desconhecida" })] },
  ])
    assert.throws(() => validateBackup(bad));
  assert.equal(validDate("2026-99-01"), false);
  assert.equal(validDate("2026-02-29"), false);
});
test("parcela movida dentro do mês e projeção histórica", () => {
  const d = { ...emptyLedger(), entries: [entry({ recurring: true })] };
  const feb = occurrences(d, "2026-02-28")[1];
  const next = saveOccurrence(d, feb, {
    ...feb,
    date: "2026-02-05",
    status: "done",
    recurring: false,
  });
  assert.equal(balances(next, "2026-03-10", "2026-01").projected, 100000);
  assert.equal(balances(next, "2026-03-10", "2026-02").current, 200000);
});

test("categorias personalizadas sobrevivem ao backup e validam cores e duplicação", () => {
  const d = {
    ...emptyLedger(),
    customCategories: [{ name: "Pets", color: "#84d7ba" }],
    entries: [entry({ category: "Pets" })],
  };
  assert.equal(
    validateBackup(JSON.parse(JSON.stringify(d))).customCategories?.[0].color,
    "#84d7ba",
  );
  assert.throws(() =>
    validateBackup({
      ...d,
      customCategories: [{ name: "Pets", color: "url(bad)" }],
    }),
  );
  assert.throws(() =>
    validateBackup({
      ...d,
      customCategories: [{ name: "Salário", color: "#84d7ba" }],
    }),
  );
  assert.throws(() => validateBackup({ ...d, customCategories: [] }));
});

test("editar e excluir categoria original atualiza série e exceção sem mudar valores", () => {
  const series = entry({
    id: "series",
    type: "expense",
    category: "Moradia",
    recurring: true,
  });
  const d = {
    ...emptyLedger(),
    initialBalance: 300000,
    entries: [series],
    overrides: {
      "series@2026-02": entry({
        ...series,
        date: "2026-02-28",
        recurring: false,
        amount: 90000,
      }),
    },
  };
  const before = balances(d, "2026-02-28", "2026-02");
  const renamed = editCategory(d, "Moradia", {
    name: "Casa",
    color: "#abcdef",
  });
  assert.equal(renamed.entries[0].category, "Casa");
  assert.equal(renamed.overrides["series@2026-02"]?.category, "Casa");
  assert.deepEqual(categoryOptions(renamed).find((c) => c.name === "Casa"), {
    name: "Casa",
    color: "#abcdef",
  });
  assert.deepEqual(balances(renamed, "2026-02-28", "2026-02"), before);
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(renamed))), renamed);
  const removed = deleteCategory(renamed, "Casa");
  assert.equal(removed.entries[0].category, "Outros");
  assert.equal(removed.overrides["series@2026-02"]?.category, "Outros");
  assert.ok(!categoryOptions(removed).some((c) => c.name === "Casa"));
  assert.deepEqual(balances(removed, "2026-02-28", "2026-02"), before);
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(removed))), removed);
});

test("editar e excluir categoria personalizada preserva backup e Outros", () => {
  const d = {
    ...emptyLedger(),
    customCategories: [{ name: "Pets", color: "#84d7ba" }],
    entries: [entry({ category: "Pets" })],
  };
  const renamed = editCategory(d, "Pets", {
    name: "Animais",
    color: "#aabbcc",
  });
  assert.equal(renamed.entries[0].category, "Animais");
  assert.equal(renamed.customCategories?.[0].color, "#aabbcc");
  assert.throws(() =>
    editCategory(renamed, "Animais", { name: "Salário", color: "#aabbcc" }),
  );
  assert.throws(() => deleteCategory(renamed, "Outros"));
  const removed = deleteCategory(renamed, "Animais");
  assert.equal(removed.entries[0].category, "Outros");
  assert.deepEqual(removed.customCategories, []);
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(removed))), removed);
});

test("monthsBetween e installmentInfo calculam parcelas e respeitam fim da série", () => {
  assert.equal(monthsBetween("2026-01", "2026-12"), 11);
  assert.equal(monthsBetween("2026-11", "2027-02"), 3);

  const continuous = entry({ recurring: true, date: "2026-01-01" });
  assert.equal(installmentInfo(continuous, "2026-03"), null);

  const parcel = entry({
    recurring: true,
    date: "2026-01-01",
    endDate: "2026-03-31",
  });
  assert.deepEqual(installmentInfo(parcel, "2026-01"), {
    current: 1,
    total: 3,
    endMonth: "2026-03",
  });
  assert.deepEqual(installmentInfo(parcel, "2026-03"), {
    current: 3,
    total: 3,
    endMonth: "2026-03",
  });
  assert.equal(installmentInfo(parcel, "2026-04"), null);
});

test("saveRecurringFromMonth atualiza início e limpa overrides futuros, ou divide mantendo o passado", () => {
  const base = entry({
    id: "aluguel",
    type: "expense",
    category: "Moradia",
    description: "Aluguel",
    amount: 150000,
    date: "2026-01-01",
    status: "planned",
    recurring: true,
  });
  const withOverrides = {
    ...emptyLedger(),
    entries: [base],
    overrides: {
      "aluguel@2026-01": {
        ...base,
        date: "2026-01-01",
        amount: 145000,
        recurring: false,
      },
      "aluguel@2026-02": {
        ...base,
        date: "2026-02-01",
        amount: 155000,
        recurring: false,
      },
      "aluguel@2026-04": {
        ...base,
        date: "2026-04-01",
        amount: 165000,
        recurring: false,
      },
    },
  };

  // Edição a partir do mês inicial atualiza série e limpa overrides >= editMonth
  const janOcc = occurrences(withOverrides, "2026-01-31")[0];
  const fromStart = saveRecurringFromMonth(withOverrides, janOcc, {
    description: "Aluguel novo",
    amount: 160000,
    type: "expense",
    category: "Moradia",
    endDate: "2026-06-30",
  });
  assert.equal(fromStart.entries.length, 1);
  assert.equal(fromStart.entries[0].amount, 160000);
  assert.equal(fromStart.entries[0].endDate, "2026-06-30");
  assert.deepEqual(Object.keys(fromStart.overrides), []);

  // Limpar endDate no mês inicial volta para contínuo
  const janAfter = occurrences(fromStart, "2026-01-31")[0];
  const clearedEnd = saveRecurringFromMonth(fromStart, janAfter, {
    description: "Aluguel contínuo",
    amount: 160000,
    type: "expense",
    category: "Moradia",
    endDate: undefined,
  });
  assert.equal(clearedEnd.entries[0].endDate, undefined);
  assert.equal(occurrences(clearedEnd, "2026-12-31").length, 12);

  // Edição no meio da série (março) preserva janeiro/fevereiro (e override de jan/fev), divide para frente
  const marOcc = occurrences(withOverrides, "2026-03-31").find((o) =>
    o.date.startsWith("2026-03"),
  )!;
  const split = saveRecurringFromMonth(
    withOverrides,
    marOcc,
    {
      description: "Aluguel reajustado",
      amount: 180000,
      type: "expense",
      category: "Contas",
      endDate: "2026-05-31",
    },
    "aluguel-v2",
  );
  assert.equal(split.entries.length, 2);
  assert.equal(split.entries[0].endDate, "2026-02-28");
  assert.equal(split.entries[1].id, "aluguel-v2");
  assert.equal(split.entries[1].date, "2026-03-01");
  assert.equal(split.entries[1].endDate, "2026-05-31");
  assert.ok("aluguel@2026-01" in split.overrides);
  assert.ok("aluguel@2026-02" in split.overrides);
  assert.ok(!("aluguel@2026-04" in split.overrides));

  const janToJun = occurrences(split, "2026-06-30");
  assert.deepEqual(
    janToJun.map((o) => [o.date.slice(0, 7), o.amount]),
    [
      ["2026-01", 145000],
      ["2026-02", 155000],
      ["2026-03", 180000],
      ["2026-04", 180000],
      ["2026-05", 180000],
    ],
  );

  // Rejeita mês final anterior ao mês editado
  assert.throws(() =>
    saveRecurringFromMonth(withOverrides, marOcc, {
      description: "Aluguel",
      amount: 180000,
      type: "expense",
      category: "Moradia",
      endDate: "2026-02-28",
    }),
  );
});

test("endRecurringFromMonth encerra a partir do meio ou exclui se for mês inicial", () => {
  const base = entry({
    id: "stream",
    type: "expense",
    category: "Assinaturas",
    description: "Streaming",
    amount: 4000,
    date: "2026-01-01",
    status: "planned",
    recurring: true,
  });
  const d = {
    ...emptyLedger(),
    entries: [base],
    overrides: {
      "stream@2026-04": {
        ...base,
        date: "2026-04-01",
        amount: 5000,
        recurring: false,
      },
    },
  };
  const mar = occurrences(d, "2026-03-31").find((o) =>
    o.date.startsWith("2026-03"),
  )!;
  const ended = endRecurringFromMonth(d, mar);
  assert.equal(ended.entries.length, 1);
  assert.equal(ended.entries[0].endDate, "2026-02-28");
  assert.deepEqual(Object.keys(ended.overrides), []);
  assert.deepEqual(
    occurrences(ended, "2026-05-31").map((o) => o.date.slice(0, 7)),
    ["2026-01", "2026-02"],
  );

  const jan = occurrences(d, "2026-01-31")[0];
  const deletedAll = endRecurringFromMonth(d, jan);
  assert.equal(deletedAll.entries.length, 0);
  assert.deepEqual(deletedAll.overrides, {});
});

test("benefício restrito (VA/VR) fica fora do caixa livre e sobrevive à edição da série", () => {
  const salary = entry({
    id: "sal",
    type: "income",
    category: "Salário",
    description: "Salário",
    amount: 523000,
    date: "2026-01-01",
    status: "planned",
    recurring: true,
  });
  const alelo = entry({
    id: "alelo",
    type: "income",
    category: "Alimentação",
    description: "Alelo",
    amount: 219416,
    date: "2026-01-01",
    status: "planned",
    recurring: true,
    benefit: true,
  });
  const rent = entry({
    id: "rent",
    type: "expense",
    category: "Moradia",
    description: "Aluguel",
    amount: 212726,
    date: "2026-01-01",
    status: "planned",
    recurring: true,
  });

  assert.equal(cashEffect(alelo), 0);
  assert.equal(incomeEffect(alelo), 0);
  assert.equal(cashEffect(salary), 523000);
  assert.equal(incomeEffect(salary), 523000);

  const ledger = validateBackup({
    ...emptyLedger(),
    entries: [salary, alelo, rent],
  });
  const janSummary = balances(ledger, "2026-01-15", "2026-01");
  assert.equal(janSummary.plannedIncome, 523000);
  assert.equal(janSummary.plannedExpense, 212726);
  assert.equal(janSummary.projected, 523000 - 212726);

  // Move para renda livre no mês inicial e depois divide em março mantendo benefício
  const janAlelo = occurrences(ledger, "2026-01-31").find(
    (o) => o.sourceId === "alelo",
  )!;
  const asCash = saveRecurringFromMonth(ledger, janAlelo, {
    description: "Alelo",
    amount: 219416,
    type: "income",
    category: "Alimentação",
    benefit: false,
  });
  assert.equal(asCash.entries.find((e) => e.id === "alelo")?.benefit, undefined);
  assert.equal(
    balances(asCash, "2026-01-15", "2026-01").plannedIncome,
    523000 + 219416,
  );

  const marAlelo = occurrences(asCash, "2026-03-31").find(
    (o) => o.sourceId === "alelo" && o.date.startsWith("2026-03"),
  )!;
  const splitBack = saveRecurringFromMonth(
    asCash,
    marAlelo,
    {
      description: "Alelo",
      amount: 220000,
      type: "income",
      category: "Alimentação",
      benefit: true,
    },
    "alelo-benefit",
  );
  assert.equal(splitBack.entries.find((e) => e.id === "alelo")?.endDate, "2026-02-28");
  assert.equal(splitBack.entries.find((e) => e.id === "alelo-benefit")?.benefit, true);
  assert.equal(
    balances(splitBack, "2026-03-15", "2026-03").plannedIncome,
    523000,
  );

  // Despesa marcada como benefício é rejeitada na validação
  assert.throws(() =>
    validateBackup({
      ...emptyLedger(),
      entries: [
        entry({
          id: "invalid-benefit",
          type: "expense",
          benefit: true,
        }),
      ],
    }),
  );
});


