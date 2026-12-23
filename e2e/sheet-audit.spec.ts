import {
  importCharacter,
  savedCharacter,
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

test("S09: смертельное нажатие ранения записывается напрямую и переводит в «Погиб»", async ({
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

  // Модала подтверждения гибели на листе больше нет: нажатие пишет ранение сразу.
  await wound.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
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
  // Следующее нажатие уже приводит к гибели — тоже без диалога.
  await wound.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(line).toContainText("Погиб");
  expect((await savedCharacter(page)).vitals.dead).toBe(true);
});

test("S09: рана → состояние → отдых — лист работает без единого диалога", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  await open(page, c);
  // 1. Ранение пишется прямо на листе.
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(page.locator(".state-line")).toContainText("Ранения 1 / 3");
  // 2. Состояние добавляется инлайн-секцией «Особые состояния».
  await page
    .getByLabel("Добавляемое состояние", { exact: true })
    .selectOption("injury");
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await expect(page.locator(".active-conditions")).toContainText("Увечье");
  // 3. Усталость и припасы — инлайн-секции листа.
  await page.getByLabel("Обычная физическая усталость").selectOption("tired");
  await page.getByLabel("Причина усталости").fill("Ночёвка в пути");
  await page
    .getByLabel("Получаемая суточная норма пищи")
    .selectOption("half");
  await waitForSaved(page);
  const saved = await savedCharacter(page);
  expect(saved.vitals.wounds).toBe(1);
  expect(saved.vitals.conditions[0]?.active).toBe(true);
  expect(saved.vitals.fatigue).toBe("tired");
  expect(saved.vitals.fatigueReason).toBe("Ночёвка в пути");
  expect(saved.vitals.foodRate).toBe("half");
  expect(saved.vitals.foodFactor).toBe(2);
  // Ни один шаг сценария не открыл модального окна.
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("S09: удаление состояния из инлайн-редактора возвращает форму добавления", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = person();
  c.mode = "campaign";
  await open(page, c);
  await page
    .getByLabel("Добавляемое состояние", { exact: true })
    .selectOption("injury");
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await expect(page.locator(".active-conditions")).toContainText("Увечье");
  await page
    .getByRole("button", { name: "Изменить состояние: Увечье", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Удалить запись о состоянии", exact: true })
    .click();
  // Тупика нет: форма добавления вернулась, фокус на выборе состояния.
  await expect(
    page.getByLabel("Добавляемое состояние", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Добавляемое состояние", { exact: true }),
  ).toBeFocused();
  await expect(
    page.getByRole("button", { name: "Готово", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".active-conditions")).toHaveCount(0);
  await waitForSaved(page);
  expect((await savedCharacter(page)).vitals.conditions).toEqual([]);
});
