import { entryKind, money, type Occurrence } from "@/lib/finance";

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

function Distribution({
  title,
  items,
  colors,
}: {
  title: string;
  items: Occurrence[];
  colors: string[];
}) {
  const orderedItems = [...items].sort((a, b) => b.amount - a.amount);
  const total = orderedItems.reduce((sum, item) => sum + item.amount, 0);
  const slices: {
    item: Occurrence;
    color: string;
    start: number;
    end: number;
  }[] = [];
  for (const [index, item] of orderedItems.entries()) {
    const start = slices.at(-1)?.end ?? 0;
    slices.push({
      item,
      color: colors[index % colors.length],
      start,
      end: start + (item.amount / total) * 100,
    });
  }
  return (
    <section className="pie-group">
      <h3>{title}</h3>
      <strong className="pie-total">{money(total)}</strong>
      {total > 0 ? (
        <>
          <div
            className="pie-visual"
            role="img"
            aria-label={`${title}: ${money(total)} distribuídos entre ${orderedItems.length} lançamentos.`}
            style={{
              background: `conic-gradient(${slices.map((slice) => `${slice.color} ${slice.start}% ${slice.end}%`).join(",")})`,
            }}
          />
          <ul
            className="pie-items"
            tabIndex={0}
            aria-label={`Lançamentos de ${title.toLocaleLowerCase("pt-BR")}`}
          >
            {slices.map(({ item, color }) => (
              <li key={item.key}>
                <i style={{ background: color }} />
                <span title={item.description}>{item.description}</span>
                <strong>{money(item.amount)}</strong>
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

export function EntriesPie({ items }: { items: Occurrence[] }) {
  const income = items.filter((e) => entryKind(e) === "account_income");
  const expenses = items.filter((e) =>
    ["account_expense", "card_purchase"].includes(entryKind(e)),
  );
  const refunds = items.filter((e) => entryKind(e) === "card_refund");
  return (
    <article className="chart-panel entries-pie">
      <h2>De onde vem e para onde vai</h2>
      <p>Distribuição das entradas e dos gastos do mês.</p>
      {income.length || expenses.length || refunds.length ? (
        <>
          <div className="pie-legend">
            <Distribution
              title="Entradas"
              items={income}
              colors={palette.income}
            />
            <Distribution
              title="Gastos"
              items={expenses}
              colors={palette.expense}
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
