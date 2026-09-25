"use client";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import {
  balances,
  categoryOptions,
  cents,
  deleteCategory,
  deleteOccurrence,
  editCategory,
  entryKind,
  money,
  monthEnd,
  monthShift,
  occurrences,
  saveOccurrence,
  todayISO,
  validDate,
  validateBackup,
  type Entry,
  type Ledger,
  type Occurrence,
} from "@/lib/finance";
import { readLedger, writeLedger } from "@/lib/storage";
import { Select, Calendar, CategoryPicker, Badge } from "./controls";
import { EntriesPie } from "./entries-pie";
import { CsvImport } from "./csv-import";
import { classificationLabels } from "@/lib/nubank-csv";

function Icon({
  name,
}: {
  name:
    | "plus"
    | "grid"
    | "list"
    | "chart"
    | "backup"
    | "settings"
    | "arrow"
    | "close";
}) {
  const paths = {
    plus: "M12 5v14M5 12h14",
    grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    list: "M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1",
    chart: "M4 20V10M12 20V4M20 20v-7",
    backup: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
    settings: "M4 7h16M4 17h16M8 4v6M16 14v6",
    arrow: "M7 17 17 7M7 7h10v10",
    close: "m6 6 12 12M6 18 18 6",
  };
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}
function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      aria-labelledby="dialog-title"
    >
      <div className="dialog-head">
        <h2 id="dialog-title">{title}</h2>
        <button className="icon-button" onClick={onClose} aria-label="Fechar">
          <Icon name="close" />
        </button>
      </div>
      {children}
    </dialog>
  );
}
const dateLabel = (date: string) => date.split("-").reverse().join("/");
const monthLabel = (m: string) =>
  new Date(m + "-02T12:00:00").toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
