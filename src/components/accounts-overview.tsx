"use client";
import { useState } from "react";
import { money, type OpenFinanceAccount } from "@/lib/finance";
import {
  formatAccountSubtype,
  formatMaskedNumber,
  groupBankAccounts,
  institutionTheme,
  summarizeCreditCards,
} from "@/lib/open-finance";

type CashflowSummary = {
  income: number;
  expense: number;
  plannedIncome: number;
  plannedExpense: number;
};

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
  lastSyncedAt,
  summary,
  monthLabel,
}: {
  accounts: OpenFinanceAccount[];
  lastSyncedAt?: string;
  summary: CashflowSummary;
  monthLabel: string;
}) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const bankSummary = groupBankAccounts(accounts);
  const cardSummary = summarizeCreditCards(accounts);
  const net = summary.income - summary.expense;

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
            {lastSyncedAt && (
              <span className="of-sync-time">
                {new Date(lastSyncedAt).toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            )}
          </div>
          <strong className="balance-number">
            {money(bankSummary.totalBalance)}
          </strong>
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
              <h2>Cartões de crédito</h2>
            </div>
          </div>
          <strong className="of-card-hero expense">
            {money(cardSummary.totalBalance)}
          </strong>
          {cardSummary.hasLimit && cardSummary.utilizationPct !== null && (
            <div className="of-limit-block">
              <div className="of-limit-meta">
                <span>{cardSummary.utilizationPct}% utilizado</span>
                <span>Limite: {money(cardSummary.totalLimit)}</span>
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
          {cardSummary.cards.length > 0 ? (
            <ul className="of-cards-list">
              {cardSummary.cards.map((card) => {
                const theme = institutionTheme(card.institution);
                const masked = formatMaskedNumber(card.number);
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
                      <strong>{card.name}</strong>
                      <span>
                        {card.institution}
                        {masked ? ` · ${masked}` : ""}
                      </span>
                    </div>
                    <strong className="of-inst-amount expense">
                      {money(card.balance)}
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
