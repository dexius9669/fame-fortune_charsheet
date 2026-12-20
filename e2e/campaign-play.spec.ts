import {
  importCharacter,
  savedCharacter as saved,
  storedDocument,
  uploadJson,
  waitForSavedCharacter,
} from "./helpers";
import { test, expect, type Page, type Browser } from "@playwright/test";
import { readFileSync } from "node:fs";
import { STORAGE_KEY, parseCharacterJson } from "../src/storage";
import { movement } from "../src/engine/equipment";
import { moneyValue } from "../src/engine/core";
import { gearById } from "../src/data";

test.beforeEach(({ page }) => {
  page.setDefaultTimeout(10_000);
});

const control = (name: string) =>
  parseCharacterJson(readFileSync(`tests/fixtures/${name}-v3.json`, "utf8"))
    .character;

async function tab(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "Разделы листа" })
    .getByRole("button", { name, exact: true })
    .click();
}
/** Actual UI export, reload, and UI import into a separate clean browser storage. */
async function checkpoint(page: Page, browser: Browser) {
  await page.locator(".character-menu > summary").click();
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const json = readFileSync((await (await event).path())!, "utf8");
  const exported = parseCharacterJson(json).character;
  // Opening the menu can blur a focused numeric field, which commits the same
  // value again (new revision/updatedAt). Wait for that write before reading.
  await expect
    .poll(async () => (await storedDocument(page)).character)
    .toEqual(exported);
  expect(await saved(page)).toEqual(exported);
  const before = exported;
  await page.reload();
  expect(await saved(page)).toEqual(before);
  const clean = await browser.newContext(),
    target = await clean.newPage();
  await target.goto(page.url());
  await uploadJson(target, json, "campaign.json");
  await waitForSavedCharacter(target, before.id);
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

test("C/D: Альберт — оружие, щит, боеприпасы, Турмалин вручную и продажа", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const c = control("albert");
  await page.goto("./");
  await importCharacter(page, c, "campaign.json");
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
  await card
    .getByText("Свойства и применение · вручную", { exact: true })
    .click();
  await card
    .getByLabel("Активное свойство предмета (вручную)", { exact: true })
    .selectOption("darkness");
  await card
    .getByLabel(`Свойство предмета: ${tour.name}`, { exact: true })
    .selectOption("darkness");
  await card.getByLabel("Цель свойства", { exact: true }).fill("Вокруг Альберта");
  await card
    .getByRole("button", { name: "Записать воздействие вручную", exact: true })
    .click();
  const active = await checkpoint(page, browser);
  expect(
    active.magic.effects.some(
      (e) => e.name.startsWith("Турмалин") && e.active,
    ),
  ).toBe(true);
  expect(active.items.find((x) => x.id === tour.id)?.magic.activeMode).toBe(
    "darkness",
  );
  expect(
    active.items
      .filter((x) => x.catalogId === "arrows")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(99);
  const effect = active.magic.effects.find(
    (e) => e.name.startsWith("Турмалин") && e.active,
  )!;
  const effectCard = page.locator(`[data-effect="${effect.id}"]`);
  // Unchecking moves the row out of the active list, so do not wait for the
  // checkbox itself to remain mounted; assert the resulting record instead.
  await effectCard
    .getByLabel("Воздействие действует", { exact: true })
    .click();
  await expect(
    page.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const stored = JSON.parse(
        (await page.evaluate(
          (key) => localStorage.getItem(key),
          STORAGE_KEY,
        ))!,
      );
      return stored.character?.magic.effects.find(
        (e: { id: string }) => e.id === effect.id,
      )?.active;
    })
    .toBe(false);
  await card
    .getByText("Свойства и применение · вручную", { exact: true })
    .click();
  await card
    .getByLabel("Активное свойство предмета (вручную)", { exact: true })
    .selectOption("");
  const ended = await checkpoint(page, browser);
  expect(ended.items.find((x) => x.id === tour.id)?.magic.activeMode).toBe("");
  expect(ended.magic.effects.some((e) => e.active)).toBe(false);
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

test("B/C/E: Ержан — запасы, обучение и журнал с контрольными точками", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const original = parseCharacterJson(
    readFileSync("tests/fixtures/erzhan-v2.json", "utf8"),
  ).character;
  await page.goto("./");
  await importCharacter(page, original, "campaign.json");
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
  await checkpoint(page, browser);
  for (let day = 5; day <= 30; day += 5) {
    await journal(
      page,
      `День ${day}`,
      "Согласованные дни пути и стоянки: пища и вода получены по обстоятельствам, обучение отмечается отдельно.",
    );
    await checkpoint(page, browser);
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
  await journal(
    page,
    "Год кампании",
    "Длительная безопасная стоянка, продолжение учёбы и сохранение истории. Дни обучения не начисляются автоматически.",
  );
  const year = await checkpoint(page, browser);
  expect(year.education.find((x) => x.courseId === "swim")?.breaks.length).toBe(
    1,
  );
  expect(year.records.filter((x) => x.kind === "journal")).toHaveLength(7);
  expect(year.items.filter((x) => x.status === "owned").length).toBeGreaterThan(
    original.items.length,
  );
  expect(movement(year).load).toBeGreaterThanOrEqual(0);
});

test("B/D: Магусс — вода, упряжка, ручное Напряжение и воздействия", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  const c = control("maguss"),
    cart = c.companions.find((x) => x.kind === "transport")!,
    mule = c.companions.find((x) => x.kind === "animal")!;
  await page.goto("./");
  await importCharacter(page, c, "campaign.json");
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
  const feedDialog = page.getByRole("dialog");
  await feedDialog
    .getByText("Записать полученный корм без покупки", { exact: true })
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
  await tab(page, "Магия");
  await page
    .getByLabel("Текущее Напряжение (изменяется вручную)", { exact: true })
    .fill("4");
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  await page
    .getByLabel("Название воздействия", { exact: true })
    .fill("Зрение Мага");
  await page
    .getByLabel("Сведения: условия, срок, поддержание и напоминания", {
      exact: true,
    })
    .fill("Поддержание ведётся вручную; срок согласован с Рефери.");
  const recorded = await checkpoint(page, browser);
  expect(recorded.magic.strain).toBe(4);
  expect(recorded.magic.effects.some((e) => e.name === "Зрение Мага")).toBe(
    true,
  );
  await tab(page, "Магия");
  await page
    .getByLabel("Текущее Напряжение (изменяется вручную)", { exact: true })
    .fill("0");
  const cleared = await checkpoint(page, browser);
  expect(cleared.magic.strain).toBe(0);
});
