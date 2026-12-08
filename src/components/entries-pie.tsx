"use client";

import { useState } from "react";
import { entryKind, money, type Category, type Occurrence } from "@/lib/finance";

const palette = {
  income: [
    "#51d2a5",
    "#66b9d1",
    "#a9d76d",
    "#42aaa0",
    "#d0d96c",
    "#7bd1c2",
    "#75b88c",
    "#b6d9a0",
    "#4c9683",
    "#a0d8ce",
  ],
  expense: [
    "#c39aff",
    "#e38fd1",
    "#9274e8",
    "#71b6ed",
    "#e5a274",
    "#b780df",
    "#ed829e",
    "#71c8bd",
    "#e7c15e",
    "#9882d2",
  ],
};

type Slice = {
  key: string;
  label: string;
  amount: number;
  count: number;
  color: string;
  start: number;
  end: number;
  share: number;
  pctLabel: string;
};

const DONUT_RADIUS = 60;
const DONUT_CIRCUMFERENCE = 2 * Math.PI * DONUT_RADIUS;

function buildSlices(
  items: Occurrence[],
  colors: string[],
  categories: Category[],
  groupBy: "category" | "item",
): { total: number; slices: Slice[] } {
  const raw =
    groupBy === "category"
      ? Array.from(
          items
            .reduce((map, item) => {
              const current = map.get(item.category) ?? {
                amount: 0,
                count: 0,
              };
              map.set(item.category, {
                amount: current.amount + item.amount,
                count: current.count + 1,
              });
              return map;
            }, new Map<string, { amount: number; count: number }>())
            .entries(),
        ).map(([name, info]) => ({
          key: name,
          label: name,
          amount: info.amount,
          count: info.count,
          categoryColor: categories.find((c) => c.name === name)?.color,
        }))
      : items.map((item) => ({
          key: item.key,
          label: item.description,
          amount: item.amount,
          count: 1,
          categoryColor: undefined as string | undefined,
        }));

  raw.sort(
    (a, b) => b.amount - a.amount || a.label.localeCompare(b.label, "pt-BR"),
  );
  const total = raw.reduce((sum, item) => sum + item.amount, 0);
  const slices: Slice[] = [];
  for (const [index, entry] of raw.entries()) {
    const start = slices.at(-1)?.end ?? 0;
    const share = total > 0 ? (entry.amount / total) * 100 : 0;
    const pct = total > 0 ? Math.round(share) : 0;
    slices.push({
      key: entry.key,
      label: entry.label,
      amount: entry.amount,
      count: entry.count,
      color: entry.categoryColor ?? colors[index % colors.length],
      start,
      end: start + share,
      share,
      pctLabel: pct === 0 && entry.amount > 0 ? "<1%" : `${pct}%`,
    });
  }
  return { total, slices };
}

