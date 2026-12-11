"use client";
import { useState, type CSSProperties } from "react";
import {
  money,
  todayISO,
  type Entry,
  type OpenFinanceAccount,
} from "@/lib/finance";
import {
  formatAccountSubtype,
  formatCardDisplayName,
  formatMaskedNumber,
  institutionTheme,
  summarizeOpenCardCycles,
  summarizeOpenFinanceOverview,
} from "@/lib/open-finance";

type CashflowSummary = {
  income: number;
  expense: number;
  plannedIncome: number;
  plannedExpense: number;
};

function formatDateShort(dateISO: string): string {
  return `${dateISO.slice(8, 10)}/${dateISO.slice(5, 7)}/${dateISO.slice(0, 4)}`;
}

function formatDayMonth(dateISO: string): string {
  return `${dateISO.slice(8, 10)}/${dateISO.slice(5, 7)}`;
}

function BankIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 10h18M5 10v8M9 10v8M15 10v8M19 10v8M2 20h20M12 3 2 8h20L12 3z" />
    </svg>
  );
}

function CardIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <path d="M2 10h20" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="15"
      height="15"
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={"of-chevron" + (open ? " is-open" : "")}
    >
      <path d="m6 8 4 4 4-4" />
    </svg>
  );
}

export function AccountsOverview({
  accounts,
  entries,
  lastSyncedAt,
  bankUpdatedAt,
  summary,
  month,
  today,
  monthLabel,
  activeOriginFilter = "",
  onFilterOrigin,
}: {
  accounts: OpenFinanceAccount[];
  entries?: Entry[];
  lastSyncedAt?: string;
  bankUpdatedAt?: string;
  summary: CashflowSummary;
  month?: string;
  today?: string;
  monthLabel: string;
  activeOriginFilter?: string;
  onFilterOrigin?: (originKey: string) => void;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const resolvedToday = today || todayISO();
  const resolvedMonth = month || resolvedToday.slice(0, 7);
  const {
    bankSummary,
    cardSummary,
    cardBills,
    monthBillsTotal,
    monthBillsRemaining,
    totalCommittedLimit,
    hasAnyRealBill,
    totalAvailableLimit,
    nextDue,
  } = summarizeOpenFinanceOverview(
    accounts,
    resolvedMonth,
    resolvedToday,
    entries,
  );
  const hasOnlyOpenCyclePending =
    cardBills.some((b) => b.isOpenCycle) &&
    cardBills.every(
      (b) => b.isOpenCycle || b.status === "paid" || b.status === "zero",
    );
  const openCycles = summarizeOpenCardCycles(
    cardSummary.cards,
    entries ?? [],
  );
  const resolvedBankUpdatedAt =
    bankUpdatedAt ??
    accounts
      .map((acc) => acc.lastUpdatedAt)
      .filter(
        (ts): ts is string =>
          typeof ts === "string" && Number.isFinite(Date.parse(ts)),
      )
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const net = summary.income - summary.expense;
  const totalBankAccounts = bankSummary.groups.reduce(
    (sum, g) => sum + g.accounts.length,
    0,
  );
  const topBank = bankSummary.groups[0];

  const limitLevel =
    cardSummary.utilizationPct === null
      ? "low"
      : cardSummary.utilizationPct >= 85
        ? "high"
        : cardSummary.utilizationPct >= 50
          ? "mid"
          : "low";

  return (
    <div className="of-overview">
      <div className="accounts-grid">
        <article className="of-card of-card-bank">
          <div className="of-card-head">
            <div className="of-card-title">
              <BankIcon />
              <h2>Contas bancárias</h2>
            </div>
            {(resolvedBankUpdatedAt || lastSyncedAt) && (
              <span
                className="of-head-pill"
                title={
                  resolvedBankUpdatedAt
                    ? `Última coleta no banco: ${new Date(resolvedBankUpdatedAt).toLocaleString("pt-BR")}` +
                      (lastSyncedAt
                        ? ` · Consulta no app: ${new Date(lastSyncedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
                        : "")
                    : undefined
                }
              >
                {resolvedBankUpdatedAt
                  ? `Banco ${new Date(resolvedBankUpdatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`
                  : `Atualizado ${new Date(lastSyncedAt!).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`}
              </span>
            )}
          </div>
          <strong className="balance-number">
            {money(bankSummary.totalBalance)}
          </strong>
          {bankSummary.groups.length > 0 && (
            <div className="of-limit-block">
              <div className="of-limit-meta">
                <span>
                  {bankSummary.groups.length}{" "}
                  {bankSummary.groups.length === 1 ? "banco" : "bancos"} ·{" "}
                  {totalBankAccounts}{" "}
                  {totalBankAccounts === 1 ? "conta" : "contas"}
                </span>
                {topBank && (
                  <span>
                    {topBank.institution}:{" "}
                    {topBank.sharePct.toLocaleString("pt-BR", {
                      minimumFractionDigits: Number.isInteger(topBank.sharePct)
                        ? 0
                        : 1,
                      maximumFractionDigits: 1,
                    })}
                    %
                  </span>
                )}
              </div>
              <div
                className="of-limit-track is-segmented"
                aria-hidden="true"
              >
                {bankSummary.groups.map((group) => (
                  <div
                    key={group.institution}
                    className="of-share-segment"
                    style={{
                      width: `${Math.max(3, group.sharePct)}%`,
                      background: institutionTheme(group.institution).fg,
                    }}
                  />
                ))}
              </div>
            </div>
          )}
          {bankSummary.groups.length > 0 ? (
            <div className="of-inst-list">
              {bankSummary.groups.map((group) => {
                const isOpen = Boolean(expanded[group.institution]);
                const theme = institutionTheme(group.institution);
                return (
                  <div key={group.institution} className="of-inst-group">
                    <button
                      type="button"
                      className="of-inst-row"
                      aria-expanded={isOpen}
                      onClick={() =>
                        setExpanded((prev) => ({
                          ...prev,
                          [group.institution]: !prev[group.institution],
                        }))
                      }
                    >
                      <span
                        className="of-inst-badge"
                        style={{ background: theme.bg, color: theme.fg }}
                        aria-hidden="true"
                      >
                        {theme.short}
                      </span>
                      <div className="of-inst-meta">
                        <strong>{group.institution}</strong>
                        <span>
                          {group.accounts.length}{" "}
                          {group.accounts.length === 1 ? "conta" : "contas"} ·{" "}
                          {group.sharePct.toLocaleString("pt-BR", {
                            minimumFractionDigits:
                              Number.isInteger(group.sharePct) ? 0 : 1,
                            maximumFractionDigits: 1,
                          })}
                          %
                        </span>
                      </div>
                      <strong className="of-inst-amount income">
                        {money(group.totalBalance)}
                      </strong>
                      <ChevronIcon open={isOpen} />
                    </button>
                    {isOpen && (
                      <ul className="of-subaccounts">
                        {group.accounts.map((acc) => {
                          const masked = formatMaskedNumber(acc.number);
                          return (
                            <li key={acc.id}>
                              <div>
                                <span>
                                  {formatAccountSubtype(
                                    acc.subtype,
                                    "account",
                                  )}
                                </span>
                                {masked && <small>{masked}</small>}
                              </div>
                              <strong>{money(acc.balance)}</strong>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="of-card-empty">
              Nenhuma conta bancária sincronizada ainda.
            </p>
          )}
        </article>

        <article className="of-card of-card-credit">
          <div className="of-card-head">
            <div className="of-card-title">
              <CardIcon />
              <h2>
                {hasOnlyOpenCyclePending
                  ? "Cartões · Fatura atual"
                  : "Cartões · Fatura do mês"}
              </h2>
            </div>
            {nextDue ? (
              <span className={`of-due-pill is-${nextDue.status}`}>
                {nextDue.badgeLabel}
              </span>
            ) : cardBills.length > 0 &&
              monthBillsRemaining === 0 &&
              monthBillsTotal > 0 ? (
              <span className="of-due-pill is-paid">Faturas do mês pagas</span>
            ) : (
              cardBills.length > 0 && (
                <span className="of-head-pill">
                  {cardBills.length}{" "}
                  {cardBills.length === 1 ? "cartão" : "cartões"}
                </span>
              )
            )}
          </div>
          <strong
            className={
              "of-card-hero" + (monthBillsRemaining > 0 ? " expense" : "")
            }
          >
            {money(monthBillsRemaining)}
          </strong>
          {cardSummary.hasLimit && cardSummary.utilizationPct !== null && (
            <div className="of-limit-block">
              <div className="of-limit-meta">
                <span>
                  {hasAnyRealBill && totalCommittedLimit > monthBillsTotal
                    ? `${cardSummary.utilizationPct}% comprometido (${money(totalCommittedLimit)})`
                    : `${cardSummary.utilizationPct}% utilizado`}
                </span>
                <span>
                  {hasAnyRealBill && totalCommittedLimit > monthBillsTotal
                    ? `Disp.: ${money(totalAvailableLimit)} / ${money(cardSummary.totalLimit)}`
                    : `Disp.: ${money(totalAvailableLimit)} · Limite: ${money(cardSummary.totalLimit)}`}
                </span>
              </div>
              <div className="of-limit-track" aria-hidden="true">
                <div
                  className={"of-limit-fill is-" + limitLevel}
                  style={{
                    width: `${Math.min(100, Math.max(2, cardSummary.utilizationPct))}%`,
                  }}
                />
              </div>
            </div>
          )}
          {cardBills.length > 0 ? (
            <ul className="of-cards-list">
              {cardBills.map((item) => {
                const { card } = item;
                const theme = institutionTheme(card.institution);
                const masked = formatMaskedNumber(card.number);
                const isMutedAmount =
                  item.status === "zero" ||
                  item.status === "paid" ||
                  item.billAmount === 0;
                return (
                  <li key={card.id} className="of-credit-row">
                    <span
                      className="of-inst-badge"
                      style={{ background: theme.bg, color: theme.fg }}
                      aria-hidden="true"
                    >
                      {theme.short}
                    </span>
                    <div className="of-inst-meta">
                      <div className="of-credit-title-row">
                        <strong>{formatCardDisplayName(card.name)}</strong>
                        {item.status !== "open" && (
                          <span className={`of-due-pill is-${item.status}`}>
                            {item.badgeLabel}
                          </span>
                        )}
                      </div>
                      <span>
                        {card.institution}
                        {masked ? ` · ${masked}` : ""}
                        {item.hasMonthBill &&
                        item.committedBalance > item.billAmount
                          ? ` · Total c/ parcelas: ${money(item.committedBalance)}`
                          : item.availableLimit !== undefined
                            ? ` · Disp.: ${money(item.availableLimit)}`
                            : ""}
                      </span>
                    </div>
                    <strong
                      className={
                        "of-inst-amount" +
                        (isMutedAmount ? " is-muted" : " expense")
                      }
                    >
                      {money(item.billAmount)}
                    </strong>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="of-card-empty">
              Nenhum cartão de crédito sincronizado ainda.
            </p>
          )}
        </article>
      </div>

      {cardBills.length > 0 && (
        <section
          className="of-bank-bills-section"
          aria-label="Faturas por banco"
        >
          <div className="of-section-head">
            <h3>Faturas por banco</h3>
            <span>
              {cardBills.length}{" "}
              {cardBills.length === 1 ? "cartão" : "cartões"} · Total no mês:{" "}
              {money(monthBillsTotal)}
            </span>
          </div>
          <div
            className={
              "of-bank-bills-grid" +
              (cardBills.length === 1 ? " is-single" : "")
            }
          >
            {cardBills.map((item) => {
              const { card } = item;
              const theme = institutionTheme(card.institution);
              const masked = formatMaskedNumber(card.number);
              const pastBills = (card.bills ?? []).slice(0, 6);
              const isMutedAmount =
                item.status === "zero" ||
                item.status === "paid" ||
                item.billAmount === 0;
              const cardLimitLevel =
                item.utilizationPct === null
                  ? "low"
                  : item.utilizationPct >= 85
                    ? "high"
                    : item.utilizationPct >= 50
                      ? "mid"
                      : "low";
              const showExtra =
                Boolean(item.isOpenCycle) ||
                item.paidAmount > 0 ||
                (item.minimumPayment !== undefined &&
                  item.minimumPayment > 0 &&
                  item.remainingToPay > 0);
              const openCycle = openCycles[card.id];
              const filterKey = `pluggy:${card.institution}:card`;
              const isFilteringCard = activeOriginFilter === filterKey;

              return (
                <article
                  key={card.id}
                  className="of-bank-bill-card"
                  style={{ "--bank-accent": theme.fg } as CSSProperties}
                >
                  <div className="of-bank-bill-head">
                    <span
                      className="of-inst-badge"
                      style={{ background: theme.bg, color: theme.fg }}
                      aria-hidden="true"
                    >
                      {theme.short}
                    </span>
                    <div className="of-inst-meta">
                      <strong>{card.institution}</strong>
                      <span>
                        {formatCardDisplayName(card.name)}
                        {card.brand ? ` · ${card.brand}` : ""}
                        {masked ? ` · ${masked}` : ""}
                      </span>
                    </div>
                    <span className={`of-due-pill is-${item.status}`}>
                      {item.badgeLabel}
                    </span>
                  </div>

                  <div className="of-bank-bill-hero-row">
                    <div>
                      <small className="of-bank-bill-label">
                        {item.isOpenCycle
                          ? "Fatura atual (aberta)"
                          : item.hasMonthBill
                            ? "Fatura do mês"
                            : "Saldo total (c/ parcelas)"}
                      </small>
                      <strong
                        className={
                          "of-bank-bill-amount" +
                          (isMutedAmount ? " is-muted" : " expense")
                        }
                      >
                        {money(item.billAmount)}
                      </strong>
                    </div>
                    {(item.dueDate || item.closingDate) && (
                      <div className="of-bank-bill-dates">
                        {item.dueDate && (
                          <span>
                            Vencimento:{" "}
                            <strong>{formatDayMonth(item.dueDate)}</strong>
                          </span>
                        )}
                        {item.closingDate && (
                          <span>
                            Fechamento:{" "}
                            <strong>{formatDayMonth(item.closingDate)}</strong>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="of-bank-bill-metrics">
                    <div>
                      <small>Comprometido</small>
                      <strong>{money(item.committedBalance)}</strong>
                    </div>
                    {item.availableLimit !== undefined && (
                      <div>
                        <small>Disponível</small>
                        <strong
                          className={
                            item.availableLimit > 0 ? "income" : ""
                          }
                        >
                          {money(item.availableLimit)}
                        </strong>
                      </div>
                    )}
                    {card.creditLimit !== undefined &&
                      card.creditLimit > 0 && (
                        <div>
                          <small>Limite total</small>
                          <strong>{money(card.creditLimit)}</strong>
                        </div>
                      )}
                  </div>

                  {!item.isOpenCycle && openCycle && openCycle.amount > 0 && (
                    <div className="of-open-cycle">
                      <div>
                        <span>Próxima fatura (em aberto)</span>
                        <small>
                          {openCycle.count}{" "}
                          {openCycle.count === 1 ? "lançamento" : "lançamentos"}
                          {openCycle.sinceDate
                            ? ` · após ${formatDayMonth(openCycle.sinceDate)}`
                            : ""}
                        </small>
                      </div>
                      <strong>{money(openCycle.amount)}</strong>
                    </div>
                  )}

                  {showExtra && (
                    <div className="of-bank-bill-extra">
                      {item.isOpenCycle && (
                        <span>
                          {item.openCycleCount ?? 0}{" "}
                          {(item.openCycleCount ?? 0) === 1
                            ? "lançamento em aberto"
                            : "lançamentos em aberto"}
                        </span>
                      )}
                      {item.previousClosedBill && (
                        <span>
                          Última fechada
                          {item.previousClosedBill.dueDate
                            ? ` (${formatDayMonth(item.previousClosedBill.dueDate)})`
                            : ""}
                          :{" "}
                          <strong>
                            {money(item.previousClosedBill.totalAmount)}
                          </strong>
                          {item.previousClosedBill.status === "paid"
                            ? " · Paga"
                            : " · Zerada"}
                        </span>
                      )}
                      {!item.isOpenCycle && item.paidAmount > 0 && (
                        <span>
                          {item.remainingToPay === 0
                            ? "Total pago"
                            : "Já pago"}
                          :{" "}
                          <strong className="income">
                            {money(item.paidAmount)}
                          </strong>
                        </span>
                      )}
                      {item.paidAmount > 0 && item.remainingToPay > 0 && (
                        <span>
                          Restante:{" "}
                          <strong>{money(item.remainingToPay)}</strong>
                        </span>
                      )}
                      {item.minimumPayment !== undefined &&
                        item.minimumPayment > 0 &&
                        item.remainingToPay > 0 && (
                          <span>
                            Mínimo:{" "}
                            <strong>{money(item.minimumPayment)}</strong>
                          </span>
                        )}
                    </div>
                  )}

                  {card.creditLimit !== undefined && card.creditLimit > 0 && (
                    <div className="of-card-mini-limit">
                      <div className="of-limit-meta">
                        <span>
                          {item.utilizationPct ?? 0}% do limite comprometido
                        </span>
                        <span>
                          {item.futureInstallmentsBalance > 0
                            ? `Parcelas futuras: ${money(item.futureInstallmentsBalance)}`
                            : `Disp.: ${money(item.availableLimit ?? 0)}`}
                        </span>
                      </div>
                      <div className="of-limit-track" aria-hidden="true">
                        <div
                          className={"of-limit-fill is-" + cardLimitLevel}
                          style={{
                            width: `${Math.min(100, Math.max(2, item.utilizationPct ?? 0))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="of-bank-bill-foot">
                    {pastBills.length > 1 ? (
                      <details className="of-past-bills">
                        <summary>
                          Histórico de faturas ({pastBills.length})
                        </summary>
                        <ul>
                          {pastBills.map((b) => {
                            const isPaid =
                              b.totalAmount > 0 &&
                              (b.paidAmount ?? 0) >= b.totalAmount;
                            return (
                              <li key={b.id}>
                                <span>
                                  Venc. {formatDateShort(b.dueDate)}
                                  {isPaid ? " · Paga" : ""}
                                </span>
                                <strong>{money(b.totalAmount)}</strong>
                              </li>
                            );
                          })}
                        </ul>
                      </details>
                    ) : (
                      <p className="of-past-bills-empty">
                        Sem histórico anterior retornado pelo banco
                      </p>
                    )}
                    {onFilterOrigin && (
                      <button
                        type="button"
                        className={
                          "of-card-filter-btn" +
                          (isFilteringCard ? " is-active" : "")
                        }
                        onClick={() =>
                          onFilterOrigin(isFilteringCard ? "" : filterKey)
                        }
                      >
                        {isFilteringCard
                          ? "Filtrando este cartão ×"
                          : "Ver compras no extrato"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <div className="of-cashflow-strip" aria-label={`Resumo de ${monthLabel}`}>
        <article>
          <span>Entradas em {monthLabel}</span>
          <strong className="income">{money(summary.income)}</strong>
          {summary.plannedIncome > 0 && (
            <small>+ {money(summary.plannedIncome)} previstas</small>
          )}
        </article>
        <article>
          <span>Gastos em {monthLabel}</span>
          <strong>{money(summary.expense)}</strong>
          {summary.plannedExpense > 0 && (
            <small>+ {money(summary.plannedExpense)} previstos</small>
          )}
        </article>
        <article>
          <span>Resultado do mês</span>
          <strong className={net < 0 ? "expense" : net > 0 ? "income" : ""}>
            {money(net)}
          </strong>
          <small>Entradas menos gastos realizados</small>
        </article>
      </div>
    </div>
  );
}
