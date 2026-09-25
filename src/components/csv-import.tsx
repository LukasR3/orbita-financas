"use client";
import { useEffect, useRef, useState } from "react";
import { buildCsvImport, prepareCsv, type CsvFormat } from "@/lib/nubank-csv";
import type { Ledger } from "@/lib/finance";

type PreparedFile = { file: File; text: string; format: CsvFormat };
type SkippedRow = {
  fileName: string;
  line: number;
  description: string;
  reason: string;
};
const quantity = (count: number, singular: string, plural: string) =>
  `${count} ${count === 1 ? singular : plural}`;

export function CsvImport({
  data,
  today,
  busy,
  saveError,
  onSave,
  onComplete,
}: {
  data: Ledger;
  today: string;
  busy: boolean;
  saveError: string;
  onSave: (next: Ledger, message: string) => Promise<boolean>;
  onComplete: (month: string) => void;
}) {
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const [skipped, setSkipped] = useState<SkippedRow[]>([]);
  const request = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    return () => {
      request.current += 1;
    };
  }, []);

  async function importFiles(files: File[]) {
    if (!files.length) return;
    const token = ++request.current;
    setReading(true);
    setError("");
    setDone("");
    setSkipped([]);

    try {
      if (files.length > 2)
        throw new Error(
          "Selecione no máximo o extrato da conta e o CSV do cartão.",
        );

      const prepared = await Promise.all(
        files.map(async (file): Promise<PreparedFile> => {
          if (file.size > 5_000_000)
            throw new Error(`${file.name}: o arquivo deve ter no máximo 5 MB.`);
          let text: string;
          try {
            text = new TextDecoder("utf-8", { fatal: true }).decode(
              await file.arrayBuffer(),
            );
          } catch {
            throw new Error(
              `${file.name}: não foi possível ler o CSV em UTF-8. Exporte-o novamente pelo Nubank.`,
            );
          }
          try {
            const preview = await prepareCsv(text, data);
            return { file, text, format: preview.format };
          } catch (e) {
            throw new Error(
              `${file.name}: ${e instanceof Error ? e.message : "CSV inválido."}`,
            );
          }
        }),
      );
      if (token !== request.current) return;

      if (new Set(prepared.map((item) => item.format)).size !== prepared.length)
        throw new Error(
          "Selecione no máximo um CSV da conta e um CSV do cartão.",
        );

      prepared.sort((a, b) => a.format.localeCompare(b.format));
      let candidate = data;
      let importedCount = 0;
      let hiddenPaymentCount = 0;
      let ignoredCardPaymentCount = 0;
      let transferCount = 0;
      const issues: SkippedRow[] = [];
      const months = new Map<string, number>();

      for (const item of prepared) {
        const preview = await prepareCsv(item.text, candidate);
        if (token !== request.current) return;
        const rows = preview.rows.map((row) => {
          const ignoreCardPayment =
            row.classification === "card_payment_credit" && !row.errors.length;
          const selected =
            !row.errors.length &&
            row.duplicate === "none" &&
            !ignoreCardPayment;

          if (ignoreCardPayment && row.duplicate !== "certain")
            ignoredCardPaymentCount += 1;
          if (selected && row.classification === "card_payment")
            hiddenPaymentCount += 1;
          if (
            selected &&
            row.warnings.some((warning) =>
              warning.startsWith("Pix/transferência:"),
            )
          )
            transferCount += 1;
          if (selected && row.classification !== "card_payment") {
            const month = row.date.slice(0, 7);
            months.set(month, (months.get(month) ?? 0) + 1);
          }
          if (
            row.errors.length ||
            (row.duplicate === "possible" && !ignoreCardPayment)
          )
            issues.push({
              fileName: item.file.name,
              line: row.line,
              description: row.description || "Descrição ausente",
              reason:
                row.errors.join(" ") ||
                row.warnings.find((warning) =>
                  warning.startsWith("Mesmo valor e data"),
                ) || "Possível duplicata.",
            });

          return { ...row, selected, duplicateApproved: false };
        });
        const ignoredLines = rows
          .filter(
            (row) =>
              row.classification === "card_payment_credit" &&
              !row.errors.length &&
              row.duplicate !== "certain",
          )
          .map((row) => row.line);
        if (!rows.some((row) => row.selected) && !ignoredLines.length) continue;

        const before = candidate.entries.length;
        candidate = buildCsvImport(
          candidate,
          preview,
          rows,
          undefined,
          true,
          { trackInvoices: false, ignoredLines },
        );
        importedCount += candidate.entries.length - before;
      }

      if (token !== request.current) return;
      setSkipped(issues);

      if (candidate.imports.length === data.imports.length) {
        setDone(
          issues.length
            ? `Nenhum lançamento novo foi importado. ${quantity(issues.length, "linha precisa", "linhas precisam")} de conferência.`
            : "Esses arquivos já foram importados. Nenhuma alteração foi feita.",
        );
        return;
      }

      const visibleCount = importedCount - hiddenPaymentCount;
      const parts = [
        visibleCount
          ? `Importação concluída: ${quantity(visibleCount, "lançamento aparece", "lançamentos aparecem")} em Pontuais.`
          : "Importação concluída. Nenhum gasto novo foi adicionado.",
      ];
      if (hiddenPaymentCount)
        parts.push(
          `${quantity(hiddenPaymentCount, "pagamento da fatura foi mantido", "pagamentos da fatura foram mantidos")} apenas para atualizar o saldo da conta.`,
        );
      if (ignoredCardPaymentCount)
        parts.push(
          `${quantity(ignoredCardPaymentCount, "registro de pagamento no CSV do cartão foi ignorado", "registros de pagamento no CSV do cartão foram ignorados")}.`,
        );
      if (issues.length)
        parts.push(
          `${quantity(issues.length, "linha inválida ou com possível duplicidade ficou", "linhas inválidas ou com possível duplicidade ficaram")} de fora.`,
        );
      if (transferCount)
        parts.push(
          `Pix/transferências foram classificados pelo sinal do valor; confira os que forem entre contas próprias.`,
        );
      const message = parts.join(" ");

      if (!(await onSave(candidate, message))) return;
      setDone(message);
      if (issues.length === 0 && visibleCount > 0) {
        const targetMonth = [...months.entries()].sort(
          (a, b) => b[1] - a[1] || b[0].localeCompare(a[0]),
        )[0]?.[0];
        onComplete(targetMonth ?? today.slice(0, 7));
      }
    } catch (e) {
      if (token === request.current)
        setError(
          e instanceof Error ? e.message : "Não foi possível importar os CSVs.",
        );
    } finally {
      if (token === request.current) setReading(false);
    }
  }

  return (
    <section className="csv-import">
      <div className="csv-upload">
        <label htmlFor="nubank-csv-input">CSVs do Nubank</label>
        <button
          type="button"
          className="csv-file-button"
          disabled={busy || reading}
          onClick={() => fileInput.current?.click()}
        >
          {reading ? "Validando arquivos…" : "Selecionar CSVs do mês"}
        </button>
        <input
          id="nubank-csv-input"
          ref={fileInput}
          className="csv-file-input"
          type="file"
          accept=".csv,text/csv"
          multiple
          aria-label="CSV do extrato da conta e do cartão Nubank"
          disabled={busy || reading}
          onChange={(event) => {
            const files = Array.from(event.currentTarget.files ?? []);
            event.currentTarget.value = "";
            void importFiles(files);
          }}
        />
        <p>
          Selecione o extrato da conta, o CSV do cartão ou os dois juntos. Até
          5 MB por arquivo. Lançamentos válidos entram automaticamente;
          duplicatas e linhas inválidas ficam de fora. Pagamentos da fatura não
          aparecem como gastos, e os débitos da conta continuam no saldo.
        </p>
      </div>
      {(reading || busy) && <p role="status">Lendo, validando e salvando…</p>}
      {(error || saveError) && (
        <p className="error" role="alert">
          {error || saveError}
        </p>
      )}
      {done && (
        <p className="notice" role="status">
          {done}
        </p>
      )}
      {skipped.length > 0 && (
        <details className="csv-skipped">
          <summary>
            {quantity(skipped.length, "linha ficou", "linhas ficaram")} de fora
          </summary>
          <ul>
            {skipped.map((row) => (
              <li key={`${row.fileName}-${row.line}`}>
                <strong>
                  {row.fileName} · linha {row.line}
                </strong>
                <span>{row.description}</span>
                <p>{row.reason}</p>
              </li>
            ))}
          </ul>
          <p>
            Se uma linha válida ficou de fora por engano, você pode adicioná-la
            em Pontuais.
          </p>
        </details>
      )}
      <section className="csv-history">
        <h2>Importações anteriores</h2>
        {data.imports.length ? (
          <ul>
            {data.imports
              .slice()
              .reverse()
              .map((item) => (
                <li key={item.id}>
                  <strong>
                    {item.format === "card"
                      ? "CSV do cartão"
                      : "Extrato da conta"}
                  </strong>
                  <span>
                    {new Date(item.createdAt).toLocaleString("pt-BR")} ·{" "}
                    {quantity(item.lines.length, "linha", "linhas")}
                  </span>
                </li>
              ))}
          </ul>
        ) : (
          <p>
            Nenhum CSV importado. O histórico evita reimportar os mesmos
            lançamentos.
          </p>
        )}
      </section>
    </section>
  );
}
