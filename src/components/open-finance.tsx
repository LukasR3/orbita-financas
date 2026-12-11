"use client";
import { useState } from "react";
import { money, type Ledger } from "@/lib/finance";
import {
  formatAccountSubtype,
  formatCardDisplayName,
  formatMaskedNumber,
  institutionTheme,
  summarizeOpenFinanceOverview,
  type PluggyStatusResponse,
} from "@/lib/open-finance";
import { Calendar } from "./controls";

const ENV_TEMPLATE = `PLUGGY_CLIENT_ID=seu_client_id
PLUGGY_CLIENT_SECRET=seu_client_secret
PLUGGY_ITEM_IDS=seu_item_id_meu_pluggy`;

function shiftDaysISO(dateISO: string, days: number): string {
  const date = new Date(dateISO + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function formatDateShort(dateISO: string): string {
  return `${dateISO.slice(8, 10)}/${dateISO.slice(5, 7)}/${dateISO.slice(0, 4)}`;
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

export function OpenFinancePanel({
  data,
  today,
  month,
  busy,
  status,
  statusError = "",
  syncing,
  syncError,
  lastSummary,
  onRefreshStatus,
  onSync,
  onSaveOwnerName,
}: {
  data: Ledger;
  today: string;
  month?: string;
  busy: boolean;
  status: PluggyStatusResponse | null;
  statusError?: string;
  syncing: boolean;
  syncError: string;
  lastSummary: string;
  onRefreshStatus: () => Promise<void>;
  onSync: (dateFrom: string) => Promise<void>;
  onSaveOwnerName?: (ownerName: string) => Promise<void>;
}) {
  const [dateFrom, setDateFrom] = useState(
    () =>
      data.openFinance?.syncFrom ??
      status?.defaultSyncFrom ??
      shiftDaysISO(today, -30),
  );
  const [ownerName, setOwnerName] = useState(
    () => data.openFinance?.ownerName ?? "",
  );
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);
  const [expandedBanks, setExpandedBanks] = useState<Record<string, boolean>>(
    {},
  );

  const accounts = data.openFinance?.accounts ?? [];
  const lastSyncedAt = data.openFinance?.lastSyncedAt;
  const bankUpdatedAt =
    data.openFinance?.bankUpdatedAt ??
    accounts
      .map((acc) => acc.lastUpdatedAt)
      .filter(
        (ts): ts is string =>
          typeof ts === "string" && Number.isFinite(Date.parse(ts)),
      )
      .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const nextAutoSyncAt = data.openFinance?.nextAutoSyncAt;
  const isMeuPluggy = Boolean(data.openFinance?.isMeuPluggy);
  const resolvedMonth = month ?? today.slice(0, 7);
  const overview = summarizeOpenFinanceOverview(
    accounts,
    resolvedMonth,
    today,
    data.entries,
  );
  const {
    bankSummary,
    cardSummary,
    cardBills,
    monthBillsRemaining,
    netAfterCards,
    nextDue,
  } = overview;

  async function copyEnv() {
    try {
      await navigator.clipboard.writeText(ENV_TEMPLATE);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <section className="of-panel">
      {!status ? (
        statusError ? (
          <div className="of-setup">
            <p className="error" role="alert">
              {statusError}
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                className="primary"
                disabled={checking}
                onClick={async () => {
                  setChecking(true);
                  try {
                    await onRefreshStatus();
                  } finally {
                    setChecking(false);
                  }
                }}
              >
                {checking ? "Verificando…" : "Tentar novamente"}
              </button>
            </div>
          </div>
        ) : (
          <p role="status">Verificando configuração do Open Finance…</p>
        )
      ) : !status.configured ? (
        <div className="of-setup">
          <p className="of-intro">
            Conecte suas contas do <strong>Nubank</strong> e{" "}
            <strong>Bradesco</strong> via <strong>Meu Pluggy</strong> para
            puxar gastos e entradas automaticamente.
          </p>
          <ol className="of-steps">
            <li>
              Acesse{" "}
              <a
                href="https://meu.pluggy.ai"
                target="_blank"
                rel="noreferrer"
              >
                meu.pluggy.ai
              </a>{" "}
              e conecte suas contas do Nubank e do Bradesco pelo Open Finance.
            </li>
            <li>
              Entre em{" "}
              <a
                href="https://dashboard.pluggy.ai"
                target="_blank"
                rel="noreferrer"
              >
                dashboard.pluggy.ai
              </a>{" "}
              com o mesmo e-mail, crie uma aplicação com o conector{" "}
              <strong>MeuPluggy</strong> e gere seu <code>Client ID</code> e{" "}
              <code>Client Secret</code>{" "}
              <span className="muted">
                (o aviso de 15 dias não se aplica ao uso pessoal)
              </span>
              .
            </li>
            <li>
              Copie o <code>Item ID</code> da sua conexão na lista de itens do
              painel.
            </li>
            <li>
              Crie o arquivo <code>.env.local</code> na raiz do projeto com as
              chaves abaixo e reinicie o servidor (<code>npm run dev</code>).
            </li>
          </ol>
          <div className="of-env-block">
            <pre>{ENV_TEMPLATE}</pre>
            <button type="button" onClick={copyEnv}>
              {copied ? "Copiado!" : "Copiar modelo .env.local"}
            </button>
          </div>
          {status.missing.length > 0 && (
            <p className="form-hint">
              Variáveis ainda ausentes no servidor:{" "}
              <code>{status.missing.join(", ")}</code>
            </p>
          )}
          <div className="dialog-actions">
            <button
              type="button"
              className="primary"
              disabled={checking}
              onClick={async () => {
                setChecking(true);
                try {
                  await onRefreshStatus();
                } finally {
                  setChecking(false);
                }
              }}
            >
              {checking ? "Verificando…" : "Verificar configuração"}
            </button>
          </div>
        </div>
      ) : (
        <div className="of-connected">
          <div className="of-summary-bar">
            <span className="of-conn-pill">
              <i aria-hidden="true" />
              {status.itemCount}{" "}
              {status.itemCount === 1
                ? "conexão configurada"
                : "conexões configuradas"}
            </span>
            <span className="muted">
              {lastSyncedAt
                ? `Última sincronização: ${new Date(lastSyncedAt).toLocaleString("pt-BR")}`
                : "Ainda não sincronizado"}
            </span>
          </div>

          {(bankUpdatedAt || isMeuPluggy) && (
            <div className="of-freshness-note">
              {bankUpdatedAt && (
                <span>
                  Dados do banco:{" "}
                  <strong>
                    {new Date(bankUpdatedAt).toLocaleDateString("pt-BR", {
                      day: "2-digit",
                      month: "2-digit",
                    })}{" "}
                    às{" "}
                    {new Date(bankUpdatedAt).toLocaleTimeString("pt-BR", {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </strong>
                  {nextAutoSyncAt &&
                    ` · Próxima automática: ${new Date(nextAutoSyncAt).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${new Date(nextAutoSyncAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}`}
                </span>
              )}
              {isMeuPluggy && (
                <span>
                  No conector Meu Pluggy os bancos atualizam automaticamente a
                  cada 24h (a API não força atualização em tempo real).{" "}
                  <a
                    href="https://meu.pluggy.ai"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Abrir Meu Pluggy
                  </a>
                </span>
              )}
            </div>
          )}

          {accounts.length > 0 ? (
            <>
              <div className="of-modal-kpis">
                <article>
                  <span>Em conta</span>
                  <strong className="income">
                    {money(bankSummary.totalBalance)}
                  </strong>
                  <small>
                    {bankSummary.groups.length}{" "}
                    {bankSummary.groups.length === 1 ? "banco" : "bancos"}
                  </small>
                </article>
                <article>
                  <span>Faturas do mês</span>
                  <strong className={monthBillsRemaining > 0 ? "expense" : ""}>
                    {money(monthBillsRemaining)}
                  </strong>
                  <small>
                    {nextDue
                      ? `Próx.: ${nextDue.dueDate!.slice(8, 10)}/${nextDue.dueDate!.slice(5, 7)} (${nextDue.card.institution})`
                      : `${cardSummary.cards.length} ${cardSummary.cards.length === 1 ? "cartão" : "cartões"}`}
                  </small>
                </article>
                <article>
                  <span>Saldo após faturas</span>
                  <strong className={netAfterCards >= 0 ? "income" : "expense"}>
                    {money(netAfterCards)}
                  </strong>
                  <small>Contas menos faturas do mês</small>
                </article>
              </div>

              {cardBills.length > 0 && (
                <div className="of-modal-section">
                  <div className="of-section-head">
                    <h3>Faturas e cartões</h3>
                    {cardSummary.hasLimit && (
                      <span>
                        Disponível:{" "}
                        {money(overview.totalAvailableLimit)} de{" "}
                        {money(cardSummary.totalLimit)}
                      </span>
                    )}
                  </div>
                  <ul className="of-bill-list">
                    {cardBills.map((item) => {
                      const { card } = item;
                      const theme = institutionTheme(card.institution);
                      const masked = formatMaskedNumber(card.number);
                      const limitLevel =
                        item.utilizationPct === null
                          ? "low"
                          : item.utilizationPct >= 85
                            ? "high"
                            : item.utilizationPct >= 50
                              ? "mid"
                              : "low";
                      const pastBills = (card.bills ?? []).slice(0, 4);

                      return (
                        <li key={card.id} className="of-bill-card">
                          <div className="of-bill-top">
                            <span
                              className="of-inst-badge"
                              style={{ background: theme.bg, color: theme.fg }}
                              aria-hidden="true"
                            >
                              {theme.short}
                            </span>
                            <div className="of-inst-meta">
                              <strong>{formatCardDisplayName(card.name)}</strong>
                              <span>
                                {card.institution}
                                {card.brand ? ` · ${card.brand}` : ""}
                                {masked ? ` · ${masked}` : ""}
                              </span>
                            </div>
                            <span
                              className={`of-due-pill is-${item.status}`}
                            >
                              {item.badgeLabel}
                            </span>
                          </div>

                          <div className="of-bill-amounts">
                            <div>
                              <small>
                                {item.isOpenCycle
                                  ? "Fatura atual (aberta)"
                                  : item.hasMonthBill
                                    ? "Fatura do mês"
                                    : "Saldo total (c/ parcelas)"}
                              </small>
                              <strong
                                className={
                                  item.billAmount > 0 ? "expense" : "is-muted"
                                }
                              >
                                {money(item.billAmount)}
                              </strong>
                            </div>
                            {item.hasMonthBill &&
                              item.committedBalance > item.billAmount && (
                                <div>
                                  <small>Comprometido (c/ parcelas)</small>
                                  <strong>{money(item.committedBalance)}</strong>
                                </div>
                              )}
                            {item.closingDate && (
                              <div>
                                <small>Fechamento</small>
                                <strong>
                                  {item.closingDate.slice(8, 10)}/
                                  {item.closingDate.slice(5, 7)}
                                </strong>
                              </div>
                            )}
                            {item.paidAmount > 0 && (
                              <div>
                                <small>
                                  {item.remainingToPay === 0
                                    ? "Total pago"
                                    : "Já pago"}
                                </small>
                                <strong className="income">
                                  {money(item.paidAmount)}
                                </strong>
                              </div>
                            )}
                            {item.paidAmount > 0 &&
                              item.remainingToPay > 0 && (
                                <div>
                                  <small>Restante a pagar</small>
                                  <strong>{money(item.remainingToPay)}</strong>
                                </div>
                              )}
                            {item.minimumPayment !== undefined &&
                              item.minimumPayment > 0 &&
                              item.remainingToPay > 0 && (
                                <div>
                                  <small>Mínimo</small>
                                  <strong>{money(item.minimumPayment)}</strong>
                                </div>
                              )}
                            {item.previousClosedBill && (
                              <div>
                                <small>
                                  Última fechada
                                  {item.previousClosedBill.dueDate
                                    ? ` (${item.previousClosedBill.dueDate.slice(8, 10)}/${item.previousClosedBill.dueDate.slice(5, 7)})`
                                    : ""}
                                </small>
                                <strong>
                                  {money(item.previousClosedBill.totalAmount)}
                                  {item.previousClosedBill.status === "paid"
                                    ? " · Paga"
                                    : ""}
                                </strong>
                              </div>
                            )}
                          </div>

                          {card.creditLimit !== undefined &&
                            card.creditLimit > 0 && (
                              <div className="of-card-mini-limit">
                                <div className="of-limit-meta">
                                  <span>
                                    {item.utilizationPct ?? 0}% do limite comprometido
                                  </span>
                                  <span>
                                    Disp.:{" "}
                                    {money(item.availableLimit ?? 0)} /{" "}
                                    {money(card.creditLimit)}
                                  </span>
                                </div>
                                <div
                                  className="of-limit-track"
                                  aria-hidden="true"
                                >
                                  <div
                                    className={"of-limit-fill is-" + limitLevel}
                                    style={{
                                      width: `${Math.min(100, Math.max(2, item.utilizationPct ?? 0))}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            )}

                          {pastBills.length > 1 && (
                            <details className="of-past-bills">
                              <summary>
                                Faturas recentes ({pastBills.length})
                              </summary>
                              <ul>
                                {pastBills.map((b) => (
                                  <li key={b.id}>
                                    <span>
                                      Venc. {formatDateShort(b.dueDate)}
                                    </span>
                                    <strong>{money(b.totalAmount)}</strong>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {bankSummary.groups.length > 0 && (
                <div className="of-modal-section">
                  <div className="of-section-head">
                    <h3>Contas bancárias</h3>
                    <span>{money(bankSummary.totalBalance)}</span>
                  </div>
                  <div className="of-inst-list of-modal-banks">
                    {bankSummary.groups.map((group) => {
                      const isOpen = Boolean(expandedBanks[group.institution]);
                      const theme = institutionTheme(group.institution);
                      return (
                        <div key={group.institution} className="of-inst-group">
                          <button
                            type="button"
                            className="of-inst-row"
                            aria-expanded={isOpen}
                            onClick={() =>
                              setExpandedBanks((prev) => ({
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
                                {group.accounts.length === 1
                                  ? "conta"
                                  : "contas"}{" "}
                                ·{" "}
                                {group.sharePct.toLocaleString("pt-BR", {
                                  minimumFractionDigits: Number.isInteger(
                                    group.sharePct,
                                  )
                                    ? 0
                                    : 1,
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
                </div>
              )}
            </>
          ) : (
            <p className="form-hint">
              Credenciais detectadas. Escolha a data inicial abaixo e clique em{" "}
              <strong>Sincronizar agora</strong> para buscar seus lançamentos,
              saldos e vencimentos de faturas.
            </p>
          )}

          <div className="of-sync-footer">
            <div className="of-sync-controls">
              <label>
                Sincronizar a partir de
                <Calendar
                  label="Sincronizar a partir de"
                  mode="date"
                  value={dateFrom}
                  onChange={setDateFrom}
                />
              </label>
              <button
                type="button"
                className="primary"
                disabled={busy || syncing}
                onClick={() => void onSync(dateFrom)}
              >
                {syncing ? "Sincronizando…" : "Sincronizar agora"}
              </button>
            </div>
            <p className="form-hint">
              A sincronização automática roda ao abrir o Órbita (a cada 15 min)
              sem duplicar transações já importadas ou excluídas.
            </p>
            {onSaveOwnerName && (
              <div className="of-owner-rule">
                <label>
                  Nome do titular p/ PIX próprio (opcional)
                  <input
                    type="text"
                    placeholder="Ex.: Lucas Rosa da Silva"
                    maxLength={120}
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                  />
                </label>
                <button
                  type="button"
                  disabled={busy || syncing}
                  onClick={() => void onSaveOwnerName(ownerName)}
                >
                  Aplicar
                </button>
              </div>
            )}
          </div>

          {syncError && (
            <p className="error" role="alert">
              {syncError}
            </p>
          )}
          {lastSummary && !syncError && (
            <p className="notice" role="status">
              {lastSummary}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
