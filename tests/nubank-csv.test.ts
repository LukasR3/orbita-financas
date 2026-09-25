import assert from "node:assert/strict";
import { test } from "node:test";
import {
  balances,
  emptyLedger,
  invoiceBalance,
  validateBackup,
  type Entry,
} from "../src/lib/finance.ts";
import {
  buildCsvImport,
  parseNubank,
  prepareCsv,
  type CsvRow,
} from "../src/lib/nubank-csv.ts";
const bill = { id: "nubank-2026-09", month: "2026-09", dueDate: "2026-09-20" };
const card = 'date,title,amount\n2026-09-02,Loja Fictícia,"100,00"';
const account =
  "Data,Valor,Identificador,Descrição\n20/09/2026,-100.00,fake-payment-1,Pagamento de fatura";
const base = () => ({ ...emptyLedger(), initialBalance: 50000 });
async function imported(
  text: string,
  data = base(),
  modify?: (r: CsvRow) => CsvRow,
  invoice = bill,
) {
  const p = await prepareCsv(text, data);
  const rows = p.rows.map((r) => (modify ? modify(r) : r));
  return { data: buildCsvImport(data, p, rows, invoice, true), preview: p };
}
test("detecta formatos por cabeçalho, BOM, colunas reordenadas e centavos", () => {
  const c = parseNubank(
    '\uFEFFtitle,amount,date\r\n"Loja, Exemplo","12,34",2026-09-01',
  );
  assert.equal(c.format, "card");
  assert.equal(c.rows[0].signedAmount, 1234);
  assert.equal(c.rows[0].description, "Loja, Exemplo");
  const a = parseNubank(
    "Data,Valor,Identificador,Descrição\n01/09/2026,123.45,fake-id,Pix recebido",
  );
  assert.equal(a.format, "account");
  assert.equal(a.rows[0].signedAmount, 12345);
  assert.equal(a.rows[0].date, "2026-09-01");
  assert.ok(a.rows[0].warnings.length);
});
test("aspas escapadas e quebras de linha dentro da descrição", () => {
  const p = parseNubank(
    'date,title,amount\n2026-09-01,"Loja ""Exemplo""\nFilial","10,50"\n2026-09-02,Outra loja,"5,00"',
  );
  assert.equal(p.rows.length, 2);
  assert.equal(p.rows[0].description, 'Loja "Exemplo"\nFilial');
  assert.equal(p.rows[1].line, 4);
});
test("erros por linha para data, valor, identificador, campos e aspas", () => {
  const a = parseNubank(
    "Data,Valor,Identificador,Descrição\n31/02/2026,1.00,id-1,X\n01/09/2026,1e3,id-2,X\n01/09/2026,1.00,,X\n01/09/2026,1.00,id-3,\n01/09/2026,1.00,id-4,X,extra",
  );
  assert.ok(a.rows.every((r) => r.errors.length && !r.selected));
  assert.ok(
    parseNubank('date,title,amount\n2026-09-01,"não fecha,1').rows[0].errors
      .length,
  );
  assert.throws(() => parseNubank("x,y,z\na,b,c"));
  assert.throws(() => parseNubank("date,title,amount"));
});
test("CSV de cartão: negativo não é automaticamente estorno", () => {
  const p = parseNubank(
    'date,title,amount\n2026-09-01,Pagamento recebido,"-40,00"\n2026-09-02,Estorno loja,"-5,00"',
  );
  assert.equal(p.rows[0].classification, "card_payment_credit");
  assert.equal(p.rows[1].classification, "card_refund");
  assert.ok(p.rows.every((r) => r.warnings.length));
});
test("compra cria gasto sem debitar conta e vence na data informada", async () => {
  const { data } = await imported(card);
  assert.equal(balances(data, "2026-09-10", "2026-09").current, 50000);
  assert.equal(balances(data, "2026-09-10", "2026-09").expense, 10000);
  assert.equal(balances(data, "2026-09-10", "2026-09").projected, 40000);
  const next = { ...data, invoices: [{ ...bill, dueDate: "2026-10-05" }] };
  assert.equal(balances(next, "2026-09-10", "2026-09").projected, 50000);
  assert.equal(balances(next, "2026-09-10", "2026-10").projected, 40000);
});
test("pagamento quita obrigação, debita conta e não duplica gasto", async () => {
  const { data: c } = await imported(card);
  const { data } = await imported(account, c, (r) => ({
    ...r,
    invoiceId: bill.id,
    settlement: "independent",
  }));
  const s = balances(data, "2026-09-21", "2026-09");
  assert.equal(s.current, 40000);
  assert.equal(s.projected, 40000);
  assert.equal(s.expense, 10000);
  assert.equal(invoiceBalance(data, bill.id).outstanding, 0);
});
test("pagamento parcial mantém saldo remanescente na projeção", async () => {
  const { data: c } = await imported(card);
  const { data } = await imported(
    account.replace("-100.00", "-40.00"),
    c,
    (r) => ({ ...r, invoiceId: bill.id, settlement: "independent" }),
  );
  assert.equal(balances(data, "2026-09-21", "2026-09").current, 46000);
  assert.equal(balances(data, "2026-09-21", "2026-09").projected, 40000);
  assert.equal(invoiceBalance(data, bill.id).outstanding, 6000);
});
test("estorno reduz gasto e obrigação sem virar renda ou saldo da conta", async () => {
  const { data: c } = await imported(card);
  const { data } = await imported(
    'date,title,amount\n2026-09-03,Estorno fictício,"-25,00"',
    c,
  );
  const s = balances(data, "2026-09-21", "2026-09");
  assert.equal(s.expense, 7500);
  assert.equal(s.income, 0);
  assert.equal(s.current, 50000);
  assert.equal(s.projected, 42500);
});
test("mesmo pagamento nos dois CSVs é conciliado uma única vez, nas duas ordens", async () => {
  for (const creditFirst of [false, true]) {
    const { data: charges } = await imported(card);
    const credit = 'date,title,amount\n2026-09-20,Pagamento recebido,"-100,00"';
    const { data: first } = await imported(
      creditFirst ? credit : account,
      charges,
      (r) => ({
        ...r,
        selected: true,
        invoiceId: bill.id,
        settlement: "independent",
      }),
    );
    const payment = first.entries.find(
      (e) =>
        e.classification ===
        (creditFirst ? "card_payment_credit" : "card_payment"),
    )!;
    const { data } = await imported(
      creditFirst ? account : credit,
      first,
      (r) => ({ ...r, invoiceId: bill.id, settlement: payment.id }),
    );
    assert.equal(invoiceBalance(data, bill.id).paid, 10000);
    assert.equal(balances(data, "2026-09-21", "2026-09").current, 40000);
    assert.equal(balances(data, "2026-09-21", "2026-09").projected, 40000);
    assert.equal(balances(data, "2026-09-21", "2026-09").expense, 10000);
  }
});

