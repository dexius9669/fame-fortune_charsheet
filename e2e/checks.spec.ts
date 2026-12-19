import { importCharacter } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { makeItem } from "../src/engine/equipment";

import { person, trained } from "../tests/helpers";
import { caster } from "../tests/viii-1-helpers";

async function load(page: Page, character: ReturnType<typeof person>) {
  await page.goto("./");
  await importCharacter(page, character, "checks.json");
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

test("RR06: источник воздействия меняет защиту от Чар для Молнии", async ({
  page,
}) => {
  const c = caster();
  c.magic.animalPatron = {
    species: "Волк",
    active: true,
    activity: "",
    obligations: "",
    abilities: "",
    call: "",
    loss: "",
    notes: "",
    refereeException: "",
  };
  await load(page, c);
  await page.locator(".checks > summary").click();
  await page
    .getByLabel("Ситуативный спасбросок", { exact: true })
    .selectOption("lightning");
  const status = page
    .locator('[role="status"]')
    .filter({ hasText: "Ситуативный спасбросок" });
  await expect(status).toContainText("поправка 0");
  await page
    .getByLabel("Источник воздействия", { exact: true })
    .selectOption("charm");
  await expect(status).toContainText("поправка +1");
  await expect(status).toContainText("Покровитель: Волк");
  await page
    .getByLabel("Источник воздействия", { exact: true })
    .selectOption("other");
  await expect(status).toContainText("поправка 0");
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