const inputMoney = (n: number) => (n / 100).toFixed(2).replace(".", ",");
type Panel = "entry" | "fixed" | "settings" | "backup" | "import" | null;
type SortOrder = "date-desc" | "date-asc" | "amount-desc" | "amount-asc";
export default function FinanceApp() {
  const [data, setData] = useState<Ledger | null>(null),
    [revision, setRevision] = useState(0),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [today, setToday] = useState(""),
    [month, setMonth] = useState(""),
    [panel, setPanel] = useState<Panel>(null),
    [editing, setEditing] = useState<Occurrence | null>(null);
  const [search, setSearch] = useState(""),
    [type, setType] = useState(""),
    [status, setStatus] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("date-desc");
  const [pending, setPending] = useState<Ledger | null>(null),
    [deleting, setDeleting] = useState<Occurrence | null>(null),
    [section, setSection] = useState("overview");
  const saving = useRef(false);
  useEffect(() => {
    let active = true;
    readLedger()
      .then((v) => {
        if (!active) return;
        const now = todayISO();
        setToday(now);
        setMonth(now.slice(0, 7));
        setData(v.data);
        setRevision(v.revision);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    const timer = setInterval(() => setToday(todayISO()), 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);
  async function persist(next: Ledger, message: string) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const rev = await writeLedger(next, revision);
      setData(next);
      setRevision(rev);
      setNotice(message);
      return true;
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Falha ao salvar. Tente novamente.",
      );
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  const close = () => {
    if (!busy) {
      setPanel(null);
      setEditing(null);
      setPending(null);
      setError("");
    }
  };
  function add() {
    setEditing(null);
    setPanel("entry");
    setError("");
  }
  function navigate(id: string) {
    setSection(id);
    setSearch("");
    setType("");
    setStatus("");
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function addFixed() {
    setEditing(null);
    setPanel("fixed");
    setError("");
  }
  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    try {
      if (editing?.origin) {
        const fields = new FormData(event.currentTarget);
        const next = {
          ...editing,
          description: String(fields.get("description")).trim(),
        };
        if (!next.description) throw new Error("Informe uma descrição.");
        if (
          await persist(
            saveOccurrence(data, editing, next),
            "Lançamento importado atualizado.",
          )
        ) {
          setPanel(null);
          setEditing(null);
        }
        return;
      }

      const f = new FormData(event.currentTarget),
        amount = cents(String(f.get("amount"))),
        date =
          panel === "fixed"
            ? (editing?.date ?? month + "-01")
            : String(f.get("date")),
        entryStatus =
          panel === "fixed"
            ? (editing?.status ?? "planned")
            : (String(f.get("status")) as Entry["status"]);
      if (amount <= 0) throw new Error("Informe um valor maior que zero.");
      if (!validDate(date))
        throw new Error("Informe uma data válida entre 2000 e 2099.");
      if (entryStatus === "done" && date > today)
        throw new Error("Para uma data futura, escolha a situação Previsto.");
      if (
        editing?.key.includes("@") &&
        date.slice(0, 7) !== editing.date.slice(0, 7)
      )
        throw new Error(
          "Mantenha esta parcela no mesmo mês. Para outro mês, crie um novo lançamento.",
        );
      const entry: Entry = {
        id: editing?.sourceId ?? crypto.randomUUID(),
        description: String(f.get("description")).trim(),
        amount,
        date,
        type: String(f.get("type")) as Entry["type"],
        status: entryStatus,
        category:
          panel === "fixed"
            ? String(f.get("category"))
            : (editing?.category ?? "Outros"),
        recurring:
          !editing && (panel === "fixed" || f.get("recurring") === "on"),
      };
      if (!entry.description)
        throw new Error("Escreva uma descrição para o lançamento.");
      const end = String(f.get("endDate") ?? "");
      if (entry.recurring && end) {
        if (!validDate(end) || end < date)
          throw new Error(
            "A data final deve ser igual ou posterior à primeira parcela.",
          );
        entry.endDate = end;
      }
      const next = editing
        ? saveOccurrence(data, editing, entry)
        : { ...data, entries: [...data.entries, entry] };
      if (await persist(next, "Lançamento salvo.")) {
        setPanel(null);
        setEditing(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Não foi possível salvar.");
    }
  }
  async function importFile(file?: File) {
    if (!file) return;
    try {
      if (file.size > 5_000_000)
        throw new Error("O arquivo deve ter no máximo 5 MB.");
      const value = validateBackup(JSON.parse(await file.text()));
      setPending(value);
      setError("");
    } catch (e) {
      setPending(null);
      setError(
        e instanceof SyntaxError
          ? "O arquivo não contém JSON válido. Escolha um backup exportado pela Órbita."
          : e instanceof Error
            ? e.message
            : "Falha ao ler o arquivo.",
      );
    }
  }
  function exportFile() {
    if (!data) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "orbita-backup-" + today + ".json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice("Backup exportado. Guarde o arquivo em um local seguro.");
  }
  if (!data || !month)
    return (
      <main className="loading">
        <div className="brand">
          <span className="brand-symbol" aria-hidden="true" />
          Órbita
        </div>
        <p role={error ? "alert" : "status"}>
          {error || "Abrindo suas finanças…"}
        </p>
        {error && (
          <button onClick={() => location.reload()}>Tentar novamente</button>
        )}
      </main>
    );
  const summary = balances(data, today, month),
    all = occurrences(data, monthEnd(month)),
    monthly = all.filter((e) => e.date.startsWith(month));
  const fixed = monthly.filter((e) => e.key.includes("@")),
    punctual = monthly.filter(
      (e) =>
        !e.key.includes("@") &&
        !["card_payment", "card_payment_credit"].includes(entryKind(e)),
    );
  const fixedIncome = fixed
      .filter((e) => e.type === "income")
      .reduce((a, e) => a + e.amount, 0),
    fixedExpense = fixed
      .filter((e) => e.type === "expense")
      .reduce((a, e) => a + e.amount, 0);
  const scopedData: Ledger = {
    ...data,
    entries: data.entries.filter((e) =>
      section === "overview" ? e.recurring : !e.recurring,
    ),
  };
  const filtered = punctual
    .filter(
      (e) =>
        (!search ||
          e.description
            .toLocaleLowerCase("pt-BR")
            .includes(search.toLocaleLowerCase("pt-BR"))) &&
        (!type || e.type === type) &&
        (!status || e.status === status),
    )
    .sort((a, b) => {
      const direction = sortOrder.endsWith("asc") ? 1 : -1;
      const comparison = sortOrder.startsWith("date")
        ? a.date.localeCompare(b.date)
        : a.amount - b.amount;
      return (
        comparison * direction ||
        b.date.localeCompare(a.date) ||
        a.key.localeCompare(b.key)
      );
    });
  const months = Array.from({ length: 6 }, (_, i) => monthShift(month, i - 5)),
    stats = months.map((m) => ({
      month: m,
      ...balances(scopedData, today, m),
    }));
  const max = Math.max(
    1,
    ...stats.flatMap((s) => [
      s.income + s.plannedIncome,
      s.expense + s.plannedExpense,
    ]),
  );
  const categoryList = categoryOptions(data);
  const badge = (name: string) => (
    <Badge
      name={name}
      color={categoryList.find((c) => c.name === name)?.color ?? "#aaa5b8"}
    />
  );
  return (
    <div className="app-shell">
      <header className="topbar">
        <a href="/" className="brand" aria-label="Órbita início">
          <span className="brand-symbol" aria-hidden="true" />
          Órbita
        </a>
        <nav aria-label="Navegação principal">
          {(
            [
              ["overview", "Fixos do mês", "grid"],
              ["transactions", "Pontuais", "list"],
            ] as const
          ).map(([id, label, icon]) => (
            <button
              key={id}
              className={section === id ? "nav-active" : ""}
              onClick={() => navigate(id)}
            >
              <Icon name={icon} />
              {label}
            </button>
          ))}
          <button onClick={() => setPanel("backup")}>
            <Icon name="backup" />
            Backup
          </button>
        </nav>
      </header>
      <main className="main-content">
        <>
            <section id="overview" className="overview">
              <div className="page-heading">
                <div>
                  <h1>
                    {section === "overview"
                      ? "O essencial do seu mês."
                      : "Lançamentos pontuais."}
                  </h1>
                  <p>
                    {section === "overview"
                      ? "O que entra, o que sai e o que sobra. Todo mês."
                      : "Compras, extras e imprevistos, separados dos seus fixos."}
                  </p>
                </div>
                <button
                  className="primary"
                  onClick={
                    section === "overview"
                      ? addFixed
                      : () => {
                          setError("");
                          setPanel("import");
                        }
                  }
                >
                  <Icon name={section === "overview" ? "plus" : "backup"} />
                  {section === "overview"
                    ? "Adicionar valor fixo"
                    : "Importar CSVs"}
                </button>
              </div>
              <div className="period-row">
                <label className="month-picker">
                  Período{" "}
                  <Calendar
                    label="Mês do painel"
                    mode="month"
                    value={month}
                    onChange={setMonth}
                  />
                </label>
                <span className="local-status">
                  <span /> Salvo
                </span>
              </div>
              {notice && (
                <div className="notice" role="status">
                  {notice}
                  <button
                    aria-label="Dispensar mensagem"
                    onClick={() => setNotice("")}
                  >
                    <Icon name="close" />
                  </button>
                </div>
              )}
              {error && !panel && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              {section === "overview" ? (
                <>
                  <div
                    className="fixed-totals"
                    aria-label="Resumo dos valores fixos"
                  >
                    <article>
                      <span>Entradas fixas</span>
                      <strong className="income">{money(fixedIncome)}</strong>
                      <small>Salário, benefícios e rendimentos</small>
                    </article>
                    <article>
                      <span>Despesas fixas</span>
                      <strong>{money(fixedExpense)}</strong>
                      <small>Contas, assinaturas e compromissos</small>
                    </article>
                    <article className="fixed-remainder">
                      <span>
                        {fixedIncome - fixedExpense < 0
                          ? "Falta para cobrir os fixos"
                          : "Sobra após os fixos"}
                      </span>
                      <strong>{money(fixedIncome - fixedExpense)}</strong>
                      <small>Entradas menos despesas deste mês</small>
                    </article>
                  </div>
                  <p className="fixed-scope-note">
                    Orçamento mensal dos seus fixos. Gastos pontuais e saldo
                    anterior ficam fora deste resumo.
                  </p>
                  <div className="fixed-lists">
                    {(["income", "expense"] as const).map((kind) => {
                      const items = fixed.filter((e) => e.type === kind);
                      return (
                        <section className="fixed-list" key={kind}>
                          <div className="section-heading">
                            <h2>
                              {kind === "income"
                                ? "Entradas fixas"
                                : "Despesas fixas"}
                            </h2>
                            <span className="count">{items.length}</span>
                          </div>
                          {items.length ? (
                            <ul>
                              {items.map((item) => (
                                <li key={item.key}>
                                  <div className="fixed-item-main">
                                    <div>
                                      <strong>{item.description}</strong>
                                      {badge(item.category)}
                                    </div>
                                    <strong
                                      className={
                                        kind === "income" ? "income" : ""
                                      }
                                    >
                                      {money(item.amount)}
                                    </strong>
                                  </div>
                                  <div className="fixed-item-actions">
                                    <div className="row-actions">
                                      <button
                                        aria-label={
                                          "Editar " + item.description
                                        }
                                        onClick={() => {
                                          setEditing(item);
                                          setError("");
                                          setPanel("fixed");
                                        }}
                                      >
                                        Editar
                                      </button>
                                      <button
                                        aria-label={
                                          "Excluir " + item.description
                                        }
                                        onClick={() => {
                                          setError("");
                                          setDeleting(item);
                                        }}
                                      >
                                        Excluir
                                      </button>
                                    </div>
                                  </div>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <div className="fixed-empty">
                              <p>
                                {kind === "income"
                                  ? "Adicione seu salário, vale-alimentação ou rendimentos."
                                  : "Adicione aluguel, internet, contas ou assinaturas."}
                              </p>
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>
                  <p className="fixed-scope-note">
                    Cadastre uma vez e repita nos próximos meses. Edite o valor
                    quando precisar.
                  </p>
                </>
              ) : (
                <>
                  <div className="balance-grid">
                    <article className="balance-main">
                      <div className="balance-top">
                        <span>Saldo atual total</span>
                        <span className="pill">Realizado</span>
                      </div>
                      <strong className="balance-number">
                        {money(summary.current)}
                      </strong>
                      <p>Fixos + pontuais realizados até {dateLabel(today)}</p>
                      <button
                        className="quiet balance-adjust"
                        onClick={() => {
                          setError("");
                          setPanel("settings");
                        }}
                      >
                        Ajustar saldo atual
                      </button>
                      <div className="projection">
                        <div>
                          <span>Projeção para {monthLabel(month)}</span>
                          <strong>{money(summary.projected)}</strong>
                        </div>
                        <Icon name="arrow" />
                      </div>
                    </article>
                    <div className="flow-summary">
                      <article>
                        <div className="metric-label">
                          Rendas realizadas do mês
                        </div>
                        <strong className="metric-number income">
                          {money(summary.income)}
                        </strong>
                        <p>+ {money(summary.plannedIncome)} previstas</p>
                      </article>
                      <article>
                        <div className="metric-label">
                          Despesas realizadas do mês
                        </div>
                        <strong className="metric-number">
                          {money(summary.expense)}
                        </strong>
                        <p>+ {money(summary.plannedExpense)} previstas</p>
                      </article>
                    </div>
                  </div>
                  <details className="calculation-details">
                    <summary>Como o saldo total é calculado</summary>
                    <p>
                      Saldo da conta = saldo inicial + entradas realizadas −
                      saídas realizadas até hoje. Compras no cartão são gastos,
                      mas não reduzem o saldo da conta. Pagamentos de fatura no
                      extrato reduzem o saldo e ficam ocultos em Pontuais. A
                      projeção considera as movimentações da conta previstas
                      até o fim do mês; não estima faturas do cartão.
                    </p>
                  </details>
                </>
              )}
            </section>
            <section id="insights" className="charts-grid">
              <article className="chart-panel">
                <div className="section-heading">
                  <div>
                    <h2>
                      {section === "overview"
                        ? "Seus fixos ao longo dos meses"
                        : "Pontuais ao longo dos meses"}
                    </h2>
                    <p>Entradas e despesas · últimos 6 meses</p>
                  </div>
                  <Icon name="chart" />
                </div>
                <div className="chart-at-glance">
                  <span>
                    No mês:{" "}
                    <strong className="income">
                      {money(
                        stats.at(-1)!.income + stats.at(-1)!.plannedIncome,
                      )}
                    </strong>{" "}
                    entram
                  </span>
                  <span>
                    <strong>
                      {money(
                        stats.at(-1)!.expense + stats.at(-1)!.plannedExpense,
                      )}
                    </strong>{" "}
                    saem
                  </span>
                  <span className="chart-net">
                    Diferença:{" "}
                    <strong>
                      {money(
                        stats.at(-1)!.income +
                          stats.at(-1)!.plannedIncome -
                          stats.at(-1)!.expense -
                          stats.at(-1)!.plannedExpense,
                      )}
                    </strong>
                  </span>
                </div>
                <div className="legend">
                  <span>
                    <i className="income-bg" />
                    Rendas
                  </span>
                  <span>
                    <i className="purple-bg" />
                    Gastos
                  </span>
                  {section !== "overview" && (
                    <span className="muted">Trechos claros: previstos</span>
                  )}
                </div>
                <div
                  className="bar-chart"
                  role="img"
                  aria-label="Gráfico de rendas e gastos. Valores detalhados na tabela abaixo."
                >
                  {stats.map((s) => (
                    <div
                      className={
                        "bar-group" + (s.month === month ? " current" : "")
                      }
                      key={s.month}
                    >
                      <div className="bar-pair">
                        {(["income", "expense"] as const).map((t) => {
                          const actual = t === "income" ? s.income : s.expense,
                            planned =
                              t === "income"
                                ? s.plannedIncome
                                : s.plannedExpense;
                          return (
                            <div
                              key={t}
                              className={"bar " + t}
                              style={{
                                height:
                                  Math.max(
                                    0,
                                    ((actual + planned) / max) * 100,
                                  ) + "%",
                              }}
                              title={
                                money(actual) +
                                " realizados; " +
                                money(planned) +
                                " previstos"
                              }
                            >
                              <div
                                className="bar-planned"
                                style={{
                                  height:
                                    section === "overview"
                                      ? "0%"
                                      : (planned / (actual + planned || 1)) *
                                          100 +
                                        "%",
                                }}
                              />
                            </div>
                          );
                        })}
                      </div>
                      <span>
                        {new Date(s.month + "-02")
                          .toLocaleDateString("pt-BR", { month: "short" })
                          .replace(".", "")}
                      </span>
                    </div>
                  ))}
                </div>
                <details className="chart-details">
                  <summary>Ver valores do gráfico</summary>
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Mês</th>
                          <th>Rendas realizadas</th>
                          <th>Rendas previstas</th>
                          <th>Gastos realizados</th>
                          <th>Gastos previstos</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stats.map((s) => (
                          <tr key={s.month}>
                            <td>{monthLabel(s.month)}</td>
                            <td>{money(s.income)}</td>
                            <td>{money(s.plannedIncome)}</td>
                            <td>{money(s.expense)}</td>
                            <td>{money(s.plannedExpense)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </article>
              <EntriesPie items={section === "overview" ? fixed : punctual} />
            </section>
            {section === "transactions" && (
              <section id="transactions" className="transactions">
                <div className="section-heading">
                  <div>
                    <h2>
                      Lançamentos pontuais{" "}
                      <span className="count">{punctual.length}</span>
                    </h2>
                    <p>Cada movimento, no seu lugar.</p>
                  </div>
                  <div className="section-actions">
                    <button className="quiet" onClick={add}>
                      <Icon name="plus" />
                      Adicionar
                    </button>
                  </div>
                </div>
                <div className="filters">
                  <input
                    type="search"
                    aria-label="Buscar lançamento"
                    placeholder="Buscar descrição…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  <Select
                    label="Filtrar tipo"
                    value={type}
                    onChange={setType}
                    options={[
                      { value: "", label: "Todos os tipos" },
                      { value: "income", label: "Rendas" },
                      { value: "expense", label: "Despesas" },
                    ]}
                  />
                  <Select
                    label="Situação"
                    value={status}
                    onChange={setStatus}
                    options={[
                      { value: "", label: "Todas as situações" },
                      { value: "done", label: "Realizados" },
                    ]}
                  />
                  <Select
                    label="Ordenar por"
                    value={sortOrder}
                    onChange={(value) => setSortOrder(value as SortOrder)}
                    options={[
                      { value: "date-desc", label: "Data: mais recentes" },
                      { value: "date-asc", label: "Data: mais antigas" },
                      { value: "amount-desc", label: "Valor: maior primeiro" },
                      { value: "amount-asc", label: "Valor: menor primeiro" },
                    ]}
                  />
                </div>
                {filtered.length ? (
                  <div className="table-scroll">
                    <table className="entries-table">
                      <thead>
                        <tr>
                          <th>Descrição</th>
                          <th>Data</th>
                          <th>Situação</th>
                          <th className="amount-cell">Valor</th>
                          <th>Ações</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((e) => (
                          <tr key={e.key}>
                            <td>
                              <div className="entry-description">
                                <span className={"entry-sign " + e.type}>
                                  {e.type === "income" ? "↗" : "↘"}
                                </span>
                                <div>
                                  <strong>{e.description}</strong>
                                  <small>
                                    {e.origin && (
                                      <span className="origin-label">
                                        Nubank ·{" "}
                                        {e.origin.format === "card"
                                          ? "fatura"
                                          : "conta"}{" "}
                                        ·{" "}
                                        {
                                          classificationLabels[
                                            e.classification!
                                          ]
                                        }
                                      </span>
                                    )}
                                    {e.key.includes("@") ? " · Recorrente" : ""}
                                  </small>
                                </div>
                              </div>
                            </td>
                            <td>{dateLabel(e.date)}</td>
                            <td>
                              <span className={"status " + e.status}>
                                {e.status === "done" ? "Realizado" : "Previsto"}
                              </span>
                            </td>
                            <td
                              className={
                                "amount-cell " +
                                (e.type === "income" ? "income" : "")
                              }
                            >
                              {e.type === "income" ? "+" : "−"}{" "}
                              {money(e.amount)}
                            </td>
                            <td>
                              <div className="row-actions">
                                <button
                                  aria-label={"Editar " + e.description}
                                  onClick={() => {
                                    setEditing(e);
                                    setPanel("entry");
                                  }}
                                >
                                  Editar
                                </button>
                                <button
                                  aria-label={"Excluir " + e.description}
                                  onClick={() => setDeleting(e)}
                                >
                                  Excluir
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="empty-list">
                    <Icon name="list" />
                    <h3>
                      {punctual.length
                        ? "Nenhum resultado para estes filtros"
                        : "Um novo mês, novas possibilidades."}
                    </h3>
                    <p>
                      {punctual.length
                        ? "Experimente outra descrição, tipo ou situação."
                        : "Registre sua primeira renda ou despesa para acompanhar o mês."}
                    </p>
                    <button
                      onClick={
                        punctual.length
                          ? () => {
                              setSearch("");
                              setType("");
                              setStatus("");
                            }
                          : add
                      }
                    >
                      {punctual.length
                        ? "Limpar filtros"
                        : "Adicionar primeiro lançamento"}
                    </button>
                  </div>
                )}
              </section>
            )}
        </>
      </main>
      {(panel === "entry" || panel === "fixed") && (
        <Modal
          title={
            panel === "fixed"
              ? editing
                ? "Editar fixo deste mês"
                : "Adicionar valor fixo"
              : editing
                ? "Editar lançamento"
                : "Novo lançamento pontual"
          }
          onClose={close}
        >
          <form onSubmit={submitEntry}>
            <fieldset disabled={busy}>
              {editing?.origin ? (
                <>
                  <p className="form-hint">
                    {classificationLabels[editing.classification!]} ·{" "}
                    {dateLabel(editing.date)} · {money(editing.amount)}. Os
                    dados financeiros e a origem são preservados; edite
                    apenas a descrição aqui.
                  </p>
                  <label>
                    Descrição
                    <input
                      name="description"
                      required
                      maxLength={1000}
                      defaultValue={editing.description}
                    />
                  </label>
                </>
              ) : (
                <>
                  <div
                    className={panel === "fixed" ? "form-stack" : "form-grid"}
                  >
                    <label>
                      Tipo
                      <Select
                        label="Tipo"
                        name="type"
                        defaultValue={editing?.type ?? "expense"}
                        options={[
                          { value: "expense", label: "Despesa" },
                          { value: "income", label: "Renda" },
                        ]}
                      />
                    </label>
                    {panel !== "fixed" && (
                      <label>
                        Situação
                        <Select
                          label="Situação"
                          name="status"
                          defaultValue={editing?.status ?? "done"}
                          options={[
                            { value: "done", label: "Realizado" },
                            { value: "planned", label: "Previsto" },
                          ]}
                        />
                      </label>
                    )}
                  </div>
                  <label>
                    Valor (R$)
                    <input
                      autoFocus
                      name="amount"
                      inputMode="decimal"
                      placeholder="0,00"
                      required
                      defaultValue={editing ? inputMoney(editing.amount) : ""}
                    />
                  </label>
                  <label>
                    Descrição
                    <input
                      name="description"
                      placeholder={
                        panel === "fixed"
                          ? "Ex.: salário, vale-alimentação, aluguel"
                          : "Ex.: mercado, presente, conserto"
                      }
                      required
                      maxLength={120}
                      defaultValue={editing?.description}
                    />
                  </label>
                  <div className="form-stack">
                    {panel !== "fixed" && (
                      <label>
                        Data
                        <Calendar
                          label="Data"
                          name="date"
                          defaultValue={
                            editing?.date ??
                            (month === today.slice(0, 7)
                              ? today
                              : month + "-01")
                          }
                        />
                      </label>
                    )}
                    {panel === "fixed" && (
                      <CategoryPicker
                        options={categoryList}
                        defaultValue={editing?.category ?? "Outros"}
                        onCreate={async (c) =>
                          persist(
                            {
                              ...data,
                              customCategories: [
                                ...(data.customCategories ?? []),
                                c,
                              ],
                            },
                            "Categoria criada.",
                          )
                        }
                        onEdit={async (from, next) =>
                          persist(editCategory(data, from, next), "Categoria atualizada.")
                        }
                        onDelete={async (name) =>
                          persist(deleteCategory(data, name), "Categoria excluída; lançamentos movidos para Outros.")
                        }
                      />
                    )}
                  </div>
                  {panel === "fixed" && !editing && (
                    <p className="form-hint">
                      Começa em {monthLabel(month)} e se repete todo mês. Não é
                      necessário informar um dia.
                    </p>
                  )}
                  {editing?.key.includes("@") && (
                    <p className="form-hint">
                      Esta alteração vale apenas para {monthLabel(month)}. Os
                      outros meses mantêm o valor original.
                    </p>
                  )}
                </>
              )}
              {error && (
                <p className="error" role="alert">
                  {error}
                </p>
              )}
              <div className="dialog-actions">
                <button type="button" onClick={close}>
                  Cancelar
                </button>
                <button className="primary" type="submit">
                  {busy
                    ? "Salvando…"
                    : panel === "fixed"
                      ? "Salvar valor fixo"
                      : "Salvar lançamento"}
                </button>
              </div>
            </fieldset>
          </form>
        </Modal>
      )}
      {panel === "import" && (
        <Modal title="Importar CSVs" onClose={close}>
          <CsvImport
            data={data}
            today={today}
            busy={busy}
            saveError={error}
            onSave={persist}
            onComplete={(targetMonth) => {
              setMonth(targetMonth);
              setSection("transactions");
              setSearch("");
              setType("");
              setStatus("");
              setPanel(null);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </Modal>
      )}
      {panel === "settings" && (
        <Modal title="Ajustar saldo atual" onClose={close}>
          <p>
            Informe o valor que aparece agora na sua conta. O sistema ajusta a
            base do cálculo para o saldo bater com esse valor, mantendo seus
            lançamentos como estão.
          </p>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const target = cents(
                    String(new FormData(e.currentTarget).get("current")),
                  ),
                  movementTotal = summary.current - data.initialBalance,
                  initialBalance = target - movementTotal;
                if (
                  !Number.isSafeInteger(initialBalance) ||
                  Math.abs(initialBalance) > 100_000_000_000
                )
                  throw new Error(
                    "O valor informado ultrapassa o limite de R$ 1 bilhão após o ajuste.",
                  );
                if (
                  await persist(
                    { ...data, initialBalance },
                    "Saldo atual ajustado para " + money(target) + ".",
                  )
                )
                  setPanel(null);
              } catch (err) {
                setError(
                  err instanceof Error ? err.message : "Valor inválido.",
                );
              }
            }}
          >
            <label>
              Saldo atual da conta (R$)
              <input
                autoFocus
                name="current"
                inputMode="decimal"
                required
                defaultValue={inputMoney(summary.current)}
              />
            </label>
            <p className="form-hint">
              Use um valor negativo se sua conta estiver no vermelho. Isso não
              cria uma renda ou despesa nos lançamentos.
            </p>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <div className="dialog-actions">
              <button type="button" onClick={close} disabled={busy}>
                Cancelar
              </button>
              <button className="primary" disabled={busy}>
                Salvar saldo
              </button>
            </div>
          </form>
        </Modal>
      )}
      {panel === "backup" && (
        <Modal title="Seu dinheiro. Seus dados." onClose={close}>
          <div className="backup-section">
            <h3>Leve uma cópia com você</h3>
            <p>
              O arquivo JSON inclui saldo inicial, lançamentos e todas as
              recorrências.
            </p>
            <button className="primary" onClick={exportFile}>
              <Icon name="backup" />
              Exportar backup JSON
            </button>
          </div>
          <div className="backup-section">
            <h3>Restaurar um backup</h3>
            <p>
              Selecione um arquivo JSON de até 5 MB. Você poderá conferir antes
              de substituir os dados.
            </p>
            <input
              aria-label="Selecionar backup JSON"
              type="file"
              accept=".json,application/json"
              disabled={busy}
              onChange={(e) => {
                void importFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </div>
          {pending && (
            <div className="import-confirm">
              <h3>Substituir todos os dados?</h3>
              <p>
                O backup contém {pending.entries.length} lançamentos ou séries e
                saldo inicial de {money(pending.initialBalance)}. Seus dados
                atuais serão substituídos integralmente.
              </p>
              <div className="dialog-actions">
                <button disabled={busy} onClick={() => setPending(null)}>
                  Cancelar importação
                </button>
                <button
                  disabled={busy}
                  className="danger"
                  onClick={async () => {
                    if (
                      await persist(pending, "Backup importado com sucesso.")
                    ) {
                      setPending(null);
                      setPanel(null);
                    }
                  }}
                >
                  Confirmar substituição
                </button>
              </div>
            </div>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
        </Modal>
      )}
      {deleting && (
        <Modal
          title="Excluir lançamento?"
          onClose={() => {
            if (!busy) setDeleting(null);
          }}
        >
          <p>
            <strong>{deleting.description}</strong> · {money(deleting.amount)} ·{" "}
            {dateLabel(deleting.date)}
          </p>
          <p>
            {deleting.key.includes("@")
              ? "A exclusão desta parcela mantém as demais. Você também pode excluir toda a série, incluindo seu histórico."
              : "Essa ação não pode ser desfeita. Exporte um backup para guardar uma cópia."}
          </p>
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button disabled={busy} onClick={() => setDeleting(null)}>
              Cancelar
            </button>
            <button
              className="danger"
              disabled={busy}
              onClick={async () => {
                if (
                  await persist(
                    deleteOccurrence(data, deleting),
                    "Lançamento excluído.",
                  )
                )
                  setDeleting(null);
              }}
            >
              Excluir{" "}
              {deleting.key.includes("@") ? "esta parcela" : "lançamento"}
            </button>
          </div>
          {deleting.key.includes("@") && (
            <button
              disabled={busy}
              className="delete-series"
              onClick={async () => {
                const next = {
                  ...data,
                  entries: data.entries.filter(
                    (e) => e.id !== deleting.sourceId,
                  ),
                  overrides: Object.fromEntries(
                    Object.entries(data.overrides).filter(
                      ([k]) => !k.startsWith(deleting.sourceId + "@"),
                    ),
                  ),
                };
                if (await persist(next, "Série inteira excluída."))
                  setDeleting(null);
              }}
            >
              Excluir toda a série e seu histórico
            </button>
          )}
        </Modal>
      )}
    </div>
  );
}
