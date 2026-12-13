import { test, expect } from "@playwright/test";
import { caster } from "../tests/viii-1-helpers";
import { formula } from "../tests/helpers";
import { startCast } from "../src/engine/magic";
import { importCharacter, savedCharacter } from "./helpers";

function preparing() {
  const c = caster(),
    f = formula("Создание плодов");
  c.magic.known.push(f.id);
  startCast(c, f.id, 1);
  return c;
}

test("исторический текст не управляет подготовкой, прерыванием и повторной загрузкой", async ({
  page,
}) => {
  const c = preparing();
  c.magic.preparation!.status = "Завершено";
  await page.goto("./");
  await importCharacter(page, c);
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await expect(page.locator(".preparation")).toBeVisible();
  await page
    .getByRole("button", { name: "Попадание / прерывание", exact: true })
    .click();
  await expect(page.getByText(/^Прервано попаданием\./)).toBeVisible();
  await expect(page.locator(".preparation")).toHaveCount(0);
  const after = await savedCharacter(page);
  expect(after.magic.preparation).toMatchObject({
    state: "interrupted",
    reason: "hit",
    status: "Завершено",
    remaining: 1,
  });
  expect(after.magic.strain).toBe(c.magic.strain);
  expect(after.magic.effects).toEqual(c.magic.effects);
  await page.reload();
  expect(await savedCharacter(page)).toEqual(after);
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await expect(page.getByText(/^Прервано попаданием\./)).toBeVisible();
  await expect(page.locator(".preparation")).toHaveCount(0);
});

test("неизвестный старый исход сохраняется и уточняется без повторного сотворения", async ({
  page,
}) => {
  const c = preparing(),
    prep = c.magic.preparation!;
  delete prep.state;
  prep.status = "Исход из прежнего редактора не распознан";
  await page.goto("./");
  await importCharacter(page, c);
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await expect(page.locator(".preparation")).toHaveCount(0);
  const details = page
    .locator("details")
    .filter({
      has: page.locator("summary", { hasText: "Уточнить старую подготовку" }),
    });
  await details.locator(":scope > summary").click();
  await expect(details).toContainText(prep.status);
  const confirm = details.getByRole("button", {
    name: "Зафиксировать состояние записи",
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await details
    .getByLabel("Основание решения Рефери", { exact: true })
    .fill("Историческая подготовка прекращена до начала сессии");
  await expect(confirm).toBeDisabled();
  await details
    .getByLabel("Состояние прежней подготовки", { exact: true })
    .selectOption("interrupted");
  await confirm.click();
  const after = await savedCharacter(page);
  expect(after.magic.preparation).toMatchObject({
    state: "interrupted",
    reason: "legacy-review",
    status: prep.status,
    remaining: prep.remaining,
  });
  expect(after.magic.strain).toBe(c.magic.strain);
  expect(after.items).toEqual(c.items);
  expect(after.magic.effects).toEqual(c.magic.effects);
  expect(after.rulings).toHaveLength(c.rulings.length + 1);
  await page.reload();
  expect(await savedCharacter(page)).toEqual(after);
});
