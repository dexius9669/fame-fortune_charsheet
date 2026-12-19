import { expect, type Page } from "@playwright/test";
import type { Character } from "../src/model/character";
import { exportCharacter, STORAGE_KEY, type LocalSave } from "../src/storage";

export async function waitForSaved(page: Page) {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
}

export async function savedDocument(page: Page): Promise<LocalSave> {
  await waitForSaved(page);
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    STORAGE_KEY,
  );
}

export async function savedCharacter(page: Page): Promise<Character> {
  const document = await savedDocument(page);
  if (!document.character)
    throw new Error("В сохранении отсутствует персонаж.");
  return document.character;
}

/** Upload only: import decisions and success/error checks belong to the scenario. */
export async function uploadJson(
  page: Page,
  content: string,
  name = "character.json",
) {
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name,
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
}

export async function importCharacter(
  page: Page,
  character: Character,
  name = "character.json",
  options: { replace?: boolean } = {},
) {
  const hadSheet = (await page.locator(".character-bar").count()) > 0;
  await uploadJson(page, exportCharacter(character), name);
  if (hadSheet && options.replace !== false) {
    const dialog = page.getByRole("dialog", {
      name: "Заменить текущий лист?",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    await dialog
      .getByRole("button", { name: "Заменить лист", exact: true })
      .click();
  }
}
