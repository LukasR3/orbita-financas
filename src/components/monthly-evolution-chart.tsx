"use client";

import { useState } from "react";
import { money } from "@/lib/finance";

export type MonthlyEvolutionDatum = {
  month: string;
  income: number;
  plannedIncome: number;
  expense: number;
  plannedExpense: number;
};

function compactNet(cents: number): string {
  if (cents === 0) return "—";
  const sign = cents > 0 ? "+" : "-";
  const absReais = Math.abs(cents) / 100;
  if (absReais < 1000) return `${sign}${Math.round(absReais)}`;
  if (absReais < 1_000_000) {
    const formatted = (absReais / 1000)
      .toFixed(1)
      .replace(/\.0$/, "")
      .replace(".", ",");
    return `${sign}${formatted}k`;
  }
  const formatted = (absReais / 1_000_000)
    .toFixed(1)
    .replace(/\.0$/, "")
    .replace(".", ",");
  return `${sign}${formatted}M`;
}

function signedMoney(cents: number): string {
  if (cents > 0) return `+${money(cents)}`;
  return money(cents);
}

function fullMonthLabel(m: string): string {
  const label = new Date(m + "-02T12:00:00").toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function shortMonth(m: string): string {
  return new Date(m + "-02T12:00:00")
    .toLocaleDateString("pt-BR", { month: "short" })
    .replace(".", "");
}

export function MonthlyEvolutionChart({
  stats,
  futureStats,
  activeMonth,
  mode,
}: {
  stats: MonthlyEvolutionDatum[];
  futureStats?: MonthlyEvolutionDatum[];
  activeMonth: string;
  mode: "overview" | "transactions";
}) {
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);
  const [pinnedMonth, setPinnedMonth] = useState<string | null>(null);
  const [horizon, setHorizon] = useState<"past" | "future">("past");

  const hasFuture = mode === "overview" && Boolean(futureStats?.length);
  const activeHorizon = hasFuture ? horizon : "past";
  const visibleStats =
    activeHorizon === "future" && futureStats ? futureStats : stats;

  const inspectedMonth = hoveredMonth ?? pinnedMonth ?? activeMonth;
  const inspected =
    visibleStats.find((s) => s.month === inspectedMonth) ??
    (activeHorizon === "future"
      ? visibleStats[0]
      : visibleStats[visibleStats.length - 1]);
  const isInteracting = Boolean(hoveredMonth || pinnedMonth);
  const tooltipMonth = hoveredMonth ?? pinnedMonth;

  const max = Math.max(
    1,
    ...visibleStats.flatMap((s) => [
      s.income + s.plannedIncome,
      s.expense + s.plannedExpense,
    ]),
  );

  const inLabel = mode === "overview" ? "Entradas" : "Rendas";
  const outLabel = mode === "overview" ? "Despesas" : "Gastos";
  const netLabel = mode === "overview" ? "Sobra" : "Resultado";

  const inspectedIn = inspected
    ? inspected.income + inspected.plannedIncome
    : 0;
  const inspectedOut = inspected
    ? inspected.expense + inspected.plannedExpense
    : 0;
  const inspectedNet = inspectedIn - inspectedOut;
  const inspectedNetClass =
    inspectedNet > 0 ? "is-pos" : inspectedNet < 0 ? "is-neg" : "is-zero";

  const totalIn6m = visibleStats.reduce(
    (sum, s) => sum + s.income + s.plannedIncome,
    0,
  );
  const totalOut6m = visibleStats.reduce(
    (sum, s) => sum + s.expense + s.plannedExpense,
    0,
  );
  const totalNet6m = totalIn6m - totalOut6m;
  const totalNet6mClass =
    totalNet6m > 0 ? "is-pos" : totalNet6m < 0 ? "is-neg" : "is-zero";

  return (
    <article className="chart-panel evo-panel">
      <div className="section-heading evo-head">
        <div>
          <h2>
            {mode === "overview"
              ? "Evolução mensal"
              : "Pontuais ao longo dos meses"}
          </h2>
          <p>
            {mode === "overview"
              ? activeHorizon === "future"
                ? "Projeção de entradas e despesas · próximos 6 meses"
                : "Entradas e despesas mensais · últimos 6 meses"
              : "Entradas e despesas · últimos 6 meses"}
          </p>
        </div>
        <div className="evo-head-controls">
          {hasFuture && (
            <div
              className="segmented-control"
              role="group"
              aria-label="Horizonte do gráfico"
            >
              <button
                type="button"
                aria-pressed={activeHorizon === "past"}
                onClick={() => {
                  setHorizon("past");
                  setHoveredMonth(null);
                  setPinnedMonth(null);
                }}
              >
                Últimos 6m
              </button>
              <button
                type="button"
                aria-pressed={activeHorizon === "future"}
                onClick={() => {
                  setHorizon("future");
                  setHoveredMonth(null);
                  setPinnedMonth(null);
                }}
              >
                Próximos 6m
              </button>
            </div>
          )}
          <div className="evo-legend">
            <span>
              <i className="income-bg" />
              {inLabel}
            </span>
            <span>
              <i className="purple-bg" />
              {outLabel}
            </span>
          </div>
        </div>
      </div>

      {inspected && (
        <div className="evo-strip" aria-live="polite">
          <span
            className={
              "evo-strip-month" +
              (inspected.month !== activeMonth ? " is-preview" : "")
            }
          >
            {fullMonthLabel(inspected.month)}
          </span>
          <div className="evo-strip-metrics">
            <span className="evo-metric">
              <small>{inLabel}</small>
              <strong className="income">{money(inspectedIn)}</strong>
            </span>
            <span className="evo-metric">
              <small>{outLabel}</small>
              <strong>{money(inspectedOut)}</strong>
            </span>
            <span className="evo-metric">
              <small>{netLabel}</small>
              <strong className={inspectedNetClass}>
                {signedMoney(inspectedNet)}
              </strong>
            </span>
          </div>
        </div>
      )}

      <div
        className="evo-stage"
        role="region"
        aria-label={`Gráfico de evolução mensal: ${inLabel}, ${outLabel} e ${netLabel.toLowerCase()} dos últimos 6 meses`}
      >
        <div className="evo-grid-lines" aria-hidden="true">
          <span />
          <span />
        </div>

        <div
          className="evo-bars-grid"
          data-interacting={isInteracting ? "true" : "false"}
        >
          {visibleStats.map((s, idx) => {
            const totalIn = s.income + s.plannedIncome;
            const totalOut = s.expense + s.plannedExpense;
            const net = totalIn - totalOut;
            const isActive = tooltipMonth === s.month;
            const isCurrent = s.month === activeMonth;
            const netState = net > 0 ? "is-pos" : net < 0 ? "is-neg" : "is-zero";
            const alignClass =
              idx < Math.ceil(visibleStats.length / 2)
                ? "is-side-right"
                : "is-side-left";

            return (
              <div key={s.month} className="evo-col-wrap">
                {isActive && (
                  <div className={`evo-tooltip ${alignClass}`} role="status">
                    <div className="evo-tooltip-head">
                      <strong>{fullMonthLabel(s.month)}</strong>
                    </div>
                    <div className="evo-tooltip-row">
                      <span>
                        <i className="income-bg" />
                        {inLabel}
                      </span>
                      <strong>{money(totalIn)}</strong>
                    </div>
                    <div className="evo-tooltip-row">
                      <span>
                        <i className="purple-bg" />
                        {outLabel}
                      </span>
                      <strong>{money(totalOut)}</strong>
                    </div>
                    {mode === "transactions" &&
                      (s.plannedIncome > 0 || s.plannedExpense > 0) && (
                        <div className="evo-tooltip-sub">
                          <span>Previstos</span>
                          <span>
                            +{money(s.plannedIncome)} / −
                            {money(s.plannedExpense)}
                          </span>
                        </div>
                      )}
                    <div className="evo-tooltip-divider" />
                    <div className={`evo-tooltip-row evo-tooltip-net ${netState}`}>
                      <span>{netLabel}</span>
                      <strong>{signedMoney(net)}</strong>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className={
                    "evo-col" +
                    (isCurrent ? " is-current" : "") +
                    (isActive ? " is-active" : "")
                  }
                  aria-pressed={pinnedMonth === s.month}
                  aria-label={`${fullMonthLabel(s.month)}: ${inLabel.toLowerCase()} ${money(totalIn)}, ${outLabel.toLowerCase()} ${money(totalOut)}, ${netLabel.toLowerCase()} ${signedMoney(net)}`}
                  onMouseEnter={() => setHoveredMonth(s.month)}
                  onMouseLeave={() => setHoveredMonth(null)}
                  onFocus={() => setHoveredMonth(s.month)}
                  onBlur={() => setHoveredMonth(null)}
                  onClick={() =>
                    setPinnedMonth((prev) =>
                      prev === s.month ? null : s.month,
                    )
                  }
                >
                  <span className="evo-bar-track">
                    {(["income", "expense"] as const).map((t) => {
                      const actual = t === "income" ? s.income : s.expense;
                      const planned =
                        t === "income" ? s.plannedIncome : s.plannedExpense;
                      const heightPct = Math.max(
                        0,
                        ((actual + planned) / max) * 100,
                      );
                      return (
                        <span
                          key={t}
                          className={`evo-bar is-${t}`}
                          style={{ height: `${heightPct}%` }}
                        >
                          {mode !== "overview" && (
                            <span
                              className="bar-planned"
                              style={{
                                height: `${(planned / (actual + planned || 1)) * 100}%`,
                              }}
                            />
                          )}
                        </span>
                      );
                    })}
                  </span>
                  <span className="evo-col-foot">
                    <span className="evo-month">{shortMonth(s.month)}</span>
                    <span className={`evo-net ${netState}`}>
                      {compactNet(net)}
                    </span>
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {(totalIn6m > 0 || totalOut6m > 0) && (
        <div className="evo-period-foot">
          <span className="evo-period-label">
            {activeHorizon === "future" ? "Projeção (6m)" : "Acumulado (6m)"}
          </span>
          <div className="evo-period-metrics">
            <span>
              <small>{inLabel}</small>
              <strong className="income">{money(totalIn6m)}</strong>
            </span>
            <span>
              <small>{outLabel}</small>
              <strong>{money(totalOut6m)}</strong>
            </span>
            <span>
              <small>{netLabel}</small>
              <strong className={totalNet6mClass}>
                {signedMoney(totalNet6m)}
              </strong>
            </span>
          </div>
        </div>
      )}

      <p className="evo-hint">
        Passe o mouse ou toque em um mês para detalhar
        {mode !== "overview" ? " · Trechos claros: previstos" : ""}
      </p>
    </article>
  );
}
