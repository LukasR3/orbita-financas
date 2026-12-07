"use client";
import { useState } from "react";
import { money, type Ledger } from "@/lib/finance";
import {
  formatAccountSubtype,
  formatMaskedNumber,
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

export function OpenFinancePanel({
  data,
  today,
  busy,
  status,
  statusError = "",
  syncing,
  syncError,
  lastSummary,
  onRefreshStatus,
  onSync,
}: {
  data: Ledger;
  today: string;
  busy: boolean;
  status: PluggyStatusResponse | null;
  statusError?: string;
  syncing: boolean;
  syncError: string;
  lastSummary: string;
  onRefreshStatus: () => Promise<void>;
  onSync: (dateFrom: string) => Promise<void>;
}) {
  const [dateFrom, setDateFrom] = useState(
    () =>
      data.openFinance?.syncFrom ??
      status?.defaultSyncFrom ??
      shiftDaysISO(today, -30),
  );
  const [copied, setCopied] = useState(false);
  const [checking, setChecking] = useState(false);

  const accounts = data.openFinance?.accounts ?? [];
  const lastSyncedAt = data.openFinance?.lastSyncedAt;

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
            <span>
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

          {accounts.length > 0 ? (
            <div className="of-accounts">
              <h3>Contas e cartões encontrados</h3>
              <ul>
                {accounts.map((acc) => {
                  const masked = formatMaskedNumber(acc.number);
                  const subtitle = `${acc.institution} · ${formatAccountSubtype(acc.subtype, acc.format)}${masked ? " · " + masked : ""}`;
                  return (
                    <li key={acc.id} className="of-account-row">
                      <div>
                        <strong>
                          {acc.format === "card" ? acc.name : acc.institution}
                        </strong>
                        <span>{subtitle}</span>
                      </div>
                      <strong>{money(acc.balance)}</strong>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <p className="form-hint">
              Credenciais detectadas. Escolha a data inicial abaixo e clique em{" "}
              <strong>Sincronizar agora</strong> para buscar seus lançamentos.
            </p>
          )}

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
            A sincronização automática roda ao abrir o Órbita (intervalo mínimo
            de 15 minutos). Transações já sincronizadas ou excluídas por você
            não são duplicadas.
          </p>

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
