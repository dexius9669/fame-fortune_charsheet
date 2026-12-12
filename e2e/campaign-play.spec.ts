import { test, expect, type Page, type Browser } from "@playwright/test";
import { readFileSync } from "node:fs";
import type { Character } from "../src/model/character";
import {
  exportCharacter,
  importJson,
  STORAGE_KEY,
  type Repository,
} from "../src/storage";
import { movement } from "../src/engine/equipment";
import { moneyValue } from "../src/engine/core";
import { gearById } from "../src/data";

test.beforeEach(({ page }) => {
  page.setDefaultTimeout(10_000);
});

const control = (name: string) =>
  importJson(readFileSync(`tests/fixtures/${name}-v3.json`, "utf8"))
    .characters[0];
async function upload(page: Page, content: string) {
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "campaign.json",
    mimeType: "application/json",
    buffer: Buffer.from(content),
  });
}
async function saved(page: Page): Promise<Character> {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  return page.evaluate((key) => {
    const r = JSON.parse(localStorage.getItem(key)!) as Repository;
    return r.characters.find((c) => c.id === r.activeId)!;
  }, STORAGE_KEY);
}
async function tab(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Разделы листа" })
    .getByRole("button", { name, exact: true })
    .click();
}
/** Actual UI export, reload, and UI import into a separate clean browser storage. */
async function checkpoint(page: Page, browser: Browser) {
  const before = await saved(page);
  await page.locator(".character-menu > summary").click();
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const json = readFileSync((await (await event).path())!, "utf8");
  expect(importJson(json).characters[0]).toEqual(before);
  await page.reload();
  expect(await saved(page)).toEqual(before);
  const clean = await browser.newContext(),
    target = await clean.newPage();
  await target.goto(page.url());
  await upload(target, json);
  expect(await saved(target)).toEqual(before);
  await clean.close();
  return before;
}
async function journal(page: Page, name: string, description: string) {
  await tab(page, "Журнал");
  await page.getByRole("button", { name: /^Журнал приключений/ }).click();
  await page
    .getByRole("button", { name: "+ Новая запись", exact: true })
    .click();
  await page.getByLabel("Название записи", { exact: true }).fill(name);
  await page.getByLabel("Описание записи", { exact: true }).fill(description);
  await page.getByRole("button", { name: "Готово", exact: true }).click();
}
async function restHours(page: Page, hours: number) {
  await tab(page, "Персонаж");
  await page
    .getByRole("button", { name: "Отдых и усталость", exact: true })
    .click();
  await page.getByLabel("Длительность отдыха, часов").fill(String(hours));
  await page
    .getByLabel("Безопасность, кров и необходимые условия отдыха")
    .check();
  await page.getByRole("button", { name: "Учесть отдых", exact: true }).click();
  await page.getByLabel("Закрыть диалог").click();
}

