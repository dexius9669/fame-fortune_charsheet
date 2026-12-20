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

/** Read the stored document without waiting for the "saved" marker. */
export async function storedDocument(page: Page): Promise<LocalSave> {
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    STORAGE_KEY,
  );
}

/**
 * Wait for the stored sheet to carry the given id. The "saved" marker alone is
 * also visible on an empty sheet, so a fresh-context import can otherwise be
 * read before the write lands.
 */
export async function waitForSavedCharacter(page: Page, id: string) {
  await expect
    .poll(
      () =>
        page.evaluate((key) => {
          try {
            const document = JSON.parse(localStorage.getItem(key) ?? "null");
            return document?.character?.id ?? null;
          } catch {
            return null;
          }
        }, STORAGE_KEY),
      { timeout: 5000 },
    )
    .toBe(id);
}

/** Confirm the course modal opened by the creation «Добавить: ...» button. */
export async function confirmCourse(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Добавить обучение", exact: true })
    .click();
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

/** Upload raw JSON and confirm the replace-sheet dialog when a sheet is open. */
export async function importRaw(
  page: Page,
  content: string,
  name = "character.json",
) {
  const hadSheet = (await page.locator(".character-bar").count()) > 0;
  await uploadJson(page, content, name);
  if (!hadSheet) return;
  const dialog = page.getByRole("dialog", {
    name: "Заменить текущий лист?",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog
    .getByRole("button", { name: "Заменить лист", exact: true })
    .click();
}

export async function importCharacter(
  page: Page,
  character: Character,
  name = "character.json",
  options: { replace?: boolean } = {},
) {
  const content = exportCharacter(character);
  if (options.replace === false) {
    await uploadJson(page, content, name);
    return;
  }
  await importRaw(page, content, name);
}
