import assert from "node:assert/strict";
import { test } from "node:test";
import {
  balances,
  categoryOptions,
  cents,
  deleteCategory,
  deleteOccurrence,
  editCategory,
  emptyLedger,
  monthEnd,
  occurrences,
  saveOccurrence,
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