test("C/D: Альберт — оружие, щит, боеприпасы, Турмалин и продажа после схватки", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const c = control("albert");
  await page.goto("./");
  await upload(page, exportCharacter(c));
  await tab(page, "Имущество");
  await page
    .getByText("Магазин · приобрести снаряжение", { exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill(gearById.buckler.name);
  await page
    .getByRole("button", {
      name: `Купить ${gearById.buckler.name}`,
      exact: true,
    })
    .click();
  await tab(page, "Персонаж");
  await page
    .getByRole("button", { name: "Начать схватку", exact: true })
    .click();
  const bow = page.locator(".weapon-row").filter({ hasText: "Лук, составной" });
  await bow.getByRole("button").first().click();
  await page
    .getByRole("button", {
      name: "Израсходовать: стрела для Лук, составной",
      exact: true,
    })
    .click();
  const knife = page.locator(".weapon-row").filter({ hasText: "Кинжал" });
  await knife.getByRole("button").first().click();
  await page.getByRole("button", { name: "Взять в руку", exact: true }).click();
  await page
    .getByRole("button", { name: "Подготовить щит", exact: true })
    .click();
  const tour = c.items.find((x) => x.name === "Турмалин")!;
  const card = page.locator(`[data-magic-item="${tour.id}"]`);
  await card.getByText("Пробудить талисман", { exact: true }).click();
  await card.getByLabel("Цель", { exact: true }).fill("Вокруг Альберта");
  await card
    .getByRole("button", { name: "Пробудить · 3 раунда", exact: true })
    .click();
  for (let i = 0; i < 3; i++)
    await page
      .getByRole("button", { name: "Завершить раунд подготовки", exact: true })
      .click();
  const active = await checkpoint(page, browser);
  expect(
    active.magic.effects.some((e) => e.sourceItemId === tour.id && e.active),
  ).toBe(true);
  expect(
    active.items
      .filter((x) => x.catalogId === "arrows")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(99);
  await page.getByText("Учёт игрового времени", { exact: true }).click();
  for (let i = 0; i < 3; i++)
    await page
      .getByRole("button", { name: "Учесть игровой раунд", exact: true })
      .click();
  await page
    .getByRole("button", { name: "Завершить схватку", exact: true })
    .click();
  const ended = await checkpoint(page, browser);
  expect(ended.items.find((x) => x.id === tour.id)?.magic.activeMode).toBe("");
  expect(
    ended.magic.effects.find((e) => e.sourceItemId === tour.id)?.active,
  ).toBe(false);
  await tab(page, "Имущество");
  await page
    .getByRole("button", { name: "Подробнее: Лом", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Продать / передать", exact: true })
    .click();
  await page
    .getByLabel("Фактически получено бронзовых монет", { exact: true })
    .fill("10");
  await page
    .getByRole("button", { name: "Записать передачу", exact: true })
    .click();
  const sold = await checkpoint(page, browser);
  expect(sold.items.find((x) => x.catalogId === "crowbar")?.status).toBe(
    "given",
  );
  expect(moneyValue(sold.money)).toBe(moneyValue(ended.money) + 10);
});

test("A: с нуля — возраст, наследство, образование, закупка, мул и перенос JSON", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.goto("./");
  await page
    .getByRole("button", { name: "Создать персонажа", exact: true })
    .click();
  await page
    .getByText("Дополнительно: ручной ввод, броски и формулы", { exact: true })
    .click();
  await page
    .getByLabel("Ручной ввод по решению Рефери", { exact: true })
    .check();
  for (const name of [
    "Сила",
    "Ловкость",
    "Здоровье",
    "Ум",
    "Проницательность",
    "Храбрость",
    "Внешность",
  ])
    await page.getByLabel(name, { exact: true }).fill("10");
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page
    .getByText(
      "Дополнительно: происхождение, возраст и недоступное для обучения время",
      { exact: true },
    )
    .click();
  await page.getByLabel("Возраст, лет", { exact: true }).fill("20");
  await page.getByLabel("Возраст, лет", { exact: true }).blur();
  await page
    .getByRole("button", { name: "Удвоить возраст", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Снизить: Сила", exact: true })
    .click();
  await page.evaluate(() => {
    Math.random = () => 0.1;
  });
  await page
    .getByRole("button", {
      name: "Провести одну проверку наследства",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Добавить: Егерь", exact: true })
    .click();
  const approval = page.getByLabel(
    "Начальное образование согласовано с Рефери",
    { exact: true },
  );
  if (!(await approval.isVisible()))
    await page.locator(".mobile-selection-disclosure > summary").click();
  await approval.check();
  await page.getByRole("button", { name: "4 Снаряжение", exact: true }).click();
  await page.evaluate(() => {
    Math.random = () => 0.99;
  });
  await page
    .getByRole("button", { name: "Определить начальный капитал", exact: true })
    .click();
  for (const name of [
    "Кинжал",
    "Пони / мул",
    "Бурдюк на дневной запас человека, продаётся пустым",
  ])
    await page
      .getByRole("button", { name: `Купить ${name}`, exact: true })
      .click();
  const mule = (await saved(page)).companions[0].id;
  await page.getByLabel("Куда складывать покупки").selectOption(mule);
  await page
    .getByRole("button", {
      name: "Купить Обычный рацион на 7 дней",
      exact: true,
    })
    .click();
  await page.getByRole("button", { name: "5 Завершение", exact: true }).click();
  await page
    .getByLabel("Имя персонажа", { exact: true })
    .fill("Искатель долгой кампании");
  await page
    .getByRole("button", { name: "Завершить создание персонажа", exact: true })
    .click();
  const c = await checkpoint(page, browser);
  expect(c.mode).toBe("campaign");
  expect(c.generation.inheritance.checked).toBe(true);
  expect(c.education.some((x) => x.completed)).toBe(true);
  expect(
    c.items.some((x) => x.catalogId === "ration" && x.location === mule),
  ).toBe(true);
});

test("B/C/E: Ержан — запасы, схватка, обучение, 30 дней и год с контрольными точками", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const original = importJson(
    readFileSync("tests/fixtures/erzhan-v2.json", "utf8"),
  ).characters[0];
  await page.goto("./");
  await upload(page, exportCharacter(original));
  await tab(page, "Имущество");
  await page
    .getByText("Магазин · приобрести снаряжение", { exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Обычный рацион");
  await page
    .getByRole("button", {
      name: "Купить Обычный рацион на 7 дней",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "Купить Обычный рацион на 7 дней",
      exact: true,
    })
    .click();
  const paid = await saved(page);
  expect(paid.money.silver * 100 + paid.money.bronze).toBe(60);
  await page
    .getByRole("button", { name: "Выбрать несколько", exact: true })
    .click();
  await page
    .getByLabel("Раздел имущества", { exact: true })
    .selectOption(original.companions[0].id);
  await page
    .getByRole("dialog")
    .getByRole("checkbox", { name: /^Стрелы/ })
    .check();
  await page
    .getByLabel("Переложить единиц: Стрелы, 20 шт.", { exact: true })
    .fill("20");
  await page.getByLabel("Куда переложить выбранное").selectOption("self");
  await page
    .getByRole("button", { name: "Переложить выбранное", exact: true })
    .click();
  const moved = await saved(page);
  expect(movement(moved).load).toBeGreaterThan(movement(paid).load);
  await tab(page, "Персонаж");
  await page
    .getByRole("button", { name: "Наполнить бурдюк", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Выпить воду из бурдюка", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Наполнить бурдюк", exact: true })
    .click();
  await page
    .getByRole("button", { name: /^Израсходовать: Обычный рацион/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: "Отдых и усталость", exact: true })
    .click();
  await page.getByLabel("Обычная физическая усталость").selectOption("tired");
  await page
    .getByLabel("Причина усталости")
    .fill("Согласованный переход перед стоянкой");
  await page.getByLabel("Закрыть диалог").click();
  const bow = page.locator(".weapon-row").filter({ hasText: "Лук, составной" });
  await bow.getByRole("button").first().click();
  await page
    .getByRole("button", {
      name: "Израсходовать: стрела для Лук, составной",
      exact: true,
    })
    .click();
  expect(
    (await saved(page)).items
      .filter((x) => x.catalogId === "arrows")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(39);
  await page
    .getByRole("button", { name: "Начать схватку", exact: true })
    .click();
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(page.locator(".state-line")).toContainText("Ослаблен");
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page.getByLabel("Добавляемое состояние").selectOption("knockedDown");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page.getByLabel("Закрыть диалог").click();
  await page
    .getByRole("button", {
      name: "Завершить состояние: Сбит с ног",
      exact: true,
    })
    .click();
  await page.locator(".checks > summary").click();
  await expect(page.locator(".checks")).toContainText("Мораль");
  await page
    .getByRole("button", { name: "Завершить схватку", exact: true })
    .click();
  await checkpoint(page, browser);
  for (let day = 5; day <= 30; day += 5) {
    await restHours(page, 120);
    await journal(
      page,
      `День ${day}`,
      "Согласованные дни пути и стоянки: пища и вода получены по обстоятельствам, обучение отмечается отдельно.",
    );
    const c = await checkpoint(page, browser);
    expect(c.magic.timeHours).toBe(original.magic.timeHours + day * 24);
    expect(c.vitals.wounds).toBe(0);
  }
  await tab(page, "Образование");
  await page.getByLabel("Поиск обучения").fill("Плавание");
  await page
    .getByRole("button", { name: "Добавить: Плавание", exact: true })
    .click();
  await page
    .getByText("Дополнительно: свои курсы, зачёт, прогресс и решения Рефери", {
      exact: true,
    })
    .click();
  const course = page.locator(".education-row").filter({ hasText: "Плавание" });
  await course.getByRole("button", { name: "Плавание", exact: true }).click();
  await page.getByLabel("Наставник", { exact: true }).fill("Наставник у реки");
  await page.getByLabel("Требования курса выполнены", { exact: true }).check();
  await page
    .getByLabel("Пройденное учебное время, дней", { exact: true })
    .fill("10");
  await page.getByText("Учесть перерыв", { exact: true }).click();
  await page.getByLabel("Длительность перерыва, дней").fill("15");
  await page
    .getByRole("button", {
      name: "Записать перерыв и применить последствия",
      exact: true,
    })
    .click();
  await checkpoint(page, browser);
  await restHours(page, 335 * 24);
  await journal(
    page,
    "Год кампании",
    "Длительная безопасная стоянка, продолжение учёбы и сохранение истории. Дни обучения не начисляются автоматически.",
  );
  const year = await checkpoint(page, browser);
  expect(year.magic.timeHours).toBe(original.magic.timeHours + 365 * 24);
  expect(year.education.find((x) => x.courseId === "swim")?.breaks.length).toBe(
    1,
  );
  expect(year.records.filter((x) => x.kind === "journal")).toHaveLength(7);
  expect(year.items.filter((x) => x.status === "owned").length).toBeGreaterThan(
    original.items.length,
  );
  expect(movement(year).load).toBeGreaterThanOrEqual(0);
});

test("B/D: Магусс — вода, упряжка, прерывание, сотворение, отдых и продолжение магии", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const c = control("maguss"),
    cart = c.companions.find((x) => x.kind === "transport")!,
    mule = c.companions.find((x) => x.kind === "animal")!;
  await page.goto("./");
  await upload(page, exportCharacter(c));
  await tab(page, "Имущество");
  const card = page.locator(`[data-carrier="${cart.id}"]`);
  await card.getByRole("button", { name: "Запрячь", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("checkbox", { name: mule.name, exact: true })
    .check();
  await page
    .getByRole("button", { name: "Назначить упряжку", exact: true })
    .click();
  await card.getByRole("button", { name: /^Груз ·/ }).click();
  await page
    .locator('[data-stock="waterskin"]')
    .getByRole("button", { name: "Вода", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Наполнить все доступные", exact: true })
    .click();
  const muleCard = page.locator(`[data-carrier="${mule.id}"]`);
  await muleCard
    .getByLabel(`Дополнительные действия: ${mule.name}`, { exact: true })
    .click();
  await muleCard
    .getByRole("button", { name: "Записать полученный корм", exact: true })
    .click();
  await page.getByLabel("Корм, предметов Нагрузки", { exact: true }).fill("2");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Записать полученный корм", exact: true })
    .click();
  await muleCard.getByRole("button", { name: /^Груз ·/ }).click();
  await page
    .getByRole("button", { name: new RegExp(`^Израсходовать: Корм для`) })
    .click();
  const prepared = await checkpoint(page, browser);
  expect(prepared.items.find((x) => x.feedFor === mule.id)?.quantity).toBe(1);
  expect(prepared.companions.find((x) => x.id === mule.id)?.draftFor).toBe(
    cart.id,
  );
  expect(
    prepared.items
      .filter((x) => x.catalogId === "waterskin")
      .every((x) => x.waterLevel === 1),
  ).toBe(true);
  // Explicitly resolve the historical preparation without inventing its remaining duration.
  await page
    .getByText("Уточнить старую подготовку · решение Рефери", { exact: true })
    .click();
  await page
    .getByLabel("Основание: подтверждено обычное сотворение", { exact: true })
    .fill("Рефери подтвердил обычное Зрение Мага; осталось 25 минут");
  await page
    .getByLabel("Осталось времени по решению Рефери", { exact: true })
    .fill("25");
  await page
    .getByRole("button", {
      name: "Подтвердить старое обычное сотворение",
      exact: true,
    })
    .click();
  await page
    .locator("[data-effect]")
    .getByRole("button", { name: "Зафиксировать применение", exact: true })
    .click();
  await tab(page, "Магия");
  await page
    .getByRole("combobox", {
      name: "Известная формула для применения",
      exact: true,
    })
    .selectOption("common:зрение-мага");
  await page
    .getByRole("button", {
      name: "Начать подготовку и накопить Напряжение",
      exact: true,
    })
    .click();
  const starting = await checkpoint(page, browser);
  expect(starting.magic.preparation!.status).toBe("preparing");
  await tab(page, "Магия");
  await page
    .getByRole("button", { name: "Попадание / прерывание", exact: true })
    .click();
  const interrupted = await saved(page);
  expect(interrupted.magic.strain).toBe(starting.magic.strain);
  await page
    .getByRole("combobox", {
      name: "Известная формула для применения",
      exact: true,
    })
    .selectOption("common:зрение-мага");
  await page
    .getByRole("button", {
      name: "Начать подготовку и накопить Напряжение",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "Завершить раунд подготовки", exact: true })
    .click();
  await page
    .locator("[data-effect]")
    .filter({ hasText: "Ожидает разрешения результата" })
    .getByRole("button", { name: "Зафиксировать применение", exact: true })
    .click();
  const done = await checkpoint(page, browser);
  expect(done.magic.effects.length).toBeGreaterThan(c.magic.effects.length);
  await restHours(page, 24);
  const rested = await checkpoint(page, browser);
  expect(rested.magic.strain).toBe(0);
});
