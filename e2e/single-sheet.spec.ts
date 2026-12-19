import {
  importCharacter,
  savedCharacter,
  savedDocument,
  waitForSaved,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { person } from "../tests/helpers";
import {
  BACKUP_KEY,
  DAMAGED_KEY,
  STORAGE_KEY,
  parseCharacterJson,
} from "../src/storage";

async function downloadJson(page: Page, name: string) {
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name, exact: true }).click();
  const file = await event;
  return readFileSync((await file.path())!, "utf8");
}

test("один лист: пустой экран, меню действий и отмена нового персонажа", async ({
  page,
}) => {
  await page.goto("./");
  await expect(
    page.getByRole("button", { name: "Создать персонажа", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Пустой лист", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Открыть персонажа из JSON",
      exact: true,
    }),
  ).toBeVisible();
  const c = person();
  c.mode = "campaign";
  await importCharacter(page, c, "campaign.json");
  await waitForSaved(page);
  expect(await page.getByRole("button", { name: /^Персонажи/ }).count()).toBe(
    0,
  );
  expect(
    await page
      .getByRole("button", { name: "Скачать резервную копию", exact: true })
      .count(),
  ).toBe(0);
  await page.locator(".character-menu > summary").click();
  for (const label of [
    "Экспорт JSON",
    "Открыть персонажа из JSON",
    "Создать персонажа",
    "Пустой лист",
    "Очистить лист",
  ])
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toBeVisible();
  const before = await savedDocument(page);
  await page
    .getByRole("button", { name: "Создать персонажа", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Начать нового персонажа?",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(c.identity.name);
  expect(
    parseCharacterJson(await downloadJson(page, "Скачать JSON текущего листа"))
      .character,
  ).toEqual(await savedCharacter(page));
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(await savedDocument(page)).toEqual(before);
  await expect(
    page.getByRole("heading", { name: c.identity.name, exact: true }),
  ).toBeVisible();
});

test("перенос старой коллекции: активный предложен, исходник скачивается, отмена ничего не меняет", async ({
  page,
}) => {
  const a = person(),
    b = person();
  a.identity.name = "Первый старый";
  b.identity.name = "Второй старый";
  a.mode = b.mode = "campaign";
  const legacy = JSON.stringify({
    version: 1,
    revision: 4,
    activeId: b.id,
    characters: [a, b],
  });
  const backup = JSON.stringify({
    version: 1,
    revision: 3,
    activeId: a.id,
    characters: [a],
  });
  await page.goto("./");
  await page.evaluate(
    ({ key, backupKey, legacy, backup }) => {
      localStorage.setItem(key, legacy);
      localStorage.setItem(backupKey, backup);
    },
    { key: STORAGE_KEY, backupKey: BACKUP_KEY, legacy, backup },
  );
  await page.reload();
  const dialog = page.getByRole("dialog", {
    name: "Перенос старого сохранения",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Персонаж для загрузки")).toHaveValue(b.id);
  expect(await downloadJson(page, "Скачать исходные данные")).toBe(legacy);
  expect(await downloadJson(page, "Скачать старую резервную копию")).toBe(
    backup,
  );
  await dialog.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY),
  ).toBe(legacy);
  await expect(
    page.getByRole("button", {
      name: "Перенести старое сохранение",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Перенести старое сохранение",
      exact: true,
    })
    .click();
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Перенести выбранного", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Второй старый", exact: true }),
  ).toBeVisible();
  await waitForSaved(page);
  const document = await savedDocument(page);
  expect(document.version).toBe(2);
  expect(document.character?.id).toBe(b.id);
  expect(
    await page.evaluate(
      (keys) => keys.map((key) => localStorage.getItem(key)),
      [BACKUP_KEY, DAMAGED_KEY],
    ),
  ).toEqual([null, null]);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Второй старый", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "Перенос старого сохранения" }),
  ).toHaveCount(0);
});

test("старая коллекция без активного ID требует явного выбора", async ({
  page,
}) => {
  const a = person(),
    b = person();
  a.identity.name = "Первый";
  b.identity.name = "Второй";
  a.mode = b.mode = "campaign";
  const legacy = JSON.stringify({
    version: 1,
    revision: 2,
    activeId: "missing",
    characters: [a, b],
  });
  await page.goto("./");
  await page.evaluate(
    ({ key, legacy }) => localStorage.setItem(key, legacy),
    { key: STORAGE_KEY, legacy },
  );
  await page.reload();
  const dialog = page.getByRole("dialog", {
    name: "Перенос старого сохранения",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Персонаж для загрузки")).toHaveValue("");
  await expect(
    dialog.getByRole("button", { name: "Перенести выбранного", exact: true }),
  ).toBeDisabled();
  await dialog.getByLabel("Персонаж для загрузки").selectOption(a.id);
  await dialog
    .getByRole("button", { name: "Перенести выбранного", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Первый", exact: true }),
  ).toBeVisible();
  await waitForSaved(page);
  expect((await savedDocument(page)).character?.id).toBe(a.id);
});

test("погибший лист остаётся до явной замены и не остаётся после неё", async ({
  page,
}) => {
  const dead = person();
  dead.mode = "campaign";
  dead.identity.name = "Погибший";
  dead.vitals.dead = true;
  await page.goto("./");
  await importCharacter(page, dead, "dead.json");
  await waitForSaved(page);
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Погибший", exact: true }),
  ).toBeVisible();
  expect((await savedCharacter(page)).vitals.dead).toBe(true);
  await page.locator(".character-menu > summary").click();
  await page.getByRole("button", { name: "Пустой лист", exact: true }).click();
  const dialog = page.getByRole("dialog", {
    name: "Начать пустой лист?",
    exact: true,
  });
  await expect(dialog).toContainText("Погибший");
  await dialog
    .getByRole("button", { name: "Создать пустой лист", exact: true })
    .click();
  await expect(dialog).toHaveCount(0);
  await waitForSaved(page);
  const document = await savedDocument(page);
  expect(document.character?.id).not.toBe(dead.id);
  expect(JSON.stringify(document)).not.toContain(dead.id);
  expect(
    await page.evaluate(
      (keys) => keys.map((key) => localStorage.getItem(key)),
      [BACKUP_KEY, DAMAGED_KEY],
    ),
  ).toEqual([null, null]);
});
