import { expect, type Page } from "@playwright/test";
import type { Character } from "../src/model/character";
import { exportCharacter, STORAGE_KEY, type Repository } from "../src/storage";

export async function waitForSaved(page: Page) {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
}

export async function savedRepository(page: Page): Promise<Repository> {
  await waitForSaved(page);
  return page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    STORAGE_KEY,
  );
}

export async function savedCharacter(page: Page): Promise<Character> {
  await waitForSaved(page);
  const character = await page.evaluate((key) => {
    const repository = JSON.parse(localStorage.getItem(key)!) as Repository;
    return repository.characters.find(
      (candidate) => candidate.id === repository.activeId,
    );
  }, STORAGE_KEY);
  if (!character)
    throw new Error("В сохранении отсутствует активный персонаж.");
  return character;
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
) {
  await uploadJson(page, exportCharacter(character), name);
}
