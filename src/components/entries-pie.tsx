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
  const { total, slices } = buildSlices(items, colors, categories, groupBy);
  const countLabel =
    groupBy === "category"
      ? slices.length === 1
        ? "cat."
        : "cats."
      : slices.length === 1
        ? "item"
        : "itens";

  return (
    <section className="pie-group">
      <h3>{title}</h3>
      <strong className="pie-total">{money(total)}</strong>
      {total > 0 ? (
        <>
          <div
            className="pie-visual"
            role="img"
            aria-label={`${title}: ${money(total)} distribuídos entre ${slices.length} ${groupBy === "category" ? "categorias" : "lançamentos"}.`}
            style={{
              background: `conic-gradient(${slices.map((slice) => `${slice.color} ${slice.start}% ${slice.end}%`).join(",")})`,
            }}
          >
            <span className="pie-center">
              {slices.length} {countLabel}
            </span>
          </div>
          <ul
            className="pie-items"
            tabIndex={0}
            aria-label={`Lançamentos de ${title.toLocaleLowerCase("pt-BR")}`}
          >
            {slices.map((slice) => (
              <li key={slice.key}>
                <i style={{ background: slice.color }} />
                <span className="pie-label" title={slice.label}>
                  {slice.label}
                  {groupBy === "category" && slice.count > 1 && (
                    <em className="pie-count"> ({slice.count})</em>
                  )}
                </span>
                <div className="pie-values">
                  <em className="pie-pct">{slice.pctLabel}</em>
                  <strong>{money(slice.amount)}</strong>
                </div>
                <div className="pie-bar" aria-hidden="true">
                  <div
                    className="pie-bar-fill"
                    style={{
                      width: `${Math.max(2, slice.share)}%`,
                      background: slice.color,
                    }}
                  />
                </div>
              </li>
            ))}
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
              title="Entradas"
              items={income}
              colors={palette.income}
              categories={categories}
              groupBy={groupBy}
            />
            <Distribution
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
