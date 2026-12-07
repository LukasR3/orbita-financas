import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.route("**/api/ledger", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ mode: "local" }),
    });
  });
  await page.route("**/api/auth/status", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ enabled: false, authenticated: true }),
    });
  });
  await page.route("**/api/open-finance/status", async (route) => {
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
test("fixos simples, pontuais separados, persistência, recorrência e backup", async ({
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
  await page.locator(".chart-details summary").click();
  await expect(page.locator(".chart-details thead")).toContainText("Entradas");
  await expect(page.locator(".chart-details thead")).toContainText("Despesas");
  await expect(page.locator(".chart-details thead")).toContainText("Sobra");
  await expect(page.locator(".chart-details thead")).not.toContainText(
    "Rendas realizadas",
  );
  await expect(page.locator(".chart-details thead")).not.toContainText(
    "Gastos realizados",
  );
  await page.locator(".chart-details summary").click();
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
  await expect(
    page.locator(".fixed-list").getByText("Presente", { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await period(page, "2026-01");
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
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
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Selecionar backup JSON").setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":1}'),
  });
  await expect(dialog.getByRole("alert")).toContainText("Backup inválido");
  await expect(
    dialog.getByRole("button", { name: "Confirmar substituição" }),
  ).toHaveCount(0);
  const downloadPromise = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Exportar backup JSON" }).click();
  const download = await downloadPromise;
  const path = await download.path();
  await dialog.getByLabel("Selecionar backup JSON").setInputFiles(path);
  await expect(
    dialog.getByRole("heading", { name: "Substituir todos os dados?" }),
  ).toBeVisible();
  await dialog.getByRole("button", { name: "Cancelar importação" }).click();
  await expect(
    dialog.getByRole("heading", { name: "Substituir todos os dados?" }),
  ).toHaveCount(0);
  await dialog.getByLabel("Selecionar backup JSON").setInputFiles(path);
  await dialog.getByRole("button", { name: "Confirmar substituição" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.760,10",
  );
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
  await expect(
    page.locator(".fixed-list .category-badge").filter({ hasText: "Pets" }),
  ).toHaveCSS("--badge-color", "#84d7ba");
  await page.reload();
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
          { id: "item-bra", connectorName: "Banco Bradesco", status: "UPDATED" },
          { id: "item-nu", connectorName: "Nu Pagamentos S.A.", status: "UPDATED" },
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
            number: "xxxx9941",
            balance: 209774,
            creditLimit: 500000,
            availableCreditLimit: 290226,
          },
          {
            id: "acc-nu-card",
            itemId: "item-nu",
            institution: "Nubank",
            name: "gold",
            format: "card",
            subtype: "CREDIT_CARD",
            number: "xxxx1191",
            balance: 899016,
            creditLimit: 950000,
            availableCreditLimit: 50984,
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
        ],
      }),
    });
  });

  await page.goto("/");
  await page.getByRole("button", { name: "Pontuais", exact: true }).click();

  // Visão geral Open Finance: soma das contas bancárias e resumo de cartões
  const accountsOverview = page.locator(".of-overview");
  await expect(accountsOverview).toBeVisible();
  await expect(accountsOverview.locator(".of-card .balance-number").first()).toContainText(
    "1.535,00",
  );
  await expect(accountsOverview).toContainText("2 contas");
  await expect(accountsOverview).toContainText("76% utilizado");
  await expect(accountsOverview).toContainText("Limite:");

  // Expande Bradesco para ver os subtipos das contas
  await accountsOverview.getByRole("button", { name: /Bradesco/ }).click();
  await expect(accountsOverview.locator(".of-subaccounts")).toContainText("Conta corrente");
  await expect(accountsOverview.locator(".of-subaccounts")).toContainText("Poupança");

  await expect(page.locator(".entries-table")).toContainText("Bradesco · conta");
  await expect(page.locator(".entries-table")).toContainText("Nubank · cartão");

  await page.screenshot({ path: testInfo.outputPath("pontuais-desktop.png") });

  await page.getByRole("button", { name: "Open Finance", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Open Finance · Meu Pluggy" });
  await expect(dialog).toContainText("2 conexões configuradas");
  await expect(dialog).toContainText("Bradesco");
  await expect(dialog).toContainText("Nubank");
  await dialog.getByRole("button", { name: "Sincronizar agora", exact: true }).click();
  await expect(dialog).toContainText("Nenhum lançamento novo encontrado");
  await dialog.getByRole("button", { name: "Fechar" }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    )
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath("pontuais-mobile.png") });
});

test("modo nuvem Neon com proteção por senha, persistência, conflito e logout", async ({
  page,
}, testInfo) => {
  const month = new Date().toISOString().slice(0, 7);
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

  // Restaura Backup JSON direto para o banco Neon mockado
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  const backupDialog = page.getByRole("dialog", { name: "Seu dinheiro. Seus dados." });
  await expect(backupDialog).toContainText("banco na nuvem (Neon)");
  const backupJson = JSON.stringify({
    version: 2,
    initialBalance: 250000,
    invoices: [],
    imports: [],
    entries: [
      {
        id: "backup-1",
        description: "Salário migrado",
        amount: 450000,
        date: `${month}-01`,
        type: "income",
        status: "planned",
        category: "Salário",
        recurring: true,
      },
    ],
    overrides: {},
  });
  await backupDialog.getByLabel("Selecionar backup JSON", { exact: true }).setInputFiles({
    name: "backup-prod.json",
    mimeType: "application/json",
    buffer: Buffer.from(backupJson, "utf8"),
  });
  await backupDialog.getByRole("button", { name: "Confirmar substituição", exact: true }).click();
  await expect(backupDialog).not.toBeVisible();
  expect(serverRevision).toBe(2);
  expect(serverData.entries[0].description).toBe("Salário migrado");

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
