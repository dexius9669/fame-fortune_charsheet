import { test, expect } from "@playwright/test";
import { catalogs } from "../src/data";
import { finishCreation } from "../src/engine/character";
import { magician, person } from "../tests/helpers";
import { importCharacter, savedRepository, waitForSaved } from "./helpers";

test("отмена импорта возвращает список персонажей, повторный импорт сбрасывает выбор", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  await page.goto("./");
  await importCharacter(page, c);
  const before = await savedRepository(page);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page.getByRole("button", { name: /^Персонажи/ }).click();
  const manager = page.getByRole("dialog", {
    name: "Ваши персонажи",
    exact: true,
  });
  await expect(manager).toBeVisible();
  const incoming = structuredClone(c);
  incoming.identity.name = "Входящая версия";
  await importCharacter(page, incoming);
  const importer = page.getByRole("dialog", {
    name: "Персонаж уже существует",
    exact: true,
  });
  await expect(manager).toHaveCount(0);
  await importer
    .getByLabel("Действие для Входящая версия")
    .selectOption("copy");
  await importer.getByLabel("Закрыть диалог").click();
  await expect(manager).toBeVisible();
  expect(await savedRepository(page)).toEqual(before);
  await manager.getByLabel("Закрыть диалог").click();
  await expect(page.locator('.tab-bar [aria-current="page"]')).toHaveText(
    "Имущество",
  );
  await page.getByRole("button", { name: /^Персонажи/ }).click();
  await importCharacter(page, incoming);
  await expect(importer.getByLabel("Действие для Входящая версия")).toHaveValue(
    "",
  );
  await expect(
    importer.getByRole("button", {
      name: "Импортировать выбранных",
      exact: true,
    }),
  ).toBeDisabled();
  await importer
    .getByLabel("Действие для Входящая версия")
    .selectOption("copy");
  await importer
    .getByRole("button", { name: "Импортировать выбранных", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: "Входящая версия (импорт)",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.tab-bar [aria-current="page"]')).toHaveText(
    "Персонаж",
  );
  const after = await savedRepository(page);
  expect(after.characters).toHaveLength(2);
  expect(after.characters.find((x) => x.id === c.id)).toEqual(c);
  expect(after.activeId).not.toBe(c.id);
  expect(
    after.characters.find((x) => x.id === after.activeId)?.identity.name,
  ).toBe("Входящая версия (импорт)");
});

test("справочник сохраняет поиск после закрытия и открывается из описания формулы", async ({
  page,
}) => {
  const c = magician();
  finishCreation(c);
  const spell = catalogs.spells.find((x) => x.id === c.magic.known[0])!;
  await page.goto("./");
  await importCharacter(page, c);
  await waitForSaved(page);
  await page.getByRole("button", { name: "Справочник", exact: true }).click();
  const reference = page.getByRole("dialog", {
    name: "Справочник правил 3.3.16",
    exact: true,
  });
  await reference.getByLabel("Поиск раздела правил").fill("Наследство");
  await expect(reference.locator(".rule > summary").first()).toContainText(
    /Наследство/i,
  );
  await reference.getByLabel("Закрыть диалог").click();
  await page.getByRole("button", { name: "Справочник", exact: true }).click();
  await expect(reference.getByLabel("Поиск раздела правил")).toHaveValue(
    "Наследство",
  );
  await reference.getByLabel("Закрыть диалог").click();
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await page
    .getByText("Каталог Чар, Песен и Рун · обучение", { exact: true })
    .click();
  await page.getByLabel("Поиск магической формулы").fill(spell.name);
  const card = page.locator(".spell-list > .spell").first();
  await card.locator(":scope > summary").click();
  await card
    .getByRole("button", { name: "Полное описание в справочнике", exact: true })
    .click();
  await expect(reference).toBeVisible();
  await expect(reference.getByLabel("Поиск раздела правил")).toHaveValue(
    spell.name,
  );
  await expect(reference.locator(".rule > summary").first()).toContainText(
    spell.name,
  );
  await reference.getByLabel("Закрыть диалог").click();
  await page.getByRole("button", { name: "Справочник", exact: true }).click();
  await expect(reference.getByLabel("Поиск раздела правил")).toHaveValue(
    spell.name,
  );
});
