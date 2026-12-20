import { importCharacter } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { makeItem } from "../src/engine/equipment";
import {
  makeNaturalMaterialItem,
  setNaturalMaterialActive,
} from "../src/engine/natural-materials";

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

test("Проверки: панель, базовый БА и три дистанции лука", async ({ page }) => {
  await load(page, campaign());
  const checks = page.locator(".checks");
  await expect(checks).toBeVisible();
  await checks.locator(":scope > summary").click();
  await expect(checks).toContainText("Спасбросок");
  await expect(checks).toContainText("Мораль");
  await expect(checks).toContainText("Рассудок");
  // Внешних обстоятельств броска в памятке нет: списков выбора не осталось.
  await expect(checks.locator("select")).toHaveCount(0);

  const row = page.locator(".weapon-row").filter({ hasText: "Лук, короткий" });
  const ba = row.locator(".weapon-ba");
  // Строка показывает базовый БА, а не результат сохранённой дистанции.
  await expect(ba).toHaveText("+1");
  await row.getByRole("button").click();
  const details = page.locator("#selected-weapon");
  await expect(details.getByLabel(/Дистанция/)).toHaveCount(0);
  // У лука сразу три значения с дальностями в метрах.
  await expect(details.locator('[data-zone="close"]')).toHaveText(
    "Ближняя 30 м +1",
  );
  await expect(details.locator('[data-zone="medium"]')).toHaveText(
    "Средняя 60 м 0",
  );
  await expect(details.locator('[data-zone="far"]')).toHaveText(
    "Предельная 120 м -1",
  );
  await expect(ba).toHaveText("+1");
});

test("S04: сохранённая в JSON дистанция не меняет базовый БА и строку", async ({
  page,
}) => {
  const c = campaign();
  const bow = c.items[0];
  const twin = makeItem("shortbow");
  c.items.push(twin);
  c.combat.weaponRanges = { [bow.id]: "close", [twin.id]: "far" };
  await load(page, c);
  const rows = page.locator(".weapon-row").filter({ hasText: "Лук, короткий" });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("×2");
  await expect(rows.locator(".weapon-ba")).toHaveText("+1");
});

function patron(character: ReturnType<typeof caster>) {
  character.magic.animalPatron = {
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
  return character;
}

test("RR06: общая защита от Чар — одна строка со своим источником", async ({
  page,
}) => {
  await load(page, patron(caster()));
  const checks = page.locator(".checks");
  await checks.locator(":scope > summary").click();
  // Списков выбора обстоятельств больше нет: источник виден в самой строке.
  await expect(checks.locator("select")).toHaveCount(0);
  await expect(checks.getByLabel("Ситуативный спасбросок")).toHaveCount(0);
  await expect(checks.getByLabel("Источник воздействия")).toHaveCount(0);
  // Одна проверка — одна строка: прибавка и её источник стоят рядом.
  const charm = checks.locator('tr[data-save="magic"]');
  await expect(charm).toHaveCount(1);
  await expect(charm.locator("td").first()).toHaveText("Против Чар");
  await expect(charm.locator("td").last()).toHaveText("+1 · Покровитель: Волк");
  await expect(checks.getByText("Против Чар")).toHaveCount(1);
  // Частные проверки без собственного источника не выводятся.
  await expect(checks.locator('[data-save="lightning"]')).toHaveCount(0);
  await expect(checks.locator('[data-save="madness"]')).toHaveCount(0);
  await expect(checks).not.toContainText("Против очарования и телепатии");
});

test("S07: частная прибавка выводится со своим источником", async ({
  page,
}) => {
  const c = patron(caster());
  const pelt = makeNaturalMaterialItem("лисья-шкура", 1, true);
  c.items.push(pelt);
  setNaturalMaterialActive(c, pelt.id, true);
  await load(page, c);
  const checks = page.locator(".checks");
  await checks.locator(":scope > summary").click();
  await expect(checks.locator('[data-save="enchantment"]')).toHaveText(
    "Против очарования и телепатии +2 · Лисья шкура",
  );
  await expect(checks.locator('tr[data-save="magic"] td').last()).toHaveText(
    "+1 · Покровитель: Волк",
  );
  // «Против Чар» — единственная строка со своей прибавкой и источником.
  await expect(checks.locator('[data-save="magic"]')).toHaveCount(1);
  await expect(checks.getByText("Против Чар")).toHaveCount(1);
  // Сочетания не суммируются повторно: у каждой строки свой источник.
  await expect(checks.getByText("Покровитель: Волк")).toHaveCount(1);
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
