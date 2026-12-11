"use client";
import Link from "next/link";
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
  classificationLabels,
  deleteCategory,
  deleteOccurrence,
  editCategory,
  endRecurringFromMonth,
  entryKind,
  installmentInfo,
  money,
  monthEnd,
  monthShift,
  monthsBetween,
  occurrences,
  saveOccurrence,
  saveRecurringFromMonth,
  todayISO,
  validDate,
  type Classification,
  type Entry,
  type Ledger,
  type Occurrence,
} from "@/lib/finance";
import {
  readLedger,
  UnauthorizedError,
  writeLedger,
  type StorageMode,
  type StoredLedger,
} from "@/lib/storage";
import { Select, Calendar, CategoryPicker, Badge } from "./controls";
import { EntriesPie } from "./entries-pie";
import { OpenFinancePanel } from "./open-finance";
import { AccountsOverview } from "./accounts-overview";
import { MonthlyEvolutionChart } from "./monthly-evolution-chart";
import { OrbitaLogo } from "./orbita-logo";
import {
  mergePluggySync,
  reclassifyOptions,
  reconcileOwnAccountTransfers,
  type PluggyStatusResponse,
  type PluggySyncPayload,
} from "@/lib/open-finance";

function Icon({
  name,
}: {
  name:
    | "plus"
    | "grid"
    | "list"
    | "settings"
    | "arrow"
    | "close"
    | "sync"
    | "lock"
    | "logout"
    | "chevron";
}) {
  const paths = {
    plus: "M12 5v14M5 12h14",
    grid: "M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z",
    list: "M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1",
    settings: "M4 7h16M4 17h16M8 4v6M16 14v6",
    arrow: "M7 17 17 7M7 7h10v10",
    close: "m6 6 12 12M6 18 18 6",
    sync: "M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8M3 3v5h5M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16M16 16h5v5",
    lock: "M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4",
    logout: "M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9",
    chevron: "m6 9 6 6 6-6",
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
  className,
  children,
}: {
  title: string;
  onClose: () => void;
  className?: string;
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
      className={className}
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
const shortMonthLabel = (m: string) => {
  const mon = new Date(m + "-02T12:00:00")
    .toLocaleDateString("pt-BR", { month: "short" })
    .replace(".", "");
  return `${mon}/${m.slice(2, 4)}`;
};
const inputMoney = (n: number) => (n / 100).toFixed(2).replace(".", ",");
type Panel =
  | "entry"
  | "fixed"
  | "settings"
  | "open-finance"
  | null;
type SortOrder = "date-desc" | "date-asc" | "amount-desc" | "amount-asc";
type EditScope = "following" | "single";
type DurationMode = "continuous" | "installments" | "endMonth";
export default function FinanceApp() {
  const [data, setData] = useState<Ledger | null>(null),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [busy, setBusy] = useState(false);
  const [today, setToday] = useState(""),
    [month, setMonth] = useState(""),
    [panel, setPanel] = useState<Panel>(null),
    [editing, setEditing] = useState<Occurrence | null>(null);
  const [fixedFormType, setFixedFormType] =
      useState<Entry["type"]>("expense"),
    [fixedBenefit, setFixedBenefit] = useState(false),
    [editScope, setEditScope] = useState<EditScope>("following"),
    [durationMode, setDurationMode] = useState<DurationMode>("continuous"),
    [installmentCount, setInstallmentCount] = useState("12"),
    [endMonth, setEndMonth] = useState("");
  const [search, setSearch] = useState(""),
    [type, setType] = useState(""),
    [status, setStatus] = useState(""),
    [originFilter, setOriginFilter] = useState("");
  const [sortOrder, setSortOrder] = useState<SortOrder>("date-desc");
  const [deleting, setDeleting] = useState<Occurrence | null>(null),
    [section, setSection] = useState("overview"),
    [expandedFixedLists, setExpandedFixedLists] = useState<{
      income: boolean;
      expense: boolean;
      benefits: boolean;
    }>({ income: false, expense: false, benefits: false });
  const [ofStatus, setOfStatus] = useState<PluggyStatusResponse | null>(null),
    [ofStatusError, setOfStatusError] = useState(""),
    [ofSyncing, setOfSyncing] = useState(false),
    [ofError, setOfError] = useState(""),
    [ofSummary, setOfSummary] = useState("");
  const [storageMode, setStorageMode] = useState<StorageMode>("local"),
    [authLocked, setAuthLocked] = useState(false),
    [authEnabled, setAuthEnabled] = useState(false),
    [loginPassword, setLoginPassword] = useState(""),
    [loginError, setLoginError] = useState(""),
    [loginBusy, setLoginBusy] = useState(false);
  const saving = useRef(false);
  const dataRef = useRef<Ledger | null>(null);
  const revisionRef = useRef(0);
  const storageModeRef = useRef<StorageMode>("local");
  const autoSynced = useRef(false);

  async function refreshOpenFinanceStatus(): Promise<PluggyStatusResponse | null> {
    setOfStatusError("");
    try {
      const res = await fetch("/api/open-finance/status", {
        cache: "no-store",
      });
      if (!res.ok) {
        setOfStatusError(
          `Não foi possível consultar /api/open-finance/status (HTTP ${res.status}). Reinicie o servidor (npm run dev).`,
        );
        return null;
      }
      const next = (await res.json()) as PluggyStatusResponse;
      setOfStatus(next);
      return next;
    } catch {
      setOfStatusError(
        "Falha ao conectar ao servidor local. Verifique se o npm run dev está ativo.",
      );
      return null;
    }
  }

  async function runOpenFinanceSync({
    dateFrom,
    manual,
  }: {
    dateFrom?: string;
    manual: boolean;
  }) {
    if (ofSyncing) return;
    setOfSyncing(true);
    setOfError("");
    if (manual) setOfSummary("");
    try {
      const res = await fetch("/api/open-finance/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(dateFrom ? { dateFrom } : {}),
          refresh: manual,
        }),
      });
      const body = (await res.json()) as PluggySyncPayload & { error?: string };
      if (!res.ok) {
        throw new Error(
          body.error || "Não foi possível sincronizar com o Open Finance.",
        );
      }
      const latest = dataRef.current;
      if (!latest) return;
      const merged = mergePluggySync(latest, body);
      const summary =
        merged.addedVisible > 0
          ? `Open Finance: ${merged.addedVisible} ${merged.addedVisible === 1 ? "lançamento sincronizado" : "lançamentos sincronizados"}.`
          : merged.addedHiddenPayments > 0
            ? `Open Finance: ${merged.addedHiddenPayments} ${merged.addedHiddenPayments === 1 ? "pagamento de fatura registrado" : "pagamentos de fatura registrados"} no saldo.`
            : "Open Finance atualizado. Nenhum lançamento novo encontrado.";
      const extraParts: string[] = [];
      if (manual && merged.skippedCsvOverlap > 0) {
        extraParts.push(
          `${merged.skippedCsvOverlap} já importado(s) por CSV`,
        );
      }
      if (merged.pairedTransfers > 0) {
        extraParts.push(
          `${merged.pairedTransfers} ${merged.pairedTransfers === 1 ? "transferência própria ajustada" : "transferências próprias ajustadas"}`,
        );
      }
      const extra =
        extraParts.length > 0 ? ` (${extraParts.join(" · ")})` : "";
      const fullSummary = summary + extra;
      const saved = await persist(
        merged.ledger,
        manual || merged.addedVisible > 0 ? fullSummary : "",
      );
      if (!saved) return;
      setOfSummary(fullSummary);
      if (manual && merged.addedVisible > 0) {
        setMonth(merged.targetMonth ?? todayISO().slice(0, 7));
        setSection("transactions");
        setSearch("");
        setType("");
        setStatus("");
        setOriginFilter("");
        setPanel(null);
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    } catch (e) {
      const msg =
        e instanceof Error
          ? e.message
          : "Falha ao sincronizar com o Open Finance.";
      setOfError(msg);
      if (manual) setError(msg);
    } finally {
      setOfSyncing(false);
    }
  }

  async function applyLoadedLedger(
    v: StoredLedger,
    isActive?: () => boolean,
  ) {
    if (isActive && !isActive()) return;
    const now = todayISO();
    setToday(now);
    setMonth(now.slice(0, 7));
    setStorageMode(v.mode);
    storageModeRef.current = v.mode;
    dataRef.current = v.data;
    revisionRef.current = v.revision;
    setAuthLocked(false);
    setData(v.data);

    void fetch("/api/auth/status", { cache: "no-store" })
      .then((r) => (r.ok ? (r.json() as Promise<{ enabled?: boolean }>) : null))
      .then((st) => {
        if ((!isActive || isActive()) && st) {
          setAuthEnabled(Boolean(st.enabled));
        }
      })
      .catch(() => {});

    const statusRes = await refreshOpenFinanceStatus();
    if (
      (isActive && !isActive()) ||
      !statusRes?.configured ||
      autoSynced.current
    ) {
      return;
    }
    autoSynced.current = true;
    const lastSynced = v.data.openFinance?.lastSyncedAt;
    const elapsed = lastSynced
      ? Date.now() - Date.parse(lastSynced)
      : Infinity;
    if (elapsed >= 15 * 60 * 1000) {
      let dateFrom =
        v.data.openFinance?.syncFrom ?? statusRes.defaultSyncFrom ?? now;
      if (lastSynced) {
        const cycleLookback = new Date(
          Date.parse(lastSynced) - 35 * 86_400_000,
        )
          .toISOString()
          .slice(0, 10);
        if (cycleLookback > dateFrom) dateFrom = cycleLookback;
      }
      void runOpenFinanceSync({ dateFrom, manual: false });
    }
  }

  function handleLoadError(e: unknown, isActive?: () => boolean) {
    if (isActive && !isActive()) return;
    if (e instanceof UnauthorizedError) {
      setAuthLocked(true);
      setAuthEnabled(true);
      setError("");
      return;
    }
    setError(
      e instanceof Error
        ? e.message
        : "Falha ao carregar os dados. Tente novamente.",
    );
  }

  async function loadLedgerAndSync() {
    try {
      const v = await readLedger();
      await applyLoadedLedger(v);
    } catch (e) {
      handleLoadError(e);
    }
  }

  useEffect(() => {
    let active = true;
    readLedger()
      .then((v) => applyLoadedLedger(v, () => active))
      .catch((e) => handleLoadError(e, () => active));
    const timer = setInterval(() => setToday(todayISO()), 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    if (loginBusy) return;
    setLoginBusy(true);
    setLoginError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: loginPassword }),
      });
      const body = (await res.json().catch(() => null)) as
        | { error?: string }
        | null;
      if (!res.ok) {
        setLoginError(body?.error || "Senha incorreta.");
        return;
      }
      setLoginPassword("");
      setAuthEnabled(true);
      autoSynced.current = false;
      await loadLedgerAndSync();
    } catch {
      setLoginError("Falha ao verificar a senha. Tente novamente.");
    } finally {
      setLoginBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } catch {
      // ignore network glitches on logout
    }
    dataRef.current = null;
    revisionRef.current = 0;
    autoSynced.current = false;
    setData(null);
    setPanel(null);
    setNotice("");
    setError("");
    setLoginPassword("");
    setLoginError("");
    setAuthLocked(true);
  }

  async function persist(next: Ledger, message: string) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      const rev = await writeLedger(
        next,
        revisionRef.current,
        storageModeRef.current,
      );
      revisionRef.current = rev;
      dataRef.current = next;
      setData(next);
      if (message) setNotice(message);
      return true;
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        dataRef.current = null;
        setData(null);
        setPanel(null);
        setAuthEnabled(true);
        setAuthLocked(true);
        return false;
      }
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
      setError("");
    }
  };
  function add() {
    setEditing(null);
    setPanel("entry");
    setError("");
  }
  async function handleSaveOwnerName(rawName: string) {
    if (!data) return;
    const trimmed = rawName.trim().slice(0, 120);
    const { entries: nextEntries, pairedTransfers } =
      reconcileOwnAccountTransfers(data.entries, trimmed || undefined);
    const nextOpenFinance = data.openFinance
      ? {
          ...data.openFinance,
          ...(trimmed ? { ownerName: trimmed } : {}),
        }
      : undefined;
    if (nextOpenFinance && !trimmed) {
      delete nextOpenFinance.ownerName;
    }
    const nextLedger: Ledger = {
      ...data,
      entries: nextEntries,
      ...(nextOpenFinance ? { openFinance: nextOpenFinance } : {}),
    };
    const msg = trimmed
      ? `Regra do titular salva${pairedTransfers > 0 ? ` · ${pairedTransfers} transferência(s) própria(s) ajustada(s)` : ""}.`
      : "Regra do titular removida.";
    if (await persist(nextLedger, msg)) {
      setOfSummary(msg);
    }
  }

  async function quickToggleTransfer(e: Occurrence) {
    if (!data) return;
    const kind = entryKind(e);
    let nextClass: Classification | null = null;
    if (kind === "account_expense") nextClass = "transfer_out";
    else if (kind === "transfer_out") nextClass = "account_expense";
    else if (kind === "account_income") nextClass = "transfer_in";
    else if (kind === "transfer_in") nextClass = "account_income";
    if (!nextClass) return;

    const incoming = nextClass === "transfer_in" || nextClass === "account_income";
    const next: Entry = {
      ...e,
      classification: nextClass,
      type: incoming ? "income" : "expense",
    };
    const msg = nextClass.startsWith("transfer_")
      ? "Marcado como transferência própria."
      : "Classificação restaurada como movimentação da conta.";
    await persist(saveOccurrence(data, e, next), msg);
  }

  function navigate(id: string) {
    setSection(id);
    setSearch("");
    setType("");
    setStatus("");
    setOriginFilter("");
    setNotice("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function openFixedModal(
    item: Occurrence | null,
    initialType: Entry["type"] = "expense",
    initialBenefit = false,
  ) {
    if (!data) return;
    setError("");
    setEditing(item);
    setFixedFormType(item?.type ?? initialType);
    setFixedBenefit(item ? Boolean(item.benefit) : initialBenefit);
    setEditScope("following");
    const source = item
      ? data.entries.find((e) => e.id === item.sourceId)
      : undefined;
    if (source?.endDate) {
      const targetEnd = source.endDate.slice(0, 7);
      const validTarget = targetEnd >= month ? targetEnd : month;
      setDurationMode("endMonth");
      setEndMonth(validTarget);
      setInstallmentCount(
        String(Math.max(1, monthsBetween(month, validTarget) + 1)),
      );
    } else {
      setDurationMode("continuous");
      setEndMonth(monthShift(month, 11) <= "2099-12" ? monthShift(month, 11) : "2099-12");
      setInstallmentCount("12");
    }
    setPanel("fixed");
  }
  async function submitEntry(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    try {
      if (editing?.origin) {
        const fields = new FormData(event.currentTarget);
        const options = reclassifyOptions(editing);
        const rawClass = fields.get("classification");
        const nextClassification = (
          rawClass ? String(rawClass) : entryKind(editing)
        ) as Classification;
        if (options.length > 0 && !options.includes(nextClassification)) {
          throw new Error("Classificação incompatível com esta origem.");
        }
        const nextCategory = fields.get("category")
          ? String(fields.get("category"))
          : editing.category;
        const incoming = [
          "account_income",
          "transfer_in",
          "card_refund",
          "card_payment_credit",
        ].includes(nextClassification);
        const next: Entry = {
          ...editing,
          description: String(fields.get("description")).trim(),
          category: nextCategory,
          classification: nextClassification,
          type: incoming ? "income" : "expense",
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
        description = String(f.get("description")).trim(),
        entryType = String(f.get("type")) as Entry["type"];
      if (amount <= 0) throw new Error("Informe um valor maior que zero.");
      if (!description)
        throw new Error("Escreva uma descrição para o lançamento.");

      if (panel === "fixed") {
        const category = String(f.get("category"));
        const isFollowing = !editing || editScope === "following";
        let resolvedEndDate: string | undefined;
        if (isFollowing) {
          if (durationMode === "installments") {
            const count = Number(installmentCount.trim());
            if (!Number.isInteger(count) || count < 1 || count > 360)
              throw new Error(
                "Informe uma quantidade inteira de parcelas entre 1 e 360.",
              );
            const targetEnd = monthShift(month, count - 1);
            if (targetEnd > "2099-12")
              throw new Error(
                "O mês final ultrapassa o limite suportado (2099).",
              );
            resolvedEndDate = monthEnd(targetEnd);
          } else if (durationMode === "endMonth") {
            if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(endMonth))
              throw new Error("Informe um mês final válido.");
            if (endMonth < month)
              throw new Error(
                "O mês final deve ser igual ou posterior a " +
                  monthLabel(month) +
                  ".",
              );
            resolvedEndDate = monthEnd(endMonth);
          }
        }
        const isBenefit = entryType === "income" && fixedBenefit;
        if (editing && editScope === "following") {
          const next = saveRecurringFromMonth(data, editing, {
            description,
            amount,
            type: entryType,
            category,
            endDate: resolvedEndDate,
            benefit: isBenefit,
          });
          if (
            await persist(
              next,
              "Valor mensal atualizado para este mês e os próximos.",
            )
          ) {
            setPanel(null);
            setEditing(null);
          }
          return;
        }
        if (editing && editScope === "single") {
          const entry: Entry = {
            id: editing.sourceId,
            description,
            amount,
            date: editing.date,
            type: entryType,
            status: editing.status,
            category,
            recurring: false,
            ...(isBenefit ? { benefit: true } : {}),
          };
          if (
            await persist(
              saveOccurrence(data, editing, entry),
              "Alteração salva apenas para este mês.",
            )
          ) {
            setPanel(null);
            setEditing(null);
          }
          return;
        }
        const entry: Entry = {
          id: crypto.randomUUID(),
          description,
          amount,
          date: month + "-01",
          type: entryType,
          status: "planned",
          category,
          recurring: true,
          ...(isBenefit ? { benefit: true } : {}),
          ...(resolvedEndDate ? { endDate: resolvedEndDate } : {}),
        };
        if (
          await persist(
            { ...data, entries: [...data.entries, entry] },
            entryType === "income"
              ? isBenefit
                ? "Benefício mensal salvo (fora da sobra em dinheiro)."
                : "Entrada mensal salva."
              : "Despesa mensal salva.",
          )
        ) {
          setPanel(null);
          setEditing(null);
        }
        return;
      }

      const date = String(f.get("date")),
        entryStatus = String(f.get("status")) as Entry["status"];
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
        description,
        amount,
        date,
        type: entryType,
        status: entryStatus,
        category: editing?.category ?? "Outros",
        recurring: !editing && f.get("recurring") === "on",
      };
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
  if (authLocked)
    return (
      <main className="auth-screen">
        <div className="auth-card">
          <div className="brand">
            <OrbitaLogo size={38} />
            Órbita
          </div>
          <div className="auth-head">
            <span className="auth-badge" aria-hidden="true">
              <Icon name="lock" />
            </span>
            <div>
              <h1>Acesso protegido</h1>
              <p>Digite sua senha para abrir suas finanças.</p>
            </div>
          </div>
          <form className="auth-form" onSubmit={handleLogin}>
            <label>
              Senha
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                required
                autoFocus
                disabled={loginBusy}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
              />
            </label>
            {loginError && (
              <p role="alert" className="error">
                {loginError}
              </p>
            )}
            <button type="submit" className="primary" disabled={loginBusy}>
              {loginBusy ? "Verificando…" : "Entrar"}
            </button>
          </form>
        </div>
      </main>
    );
  if (!data || !month)
    return (
      <main className="loading">
        <div className="brand">
          <OrbitaLogo size={38} />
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
  const fixedCashIncomeItems = fixed.filter(
      (e) => e.type === "income" && !e.benefit,
    ),
    fixedBenefitItems = fixed
      .filter((e) => e.type === "income" && Boolean(e.benefit))
      .sort(
        (a, b) =>
          b.amount - a.amount ||
          a.description.localeCompare(b.description, "pt-BR"),
      ),
    fixedCashEntries = fixed.filter((e) => !e.benefit);
  const fixedIncome = fixedCashIncomeItems.reduce((a, e) => a + e.amount, 0),
    fixedBenefits = fixedBenefitItems.reduce((a, e) => a + e.amount, 0),
    fixedExpense = fixed
      .filter((e) => e.type === "expense")
      .reduce((a, e) => a + e.amount, 0);
  async function toggleFixedBenefit(item: Occurrence, nextBenefit: boolean) {
    if (!data) return;
    const source = data.entries.find((e) => e.id === item.sourceId);
    const next = source?.recurring
      ? saveRecurringFromMonth(data, item, {
          description: item.description,
          amount: item.amount,
          type: "income",
          category: item.category,
          endDate: source.endDate,
          benefit: nextBenefit,
        })
      : saveOccurrence(data, item, {
          ...item,
          type: "income",
          recurring: false,
          ...(nextBenefit ? { benefit: true } : {}),
        });
    if (!nextBenefit && !source?.recurring) {
      const target = next.overrides[item.key];
      if (target) delete target.benefit;
    }
    const ok = await persist(
      next,
      nextBenefit
        ? `${item.description} movido para Benefícios (VA/VR), fora da sobra em dinheiro.`
        : `${item.description} movido para Entradas mensais.`,
    );
    if (ok && nextBenefit) {
      setExpandedFixedLists((prev) => ({ ...prev, benefits: true }));
    }
  }
  const scopedData: Ledger = {
    ...data,
    entries: data.entries.filter((e) =>
      section === "overview" ? e.recurring : !e.recurring,
    ),
  };
  const entryOriginKey = (e: Entry) =>
    e.origin?.source === "pluggy"
      ? `pluggy:${e.origin.institution}:${e.origin.format}`
      : "manual";

  const pluggyOriginsMap = new Map<string, string>();
  for (const acc of data.openFinance?.accounts ?? []) {
    const key = `pluggy:${acc.institution}:${acc.format}`;
    if (!pluggyOriginsMap.has(key)) {
      pluggyOriginsMap.set(
        key,
        `${acc.institution} · ${acc.format === "card" ? "cartão" : "conta"}`,
      );
    }
  }
  for (const e of punctual) {
    if (e.origin?.source === "pluggy") {
      const key = `pluggy:${e.origin.institution}:${e.origin.format}`;
      if (!pluggyOriginsMap.has(key)) {
        pluggyOriginsMap.set(
          key,
          `${e.origin.institution} · ${e.origin.format === "card" ? "cartão" : "conta"}`,
        );
      }
    }
  }
  const hasManualOrigin = punctual.some((e) => e.origin?.source !== "pluggy");
  const originOptions = [
    { value: "", label: "Todas as origens" },
    ...Array.from(pluggyOriginsMap.entries())
      .sort((a, b) => a[1].localeCompare(b[1], "pt-BR"))
      .map(([value, label]) => ({ value, label })),
    ...(hasManualOrigin
      ? [{ value: "manual", label: "Lançamentos manuais" }]
      : []),
  ];
  const resolvedOriginFilter =
    originFilter && originOptions.some((o) => o.value === originFilter)
      ? originFilter
      : "";

  const filtered = punctual
    .filter(
      (e) =>
        (!search ||
          e.description
            .toLocaleLowerCase("pt-BR")
            .includes(search.toLocaleLowerCase("pt-BR"))) &&
        (!type || e.type === type) &&
        (!status || e.status === status) &&
        (!resolvedOriginFilter ||
          entryOriginKey(e) === resolvedOriginFilter),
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
    })),
    futureMonths = Array.from({ length: 6 }, (_, i) => monthShift(month, i)),
    futureStats = futureMonths.map((m) => ({
      month: m,
      ...balances(scopedData, today, m),
    }));
  const categoryList = categoryOptions(data);
  const badge = (name: string) => (
    <Badge
      name={name}
      color={categoryList.find((c) => c.name === name)?.color ?? "#aaa5b8"}
    />
  );
  const sourceMap = new Map(data.entries.map((e) => [e.id, e]));
  const fixedRemainder = fixedIncome - fixedExpense;
  const isDeficit = fixedRemainder < 0;
  const punctualScopeData: Ledger = {
    ...data,
    entries: data.entries.filter((e) => !e.recurring),
  };
  const punctualMonthSummary = balances(punctualScopeData, today, month);
  const punctualNet = punctualMonthSummary.income - punctualMonthSummary.expense;
  const realFree = fixedRemainder + punctualNet;
  const availablePool = Math.max(0, fixedRemainder + punctualMonthSummary.income);
  const thermometerUsedPct =
    availablePool > 0
      ? Math.round((punctualMonthSummary.expense / availablePool) * 100)
      : punctualMonthSummary.expense > 0
        ? 100
        : 0;
  const thermometerLevel =
    realFree < 0 || thermometerUsedPct >= 90
      ? "high"
      : thermometerUsedPct >= 60
        ? "mid"
        : "low";
  const showThermometer =
    (fixedIncome > 0 || fixedExpense > 0) &&
    (section === "transactions" ||
      punctualMonthSummary.income > 0 ||
      punctualMonthSummary.expense > 0);
  const installmentExpense = fixed
    .filter(
      (e) =>
        e.type === "expense" && Boolean(sourceMap.get(e.sourceId)?.endDate),
    )
    .reduce((a, e) => a + e.amount, 0);
  const continuousExpense = fixedExpense - installmentExpense;
  const commitmentPct =
    fixedIncome > 0
      ? Math.round((fixedExpense / fixedIncome) * 100)
      : fixedExpense > 0
        ? 100
        : 0;
  const commitmentDenom = Math.max(fixedIncome, fixedExpense, 1);
  const commitmentCategories = Array.from(
    fixed
      .filter((e) => e.type === "expense")
      .reduce((map, item) => {
        map.set(item.category, (map.get(item.category) ?? 0) + item.amount);
        return map;
      }, new Map<string, number>())
      .entries(),
  )
    .map(([name, amount]) => ({
      name,
      amount,
      color: categoryList.find((c) => c.name === name)?.color ?? "#aaa5b8",
    }))
    .sort((a, b) => b.amount - a.amount);
  const currentMonth = today.slice(0, 7);
  return (
    <div className="app-shell">
      <header className="topbar">
        <Link href="/" className="brand" aria-label="Órbita início">
          <OrbitaLogo size={34} />
          Órbita
        </Link>
        <nav aria-label="Navegação principal">
          {(
            [
              ["overview", "Mensais", "grid"],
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
          {authEnabled && (
            <button type="button" onClick={() => void handleLogout()}>
              <Icon name="logout" />
              Sair
            </button>
          )}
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
                      : "Compras, extras e imprevistos, separados dos seus mensais."}
                  </p>
                </div>
                {section === "overview" ? (
                  <div className="page-heading-actions">
                    <button
                      type="button"
                      className="btn-income"
                      onClick={() => openFixedModal(null, "income")}
                    >
                      <Icon name="plus" />
                      Entrada mensal
                    </button>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => openFixedModal(null, "expense")}
                    >
                      <Icon name="plus" />
                      Despesa mensal
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setError("");
                      if (!ofStatus || ofStatusError) {
                        void refreshOpenFinanceStatus();
                      }
                      setPanel("open-finance");
                    }}
                  >
                    <Icon name="sync" />
                    {ofSyncing ? "Sincronizando…" : "Open Finance"}
                  </button>
                )}
              </div>
              <div className="period-row">
                <div className="month-picker">
                  <span>Período</span>
                  <div className="month-nav">
                    <button
                      type="button"
                      className="month-step"
                      aria-label="Mês anterior"
                      disabled={month <= "2000-01"}
                      onClick={() => setMonth(monthShift(month, -1))}
                    >
                      ‹
                    </button>
                    <Calendar
                      label="Mês do painel"
                      mode="month"
                      value={month}
                      onChange={setMonth}
                    />
                    <button
                      type="button"
                      className="month-step"
                      aria-label="Próximo mês"
                      disabled={month >= "2099-12"}
                      onClick={() => setMonth(monthShift(month, 1))}
                    >
                      ›
                    </button>
                  </div>
                  {month !== currentMonth && (
                    <button
                      type="button"
                      className="quiet month-today-btn"
                      onClick={() => setMonth(currentMonth)}
                    >
                      Mês atual
                    </button>
                  )}
                </div>
                <div className="period-statuses">
                  {(ofSyncing || data.openFinance?.lastSyncedAt) && (
                    <button
                      type="button"
                      className="quiet of-status-pill"
                      onClick={() => {
                        setError("");
                        setPanel("open-finance");
                      }}
                    >
                      <Icon name="sync" />
                      {ofSyncing
                        ? "Sincronizando bancos…"
                        : `Open Finance · ${new Date(
                            data.openFinance!.lastSyncedAt!,
                          ).toLocaleTimeString("pt-BR", {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}`}
                    </button>
                  )}
                  <span
                    className={`local-status ${storageMode === "cloud" ? "is-cloud" : ""}`}
                  >
                    <span />{" "}
                    {storageMode === "cloud" ? "Salvo na nuvem" : "Salvo"}
                  </span>
                </div>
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
                    aria-label="Resumo mensal"
                  >
                    <article>
                      <span>Entradas mensais</span>
                      <strong className="income">{money(fixedIncome)}</strong>
                      <small>
                        {fixedBenefits > 0
                          ? `+ ${money(fixedBenefits)} em benefícios (VA/VR)`
                          : "Salário e rendimentos livres"}
                      </small>
                    </article>
                    <article>
                      <span>Despesas mensais</span>
                      <strong>{money(fixedExpense)}</strong>
                      <small>
                        {installmentExpense > 0
                          ? `Contínuos: ${money(continuousExpense)} · Parcelas: ${money(installmentExpense)}`
                          : "Contas, assinaturas e compromissos"}
                      </small>
                    </article>
                    <article
                      className={
                        "fixed-remainder" + (isDeficit ? " is-negative" : "")
                      }
                    >
                      <span>
                        {isDeficit ? "Falta no mês" : "Sobra mensal"}
                      </span>
                      <strong
                        className={
                          isDeficit
                            ? "expense"
                            : fixedRemainder > 0
                              ? "income"
                              : ""
                        }
                      >
                        {money(fixedRemainder)}
                      </strong>
                      <small>
                        {fixedBenefits > 0
                          ? "Dinheiro livre · benefícios (VA/VR) à parte"
                          : "Entradas menos despesas deste mês"}
                      </small>
                    </article>
                  </div>
                  <div className="commitment-panel">
                    <div className="commitment-head">
                      <span>Comprometimento das entradas mensais</span>
                      <strong className={isDeficit ? "expense" : ""}>
                        {fixedIncome === 0 && fixedExpense === 0
                          ? "Adicione entradas e despesas para acompanhar"
                          : fixedIncome === 0
                            ? `Sem entradas mensais cadastradas (${money(fixedExpense)} em despesas)`
                            : isDeficit
                              ? `${commitmentPct}% das entradas · falta ${money(Math.abs(fixedRemainder))}`
                              : `${commitmentPct}% comprometido · ${Math.max(0, 100 - commitmentPct)}% livre`}
                      </strong>
                    </div>
                    <div
                      className={
                        "commitment-track" + (isDeficit ? " is-over" : "")
                      }
                      aria-hidden="true"
                    >
                      {commitmentCategories.map((cat) => (
                        <div
                          key={cat.name}
                          className="commitment-segment"
                          title={`${cat.name}: ${money(cat.amount)}`}
                          style={{
                            width: `${(cat.amount / commitmentDenom) * 100}%`,
                            background: cat.color,
                          }}
                        />
                      ))}
                    </div>
                  </div>
                  <p className="fixed-scope-note">
                    Resumo das suas entradas e despesas mensais. Lançamentos
                    pontuais e saldo anterior ficam fora deste cálculo.
                  </p>
                  <div className="fixed-lists">
                    {(["income", "expense"] as const).map((kind) => {
                      const items = fixed
                        .filter((e) =>
                          kind === "income"
                            ? e.type === "income" && !e.benefit
                            : e.type === "expense",
                        )
                        .sort(
                          (a, b) =>
                            b.amount - a.amount ||
                            a.description.localeCompare(b.description, "pt-BR"),
                        );
                      const listTotal = items.reduce((a, e) => a + e.amount, 0);
                      const isExpanded = expandedFixedLists[kind];
                      const listTitle =
                        kind === "income"
                          ? "Entradas mensais"
                          : "Despesas mensais";
                      return (
                        <section
                          className={
                            "fixed-list" + (isExpanded ? "" : " is-collapsed")
                          }
                          key={kind}
                        >
                          <div className="section-heading">
                            <button
                              type="button"
                              className="fixed-list-toggle"
                              aria-expanded={isExpanded}
                              aria-label={`${isExpanded ? "Recolher" : "Expandir"} ${listTitle}`}
                              onClick={() =>
                                setExpandedFixedLists((prev) => ({
                                  ...prev,
                                  [kind]: !prev[kind],
                                }))
                              }
                            >
                              <span
                                className={
                                  "fixed-list-chevron" +
                                  (isExpanded ? " is-open" : "")
                                }
                                aria-hidden="true"
                              >
                                <Icon name="chevron" />
                              </span>
                              <h2>{listTitle}</h2>
                              <span className="count">{items.length}</span>
                              {!isExpanded && listTotal > 0 && (
                                <span
                                  className={
                                    "fixed-list-subtotal" +
                                    (kind === "income" ? " income" : "")
                                  }
                                >
                                  {money(listTotal)}
                                </span>
                              )}
                            </button>
                            <button
                              type="button"
                              className="list-add-button"
                              aria-label={
                                kind === "income"
                                  ? "Adicionar entrada mensal"
                                  : "Adicionar despesa mensal"
                              }
                              onClick={() => openFixedModal(null, kind)}
                            >
                              <Icon name="plus" />
                              Nova
                            </button>
                          </div>
                          {isExpanded &&
                            (items.length ? (
                              <ul>
                                {items.map((item) => {
                                  const source = sourceMap.get(item.sourceId);
                                  const inst = source
                                    ? installmentInfo(source, month)
                                    : null;
                                  const share =
                                    items.length > 1 && listTotal > 0
                                      ? Math.round((item.amount / listTotal) * 100)
                                      : null;
                                  return (
                                    <li key={item.key} className="fixed-row">
                                      <div className="fixed-item-info">
                                        <strong>{item.description}</strong>
                                        <div className="fixed-item-meta">
                                          {badge(item.category)}
                                          {inst && (
                                            <span
                                              className={
                                                "installment-pill" +
                                                (inst.current === inst.total
                                                  ? " is-final"
                                                  : "")
                                              }
                                            >
                                              {inst.total === 1
                                                ? "Só este mês"
                                                : inst.current === inst.total
                                                  ? `Última · ${inst.current}/${inst.total}`
                                                  : `${inst.current}/${inst.total} · até ${shortMonthLabel(inst.endMonth)}`}
                                            </span>
                                          )}
                                          {share !== null && (
                                            <span className="item-share">
                                              {share}%
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                      <div className="fixed-item-right">
                                        <strong
                                          className={
                                            "fixed-item-amount" +
                                            (kind === "income" ? " income" : "")
                                          }
                                        >
                                          {money(item.amount)}
                                        </strong>
                                        <div className="row-actions">
                                          {kind === "income" && (
                                            <button
                                              type="button"
                                              className="row-action-benefit"
                                              aria-label={
                                                "Mover " +
                                                item.description +
                                                " para benefícios"
                                              }
                                              onClick={() =>
                                                void toggleFixedBenefit(
                                                  item,
                                                  true,
                                                )
                                              }
                                            >
                                              Benefício
                                            </button>
                                          )}
                                          <button
                                            aria-label={
                                              "Editar " + item.description
                                            }
                                            onClick={() => openFixedModal(item)}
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
                                  );
                                })}
                              </ul>
                            ) : (
                              <div className="fixed-empty">
                                <p>
                                  {kind === "income"
                                    ? "Adicione seu salário, vale-alimentação ou rendimentos."
                                    : "Adicione aluguel, internet, contas ou assinaturas."}
                                </p>
                              </div>
                            ))}
                        </section>
                      );
                    })}
                  </div>
                  <section
                    className={
                      "fixed-list benefits-card" +
                      (expandedFixedLists.benefits ? "" : " is-collapsed")
                    }
                    aria-label="Benefícios (VA/VR)"
                  >
                    <div className="section-heading">
                      <button
                        type="button"
                        className="fixed-list-toggle"
                        aria-expanded={expandedFixedLists.benefits}
                        aria-label={`${expandedFixedLists.benefits ? "Recolher" : "Expandir"} Benefícios (VA/VR)`}
                        onClick={() =>
                          setExpandedFixedLists((prev) => ({
                            ...prev,
                            benefits: !prev.benefits,
                          }))
                        }
                      >
                        <span
                          className={
                            "fixed-list-chevron" +
                            (expandedFixedLists.benefits ? " is-open" : "")
                          }
                          aria-hidden="true"
                        >
                          <Icon name="chevron" />
                        </span>
                        <h2>Benefícios (VA/VR)</h2>
                        <span className="count">{fixedBenefitItems.length}</span>
                        <span className="benefit-scope-pill">
                          Fora da sobra
                        </span>
                        {!expandedFixedLists.benefits && fixedBenefits > 0 && (
                          <span className="fixed-list-subtotal benefit-amount">
                            {money(fixedBenefits)}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        className="list-add-button"
                        aria-label="Adicionar benefício mensal"
                        onClick={() => openFixedModal(null, "income", true)}
                      >
                        <Icon name="plus" />
                        Novo
                      </button>
                    </div>
                    {expandedFixedLists.benefits &&
                      (fixedBenefitItems.length ? (
                        <ul>
                          {fixedBenefitItems.map((item) => {
                            const source = sourceMap.get(item.sourceId);
                            const inst = source
                              ? installmentInfo(source, month)
                              : null;
                            const share =
                              fixedBenefitItems.length > 1 && fixedBenefits > 0
                                ? Math.round(
                                    (item.amount / fixedBenefits) * 100,
                                  )
                                : null;
                            return (
                              <li key={item.key} className="fixed-row">
                                <div className="fixed-item-info">
                                  <strong>{item.description}</strong>
                                  <div className="fixed-item-meta">
                                    {badge(item.category)}
                                    {inst && (
                                      <span
                                        className={
                                          "installment-pill" +
                                          (inst.current === inst.total
                                            ? " is-final"
                                            : "")
                                        }
                                      >
                                        {inst.total === 1
                                          ? "Só este mês"
                                          : inst.current === inst.total
                                            ? `Última · ${inst.current}/${inst.total}`
                                            : `${inst.current}/${inst.total} · até ${shortMonthLabel(inst.endMonth)}`}
                                      </span>
                                    )}
                                    {share !== null && (
                                      <span className="item-share">
                                        {share}%
                                      </span>
                                    )}
                                  </div>
                                </div>
                                <div className="fixed-item-right">
                                  <strong className="fixed-item-amount benefit-amount">
                                    {money(item.amount)}
                                  </strong>
                                  <div className="row-actions">
                                    <button
                                      type="button"
                                      aria-label={
                                        "Mover " +
                                        item.description +
                                        " para renda livre"
                                      }
                                      onClick={() =>
                                        void toggleFixedBenefit(item, false)
                                      }
                                    >
                                      Renda livre
                                    </button>
                                    <button
                                      aria-label={"Editar " + item.description}
                                      onClick={() => openFixedModal(item)}
                                    >
                                      Editar
                                    </button>
                                    <button
                                      aria-label={"Excluir " + item.description}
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
                            );
                          })}
                        </ul>
                      ) : (
                        <div className="fixed-empty">
                          <p>
                            Vale-alimentação e vale-refeição (ex.: Alelo). Ficam
                            separados e não entram na sobra em dinheiro.
                          </p>
                        </div>
                      ))}
                  </section>
                  <p className="fixed-scope-note">
                    Cadastre uma vez para repetir nos próximos meses ou defina
                    parcelas e mês final.
                  </p>
                </>
              ) : (data.openFinance?.accounts.length ?? 0) > 0 ? (
                <AccountsOverview
                  accounts={data.openFinance!.accounts}
                  entries={data.entries}
                  lastSyncedAt={data.openFinance?.lastSyncedAt}
                  bankUpdatedAt={data.openFinance?.bankUpdatedAt}
                  summary={summary}
                  month={month}
                  today={today}
                  monthLabel={monthLabel(month)}
                  activeOriginFilter={resolvedOriginFilter}
                  onFilterOrigin={(key) => {
                    setOriginFilter((prev) => (prev === key ? "" : key));
                    if (key) {
                      document
                        .getElementById("transactions")
                        ?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }
                  }}
                />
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
                      <p>Mensais + pontuais realizados até {dateLabel(today)}</p>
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
              <MonthlyEvolutionChart
                key={`${section}-${month}`}
                stats={stats}
                futureStats={section === "overview" ? futureStats : undefined}
                activeMonth={month}
                mode={section === "overview" ? "overview" : "transactions"}
              />
              <EntriesPie
                key={`${section}-${punctual.some((e) => e.category !== "Outros") ? "cat" : "item"}`}
                items={section === "overview" ? fixedCashEntries : punctual}
                categories={categoryList}
                defaultGroupBy={
                  section === "overview" ||
                  punctual.some((e) => e.category !== "Outros")
                    ? "category"
                    : "item"
                }
                allowToggle={true}
              />
            </section>
            {showThermometer && (
              <section
                className="budget-thermometer"
                aria-label="Sobra real do mês"
              >
                <div className="budget-thermometer-head">
                  <div>
                    <h2>Sobra real do mês (Mensais + Pontuais)</h2>
                    <p>
                      Quanto da sua sobra mensal ainda está livre após os
                      pontuais de {monthLabel(month)}.
                    </p>
                  </div>
                  <span className={`of-due-pill is-${thermometerLevel === "high" ? "overdue" : thermometerLevel === "mid" ? "due_soon" : "paid"}`}>
                    {realFree < 0
                      ? "Acima da sobra mensal"
                      : `${thermometerUsedPct}% da sobra usado`}
                  </span>
                </div>
                <div className="budget-thermometer-track" aria-hidden="true">
                  <div
                    className={"budget-thermometer-fill is-" + thermometerLevel}
                    style={{
                      width: `${Math.min(100, Math.max(punctualMonthSummary.expense > 0 ? 3 : 0, thermometerUsedPct))}%`,
                    }}
                  />
                </div>
                <div className="budget-thermometer-metrics">
                  <div>
                    <small>Sobra dos mensais</small>
                    <strong className={fixedRemainder >= 0 ? "income" : "expense"}>
                      {money(fixedRemainder)}
                    </strong>
                  </div>
                  <div>
                    <small>Saldo dos pontuais</small>
                    <strong className={punctualNet >= 0 ? "income" : ""}>
                      {punctualNet >= 0 ? `+${money(punctualNet)}` : money(punctualNet)}
                    </strong>
                  </div>
                  <div>
                    <small>Livre no mês</small>
                    <strong className={realFree < 0 ? "expense" : "income"}>
                      {money(realFree)}
                    </strong>
                  </div>
                </div>
              </section>
            )}
            {section === "transactions" && (
              <section id="transactions" className="transactions">
                <div className="section-heading">
                  <div>
                    <h2>
                      Lançamentos pontuais{" "}
                      <span className="count">
                        {resolvedOriginFilter
                          ? `${filtered.length} de ${punctual.length}`
                          : punctual.length}
                      </span>
                    </h2>
                    <p>Cada movimento, no seu lugar.</p>
                  </div>
                  <div className="section-actions">
                    {resolvedOriginFilter && (
                      <button
                        type="button"
                        className="quiet filter-clear-btn"
                        onClick={() => setOriginFilter("")}
                      >
                        Limpar filtro
                      </button>
                    )}
                    <button className="quiet" onClick={add}>
                      <Icon name="plus" />
                      Adicionar
                    </button>
                  </div>
                </div>
                <div
                  className={
                    "filters" + (originOptions.length > 1 ? " has-origin" : "")
                  }
                >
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
                  {originOptions.length > 1 && (
                    <Select
                      label="Filtrar origem"
                      value={resolvedOriginFilter}
                      onChange={setOriginFilter}
                      options={originOptions}
                    />
                  )}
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
                        {filtered.map((e) => {
                          const kind = entryKind(e);
                          const canQuickTransfer =
                            e.origin?.source === "pluggy" &&
                            e.origin.format === "account" &&
                            [
                              "account_expense",
                              "account_income",
                              "transfer_out",
                              "transfer_in",
                            ].includes(kind);
                          const isOwnTransfer =
                            kind === "transfer_out" || kind === "transfer_in";
                          return (
                            <tr key={e.key}>
                              <td className="cell-desc">
                                <div className="entry-description">
                                  <span className={"entry-sign " + e.type}>
                                    {e.type === "income" ? "↗" : "↘"}
                                  </span>
                                  <div>
                                    <strong>{e.description}</strong>
                                    <small>
                                      {e.origin && (
                                        <span className="origin-label">
                                          {e.origin.source === "pluggy"
                                            ? `${e.origin.institution} · ${e.origin.format === "card" ? "cartão" : "conta"}`
                                            : `Nubank · ${e.origin.format === "card" ? "fatura" : "conta"}`}{" "}
                                          · {classificationLabels[kind]}
                                        </span>
                                      )}
                                      {e.key.includes("@") ? " · Recorrente" : ""}
                                    </small>
                                    {e.category &&
                                      e.category !== "Outros" &&
                                      badge(e.category)}
                                  </div>
                                </div>
                              </td>
                              <td className="cell-date">{dateLabel(e.date)}</td>
                              <td className="cell-status">
                                <span className={"status " + e.status}>
                                  {e.status === "done"
                                    ? "Realizado"
                                    : "Previsto"}
                                </span>
                              </td>
                              <td
                                className={
                                  "amount-cell cell-amount " +
                                  (e.type === "income" ? "income" : "")
                                }
                              >
                                {e.type === "income" ? "+" : "−"}{" "}
                                {money(e.amount)}
                              </td>
                              <td className="cell-actions">
                                <div className="row-actions">
                                  {canQuickTransfer && (
                                    <button
                                      type="button"
                                      className={
                                        "row-action-transfer" +
                                        (isOwnTransfer ? " is-active" : "")
                                      }
                                      onClick={() =>
                                        void quickToggleTransfer(e)
                                      }
                                    >
                                      {isOwnTransfer
                                        ? "Desfazer transf."
                                        : "Transf. própria"}
                                    </button>
                                  )}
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
                          );
                        })}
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
                ? editScope === "single"
                  ? fixedFormType === "income"
                    ? fixedBenefit
                      ? "Editar benefício deste mês"
                      : "Editar entrada deste mês"
                    : "Editar despesa deste mês"
                  : fixedFormType === "income"
                    ? fixedBenefit
                      ? "Editar benefício mensal"
                      : "Editar entrada mensal"
                    : "Editar despesa mensal"
                : fixedFormType === "income"
                  ? fixedBenefit
                    ? "Novo benefício mensal"
                    : "Nova entrada mensal"
                  : "Nova despesa mensal"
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
                    {editing.origin.source === "pluggy"
                      ? `${editing.origin.institution} · `
                      : ""}
                    {classificationLabels[editing.classification!]} ·{" "}
                    {dateLabel(editing.date)} · {money(editing.amount)}. Os
                    dados financeiros e a origem são preservados.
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
                  <label>
                    Categoria
                    <Select
                      label="Categoria"
                      name="category"
                      defaultValue={editing.category}
                      options={categoryList.map((c) => ({
                        value: c.name,
                        label: c.name,
                        color: c.color,
                      }))}
                    />
                  </label>
                  {reclassifyOptions(editing).length > 1 && (
                    <label>
                      Classificação
                      <Select
                        label="Classificação"
                        name="classification"
                        defaultValue={entryKind(editing)}
                        options={reclassifyOptions(editing).map((option) => ({
                          value: option,
                          label: classificationLabels[option],
                        }))}
                      />
                    </label>
                  )}
                </>
              ) : (
                <>
                  {panel === "fixed" && !editing ? (
                    <input type="hidden" name="type" value={fixedFormType} />
                  ) : (
                    <div
                      className={panel === "fixed" ? "form-stack" : "form-grid"}
                    >
                      <label>
                        Tipo
                        {panel === "fixed" ? (
                          <Select
                            label="Tipo"
                            name="type"
                            value={fixedFormType}
                            onChange={(value) => {
                              const nextType = value as Entry["type"];
                              setFixedFormType(nextType);
                              if (nextType !== "income") setFixedBenefit(false);
                            }}
                            options={[
                              { value: "expense", label: "Despesa" },
                              { value: "income", label: "Entrada" },
                            ]}
                          />
                        ) : (
                          <Select
                            label="Tipo"
                            name="type"
                            defaultValue={editing?.type ?? "expense"}
                            options={[
                              { value: "expense", label: "Despesa" },
                              { value: "income", label: "Renda" },
                            ]}
                          />
                        )}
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
                  )}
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
                          ? fixedFormType === "income"
                            ? "Ex.: salário, vale-alimentação, rendimentos"
                            : "Ex.: aluguel, internet, parcela do celular"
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
                    {panel === "fixed" && fixedFormType === "income" && (
                      <label className="benefit-toggle">
                        <input
                          type="checkbox"
                          checked={fixedBenefit}
                          onChange={(e) => setFixedBenefit(e.target.checked)}
                        />
                        <span>
                          <strong>Benefício restrito (VA/VR · ex.: Alelo)</strong>
                          <small>
                            Fica separado em Benefícios e não entra na sobra em
                            dinheiro livre.
                          </small>
                        </span>
                      </label>
                    )}
                    {panel === "fixed" && (
                      <CategoryPicker
                        key={editing?.key ?? "new-fixed"}
                        options={categoryList}
                        defaultValue={
                          editing?.category ??
                          (fixedBenefit &&
                          categoryList.some((c) => c.name === "Vale-alimentação")
                            ? "Vale-alimentação"
                            : "Outros")
                        }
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
                  {panel === "fixed" && editing && (
                    <div className="fixed-option-group">
                      <span className="field-label">Aplicar alteração em</span>
                      <div
                        className="segmented-control"
                        role="group"
                        aria-label="Aplicar alteração em"
                      >
                        <button
                          type="button"
                          aria-pressed={editScope === "following"}
                          onClick={() => setEditScope("following")}
                        >
                          Este mês e próximos
                        </button>
                        <button
                          type="button"
                          aria-pressed={editScope === "single"}
                          onClick={() => setEditScope("single")}
                        >
                          Apenas este mês
                        </button>
                      </div>
                    </div>
                  )}
                  {panel === "fixed" && (!editing || editScope === "following") && (
                    <div className="fixed-option-group">
                      <span className="field-label">Duração</span>
                      <div
                        className="segmented-control"
                        role="group"
                        aria-label="Duração"
                      >
                        <button
                          type="button"
                          aria-pressed={durationMode === "continuous"}
                          onClick={() => setDurationMode("continuous")}
                        >
                          Contínuo
                        </button>
                        <button
                          type="button"
                          aria-pressed={durationMode === "installments"}
                          onClick={() => setDurationMode("installments")}
                        >
                          Parcelas
                        </button>
                        <button
                          type="button"
                          aria-pressed={durationMode === "endMonth"}
                          onClick={() => setDurationMode("endMonth")}
                        >
                          Mês final
                        </button>
                      </div>
                      {durationMode === "installments" && (
                        <div className="duration-detail">
                          <label>
                            Quantidade de parcelas
                            <input
                              name="installmentCount"
                              inputMode="numeric"
                              placeholder="Ex.: 12"
                              value={installmentCount}
                              onChange={(e) =>
                                setInstallmentCount(e.target.value)
                              }
                            />
                          </label>
                          {(() => {
                            const count = Number(installmentCount.trim());
                            if (!Number.isInteger(count) || count < 1 || count > 360)
                              return (
                                <p className="form-hint">
                                  Informe um número inteiro de 1 a 360 parcelas.
                                </p>
                              );
                            const targetEnd = monthShift(month, count - 1);
                            return (
                              <p className="form-hint">
                                {targetEnd <= "2099-12"
                                  ? `${count} ${count === 1 ? "parcela" : "parcelas"} · até ${monthLabel(targetEnd)}`
                                  : "O mês final ultrapassa o limite suportado (2099)."}
                              </p>
                            );
                          })()}
                        </div>
                      )}
                      {durationMode === "endMonth" && (
                        <div className="duration-detail">
                          <label>
                            Mês final
                            <Calendar
                              label="Mês final"
                              mode="month"
                              value={endMonth}
                              onChange={setEndMonth}
                            />
                          </label>
                          {endMonth >= month ? (
                            <p className="form-hint">
                              {(() => {
                                const total = monthsBetween(month, endMonth) + 1;
                                return `${editing ? "Restam" : "Total de"} ${total} ${total === 1 ? "parcela" : "parcelas"} (até ${monthLabel(endMonth)})`;
                              })()}
                            </p>
                          ) : (
                            <p className="form-hint">
                              O mês final deve ser igual ou posterior a{" "}
                              {monthLabel(month)}.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                  {panel === "fixed" && !editing && durationMode === "continuous" && (
                    <p className="form-hint">
                      Começa em {monthLabel(month)} e se repete todo mês. Não é
                      necessário informar um dia.
                    </p>
                  )}
                  {panel === "fixed" && editing && editScope === "following" && (
                    <p className="form-hint">
                      A alteração passa a valer de {monthLabel(month)} em
                      diante, preservando os meses anteriores.
                    </p>
                  )}
                  {editing?.key.includes("@") &&
                    (panel !== "fixed" || editScope === "single") && (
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
                      ? editing
                        ? "Salvar alterações"
                        : fixedFormType === "income"
                          ? fixedBenefit
                            ? "Salvar benefício mensal"
                            : "Salvar entrada mensal"
                          : "Salvar despesa mensal"
                      : "Salvar lançamento"}
                </button>
              </div>
            </fieldset>
          </form>
        </Modal>
      )}
      {panel === "open-finance" && (
        <Modal
          title="Open Finance · Meu Pluggy"
          className="dialog-wide"
          onClose={close}
        >
          <OpenFinancePanel
            data={data}
            today={today}
            month={month}
            busy={busy}
            status={ofStatus}
            statusError={ofStatusError}
            syncing={ofSyncing}
            syncError={ofError}
            lastSummary={ofSummary}
            onRefreshStatus={async () => {
              await refreshOpenFinanceStatus();
            }}
            onSync={async (dateFrom) => {
              await runOpenFinanceSync({ dateFrom, manual: true });
            }}
            onSaveOwnerName={handleSaveOwnerName}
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
              : "Essa ação não pode ser desfeita."}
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
            <div className="delete-series-actions">
              {(() => {
                const deletingSource = sourceMap.get(deleting.sourceId);
                const deletingMonth = deleting.key.split("@")[1];
                return Boolean(
                  deletingSource &&
                    deletingMonth &&
                    deletingMonth > deletingSource.date.slice(0, 7),
                );
              })() && (
                <button
                  type="button"
                  disabled={busy}
                  className="delete-series"
                  onClick={async () => {
                    const deletingMonth = deleting.key.split("@")[1];
                    if (
                      await persist(
                        endRecurringFromMonth(data, deleting),
                        "Série encerrada a partir de " +
                          monthLabel(deletingMonth) +
                          ".",
                      )
                    )
                      setDeleting(null);
                  }}
                >
                  Encerrar a partir deste mês
                </button>
              )}
              <button
                type="button"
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
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
