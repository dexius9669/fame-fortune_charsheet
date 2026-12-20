import {
  importCharacter,
  savedCharacter,
  savedDocument,
  waitForSaved,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { woundLimit } from "../src/engine/core";
import { makeItem } from "../src/engine/equipment";
import { person } from "../tests/helpers";

/** Персонаж кампании с ранением на шаг до предела ранений. */
const wounded = () => {
  const c = person();
  c.mode = "campaign";
  c.vitals.wounds = woundLimit(c) - 1;
  return c;
};
const open = async (page: Page, c: ReturnType<typeof person>) => {
  await page.goto("./");
  await importCharacter(page, c, "campaign.json");
  await waitForSaved(page);
};
const dialog = (page: Page) =>
  page.getByRole("dialog", { name: "Последнее ранение", exact: true });

test("S09: подтверждение гибели — отмена не меняет лист, подтверждение переводит в «Погиб»", async ({
  page,
}) => {
  const c = wounded();
  await open(page, c);
  const line = page.locator(".state-line");
  await expect(line).toContainText("Ранен");
  await expect(line).toContainText("Ранения 2 / 3");
  await expect(line).toContainText("Ослаблен");
  const wound = page.getByRole("button", { name: "Ранение +1", exact: true });
  await expect(wound).toBeEnabled();
  const before = await savedDocument(page);

  // Нажатие, которое приведёт к гибели, сначала спрашивает подтверждение.
  await wound.click();
  await expect(dialog(page)).toBeVisible();
  await expect(dialog(page)).toContainText("Ранения 2 / 3");
  await expect(dialog(page)).toContainText("погибнет");
  await dialog(page)
    .getByRole("button", { name: "Отмена", exact: true })
    .click();
  await expect(dialog(page)).toHaveCount(0);
  // Отмена не меняет ни ранений, ни состояния, ни сохранённого документа.
  expect(await savedDocument(page)).toEqual(before);
  await expect(line).toContainText("Ранен");
  await expect(line).toContainText("Ранения 2 / 3");
  await expect(line).not.toContainText("Погиб");
  await expect(wound).toBeEnabled();

  // Подтверждение записывает последнее ранение и переводит лист в «Погиб».
  await wound.click();
  await dialog(page)
    .getByRole("button", { name: "Записать ранение", exact: true })
    .click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(line).toContainText("Погиб");
  await expect(line).toContainText("Ранения 3 / 3");
  await expect(line).not.toContainText("Ослаблен");
  await expect(wound).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Лечение −1", exact: true }),
  ).toBeDisabled();
  const dead = await savedCharacter(page);
  expect(dead.vitals.wounds).toBe(3);
  expect(dead.vitals.dead).toBe(true);
  // Воскрешения, архива и второго листа нет.
  await expect(
    page.getByRole("button", { name: /Воскрес|Архив|Ещё один Персонаж/ }),
  ).toHaveCount(0);

  // После перезагрузки лист остаётся погибшим и обычные ранения недоступны.
  await page.reload();
  await expect(line).toContainText("Погиб");
  await expect(line).not.toContainText("Ослаблен");
  await expect(wound).toBeDisabled();
});

test("S09: несмертельное нажатие ранения подтверждения не спрашивает", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  await open(page, c);
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".state-line")).toContainText("Ранения 1 / 3");
  await expect(page.locator(".state-line")).not.toContainText("Ослаблен");
  expect((await savedCharacter(page)).vitals.wounds).toBe(1);
});

test("S09: «Спаситель жизни» превращает смертельное нажатие в недееспособность", async ({
  page,
}) => {
  const c = wounded();
  const sword = makeItem("dagger");
  sword.magic.enchanted = true;
  sword.magic.gift = "Спаситель жизни";
  sword.equipped = true;
  c.items.push(sword);
  await open(page, c);
  const line = page.locator(".state-line");
  const wound = page.getByRole("button", { name: "Ранение +1", exact: true });
  // Первое смертельное нажатие исключение превращает в недееспособность.
  await wound.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(line).toContainText("Жив благодаря мечу; недееспособен");
  expect((await savedCharacter(page)).vitals.dead).toBe(false);
  // Следующее нажатие уже приводит к гибели и требует подтверждения.
  await wound.click();
  await expect(dialog(page)).toBeVisible();
  await dialog(page)
    .getByRole("button", { name: "Записать ранение", exact: true })
    .click();
  await expect(line).toContainText("Погиб");
  expect((await savedCharacter(page)).vitals.dead).toBe(true);
});