test("pagamento de mesmo valor e data é conciliado automaticamente nas duas ordens", async () => {
  for (const creditFirst of [false, true]) {
    const { data: charges } = await imported(card);
    const credit = 'date,title,amount\n2026-09-20,Pagamento recebido,"-100,00"';
    const firstPreview = await prepareCsv(
      creditFirst ? credit : account,
      charges,
    );
    const firstRows = creditFirst
      ? firstPreview.rows.map((r) => ({
          ...r,
          selected: true,
          invoiceId: bill.id,
          settlement: "independent",
        }))
      : firstPreview.rows;
    const first = buildCsvImport(charges, firstPreview, firstRows, bill, true);
    const secondPreview = await prepareCsv(
      creditFirst ? account : credit,
      first,
    );
    assert.equal(secondPreview.rows[0].selected, true);
    assert.equal(secondPreview.rows[0].invoiceId, bill.id);
    assert.match(secondPreview.rows[0].settlement, /^csv-/);
    const combined = buildCsvImport(
      first,
      secondPreview,
      secondPreview.rows,
      bill,
      false,
    );
    assert.equal(invoiceBalance(combined, bill.id).paid, 10000);
    assert.equal(balances(combined, "2026-09-21", "2026-09").current, 40000);
  }
});

test("pagamento da conta sem fatura cria vencimento provisório e aceita correção posterior", async () => {
  const preview = await prepareCsv(account, base());
  assert.equal(preview.rows[0].invoiceId, "nubank-2026-09");
  assert.equal(preview.rows[0].settlement, "independent");
  const accountData = buildCsvImport(
    base(),
    preview,
    preview.rows,
    undefined,
    false,
  );
  assert.equal(accountData.invoices[0].inferred, true);
  const cardPreview = await prepareCsv(card, accountData);
  const corrected = buildCsvImport(
    accountData,
    cardPreview,
    cardPreview.rows,
    {
      ...bill,
      dueDate: "2026-09-25",
    },
    false,
  );
  assert.equal(corrected.invoices[0].dueDate, "2026-09-25");
  assert.equal(corrected.invoices[0].inferred, false);
  assert.equal(invoiceBalance(corrected, bill.id).outstanding, 0);
});

