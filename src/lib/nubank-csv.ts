import {
  entryKind,
  validDate,
  validateBackup,
  type Classification,
  type Entry,
  type Invoice,
  type Ledger,
} from "./finance.ts";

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
export type CsvFormat = "account" | "card";
export type CsvRow = {
  line: number;
  date: string;
  description: string;
  signedAmount: number;
  externalId?: string;
  errors: string[];
  warnings: string[];
  classification: Classification;
  selected: boolean;
  duplicate: "none" | "possible" | "certain";
  duplicateApproved: boolean;
  invoiceId: string;
  settlement: string;
};
export type CsvPreview = {
  format: CsvFormat;
  rows: CsvRow[];
  hash: string;
  alreadyImported: boolean;
  importId: string;
};
type RecordRow = { fields: string[]; line: number; error?: string };

// RFC-style quoted fields, escaped quotes and embedded newlines; source line numbers are retained.
export function csvRecords(text: string): RecordRow[] {
  text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (text.length > 5_000_000)
    throw new Error("O CSV deve ter no máximo 5 MB.");
  const delimiter = text
    .slice(0, text.indexOf("\n") < 0 ? text.length : text.indexOf("\n"))
    .includes(";")
    ? ";"
    : ",";
  const records: RecordRow[] = [];
  let fields: string[] = [],
    field = "",
    quoted = false,
    closed = false,
    line = 1,
    start = 1,
    error = "";
  function finish() {
    fields.push(field);
    if (fields.some((x) => x.trim()) || error)
      records.push({ fields, line: start, ...(error ? { error } : {}) });
    fields = [];
    field = "";
    closed = false;
    error = "";
    start = line + 1;
  }
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
          closed = true;
        }
      } else {
        field += c;
        if (c === "\n") line++;
      }
      continue;
    }
    if (c === '"') {
      if (field.length === 0 && !closed) quoted = true;
      else {
        error = "Aspas inválidas no CSV.";
        field += c;
      }
    } else if (c === delimiter) {
      fields.push(field);
      field = "";
      closed = false;
    } else if (c === "\n") {
      finish();
      line++;
    } else {
      if (closed && !/\s/.test(c)) error = "Texto após o fechamento das aspas.";
      field += c;
    }
  }
  if (quoted) error = "Campo com aspas não fechado.";
  if (field || fields.length || error) finish();
  if (records.length > 10001)
    throw new Error(
      "O arquivo excede 10 mil linhas. Exporte um período menor.",
    );
  return records;
}
function amountInCents(raw: string, format: CsvFormat) {
  const value =
      format === "card" ? raw.trim().replace(/^-\s+/, "-") : raw.trim(),
    pattern =
      format === "card"
        ? /^-?(?:\d+|\d{1,3}(?:\.\d{3})+)(,\d{1,2})?$/
        : /^-?\d+(\.\d{1,2})?$/;
  if (!pattern.test(value))
    throw new Error(
      format === "card"
        ? "Valor inválido: use vírgula decimal na fatura."
        : "Valor inválido: use ponto decimal no extrato.",
    );
  const normalizedValue = format === "card" ? value.replace(/\./g, "") : value;
  const [whole, fraction = ""] = normalizedValue
    .replace("-", "")
    .split(format === "card" ? "," : ".");
  const amount =
    (Number(whole) * 100 + Number(fraction.padEnd(2, "0"))) *
    (value.startsWith("-") ? -1 : 1);
  if (
    !Number.isSafeInteger(amount) ||
    amount === 0 ||
    Math.abs(amount) > 100_000_000_000
  )
    throw new Error("Valor deve ser diferente de zero e de até R$ 1 bilhão.");
  return amount;
}
const normalized = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
export function parseNubank(text: string): {
  format: CsvFormat;
  rows: CsvRow[];
  canonical: string;
} {
  const records = csvRecords(text),
    header = records.shift();
  if (!header || header.error)
    throw new Error("CSV vazio ou cabeçalho inválido.");
  const columns = header.fields.map(normalized);
  const account = ["data", "valor", "identificador", "descricao"],
    card = ["date", "title", "amount"];
  const matches = (expected: string[]) =>
    columns.length === expected.length &&
    new Set(columns).size === expected.length &&
    expected.every((c) => columns.includes(c));
  const format = matches(account) ? "account" : matches(card) ? "card" : null;
  if (!format)
    throw new Error(
      "Formato não reconhecido. Escolha a fatura (date,title,amount) ou o extrato (Data,Valor,Identificador,Descrição) do Nubank.",
    );
  if (!records.length) throw new Error("O CSV não contém movimentações.");
  const rows = records.map((record) => {
    const errors: string[] = record.error ? [record.error] : [];
    if (record.fields.length !== columns.length)
      errors.push("Quantidade de campos diferente do cabeçalho.");
    const get = (name: string) =>
      (record.fields[columns.indexOf(name)] ?? "").trim();
    const rawDate = get(format === "card" ? "date" : "data");
    const date =
      format === "card" ? rawDate : rawDate.split("/").reverse().join("-");
    if (
      !validDate(date) ||
      (format === "account" && !/^\d{2}\/\d{2}\/\d{4}$/.test(rawDate))
    )
      errors.push("Data inválida.");
    const description = get(format === "card" ? "title" : "descricao");
    if (!description || description.length > 1000)
      errors.push("Descrição obrigatória, com até 1000 caracteres.");
    const externalId = format === "account" ? get("identificador") : undefined;
    if (format === "account" && (!externalId || externalId.length > 160))
      errors.push("Identificador ausente ou inválido.");
    let signedAmount = 0;
    try {
      signedAmount = amountInCents(
        get(format === "card" ? "amount" : "valor"),
        format,
      );
    } catch (e) {
      errors.push((e as Error).message);
    }
    const desc = normalized(description),
      payment = /pagamento.*(fatura|recebido)|credito.*pagamento/.test(desc);
    const classification: Classification =
      format === "card"
        ? signedAmount > 0
          ? "card_purchase"
          : payment
            ? "card_payment_credit"
            : "card_refund"
        : signedAmount > 0
          ? "account_income"
          : /pagamento.*fatura/.test(desc)
            ? "card_payment"
            : "account_expense";
    const warnings: string[] = [];
    if (format === "account" && /pix|transferencia/.test(desc))
      warnings.push(
        "Pix/transferência: confirme se é renda/despesa ou movimento entre suas próprias contas.",
      );
    if (format === "card" && signedAmount < 0)
      warnings.push(
        "Crédito negativo: revise estorno versus pagamento. Um pagamento pode pertencer a outra fatura.",
      );
    if (classification === "card_payment")
      warnings.push(
        "Associe a fatura correta. Um pagamento não é uma nova despesa.",
      );
    return {
      line: record.line,
      date,
      description,
      signedAmount,
      externalId,
      errors,
      warnings,
      classification,
      selected: !errors.length,
      duplicate: "none",
      duplicateApproved: false,
      invoiceId: "",
      settlement: "",
    } as CsvRow;
  });
  return {
    format,
    rows,
    canonical: JSON.stringify([columns, ...records.map((r) => r.fields)]),
  };
}
export async function prepareCsv(
  text: string,
  data: Ledger,
): Promise<CsvPreview> {
  const parsed = parseNubank(text);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(parsed.canonical),
  );
  const hash = [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  const imported = data.imports.filter((r) => r.hash === hash),
    lines = new Set(imported.flatMap((r) => r.lines));
  const ids = new Set(data.imports.flatMap((r) => r.accountIds)),
    seenIds = new Set<string>();
  const seenRows: CsvRow[] = [];
  const rows = parsed.rows.map((row) => {
    if (
      lines.has(row.line) ||
      (row.externalId &&
        (ids.has(row.externalId) || seenIds.has(row.externalId)))
    ) {
      row.duplicate = "certain";
      row.selected = false;
      row.warnings.push(
        "Já importado: linha bloqueada para evitar duplicação.",
      );
    } else {
      const card = parsed.format === "card";
      const duplicate =
        data.entries.some(
          (e) =>
            e.date === row.date &&
            e.amount === Math.abs(row.signedAmount) &&
            (card
              ? entryKind(e) === row.classification ||
                (entryKind(e).startsWith("card_") &&
                  !["card_payment", "card_payment_credit"].includes(
                    entryKind(e),
                  ) &&
                  !["card_payment", "card_payment_credit"].includes(
                    row.classification,
                  ))
              : row.classification === "card_payment"
                ? entryKind(e) === "card_payment"
                : !entryKind(e).startsWith("card_")),
        ) ||
        (card &&
          seenRows.some(
            (r) =>
              r.date === row.date &&
              r.signedAmount === row.signedAmount &&
              !r.errors.length,
          ));
      if (duplicate) {
        row.duplicate = "possible";
        row.selected = false;
        row.warnings.push(
          "Mesmo valor e data já aparecem nos seus dados. Deixamos fora por segurança; inclua se for outro lançamento.",
        );
      }
    }
    if (!row.errors.length && row.duplicate !== "certain") {
      const exactMatches = exactPaymentCandidates(data, row);
      const exact = exactMatches.length === 1 ? exactMatches[0] : undefined;
      if (exact) {
        row.invoiceId = exact.invoiceId!;
        row.settlement = exact.id;
        row.warnings = row.warnings.filter(
          (warning) =>
            !warning.startsWith("Crédito negativo:") &&
            !warning.startsWith("Associe a fatura correta."),
        );
        row.warnings.push(
          "Pagamento conciliado automaticamente pelo valor e data.",
        );
      } else if (exactMatches.length > 1) {
        row.selected = false;
        row.warnings.push(
          "Há mais de um pagamento de mesmo valor e data. Escolha a fatura e a correspondência nesta linha.",
        );
      } else if (row.classification === "card_payment") {
        const closest = data.invoices
          .filter(
            (invoice) =>
              Math.abs(Date.parse(invoice.dueDate) - Date.parse(row.date)) <=
              45 * 86_400_000,
          )
          .sort(
            (a, b) =>
              Math.abs(Date.parse(a.dueDate) - Date.parse(row.date)) -
              Math.abs(Date.parse(b.dueDate) - Date.parse(row.date)),
          );
        row.invoiceId =
          closest.length === 1 ||
          (closest[1] &&
            Math.abs(Date.parse(closest[0].dueDate) - Date.parse(row.date)) <
              Math.abs(Date.parse(closest[1].dueDate) - Date.parse(row.date)))
            ? closest[0].id
            : "nubank-" + row.date.slice(0, 7);
        row.settlement = "independent";
        if (!closest.length)
          row.warnings.push(
            "Fatura sugerida pelo mês do pagamento. Ajuste se pertencer a outro mês.",
          );
      } else if (row.classification === "card_payment_credit") {
        row.selected = false;
        row.warnings.push(
          "Sem débito correspondente no extrato. Este crédito ficou fora; importe o extrato ou associe-o a uma fatura.",
        );
      }
    }
    if (row.externalId && !row.errors.length) seenIds.add(row.externalId);
    seenRows.push(row);
    return row;
  });
  return {
    format: parsed.format,
    rows,
    hash,
    alreadyImported: imported.length > 0,
    importId: crypto.randomUUID(),
  };
}
export function classificationOptions(
  format: CsvFormat,
  amount: number,
): Classification[] {
  return format === "card"
    ? amount > 0
      ? ["card_purchase"]
      : ["card_refund", "card_payment_credit"]
    : amount > 0
      ? ["account_income", "transfer_in"]
      : ["account_expense", "transfer_out", "card_payment"];
}
export function paymentCandidates(
  data: Ledger,
  row: CsvRow,
  invoiceId: string,
) {
  const opposite =
    row.classification === "card_payment"
      ? "card_payment_credit"
      : "card_payment";
  return data.entries.filter(
    (e) =>
      entryKind(e) === opposite &&
      e.invoiceId === invoiceId &&
      e.amount === Math.abs(row.signedAmount) &&
      !data.entries.some(
        (other) =>
          other.id !== e.id &&
          other.settlementId === (e.settlementId ?? e.id) &&
          entryKind(other) === row.classification,
      ),
  );
}
export function exactPaymentCandidates(data: Ledger, row: CsvRow): Entry[] {
  if (!["card_payment", "card_payment_credit"].includes(row.classification))
    return [];
  const opposite =
    row.classification === "card_payment"
      ? "card_payment_credit"
      : "card_payment";
  return data.entries.filter(
    (entry) =>
      entryKind(entry) === opposite &&
      entry.date === row.date &&
      entry.amount === Math.abs(row.signedAmount) &&
      entry.invoiceId &&
      !data.entries.some(
        (other) =>
          other.id !== entry.id &&
          other.settlementId === (entry.settlementId ?? entry.id) &&
          entryKind(other) === row.classification,
      ),
  );
}
export function buildCsvImport(
  data: Ledger,
  preview: CsvPreview,
  rows: CsvRow[],
  invoice: Invoice | undefined,
  acceptPartial: boolean,
  options: { trackInvoices?: boolean; ignoredLines?: number[] } = {},
): Ledger {
  const trackInvoices = options.trackInvoices ?? true;
  const ignoredLines = new Set(options.ignoredLines ?? []);
  if (!trackInvoices)
    for (const row of rows)
      if (row.selected && row.classification === "card_payment_credit")
        ignoredLines.add(row.line);
  const selected = rows.filter(
    (r) => r.selected && !ignoredLines.has(r.line),
  );
  if (!selected.length && !ignoredLines.size)
    throw new Error("Selecione ao menos uma linha válida.");
  if (
    rows.some((r) => !r.selected && !ignoredLines.has(r.line)) &&
    !acceptPartial
  )
    throw new Error(
      "Confirme explicitamente a importação apenas das linhas selecionadas.",
    );
  if (
    [...ignoredLines].some(
      (line) => !rows.some((r) => r.line === line && !r.errors.length),
    )
  )
    throw new Error("Não foi possível ignorar uma linha inválida.");
  if (selected.some((r) => r.errors.length || r.duplicate === "certain"))
    throw new Error("Uma linha inválida ou já importada está selecionada.");
  if (selected.some((r) => r.duplicate === "possible" && !r.duplicateApproved))
    throw new Error("Confirme as possíveis duplicatas selecionadas.");
  const importedLines = new Set(
      data.imports
        .filter((i) => i.hash === preview.hash)
        .flatMap((i) => i.lines),
    ),
    external = new Set(data.imports.flatMap((i) => i.accountIds));
  if (
    selected.some(
      (r) =>
        importedLines.has(r.line) ||
        (r.externalId && external.has(r.externalId)),
    )
  )
    throw new Error(
      "Os dados já contêm uma das linhas selecionadas. Abra a prévia novamente.",
    );
  let next: Ledger = {
    ...data,
    entries: [...data.entries],
    invoices: [...data.invoices],
    imports: [...data.imports],
  };
  if (trackInvoices && invoice) {
    if (
      !validDate(invoice.dueDate) ||
      !/^20\d{2}-(0[1-9]|1[0-2])$/.test(invoice.month)
    )
      throw new Error("Confirme o mês e o vencimento da fatura.");
    const existing = next.invoices.find((i) => i.month === invoice.month);
    if (existing && existing.id !== invoice.id)
      throw new Error(
        "Já existe uma fatura para esse mês com outro vencimento. Use o vencimento registrado.",
      );
    if (existing && existing.dueDate !== invoice.dueDate && !existing.inferred)
      throw new Error(
        "Já existe uma fatura para esse mês. Use o vencimento registrado.",
      );
    if (existing?.inferred)
      next.invoices = next.invoices.map((i) =>
        i.id === existing.id ? { ...invoice, inferred: false } : i,
      );
    if (!existing) next.invoices.push(invoice);
  }
  const entryIds = new Set<string>();
  for (const r of selected) {
    if (
      !classificationOptions(preview.format, r.signedAmount).includes(
        r.classification,
      )
    )
      throw new Error("Classificação incompatível com a linha.");
    const card = r.classification.startsWith("card_");
    const invoiceId = trackInvoices
      ? ["card_purchase", "card_refund"].includes(r.classification)
        ? invoice?.id
        : r.invoiceId
      : undefined;
    if (
      trackInvoices &&
      r.classification === "card_payment" &&
      !next.invoices.some((i) => i.id === invoiceId) &&
      invoiceId === "nubank-" + r.date.slice(0, 7)
    )
      next.invoices.push({
        id: invoiceId,
        month: r.date.slice(0, 7),
        dueDate: r.date,
        inferred: true,
      });
    if (
      trackInvoices &&
      card &&
      !next.invoices.some((i) => i.id === invoiceId)
    )
      throw new Error(
        "Associe cada pagamento/crédito a uma fatura e confirme o vencimento das compras.",
      );
    const payment = ["card_payment", "card_payment_credit"].includes(
      r.classification,
    );
    if (payment && trackInvoices && !r.settlement)
      throw new Error(
        "Revise se cada pagamento é independente ou corresponde a um registro já importado.",
      );
    const id = "csv-" + preview.importId + "-" + r.line;
    let settlementId: string | undefined;
    if (payment && trackInvoices) {
      if (r.settlement === "independent") settlementId = id;
      else {
        const match = paymentCandidates(next, r, invoiceId!).find(
          (e) => e.id === r.settlement,
        );
        if (!match)
          throw new Error(
            "Correspondência de pagamento inválida. Revise a fatura e os valores.",
          );
        settlementId = match.settlementId ?? match.id;
        next.entries = next.entries.map((e) =>
          e.id === match.id ? { ...e, settlementId } : e,
        );
      }
    }
    if (entryIds.has(id)) throw new Error("Linha repetida na seleção.");
    entryIds.add(id);
    const incoming = [
      "account_income",
      "transfer_in",
      "card_refund",
      "card_payment_credit",
    ].includes(r.classification);
    const e: Entry = {
      id,
      description: r.description,
      amount: Math.abs(r.signedAmount),
      date: r.date,
      category: "Outros",
      type: incoming ? "income" : "expense",
      status: "done",
      recurring: false,
      classification: r.classification,
      ...(card && invoiceId ? { invoiceId } : {}),
      ...(settlementId ? { settlementId } : {}),
      origin: {
        importId: preview.importId,
        format: preview.format,
        line: r.line,
        ...(r.externalId ? { externalId: r.externalId } : {}),
      },
    };
    next.entries.push(e);
  }
  next.imports.push({
    id: preview.importId,
    hash: preview.hash,
    format: preview.format,
    createdAt: new Date().toISOString(),
    lines: [...new Set([...selected.map((r) => r.line), ...ignoredLines])].sort(
      (a, b) => a - b,
    ),
    accountIds: selected.flatMap((r) => (r.externalId ? [r.externalId] : [])),
  });
  next = validateBackup(next);
  return next;
}
