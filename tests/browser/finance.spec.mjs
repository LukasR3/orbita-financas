import { test, expect } from "@playwright/test";

test.beforeEach(async ({ context }) => {
  await context.route("**/api/ledger", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ mode: "local" }),
    });
  });
  await context.route("**/api/auth/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ enabled: false, authenticated: true }),
    });
  });
  await context.route("**/api/open-finance/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        configured: false,
        missing: ["PLUGGY_CLIENT_ID"],
        itemCount: 0,
      }),
    });
  });
});

async function choose(page, label, value) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name: value, exact: true }).click();
}
async function period(page, month) {
  await page.getByRole("button", { name: /^Mês do painel:/ }).click();
  const target = Number(month.slice(0, 4));
  const group = page.getByRole("group", { name: "Mês do painel", exact: true });
  let year = Number(
    await group.locator(".calendar-heading strong").textContent(),
  );
  while (year !== target) {
    await group
      .getByRole("button", {
        name: year > target ? "Ano anterior" : "Próximo ano",
        exact: true,
      })
      .click();
    year += year > target ? -1 : 1;
  }
  const name = new Date(month + "-02T12:00:00").toLocaleDateString("pt-BR", {
    month: "long",
    year: "numeric",
  });
  await group
    .getByRole("button", {
      name: name.charAt(0).toUpperCase() + name.slice(1),
      exact: true,
    })
    .click();
}
async function expandFixedList(page, label) {
  await expect(
    page.getByRole("heading", { name: "O essencial do seu mês." }),
  ).toBeVisible();
  const btn = page.getByRole("button", {
    name: `Expandir ${label}`,
    exact: true,
  });
  if ((await btn.count()) > 0) await btn.click();
}
async function addFixed(
  page,
  description,
  value,
  type = "expense",
  category = "Outros",
) {
  await page
    .getByRole("button", {
      name: type === "income" ? "Entrada mensal" : "Despesa mensal",
      exact: true,
    })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator('input[type="date"]')).toHaveCount(0);
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill(value);
  await dialog.getByLabel("Descrição", { exact: true }).fill(description);
  await choose(dialog, "Categoria", category);
  await dialog
    .getByRole("button", {
      name:
        type === "income" ? "Salvar entrada mensal" : "Salvar despesa mensal",
      exact: true,
    })
    .click();
  await expect(dialog).not.toBeVisible();
}
test("fixos simples, pontuais separados, persistência e recorrência", async ({
  page,
}, testInfo) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "O essencial do seu mês." }),
  ).toBeVisible();
  await period(page, "2026-01");
  await addFixed(page, "Salário", "5000,00", "income", "Salário");
  await addFixed(
    page,
    "Vale-alimentação",
    "700,00",
    "income",
    "Vale-alimentação",
  );
  await addFixed(page, "Aluguel", "1500,00", "expense", "Moradia");
  await addFixed(page, "Internet", "100,00", "expense", "Contas");
  await addFixed(page, "Streaming", "39,90", "expense", "Assinaturas");
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "4.060,10",
  );
  await expect(page.locator(".commitment-panel")).toContainText(
    "29% comprometido",
  );
  // Adiciona gasto parcelado (3x) pelo botão rápido "+ Nova" de Despesas mensais
  await page
    .getByRole("button", { name: "Adicionar despesa mensal", exact: true })
    .click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("300,00");
  await dialog.getByLabel("Descrição", { exact: true }).fill("Celular");
  await choose(dialog, "Categoria", "Compras");
  await dialog.getByRole("button", { name: "Parcelas", exact: true }).click();
  await dialog
    .getByLabel("Quantidade de parcelas", { exact: true })
    .fill("3");
  await dialog
    .getByRole("button", { name: "Salvar despesa mensal", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  // Listas começam recolhidas por padrão exibindo o subtotal no cabeçalho
  await expect(
    page.getByRole("button", { name: "Expandir Entradas mensais", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await expect(
    page.getByRole("button", { name: "Expandir Despesas mensais", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await page.locator(".fixed-lists").screenshot({
    path: testInfo.outputPath("fixed-lists-collapsed.png"),
  });
  await expandFixedList(page, "Despesas mensais");
  await expect(page.locator(".fixed-lists")).toContainText("1/3 · até mar/26");
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
  // Navegação rápida pelas setas de mês e verificação das parcelas
  await page.getByRole("button", { name: "Próximo mês", exact: true }).click();
  await expect(page.locator(".fixed-lists")).toContainText("2/3 · até mar/26");
  await page.getByRole("button", { name: "Próximo mês", exact: true }).click();
  await expect(page.locator(".fixed-lists")).toContainText("Última · 3/3");
  await page.getByRole("button", { name: "Próximo mês", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Editar Celular", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "4.060,10",
  );
  await period(page, "2026-01");
  await expect(page.getByLabel("Buscar lançamento")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Marcar pago|Marcar recebido/ }),
  ).toHaveCount(0);
  await expect(page.getByText("Ver valores do gráfico")).toHaveCount(0);
  const janCol = page.locator(".evo-col.is-current");
  await expect(janCol).toContainText("+3,8k");
  await janCol.hover();
  const chartTooltip = page.locator(".evo-tooltip");
  await expect(chartTooltip).toBeVisible();
  await expect(chartTooltip).toContainText("Entradas");
  await expect(chartTooltip).toContainText("5.700,00");
  await expect(chartTooltip).toContainText("Despesas");
  await expect(chartTooltip).toContainText("1.939,90");
  await expect(chartTooltip).toContainText("Sobra");
  await expect(chartTooltip).toContainText("+R$ 3.760,10");
  await page.locator(".evo-panel").screenshot({
    path: testInfo.outputPath("chart-hover-desktop.png"),
  });
  const salarioRow = page
    .locator(".entries-pie .pie-row")
    .filter({ hasText: "Salário" });
  await salarioRow.hover();
  const pieCenter = page.locator(".entries-pie .pie-group").first().locator(".pie-center");
  await expect(pieCenter).toContainText("88%");
  await expect(pieCenter).toContainText("5.000,00");
  await expect(page.locator(".evo-period-foot")).toContainText("Acumulado (6m)");
  await page.getByRole("button", { name: "Próximos 6m", exact: true }).click();
  await expect(page.locator(".evo-period-foot")).toContainText("Projeção (6m)");
  await page.getByRole("button", { name: "Últimos 6m", exact: true }).click();
  await expect(page.locator(".evo-period-foot")).toContainText("Acumulado (6m)");
  const mensaisChartLeft = await page.locator("#insights .chart-panel").nth(0).boundingBox();
  const mensaisChartRight = await page.locator("#insights .chart-panel").nth(1).boundingBox();
  const mensaisListLeft = await page.locator(".fixed-lists .fixed-list").nth(0).boundingBox();
  const mensaisListRight = await page.locator(".fixed-lists .fixed-list").nth(1).boundingBox();
  expect(mensaisChartLeft && mensaisChartRight && mensaisListLeft && mensaisListRight).toBeTruthy();
  expect(Math.abs(mensaisChartLeft.height - mensaisChartRight.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(mensaisChartLeft.width - mensaisListLeft.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(mensaisChartRight.x - mensaisListRight.x)).toBeLessThanOrEqual(1);
  await page.locator("#insights").screenshot({
    path: testInfo.outputPath("charts-pair-desktop.png"),
  });
  await page.screenshot({
    path: testInfo.outputPath("desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Pontuais", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Importar CSVs" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Open Finance", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Open Finance · Meu Pluggy" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("meu.pluggy.ai");
  await expect(
    page.locator("select,input[type=date],input[type=month]"),
  ).toHaveCount(0);
  await dialog.getByRole("button", { name: "Fechar", exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: /^Data:/ })).toBeVisible();
  await dialog.getByLabel("Descrição", { exact: true }).fill("Presente");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("120,50");
  await dialog.getByRole("button", { name: /^Data:/ }).click();
  await dialog.getByRole("button", { name: "15/01/2026", exact: true }).click();
  await dialog
    .getByRole("button", { name: "Salvar lançamento", exact: true })
    .click();
  await expect(
    page.locator(".entry-description").getByText("Presente", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("cell", { name: "Salário", exact: false }),
  ).toHaveCount(0);
  await expect(page.locator(".balance-number")).toContainText("120,50");
  await page.getByRole("button", { name: "Mensais", exact: true }).click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
  await expect(page.locator(".budget-thermometer")).toContainText("3.639,60");
  await expect(
    page.locator(".fixed-list").getByText("Presente", { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await period(page, "2026-01");
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
  await expect(
    page.getByRole("button", { name: "Expandir Despesas mensais", exact: true }),
  ).toHaveAttribute("aria-expanded", "false");
  await expandFixedList(page, "Despesas mensais");
  // Edição padrão ("Este mês e próximos") aplica no mês atual e nos seguintes
  await page
    .getByRole("button", { name: "Editar Aluguel", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("1600");
  await dialog
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.660,10",
  );
  await page.getByRole("button", { name: "Próximo mês", exact: true }).click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.660,10",
  );
  // Edição "Apenas este mês" altera só fevereiro
  await page
    .getByRole("button", { name: "Editar Internet", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await dialog
    .getByRole("button", { name: "Apenas este mês", exact: true })
    .click();
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("120");
  await dialog
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.640,10",
  );
  await page.getByRole("button", { name: "Próximo mês", exact: true }).click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.660,10",
  );
  // Edição no meio da série (março) com "Este mês e próximos" preserva fevereiro
  await page
    .getByRole("button", { name: "Editar Aluguel", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("1700");
  await dialog
    .getByRole("button", { name: "Salvar alterações", exact: true })
    .click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.560,10",
  );
  await page.getByRole("button", { name: "Mês anterior", exact: true }).click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.640,10",
  );
  // Encerrar série a partir de fevereiro mantém janeiro e remove fevereiro em diante
  await page
    .getByRole("button", { name: "Excluir Streaming", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Encerrar a partir deste mês", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Editar Streaming", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Mês anterior", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Editar Streaming", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Excluir Internet", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancelar", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Editar Internet", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Excluir Internet", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Excluir esta parcela", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Editar Internet", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Próximo mês", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Editar Internet", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Mês anterior", exact: true }).click();
  // Separação de benefícios restritos (VA/VR) fora da sobra mensal em dinheiro
  await page
    .getByRole("button", { name: "Adicionar benefício mensal", exact: true })
    .click();
  dialog = page.getByRole("dialog", { name: "Novo benefício mensal" });
  await expect(
    dialog.getByRole("checkbox", { name: /Benefício restrito/ }),
  ).toBeChecked();
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("2194,16");
  await dialog.getByLabel("Descrição", { exact: true }).fill("Alelo");
  await dialog
    .getByRole("button", { name: "Salvar benefício mensal", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();
  await expect(page.locator(".fixed-totals")).toContainText(
    "+ R$ 2.194,16 em benefícios (VA/VR)",
  );
  await expect(page.locator(".fixed-totals article").first()).toContainText(
    "5.700,00",
  );
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
  await expect(page.locator(".benefits-card")).toContainText("2.194,16");
  await expandFixedList(page, "Benefícios (VA/VR)");
  await page
    .getByRole("button", { name: "Mover Alelo para renda livre", exact: true })
    .click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "5.954,26",
  );
  await expandFixedList(page, "Entradas mensais");
  await page
    .getByRole("button", { name: "Mover Alelo para benefícios", exact: true })
    .click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
  await page.reload();
  await period(page, "2026-01");
  await expect(page.locator(".fixed-totals")).toContainText(
    "+ R$ 2.194,16 em benefícios (VA/VR)",
  );
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
  await expandFixedList(page, "Benefícios (VA/VR)");
  await expect(page.locator(".benefits-card")).toContainText("Alelo");
  await page.screenshot({
    path: testInfo.outputPath("desktop-benefits.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".fixed-totals")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("mobile.png"),
    fullPage: true,
  });
  await expect(page.getByRole("button", { name: "Backup", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("conflito entre abas preserva a primeira gravação", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "O essencial do seu mês." }),
  ).toBeVisible();
  const other = await context.newPage();
  await other.goto("/");
  await expect(
    other.getByRole("heading", { name: "O essencial do seu mês." }),
  ).toBeVisible();
  await addFixed(page, "Internet", "100", "expense", "Contas");
  await other
    .getByRole("button", { name: "Despesa mensal", exact: true })
    .click();
  const dialog = other.getByRole("dialog");
  await dialog.getByLabel("Descrição", { exact: true }).fill("Aluguel");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("1200");
  await dialog
    .getByRole("button", { name: "Salvar despesa mensal", exact: true })
    .click();
  await expect(dialog.getByRole("alert")).toContainText("outra aba");
  await other.reload();
  await expandFixedList(other, "Despesas mensais");
  await expect(
    other.getByRole("button", { name: "Editar Internet", exact: true }),
  ).toBeVisible();
  await expect(
    other.getByRole("button", { name: "Editar Aluguel", exact: true }),
  ).toHaveCount(0);
});

test("categorias com cor, controles próprios e pizza com todos os nomes", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "O essencial do seu mês." }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Despesa mensal", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("combobox", { name: "Tipo", exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole("combobox", { name: "Situação", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.locator("select,input[type=date],input[type=month]"),
  ).toHaveCount(0);
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("85,90");
  await dialog.getByLabel("Descrição", { exact: true }).fill("Ração");
  await dialog.getByRole("button", { name: "+ Nova", exact: true }).click();
  await dialog.getByLabel("Nome da categoria", { exact: true }).fill("Pets");
  await dialog
    .getByRole("button", { name: "Cor #84d7ba", exact: true })
    .click();
  await dialog
    .getByRole("button", { name: "Criar categoria", exact: true })
    .click();
  await expect(
    dialog.getByRole("combobox", { name: "Categoria", exact: true }),
  ).toContainText("Pets");
  await dialog
    .getByRole("button", { name: "Salvar despesa mensal", exact: true })
    .click();
  await addFixed(page, "Rendimentos", "250,00", "income", "Rendimentos");
  await expect(page.locator(".pie-legend")).toContainText("Pets");
  await expect(page.locator(".pie-legend")).toContainText("100%");
  await expect(page.locator(".pie-legend")).toContainText("Rendimentos");
  await expect(page.locator(".pie-legend")).toContainText("Entrada");
  await expect(page.locator(".pie-legend")).toContainText("Gastos");
  await page.getByRole("button", { name: "Por item", exact: true }).click();
  await expect(page.locator(".pie-legend")).toContainText("Ração");
  await page
    .getByRole("button", { name: "Por categoria", exact: true })
    .click();
  await expandFixedList(page, "Despesas mensais");
  await expect(
    page.locator(".fixed-list .category-badge").filter({ hasText: "Pets" }),
  ).toHaveCSS("--badge-color", "#84d7ba");
  await page.reload();
  await expandFixedList(page, "Despesas mensais");
  await expect(
    page.locator(".fixed-list .category-badge").filter({ hasText: "Pets" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Editar Ração", exact: true }).click();
  await dialog
    .getByRole("combobox", { name: "Categoria", exact: true })
    .click();
  await expect(
    dialog.getByRole("option", { name: "Pets", exact: true }),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("dropdown-desktop.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("combobox", { name: "Categoria", exact: true }),
  ).toBeFocused();
  await dialog.getByRole("button", { name: "Fechar", exact: true }).click();
  await page.getByRole("button", { name: /^Mês do painel:/ }).click();
  await page.screenshot({
    path: testInfo.outputPath("calendar-desktop.png"),
    fullPage: true,
  });
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("pie-mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Editar Ração", exact: true }).click();
  await dialog
    .getByRole("combobox", { name: "Tipo", exact: true })
    .press("ArrowDown");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  await expect(
    dialog.getByRole("combobox", { name: "Tipo", exact: true }),
  ).toContainText("Entrada");
  await page.screenshot({
    path: testInfo.outputPath("form-mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
});

test("categorias dos fixos podem ser editadas e excluídas; pontuais não pedem categoria", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await addFixed(page, "Ração", "85,90", "expense", "Alimentação");
  await expandFixedList(page, "Despesas mensais");
  await page.getByRole("button", { name: "Editar Ração", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Editar categoria" }).click();
  await dialog.getByLabel("Nome da categoria", { exact: true }).fill("Animais");
  await dialog.getByRole("button", { name: "Cor #84d7ba" }).click();
  await page.screenshot({
    path: testInfo.outputPath("category-edit-desktop.png"),
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "Salvar categoria" }).click();
  await expect(dialog.getByRole("combobox", { name: "Categoria" })).toContainText(
    "Animais",
  );
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.locator(".fixed-list .category-badge")).toContainText(
    "Animais",
  );
  await page.reload();
  await expandFixedList(page, "Despesas mensais");
  await page.getByRole("button", { name: "Editar Ração", exact: true }).click();
  await dialog.getByRole("button", { name: "Excluir categoria" }).click();
  await expect(dialog.getByText(/Os lançamentos que usam esta categoria/)).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: testInfo.outputPath("category-delete-mobile.png"),
    fullPage: true,
  });
  await dialog.getByRole("button", { name: "Confirmar exclusão" }).click();
  await expect(dialog.getByRole("combobox", { name: "Categoria" })).toContainText(
    "Outros",
  );
  await dialog.getByRole("button", { name: "Salvar alterações" }).click();
  await expect(page.locator(".fixed-list .category-badge")).toContainText(
    "Outros",
  );
  await page.getByRole("button", { name: "Pontuais", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Categoria" })).toHaveCount(0);
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  await expect(dialog.getByRole("combobox", { name: "Categoria" })).toHaveCount(0);
});

test("sincronização manual via Open Finance importa Bradesco e Nubank em Pontuais", async ({
  page,
}, testInfo) => {
  const month = new Date().toISOString().slice(0, 7);
  await page.route("**/api/open-finance/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        configured: true,
        missing: [],
        itemCount: 2,
        defaultSyncFrom: `${month}-01`,
      }),
    });
  });
  await page.route("**/api/open-finance/sync", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        syncedAt: new Date().toISOString(),
        dateFrom: `${month}-01`,
        dateTo: `${month}-10`,
        items: [
          {
            id: "item-bra",
            connectorId: 200,
            connectorName: "MeuPluggy",
            status: "UPDATED",
            lastUpdatedAt: "2026-12-08T20:06:00.000Z",
            nextAutoSyncAt: "2026-12-09T20:06:00.000Z",
          },
          {
            id: "item-nu",
            connectorId: 200,
            connectorName: "MeuPluggy",
            status: "UPDATED",
            lastUpdatedAt: "2026-12-08T20:04:00.000Z",
            nextAutoSyncAt: "2026-12-09T20:04:00.000Z",
          },
        ],
        accounts: [
          {
            id: "acc-bra-chk",
            itemId: "item-bra",
            institution: "Bradesco",
            name: "Bradesco",
            format: "account",
            subtype: "CHECKING_ACCOUNT",
            number: "0001-9",
            balance: 3500,
            lastUpdatedAt: "2026-12-08T20:06:00.000Z",
          },
          {
            id: "acc-bra-sav",
            itemId: "item-bra",
            institution: "Bradesco",
            name: "Bradesco",
            format: "account",
            subtype: "SAVINGS_ACCOUNT",
            number: "0001-2",
            balance: 0,
          },
          {
            id: "acc-nu-chk",
            itemId: "item-nu",
            institution: "Nubank",
            name: "Nubank",
            format: "account",
            subtype: "CHECKING_ACCOUNT",
            number: "1234-5",
            balance: 150000,
          },
          {
            id: "acc-bra-card",
            itemId: "item-bra",
            institution: "Bradesco",
            name: "ELO GRAFITE PRIME",
            format: "card",
            subtype: "CREDIT_CARD",
            brand: "Elo",
            number: "xxxx9941",
            balance: 209774,
            creditLimit: 500000,
            availableCreditLimit: 290226,
            balanceDueDate: (() => {
              const d = new Date();
              d.setDate(d.getDate() + 12);
              return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            })(),
            minimumPayment: 0,
            bills: [
              {
                id: "bill-bra-cur",
                dueDate: (() => {
                  const d = new Date();
                  d.setDate(d.getDate() + 12);
                  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                })(),
                closingDate: `${month}-01`,
                totalAmount: 0,
                minimumPaymentAmount: 0,
              },
              {
                id: "bill-bra-prev",
                dueDate: "2026-11-10",
                totalAmount: 185000,
                paidAmount: 185000,
              },
            ],
          },
          {
            id: "acc-nu-card",
            itemId: "item-nu",
            institution: "Nubank",
            name: "gold",
            format: "card",
            subtype: "CREDIT_CARD",
            brand: "Mastercard",
            number: "xxxx1191",
            balance: 899016,
            creditLimit: 950000,
            availableCreditLimit: 50984,
            balanceDueDate: (() => {
              const d = new Date();
              d.setDate(d.getDate() + 3);
              return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
            })(),
            bills: [
              {
                id: "bill-nu-cur",
                dueDate: (() => {
                  const d = new Date();
                  d.setDate(d.getDate() + 3);
                  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
                })(),
                closingDate: `${month}-03`,
                totalAmount: 45677,
              },
            ],
          },
        ],
        transactions: [
          {
            id: "tx-bra-1",
            itemId: "item-bra",
            accountId: "acc-bra-chk",
            institution: "Bradesco",
            accountName: "Conta Corrente",
            format: "account",
            date: `${month}-02`,
            description: "Pix recebido",
            amountCents: 120000,
            type: "CREDIT",
            status: "POSTED",
          },
          {
            id: "tx-nu-1",
            itemId: "item-nu",
            accountId: "acc-nu-card",
            institution: "Nubank",
            accountName: "gold",
            format: "card",
            date: `${month}-03`,
            description: "Mercado",
            amountCents: 25000,
            type: "DEBIT",
            status: "POSTED",
          },
          {
            id: "tx-nu-pending-open",
            itemId: "item-nu",
            accountId: "acc-nu-card",
            institution: "Nubank",
            accountName: "gold",
            format: "card",
            date: `${month}-04`,
            description: "Mercadolivre",
            amountCents: 26999,
            type: "DEBIT",
            status: "PENDING",
            installmentNumber: 2,
            totalInstallments: 10,
          },
          {
            id: "tx-bra-pending-open",
            itemId: "item-bra",
            accountId: "acc-bra-card",
            institution: "Bradesco",
            accountName: "ELO GRAFITE PRIME",
            format: "card",
            date: `${month}-07`,
            description: "ParkArt",
            amountCents: 1000,
            type: "DEBIT",
            status: "PENDING",
          },
          {
            id: "tx-bra-own-out",
            itemId: "item-bra",
            accountId: "acc-bra-chk",
            institution: "Bradesco",
            accountName: "Conta Corrente",
            format: "account",
            date: `${month}-05`,
            description: "PIX ENVIADO Lucas",
            amountCents: -3500,
            type: "DEBIT",
            status: "POSTED",
          },
          {
            id: "tx-nu-own-in",
            itemId: "item-nu",
            accountId: "acc-nu-chk",
            institution: "Nubank",
            accountName: "NuConta",
            format: "account",
            date: `${month}-05`,
            description: "Transferência Recebida Lucas",
            amountCents: 3500,
            type: "CREDIT",
            status: "POSTED",
          },
        ],
      }),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Pontuais", exact: true }).click();

  // Visão geral Open Finance: soma das contas bancárias e fatura real do mês (sem somar parcelas futuras no hero)
  const accountsOverview = page.locator(".of-overview");
  await expect(accountsOverview).toBeVisible();
  await expect(accountsOverview.locator(".of-head-pill").first()).toContainText("Banco ");
  await expect(accountsOverview.locator(".of-card .balance-number").first()).toContainText(
    "1.535,00",
  );
  await expect(accountsOverview.locator(".of-card-hero")).toContainText("466,77");
  await expect(accountsOverview.locator(".of-card-hero")).not.toContainText("11.087,90");
  await expect(accountsOverview).toContainText("2 contas");
  await expect(accountsOverview).toContainText("76% comprometido");
  await expect(accountsOverview).toContainText("11.087,90");
  await expect(accountsOverview).toContainText("Vence em 3d");
  await expect(accountsOverview).toContainText("Fatura aberta");
  await expect(accountsOverview).toContainText("Total c/ parcelas:");

  // Seção individual de Faturas por banco logo abaixo do resumo
  const bankBillsSection = accountsOverview.locator(".of-bank-bills-section");
  await expect(bankBillsSection).toBeVisible();
  await expect(bankBillsSection).toContainText("Faturas por banco");
  const bankBillCards = bankBillsSection.locator(".of-bank-bill-card");
  await expect(bankBillCards).toHaveCount(2);

  const nuBillCard = bankBillCards.nth(0);
  await expect(nuBillCard).toContainText("Nubank");
  await expect(nuBillCard).toContainText("Gold");
  await expect(nuBillCard).toContainText("456,77");
  await expect(nuBillCard).toContainText("8.990,16");
  await expect(nuBillCard).toContainText("Parcelas futuras:");
  await expect(nuBillCard).toContainText("Vencimento:");
  await expect(nuBillCard).toContainText("Fechamento:");
  await expect(nuBillCard).toContainText("95% do limite comprometido");
  await expect(nuBillCard).toContainText("Próxima fatura (em aberto)");
  await expect(nuBillCard).toContainText("269,99");
  await expect(nuBillCard).toContainText("Sem histórico anterior retornado pelo banco");

  const braBillCard = bankBillCards.nth(1);
  await expect(braBillCard).toContainText("Bradesco");
  await expect(braBillCard).toContainText("Elo Grafite Prime");
  await expect(braBillCard).toContainText("Fatura atual (aberta)");
  await expect(braBillCard).toContainText("10,00");
  await expect(braBillCard).toContainText("2.097,74");
  await expect(braBillCard).toContainText("Fatura aberta");
  await expect(braBillCard).toContainText("Última fechada");
  await expect(braBillCard).toContainText("42% do limite comprometido");

  // Pareamento automático de transferência própria não infla Entradas/Gastos em Pontuais
  const cashflowStrip = accountsOverview.locator(".of-cashflow-strip");
  await expect(cashflowStrip.locator("article").nth(0)).toContainText("1.200,00");
  await expect(cashflowStrip.locator("article").nth(1)).toContainText("529,99");

  // Expande Bradesco para ver os subtipos das contas
  await accountsOverview.getByRole("button", { name: /Bradesco/ }).click();
  await expect(accountsOverview.locator(".of-subaccounts")).toContainText("Conta corrente");
  await expect(accountsOverview.locator(".of-subaccounts")).toContainText("Poupança");

  await expect(page.locator(".entries-table")).toContainText("Bradesco · conta");
  await expect(page.locator(".entries-table")).toContainText("Nubank · cartão");
  await expect(page.locator(".entries-table")).toContainText("Mercadolivre (2/10)");
  await expect(page.locator(".entries-table")).toContainText("Transferência própria");
  await expect(page.locator(".entries-table")).toContainText("Alimentação");
  await expect(page.locator(".entries-table")).toContainText("Compras");

  // Pizza de Pontuais com toggle Por categoria / Por item funcionando
  await expect(page.locator(".entries-pie .pie-legend")).toContainText("Alimentação");
  await expect(page.locator(".entries-pie .pie-legend")).toContainText("Compras");
  await page.locator(".entries-pie").getByRole("button", { name: "Por item", exact: true }).click();
  await expect(page.locator(".entries-pie .pie-legend")).toContainText("Mercadolivre (2/10)");
  await page.locator(".entries-pie").getByRole("button", { name: "Por categoria", exact: true }).click();

  // Atalho 1-clique Transf. própria / Desfazer transf.
  const pixRecebidoRow = page.locator(".entries-table tbody tr").filter({ hasText: "Pix recebido" });
  await pixRecebidoRow.getByRole("button", { name: "Transf. própria", exact: true }).click();
  await expect(cashflowStrip.locator("article").nth(0)).toContainText("0,00");
  await pixRecebidoRow.getByRole("button", { name: "Desfazer transf.", exact: true }).click();
  await expect(cashflowStrip.locator("article").nth(0)).toContainText("1.200,00");

  const pontuaisChartLeft = await page.locator(".charts-grid .chart-panel").nth(0).boundingBox();
  const pontuaisChartRight = await page.locator(".charts-grid .chart-panel").nth(1).boundingBox();
  const upperCardLeft = await accountsOverview.locator(".accounts-grid .of-card").nth(0).boundingBox();
  const upperCardRight = await accountsOverview.locator(".accounts-grid .of-card").nth(1).boundingBox();
  const billCardLeft = await bankBillsSection.locator(".of-bank-bill-card").nth(0).boundingBox();
  const billCardRight = await bankBillsSection.locator(".of-bank-bill-card").nth(1).boundingBox();
  expect(
    pontuaisChartLeft &&
      pontuaisChartRight &&
      upperCardLeft &&
      upperCardRight &&
      billCardLeft &&
      billCardRight,
  ).toBeTruthy();
  expect(Math.abs(pontuaisChartLeft.height - pontuaisChartRight.height)).toBeLessThanOrEqual(1);
  expect(Math.abs(pontuaisChartLeft.width - upperCardLeft.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(pontuaisChartRight.x - upperCardRight.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(pontuaisChartLeft.width - billCardLeft.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(pontuaisChartRight.x - billCardRight.x)).toBeLessThanOrEqual(1);

  await page.screenshot({ path: testInfo.outputPath("pontuais-desktop.png"), fullPage: true });

  await braBillCard.locator("summary").click();
  await expect(braBillCard.locator(".of-past-bills")).toContainText("1.850,00");
  await expect(braBillCard.locator(".of-past-bills")).toContainText("Paga");

  // Clicar no card do Nubank filtra apenas compras do cartão Nubank e Limpar filtro restaura tudo
  await nuBillCard.getByRole("button", { name: "Ver compras no extrato", exact: true }).click();
  await expect(nuBillCard.getByRole("button", { name: "Filtrando este cartão ×", exact: true })).toBeVisible();
  await expect(page.locator(".entries-table")).toContainText("Mercadolivre (2/10)");
  await expect(page.locator(".entries-table")).toContainText("Mercado");
  await expect(page.locator(".entries-table")).not.toContainText("Pix recebido");
  await page.getByRole("button", { name: "Limpar filtro", exact: true }).click();
  await expect(page.locator(".entries-table")).toContainText("Pix recebido");

  await page.getByRole("button", { name: "Open Finance", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Open Finance · Meu Pluggy" });
  await expect(dialog).toContainText("2 conexões configuradas");
  await expect(dialog.locator(".of-freshness-note")).toContainText("Dados do banco:");
  await expect(dialog.locator(".of-freshness-note a[href='https://meu.pluggy.ai']")).toBeVisible();
  await expect(dialog.locator(".of-modal-kpis")).toContainText("Em conta");
  await expect(dialog.locator(".of-modal-kpis")).toContainText("Faturas do mês");
  await expect(dialog.locator(".of-modal-kpis")).toContainText("466,77");
  await expect(dialog.locator(".of-modal-kpis")).toContainText("Saldo após faturas");
  await expect(dialog.locator(".of-modal-kpis")).toContainText("1.068,23");
  await expect(dialog).toContainText("Faturas e cartões");
  await expect(dialog).toContainText("Comprometido (c/ parcelas)");
  await expect(dialog).toContainText("8.990,16");
  await expect(dialog).toContainText("Fechamento");
  await expect(dialog).toContainText("Vence em 3d");
  await expect(dialog).toContainText("Bradesco");
  await expect(dialog).toContainText("Nubank");
  await page.screenshot({ path: testInfo.outputPath("open-finance-modal-desktop.png") });
  await dialog.getByRole("button", { name: "Sincronizar agora", exact: true }).click();
  await expect(dialog).toContainText("Nenhum lançamento novo encontrado");
  await dialog.getByLabel("Nome do titular p/ PIX próprio (opcional)", { exact: true }).fill("Lucas Silva");
  await dialog.getByRole("button", { name: "Aplicar", exact: true }).click();
  await expect(dialog).toContainText("Regra do titular salva");
  await dialog.getByRole("button", { name: "Fechar" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const table = document.querySelector(".entries-table");
        return (
          document.documentElement.scrollWidth <= window.innerWidth &&
          (!table || table.scrollWidth <= window.innerWidth)
        );
      }),
    )
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath("pontuais-mobile.png"), fullPage: true });
});

test("modo nuvem Neon com proteção por senha, persistência, conflito e logout", async ({
  page,
}, testInfo) => {
  let authenticated = false;
  let serverRevision = 0;
  let forceConflict = false;
  let putRevisions = [];
  let serverData = {
    version: 2,
    initialBalance: 0,
    invoices: [],
    imports: [],
    entries: [],
    overrides: {},
  };

  await page.route("**/api/auth/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ enabled: true, authenticated }),
    });
  });

  await page.route("**/api/auth/login", async (route) => {
    const body = route.request().postDataJSON();
    if (body?.password === "segredo-orbita") {
      authenticated = true;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
      return;
    }
    await route.fulfill({
      status: 401,
      contentType: "application/json",
      body: JSON.stringify({ error: "Senha incorreta." }),
    });
  });

  await page.route("**/api/auth/logout", async (route) => {
    authenticated = false;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ ok: true }),
    });
  });

  await page.route("**/api/open-finance/status", async (route) => {
    if (!authenticated) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: "Não autorizado." }),
      });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ configured: false, missing: ["PLUGGY_CLIENT_ID"], itemCount: 0 }),
    });
  });

  await page.route("**/api/ledger", async (route) => {
    if (!authenticated) {
      await route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: "Senha necessária para acessar seus dados." }),
      });
      return;
    }
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ mode: "cloud", revision: serverRevision, data: serverData }),
      });
      return;
    }
    if (route.request().method() === "PUT") {
      const payload = route.request().postDataJSON();
      putRevisions.push(payload.revision);
      if (forceConflict) {
        forceConflict = false;
        await route.fulfill({
          status: 409,
          contentType: "application/json",
          body: JSON.stringify({
            error: "Os dados mudaram em outro aparelho ou aba. Recarregue a página antes de salvar.",
            code: "CONFLICT",
          }),
        });
        return;
      }
      serverRevision = payload.revision + 1;
      serverData = payload.data;
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ revision: serverRevision }),
      });
    }
  });

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Acesso protegido" })).toBeVisible();
  await expect(
    page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).resolves.toBe(true);
  await page.screenshot({ path: testInfo.outputPath("auth-lock-desktop.png") });

  await page.getByLabel("Senha", { exact: true }).fill("errada");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page.locator(".auth-card [role='alert']")).toContainText("Senha incorreta.");

  await page.getByLabel("Senha", { exact: true }).fill("segredo-orbita");
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  await expect(page.getByRole("heading", { name: "O essencial do seu mês." })).toBeVisible();
  await expect(page.locator(".local-status")).toContainText("Salvo na nuvem");
  await expect(page.getByRole("button", { name: "Sair", exact: true })).toBeVisible();

  await addFixed(page, "Freela nuvem", "1800,00", "income", "Outros");
  expect(putRevisions[0]).toBe(0);
  expect(serverRevision).toBe(1);
  expect(serverData.entries[0].description).toBe("Freela nuvem");
  await expect(page.getByRole("button", { name: "Backup", exact: true })).toHaveCount(0);

  // Conflito de revisão (409) mostra erro claro sem travar
  forceConflict = true;
  await addFixed(page, "Conflito", "100,00", "expense", "Outros").catch(() => {});
  const errorBanner = page.getByRole("dialog").getByRole("alert");
  await expect(errorBanner).toContainText("outro aparelho");
  await page.getByRole("dialog").getByRole("button", { name: "Cancelar", exact: true }).click();

  // Logout retorna para a tela de senha
  await page.getByRole("button", { name: "Sair", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Acesso protegido" })).toBeVisible();
});