test("crédito de pagamento repetido em outro arquivo fica fora por padrão", async () => {
  const credit = 'date,title,amount\n2026-09-20,Pagamento recebido,"-100,00"';
  const { data: charges } = await imported(card);
  const first = await imported(credit, charges, (r) => ({
    ...r,
    selected: true,
    invoiceId: bill.id,
    settlement: "independent",
  }));
  const second = await prepareCsv(
    'date,title,amount\n2026-09-20,Pagamento recebido confirmado,"-100,00"',
    first.data,
  );
  assert.equal(second.rows[0].duplicate, "possible");
  assert.equal(second.rows[0].selected, false);
});

test("dois pagamentos possíveis na mesma data não são conciliados por adivinhação", async () => {
  const firstBill = { ...bill, month: "2026-08", id: "nubank-2026-08" };
  const firstText =
    'date,title,amount\n2026-09-20,Pagamento recebido A,"-100,00"';
  const secondText =
    'date,title,amount\n2026-09-20,Pagamento recebido B,"-100,00"';
  const firstPreview = await prepareCsv(firstText, base());
  const first = buildCsvImport(
    base(),
    firstPreview,
    firstPreview.rows.map((r) => ({
      ...r,
      selected: true,
      invoiceId: firstBill.id,
      settlement: "independent",
    })),
    firstBill,
    true,
  );
  const secondPreview = await prepareCsv(secondText, first);
  const second = buildCsvImport(
    first,
    secondPreview,
    secondPreview.rows.map((r) => ({
      ...r,
      selected: true,
      duplicateApproved: true,
      invoiceId: bill.id,
      settlement: "independent",
    })),
    bill,
    true,
  );
  const accountPreview = await prepareCsv(account, second);
  assert.equal(accountPreview.rows[0].selected, false);
  assert.equal(accountPreview.rows[0].settlement, "");
  assert.match(accountPreview.rows[0].warnings.at(-1)!, /mais de um pagamento/);
});
test("pagamento de fatura anterior não quita compras da fatura atual", async () => {
  const old = { id: "nubank-2026-08", month: "2026-08", dueDate: "2026-08-20" };
  const { data: previous } = await imported(
    card.replace("2026-09-02", "2026-08-02"),
    base(),
    undefined,
    old,
  );
  const { data: current } = await imported(card, previous);
  const { data } = await imported(
    'date,title,amount\n2026-09-03,Pagamento recebido,"-100,00"',
    current,
    (r) => ({
      ...r,
      selected: true,
      invoiceId: old.id,
      settlement: "independent",
    }),
  );
  assert.equal(invoiceBalance(data, old.id).outstanding, 0);
  assert.equal(invoiceBalance(data, bill.id).outstanding, 10000);
});
test("Pix próprio altera saldo, mas não renda nem gasto", async () => {
  const p = await prepareCsv(
    "Data,Valor,Identificador,Descrição\n01/09/2026,200.00,fake-in,Pix recebido\n02/09/2026,-50.00,fake-out,Pix enviado",
    base(),
  );
  const rows = p.rows.map((r, i) => ({
    ...r,
    classification:
      i === 0 ? ("transfer_in" as const) : ("transfer_out" as const),
  }));
  const d = buildCsvImport(base(), p, rows, undefined, true),
    s = balances(d, "2026-09-21", "2026-09");
  assert.equal(s.current, 65000);
  assert.equal(s.income, 0);
  assert.equal(s.expense, 0);
});
test("identificador da conta bloqueia reimportação em arquivos distintos e após exclusão", async () => {
  const { data } = await imported(
    "Data,Valor,Identificador,Descrição\n01/09/2026,100.00,fake-id,Entrada fictícia",
  );
  const p = await prepareCsv(
    "Data,Valor,Identificador,Descrição\n01/09/2026,100.00,fake-id,Descrição alterada",
    { ...data, entries: [] },
  );
  assert.equal(p.rows[0].duplicate, "certain");
  assert.equal(p.rows[0].selected, false);
});
test("hash reconhece arquivo repetido, preservando linhas ainda não importadas", async () => {
  const text = card + '\n2026-09-03,Outra loja,"22,00"',
    p = await prepareCsv(text, base());
  const rows = p.rows.map((r, i) => ({ ...r, selected: i === 0 }));
  assert.throws(() => buildCsvImport(base(), p, rows, bill, false));
  const d = buildCsvImport(base(), p, rows, bill, true),
    again = await prepareCsv(text.replaceAll("\n", "\r\n"), d);
  assert.equal(again.alreadyImported, true);
  assert.equal(again.rows[0].duplicate, "certain");
  assert.equal(again.rows[1].duplicate, "none");
});
test("compras iguais são sinalizadas mas podem ser confirmadas como legítimas", async () => {
  const text = card + '\n2026-09-02,Loja Fictícia,"100,00"',
    p = await prepareCsv(text, base());
  assert.equal(p.rows[1].duplicate, "possible");
  const rows = p.rows.map((r) => ({
    ...r,
    selected: true,
    duplicateApproved: true,
  }));
  const d = buildCsvImport(base(), p, rows, bill, true);
  assert.equal(d.entries.length, 2);
  assert.equal(balances(d, "2026-09-21", "2026-09").expense, 20000);
  const another = await prepareCsv(
    card + '\n2026-09-05,Nova compra,"10,00"',
    d,
  );
  assert.equal(another.rows[0].duplicate, "possible");
});
test("falhas de linha, fatura e correspondência impedem salvar sem mutação", async () => {
  const d = base(),
    p = await prepareCsv(card, d),
    snapshot = JSON.stringify(d);
  assert.throws(() => buildCsvImport(d, p, p.rows, undefined, true));
  const accountPreview = await prepareCsv(account, d);
  assert.equal(accountPreview.rows[0].invoiceId, "nubank-2026-09");
  assert.equal(JSON.stringify(d), snapshot);
  const invalid = await prepareCsv(card + '\n2026-02-30,X,"4,00"', d);
  assert.throws(() => buildCsvImport(d, invalid, invalid.rows, bill, false));
  assert.equal(
    buildCsvImport(d, invalid, invalid.rows, bill, true).entries.length,
    1,
  );
});
test("migração v1 mantém saldo, IDs, categorias e exceções sem modificar original", () => {
  const e: Entry = {
    id: "legacy",
    description: "Antigo",
    amount: 300,
    date: "2026-01-01",
    category: "Outros",
    status: "done",
    type: "expense",
    recurring: true,
  };
  const old = {
    version: 1,
    initialBalance: 12345,
    entries: [e],
    overrides: { "legacy@2026-02": null },
    customCategories: [{ name: "Pets", color: "#abcdef" }],
  };
  const snapshot = JSON.stringify(old),
    migrated = validateBackup(old);
  assert.equal(migrated.version, 2);
  assert.deepEqual(migrated.invoices, []);
  assert.deepEqual(migrated.imports, []);
  assert.deepEqual(migrated.entries, old.entries);
  assert.deepEqual(migrated.overrides, old.overrides);
  assert.equal(migrated.initialBalance, 12345);
  assert.equal(JSON.stringify(old), snapshot);
  assert.equal(balances(migrated, "2026-02-20", "2026-02").current, 12045);
});
test("backup v2 preserva origem, hashes e conciliação; rejeita referências inválidas", async () => {
  const { data } = await imported(card);
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(data))), data);
  assert.throws(() => validateBackup({ ...data, invoices: [] }));
  assert.throws(() => validateBackup({ ...data, imports: [] }));
  assert.throws(() =>
    validateBackup({
      ...data,
      entries: data.entries.map((e) => ({
        ...e,
        classification: "transfer_in",
      })),
    }),
  );
  assert.throws(() =>
    validateBackup({ ...data, imports: [...data.imports, ...data.imports] }),
  );
});
test("histórico impede duplicação mesmo com prévia manipulada", async () => {
  const { data, preview } = await imported(card);
  assert.throws(() => buildCsvImport(data, preview, preview.rows, bill, true));
});

test("formatação brasileira com milhar, espaço após sinal e descrição extensa", () => {
  const p = parseNubank(
    'date,title,amount\n2026-09-01,Crédito fictício,"- 1.234,56"',
  );
  assert.equal(p.rows[0].signedAmount, -123456);
  assert.deepEqual(p.rows[0].errors, []);
  const a = parseNubank(
    'Data,Valor,Identificador,Descrição\n01/09/2026,10.00,ficticio,"' +
      "Descrição fictícia ".repeat(15) +
      '"',
  );
  assert.deepEqual(a.rows[0].errors, []);
});
