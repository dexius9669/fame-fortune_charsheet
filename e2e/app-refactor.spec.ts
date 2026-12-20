import { test, expect } from "@playwright/test";
import { person } from "../tests/helpers";
import {
  importCharacter,
  savedDocument,
  uploadJson,
} from "./helpers";
import { exportCharacter } from "../src/storage";

test("отмена замены оставляет лист и раздел; повторная замена сбрасывает переход", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  await page.goto("./");
  await importCharacter(page, c);
  const before = await savedDocument(page);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await expect(page.locator('.tab-bar [aria-current="page"]')).toHaveText(
    "Имущество",
  );
  const incoming = structuredClone(c);
  incoming.identity.name = "Входящая версия";
  await importCharacter(page, incoming, "character.json", { replace: false });
  const dialog = page.getByRole("dialog", {
    name: "Заменить текущий лист?",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Кенхельм");
  await expect(dialog).toContainText("Входящая версия");
  await dialog.getByLabel("Закрыть диалог").click();
  await expect(dialog).toHaveCount(0);
  expect(await savedDocument(page)).toEqual(before);
  await expect(page.locator('.tab-bar [aria-current="page"]')).toHaveText(
    "Имущество",
  );
  await uploadJson(page, exportCharacter(incoming), "character.json");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Заменить лист", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: "Входящая версия",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator('.tab-bar [aria-current="page"]')).toHaveText(
    "Персонаж",
  );
  const after = await savedDocument(page);
  expect(after.character?.identity.name).toBe("Входящая версия");
  expect(after.character?.id).toBe(c.id);
});
