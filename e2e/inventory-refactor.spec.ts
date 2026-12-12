import { test, expect, type Page } from "@playwright/test";
import { createCharacter, type Character } from "../src/model/character";
import { makeItem } from "../src/engine/equipment";
import { importCharacter, savedCharacter, waitForSaved } from "./helpers";

async function openInventory(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c);
  await page
    .getByRole("navigation", { name: "Разделы листа" })
    .getByRole("button", { name: "Имущество", exact: true })
    .click();
  await waitForSaved(page);
}

test("черновик своего предмета переживает закрытие и изменение имущества", async ({
  page,
}) => {
  const c = createCharacter(true),
    rope = makeItem("rope");
  c.identity.name = "Черновик предмета";
  c.items.push(rope);
  await openInventory(page, c);
  await page.getByRole("button", { name: "Свой предмет", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "Свой предмет", exact: true });
  await dialog.getByLabel("Название нового предмета").fill("Латунный ключ");
  await dialog.getByLabel("Вид собственного предмета").selectOption("tools");
  await dialog.getByLabel("Нагрузка одной единицы").fill("2");
  await dialog
    .getByLabel("Свойства и основание добавления")
    .fill("Ключ от северной башни.");
  await page.getByLabel("Закрыть диалог").click();
  await page
    .getByRole("button", { name: `Переложить: ${rope.name}`, exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Хранилище/ })
    .click();
  expect(
    (await savedCharacter(page)).items.find((x) => x.id === rope.id)!.location,
  ).toBe("stashed");
  await page.getByRole("button", { name: "Свой предмет", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Свой предмет", exact: true });
  await expect(dialog.getByLabel("Название нового предмета")).toHaveValue(
    "Латунный ключ",
  );
  await expect(dialog.getByLabel("Вид собственного предмета")).toHaveValue(
    "tools",
  );
  await expect(dialog.getByLabel("Нагрузка одной единицы")).toHaveValue("2");
  await expect(
    dialog.getByLabel("Свойства и основание добавления"),
  ).toHaveValue("Ключ от северной башни.");
  await dialog
    .getByRole("button", {
      name: "Добавить предмет по решению Рефери",
      exact: true,
    })
    .click();
  const after = await savedCharacter(page);
  expect(after.items.find((x) => x.name === "Латунный ключ")).toMatchObject({
    catalogId: "custom",
    quantity: 1,
    location: "self",
    notes: "Ключ от северной башни.",
    custom: {
      name: "Латунный ключ",
      category: "tools",
      load: 2,
      body: "Ключ от северной башни.",
    },
  });
  await page.getByRole("button", { name: "Свой предмет", exact: true }).click();
  await expect(dialog.getByLabel("Название нового предмета")).toHaveValue("");
  await expect(dialog.getByLabel("Вид собственного предмета")).toHaveValue(
    "tools",
  );
  await expect(dialog.getByLabel("Нагрузка одной единицы")).toHaveValue("2");
  await expect(
    dialog.getByLabel("Свойства и основание добавления"),
  ).toHaveValue("Ключ от северной башни.");
});

test("перенос заново выбирает количество группы и отдельной строки", async ({
  page,
}) => {
  const c = createCharacter(true);
  c.identity.name = "Перенос запаса";
  c.items.push(makeItem("torches"), makeItem("torches"));
  await openInventory(page, c);
  const group = page.locator('[data-stock="torches"]');
  await group.getByRole("button", { name: "Переложить", exact: true }).click();
  await expect(page.getByLabel("Сколько переложить")).toHaveValue("12");
  await page.getByLabel("Сколько переложить").fill("7");
  await page.getByLabel("Закрыть диалог").click();
  await group.getByRole("button", { name: "Переложить", exact: true }).click();
  await expect(page.getByLabel("Сколько переложить")).toHaveValue("12");
  await page.getByLabel("Сколько переложить").fill("7");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Хранилище/ })
    .click();
  const after = await savedCharacter(page);
  const torches = after.items.filter(
    (x) => x.catalogId === "torches" && x.status === "owned",
  );
  expect(
    torches
      .filter((x) => x.location === "self")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(5);
  expect(
    torches
      .filter((x) => x.location === "stashed")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(7);
  const remaining = torches.find((x) => x.location === "self")!;
  await page
    .locator(`[data-item="${remaining.id}"]`)
    .getByRole("button", { name: `Переложить: ${remaining.name}`, exact: true })
    .click();
  await expect(page.getByLabel("Сколько переложить")).toHaveValue("5");
});

test("строки сохраняют общее раскрытие, а продажа сбрасывает отменённую цену", async ({
  page,
}) => {
  const c = createCharacter(true),
    dagger = makeItem("dagger"),
    rope = makeItem("rope");
  c.identity.name = "Продажа имущества";
  c.items.push(dagger, rope);
  await openInventory(page, c);
  const daggerRow = page.locator(`[data-item="${dagger.id}"]`),
    ropeRow = page.locator(`[data-item="${rope.id}"]`);
  await daggerRow
    .getByRole("button", { name: `Подробнее: ${dagger.name}`, exact: true })
    .click();
  await expect(daggerRow.locator(".row-detail")).toBeVisible();
  await ropeRow
    .getByRole("button", { name: `Подробнее: ${rope.name}`, exact: true })
    .click();
  await expect(daggerRow.locator(".row-detail")).toHaveCount(0);
  await expect(ropeRow.locator(".row-detail")).toBeVisible();
  await daggerRow
    .getByRole("button", { name: `Подробнее: ${dagger.name}`, exact: true })
    .click();
  await daggerRow
    .getByRole("button", { name: "Продать / передать", exact: true })
    .click();
  await page
    .getByLabel("Фактически получено бронзовых монет", { exact: true })
    .fill("17");
  await page.getByLabel("Закрыть диалог").click();
  expect(
    (await savedCharacter(page)).items.find((x) => x.id === dagger.id)!.status,
  ).toBe("owned");
  await daggerRow
    .getByRole("button", { name: "Продать / передать", exact: true })
    .click();
  await expect(
    page.getByLabel("Фактически получено бронзовых монет", { exact: true }),
  ).toHaveValue("0");
  await page
    .getByLabel("Фактически получено бронзовых монет", { exact: true })
    .fill("12");
  await page
    .getByRole("button", { name: "Записать передачу", exact: true })
    .click();
  const after = await savedCharacter(page);
  expect(after.items.find((x) => x.id === dagger.id)!.status).toBe("given");
  expect(after.money).toEqual({ gold: 0, silver: 0, bronze: 12 });
  expect(after.items.find((x) => x.id === rope.id)!.status).toBe("owned");
});
