import { test, expect, type Page } from "@playwright/test";
import { makeItem } from "../src/engine/equipment";
import { exportCharacter } from "../src/storage";
import { person, trained } from "../tests/helpers";

async function load(page: Page, character: ReturnType<typeof person>) {
  await page.goto("./");
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "checks.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportCharacter(character)),
  });
}

function campaign() {
  const c = person();
  trained(c, "weapon:shortbow");
  c.mode = "campaign";
  c.identity.name = "Проверяющий";
  const bow = makeItem("shortbow");
  bow.primary = true;
  c.items.push(bow);
  c.combat.activeWeaponId = bow.id;
  return c;
}

test("Проверки: панель и штрафы за дистанцию", async ({ page }) => {
  await load(page, campaign());
  await expect(page.locator(".checks")).toBeVisible();
  await page.locator(".checks > summary").click();
  await expect(page.locator(".checks")).toContainText("Спасбросок");
  await expect(page.locator(".checks")).toContainText("Мораль");
  await expect(page.locator(".checks")).toContainText("Рассудок");

  const row = page.locator(".weapon-row").filter({ hasText: "Лук, короткий" });
  const ba = row.locator(".weapon-ba");
  await expect(ba).toHaveText("+1");
  await row.getByRole("button").click();
  await page
    .getByLabel("Дистанция: Лук, короткий", { exact: true })
    .selectOption("far");
  await expect(ba).toHaveText("-1");
});

test("Магазин: доспех показывает БЗ, а не «Обычную вещь»", async ({ page }) => {
  await load(page, campaign());
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .getByText("Магазин · приобрести снаряжение", { exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Лёгкий доспех");
  await page
    .getByRole("button", { name: "Подробнее: Лёгкий доспех", exact: true })
    .click();
  const details = page.locator("#good-armor-light");
  await expect(details).toContainText("+1 к БЗ");
  await expect(details).not.toContainText("Обычная вещь");
});
