import { test, expect } from "@playwright/test";
import { person } from "../tests/helpers";
import { importCharacter, savedRepository } from "./helpers";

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