function Distribution({
  title,
  items,
  colors,
  categories,
  groupBy,
}: {
  title: string;
  items: Occurrence[];
  colors: string[];
  categories: Category[];
  groupBy: "category" | "item";
}) {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);

  const { total, slices } = buildSlices(items, colors, categories, groupBy);
  const activeKey = hoveredKey ?? pinnedKey;
  const activeSlice =
    (activeKey ? slices.find((s) => s.key === activeKey) : null) ?? null;

  const idleUnitLabel =
    groupBy === "category"
      ? slices.length === 1
        ? "categoria"
        : "categorias"
      : slices.length === 1
        ? "item"
        : "itens";

  return (
    <section className="pie-group">
      <div className="pie-group-head">
        <h3>{title}</h3>
        <strong className="pie-total">{money(total)}</strong>
      </div>
      {total > 0 ? (
        <>
          <div className="pie-donut-wrap">
            <svg
              viewBox="0 0 160 160"
              className="pie-svg"
              role="img"
              aria-label={`${title}: ${money(total)} distribuídos entre ${slices.length} ${groupBy === "category" ? "categorias" : "lançamentos"}.`}
            >
              <circle
                cx="80"
                cy="80"
                r={DONUT_RADIUS}
                fill="none"
                stroke="rgba(255, 255, 255, 0.045)"
                strokeWidth="17"
              />
              <g transform="rotate(-90 80 80)">
                {slices.map((slice) => {
                  const segLen = (slice.share / 100) * DONUT_CIRCUMFERENCE;
                  const gap =
                    slices.length > 1 ? Math.min(3.5, segLen * 0.25) : 0;
                  const visibleLen =
                    slices.length > 1
                      ? Math.max(2.2, segLen - gap)
                      : DONUT_CIRCUMFERENCE;
                  const offset =
                    slices.length > 1
                      ? -((slice.start / 100) * DONUT_CIRCUMFERENCE) - gap / 2
                      : 0;
                  const isActive = activeSlice?.key === slice.key;
                  const isDimmed = Boolean(activeSlice && !isActive);

                  return (
                    <circle
                      key={slice.key}
                      cx="80"
                      cy="80"
                      r={DONUT_RADIUS}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isActive ? 22 : 17}
                      strokeDasharray={`${visibleLen} ${Math.max(0, DONUT_CIRCUMFERENCE - visibleLen)}`}
                      strokeDashoffset={offset}
                      strokeLinecap={slices.length > 1 ? "butt" : "round"}
                      className={
                        "pie-slice" +
                        (isActive ? " is-active" : "") +
                        (isDimmed ? " is-dimmed" : "")
                      }
                      style={{
                        opacity: isDimmed ? 0.28 : 1,
                        filter: isActive
                          ? `drop-shadow(0 0 8px ${slice.color}88)`
                          : undefined,
                      }}
                      onMouseEnter={() => setHoveredKey(slice.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      onClick={() =>
                        setPinnedKey((prev) =>
                          prev === slice.key ? null : slice.key,
                        )
                      }
                    />
                  );
                })}
              </g>
            </svg>

            <div className="pie-center" aria-live="polite">
              {activeSlice ? (
                <>
                  <strong
                    className="pie-center-pct"
                    style={{ color: activeSlice.color }}
                  >
                    {activeSlice.pctLabel}
                  </strong>
                  <span className="pie-center-val">
                    {money(activeSlice.amount)}
                  </span>
                  <small className="pie-center-label" title={activeSlice.label}>
                    {activeSlice.label}
                  </small>
                </>
              ) : (
                <>
                  <strong className="pie-center-num">{slices.length}</strong>
                  <small className="pie-center-label">{idleUnitLabel}</small>
                </>
              )}
            </div>
          </div>

          <ul
            className="pie-items"
            data-interacting={activeSlice ? "true" : "false"}
            aria-label={`Lançamentos de ${title.toLocaleLowerCase("pt-BR")}`}
          >
            {slices.map((slice) => {
              const isActive = activeSlice?.key === slice.key;
              return (
                <li key={slice.key}>
                  <button
                    type="button"
                    className={"pie-row" + (isActive ? " is-active" : "")}
                    aria-pressed={pinnedKey === slice.key}
                    onMouseEnter={() => setHoveredKey(slice.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    onFocus={() => setHoveredKey(slice.key)}
                    onBlur={() => setHoveredKey(null)}
                    onClick={() =>
                      setPinnedKey((prev) =>
                        prev === slice.key ? null : slice.key,
                      )
                    }
                  >
                    <i style={{ background: slice.color }} />
                    <span className="pie-label" title={slice.label}>
                      {slice.label}
                      {groupBy === "category" && slice.count > 1 && (
                        <em className="pie-count"> ({slice.count})</em>
                      )}
                    </span>
                    <span className="pie-values">
                      <em className="pie-pct">{slice.pctLabel}</em>
                      <strong>{money(slice.amount)}</strong>
                    </span>
                    <span className="pie-bar" aria-hidden="true">
                      <span
                        className="pie-bar-fill"
                        style={{
                          width: `${Math.max(2, slice.share)}%`,
                          background: slice.color,
                        }}
                      />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="pie-empty">Nenhum lançamento neste mês.</p>
      )}
    </section>
  );
}

export function EntriesPie({
  items,
  categories = [],
  defaultGroupBy = "item",
  allowToggle = false,
}: {
  items: Occurrence[];
  categories?: Category[];
  defaultGroupBy?: "category" | "item";
  allowToggle?: boolean;
}) {
  const [groupBy, setGroupBy] = useState<"category" | "item">(defaultGroupBy);
  const income = items.filter((e) => entryKind(e) === "account_income");
  const expenses = items.filter((e) =>
    ["account_expense", "card_purchase"].includes(entryKind(e)),
  );
  const refunds = items.filter((e) => entryKind(e) === "card_refund");
  const hasContent = income.length > 0 || expenses.length > 0;

  return (
    <article className="chart-panel entries-pie">
      <div className="pie-header">
        <div>
          <h2>De onde vem e para onde vai</h2>
          <p>Distribuição das entradas e dos gastos do mês.</p>
        </div>
        {allowToggle && hasContent && (
          <div
            className="segmented-control"
            role="group"
            aria-label="Agrupamento do gráfico"
          >
            <button
              type="button"
              aria-pressed={groupBy === "category"}
              onClick={() => setGroupBy("category")}
            >
              Por categoria
            </button>
            <button
              type="button"
              aria-pressed={groupBy === "item"}
              onClick={() => setGroupBy("item")}
            >
              Por item
            </button>
          </div>
        )}
      </div>
      {hasContent || refunds.length ? (
        <>
          <div className="pie-legend">
            <Distribution
              key={`income-${groupBy}`}
              title="Entradas"
              items={income}
              colors={palette.income}
              categories={categories}
              groupBy={groupBy}
            />
            <Distribution
              key={`expense-${groupBy}`}
              title="Gastos"
              items={expenses}
              colors={palette.expense}
              categories={categories}
              groupBy={groupBy}
            />
          </div>
          {refunds.length > 0 && (
            <p className="pie-refunds">
              Estornos: {refunds.map((item) => item.description).join(", ")} · −
              {money(refunds.reduce((sum, item) => sum + item.amount, 0))} em
              gastos
            </p>
          )}
          {hasContent && (
            <p className="pie-hint">
              Passe o mouse ou toque em uma fatia para detalhar
            </p>
          )}
        </>
      ) : (
        <div className="empty-chart">
          <span className="empty-orbit" />
          <strong>Seu mês começa aqui</strong>
          <p>Adicione uma entrada ou despesa para visualizar a distribuição.</p>
        </div>
      )}
    </article>
  );
}
