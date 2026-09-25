import { test, expect } from "@playwright/test";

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
    .getByRole("button", { name: "Adicionar valor fixo", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator('input[type="date"]')).toHaveCount(0);
  await choose(dialog, "Tipo", type === "income" ? "Renda" : "Despesa");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill(value);
  await dialog.getByLabel("Descrição", { exact: true }).fill(description);
  await choose(dialog, "Categoria", category);
  await dialog
    .getByRole("button", { name: "Salvar valor fixo", exact: true })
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
  await expect(page.getByLabel("Buscar lançamento")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Marcar pago|Marcar recebido/ }),
  ).toHaveCount(0);
  await page.screenshot({
    path: testInfo.outputPath("desktop.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Pontuais", exact: true }).click();
  await page.getByRole("button", { name: "Novo lançamento pontual" }).click();
  let dialog = page.getByRole("dialog");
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
  await page.getByRole("button", { name: "Fixos do mês", exact: true }).click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "4.060,10",
  );
  await expect(
    page.locator(".fixed-list").getByText("Presente", { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await period(page, "2026-01");
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "4.060,10",
  );
  await page
    .getByRole("button", { name: "Editar Aluguel", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("1600");
  await dialog
    .getByRole("button", { name: "Salvar valor fixo", exact: true })
    .click();
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "3.960,10",
  );
  await period(page, "2026-02");
  await expect(page.locator(".fixed-remainder strong")).toContainText(
    "4.060,10",
  );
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
  await period(page, "2026-03");
  await expect(
    page.getByRole("button", { name: "Editar Internet", exact: true }),
  ).toBeVisible();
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
    "4.060,10",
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
    .getByRole("button", { name: "Adicionar valor fixo", exact: true })
    .click();
  const dialog = other.getByRole("dialog");
  await dialog.getByLabel("Descrição", { exact: true }).fill("Aluguel");
  await dialog.getByLabel("Valor (R$)", { exact: true }).fill("1200");
  await dialog.getByRole("button", { name: "Salvar valor fixo" }).click();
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
    .getByRole("button", { name: "Adicionar valor fixo", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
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
    .getByRole("button", { name: "Salvar valor fixo", exact: true })
    .click();
  await addFixed(page, "Rendimentos", "250,00", "income", "Rendimentos");
  await expect(page.locator(".pie-legend")).toContainText("Ração");
  await expect(page.locator(".pie-legend")).toContainText("Rendimentos");
  await expect(page.locator(".pie-legend")).toContainText("Entrada");
  await expect(page.locator(".pie-legend")).toContainText("Gastos");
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
  ).toContainText("Renda");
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
  await dialog.getByRole("button", { name: "Salvar valor fixo" }).click();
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
  await dialog.getByRole("button", { name: "Salvar valor fixo" }).click();
  await expect(page.locator(".fixed-list .category-badge")).toContainText(
    "Outros",
  );
  await page.getByRole("button", { name: "Pontuais", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Categoria" })).toHaveCount(0);
  await page.getByRole("button", { name: "Novo lançamento pontual" }).click();
  await expect(dialog.getByRole("combobox", { name: "Categoria" })).toHaveCount(0);
});
