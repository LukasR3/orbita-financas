import { test, expect } from "@playwright/test";
async function choose(page, label, name) {
  await page.getByRole("combobox", { name: label, exact: true }).click();
  await page.getByRole("option", { name, exact: true }).click();
}
async function upload(page, text) {
  await page.getByLabel("Arquivo CSV Nubank").setInputFiles({
    name: "ficticio.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(text),
  });
}
async function records(page) {
  return page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const request = indexedDB.open("orbita-financas", 1);
        request.onsuccess = () => {
          const db = request.result,
            r = db.transaction("ledger").objectStore("ledger").get("current");
          r.onsuccess = () => {
            resolve(r.result?.data ?? null);
            db.close();
          };
          r.onerror = () => reject(new Error("read failed"));
        };
      }),
  );
}
test("CSV: prévia, importação atômica, pagamentos conciliados e duplicação", async ({
  page,
}, testInfo) => {
  await page.clock.setFixedTime(new Date("2026-09-21T15:00:00Z"));
  await page.goto("/");
  await page.getByRole("button", { name: "Importar CSV", exact: true }).click();
  await upload(page, 'date,title,amount\n2026-09-02,Loja Exemplo,"100,00"');
  await expect(
    page.getByText("Fatura do cartão identificada", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Categoria sugerida")).toHaveCount(0);
  await expect(page.getByRole("combobox", { name: /Categoria/ })).toHaveCount(0);
  expect(await records(page)).toBeNull();
  await expect(page.locator(".csv-effects")).toContainText("100,00");
  await page
    .getByRole("button", {
      name: "Importar 1 lançamento",
      exact: true,
    })
    .click();
  await expect(page.getByText(/1 lançamento importado/)).toBeVisible();
  let saved = await records(page);
  expect(saved.entries).toHaveLength(1);
  expect(saved.entries[0].classification).toBe("card_purchase");
  expect(saved.entries[0].category).toBe("Outros");
  expect(saved.initialBalance).toBe(0);
  await upload(
    page,
    "Data,Valor,Identificador,Descrição\n20/09/2026,-100.00,ficticio-1,Pagamento de fatura",
  );
  await expect(page.getByText("Fatura sugerida · alterar")).toBeVisible();
  await page
    .getByRole("button", {
      name: "Importar 1 lançamento",
      exact: true,
    })
    .click();
  await expect(page.getByText(/1 lançamento importado/)).toBeVisible();
  await upload(
    page,
    'date,title,amount\n2026-09-20,Pagamento recebido,"-100,00"',
  );
  await expect(
    page.getByText(/Pagamento conciliado automaticamente/),
  ).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath("import-desktop.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", {
      name: "Importar 1 lançamento",
      exact: true,
    })
    .click();
  await expect(page.getByText(/1 lançamento importado/)).toBeVisible();
  saved = await records(page);
  expect(saved.entries).toHaveLength(3);
  expect(saved.imports).toHaveLength(3);
  expect(saved.entries[1].settlementId).toBe(saved.entries[2].settlementId);
  await page.getByRole("button", { name: "Pontuais", exact: true }).click();
  await expect(page.locator(".balance-number")).toContainText("100,00");
  await expect(page.locator(".projection strong")).toContainText("100,00");
  await expect(page.locator(".pie-legend")).toContainText("Loja Exemplo");
  await expect(page.locator(".pie-legend")).not.toContainText("Pagamento");
  await page
    .getByRole("button", { name: "Editar Loja Exemplo", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Descrição", { exact: true })
    .fill("Loja renomeada");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Salvar lançamento", exact: true })
    .click();
  saved = await records(page);
  expect(saved.entries[0].classification).toBe("card_purchase");
  expect(saved.entries[0].origin.format).toBe("card");
  await page.getByRole("button", { name: "Importar CSV", exact: true }).click();
  await upload(
    page,
    "Data,Valor,Identificador,Descrição\n20/09/2026,-100.00,ficticio-1,Pagamento de fatura",
  );
  await expect(
    page.getByLabel("Selecionar linha 2", { exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByText(/Este arquivo já teve linhas importadas/),
  ).toBeVisible();
});
test("erros por linha e confirmação explícita de importação parcial no celular", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Importar CSV", exact: true }).click();
  await upload(
    page,
    "Data,Valor,Identificador,Descrição\n01/09/2026,50.00,ficticio-pix,Pix recebido\n31/02/2026,3.00,ficticio-bad,Inválido",
  );
  await expect(page.getByLabel("Selecionar linha 3")).toBeDisabled();
  await expect(page.getByText("Data inválida.", { exact: true })).toBeVisible();
  await choose(
    page,
    "Classificação da linha 2",
    "Transferência própria · entrada",
  );
  await expect(
    page.getByRole("button", { name: "Importar 1 lançamento" }),
  ).toBeEnabled();
  expect(await records(page)).toBeNull();
  await page.screenshot({
    path: testInfo.outputPath("import-mobile.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page
    .getByRole("button", {
      name: "Importar 1 lançamento",
      exact: true,
    })
    .click();
  expect(await records(page)).toBeNull();
  await page.screenshot({
    path: testInfo.outputPath("partial-confirm-mobile.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Confirmar importação parcial" })
    .click();
  await expect(page.getByText(/1 lançamento importado/)).toBeVisible();
  const saved = await records(page);
  expect(saved.entries).toHaveLength(1);
  expect(saved.entries[0].classification).toBe("transfer_in");
});
test("IndexedDB v1 migra sem perder saldo e grava importação com histórico na mesma transação", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "O essencial do seu mês." }),
  ).toBeVisible();
  await page.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const req = indexedDB.open("orbita-financas", 1);
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction("ledger", "readwrite");
          tx.objectStore("ledger").put(
            {
              revision: 7,
              data: {
                version: 1,
                initialBalance: 12345,
                entries: [
                  {
                    id: "legacy-test",
                    description: "Registro antigo fictício",
                    amount: 500,
                    date: "2026-01-01",
                    category: "Outros",
                    type: "expense",
                    status: "done",
                    recurring: false,
                  },
                ],
                overrides: {},
              },
            },
            "current",
          );
          tx.oncomplete = () => {
            db.close();
            resolve(true);
          };
          tx.onerror = () => reject(new Error("seed failed"));
        };
      }),
  );
  await page.reload();
  await page.getByRole("button", { name: "Importar CSV", exact: true }).click();
  await upload(
    page,
    "Data,Valor,Identificador,Descrição\n01/09/2026,10.00,ficticio-new,Entrada fictícia",
  );
  await page
    .getByRole("button", {
      name: "Importar 1 lançamento",
      exact: true,
    })
    .click();
  await expect(page.getByText(/1 lançamento importado/)).toBeVisible();
  const saved = await records(page);
  expect(saved.version).toBe(2);
  expect(saved.initialBalance).toBe(12345);
  expect(saved.entries).toHaveLength(2);
  expect(saved.entries[0].id).toBe("legacy-test");
  expect(saved.imports).toHaveLength(1);
});

test("falha de gravação aborta lançamentos e histórico juntos", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Importar CSV", exact: true }).click();
  await upload(
    page,
    "Data,Valor,Identificador,Descrição\n01/09/2026,10.00,abort-1,Entrada fictícia\n02/09/2026,-3.00,abort-2,Compra fictícia",
  );
  await page.evaluate(() => {
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const result = original.apply(this, args);
      this.transaction.abort();
      return result;
    };
  });
  await page
    .getByRole("button", {
      name: "Importar 2 lançamentos",
      exact: true,
    })
    .click();
  await expect(page.locator(".csv-import").getByRole("alert")).toContainText(
    "Não foi possível salvar",
  );
  expect(await records(page)).toBeNull();
});
