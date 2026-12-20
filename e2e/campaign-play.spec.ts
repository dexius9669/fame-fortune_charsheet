import {
  confirmCourse,
  importCharacter,
  savedCharacter as saved,
  storedDocument,
  uploadJson,
  waitForSaved,
  waitForSavedCharacter,
} from "./helpers";
import { test, expect, type Page, type Browser } from "@playwright/test";
import { readFileSync } from "node:fs";
import { STORAGE_KEY, parseCharacterJson } from "../src/storage";
import {
  equip,
  makeItem,
  movement,
  waterAmount,
} from "../src/engine/equipment";
import { moneyValue } from "../src/engine/core";
import { gearById } from "../src/data";
import { person } from "../tests/helpers";
import { caster, charm } from "../tests/viii-1-helpers";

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
/** Событие кампании одной строкой в поле «Заметки» на листе. */
const dayNote = (day: number) =>
  `День ${day}. Согласованные дни пути и стоянки: пища и вода получены по обстоятельствам, обучение отмечается отдельно.`;
const yearNote =
  "Год кампании. Длительная безопасная стоянка, продолжение учёбы и сохранение истории. Дни обучения не начисляются автоматически.";
/** Дописать строку в заметки листа: курсор ставится в уже начатый текст. */
async function note(page: Page, line: string) {
  await tab(page, "Персонаж");
  const field = page.getByLabel("Заметки", { exact: true });
  const current = await field.inputValue();
  const next = current ? `${current}\n${line}` : line;
  await field.fill(next);
  await expect(field).toHaveValue(next);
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
  // The full item card lives in inventory; reference-only Турмалин offers no
  // manual property selector, because it changes no game values.
  await tab(page, "Имущество");
  const tourRow = page.locator(`[data-item="${tour.id}"]`);
  await tourRow
    .getByRole("button", { name: "Подробнее: Турмалин", exact: true })
    .click();
  const card = page.locator(`[data-magic-item="${tour.id}"]`);
  await expect(card).toBeVisible();
  await expect(card).toContainText("На три раунда поглощает весь свет");
  await expect(
    card.getByLabel("Активное свойство предмета", { exact: true }),
  ).toHaveCount(0);
  await tab(page, "Персонаж");
  await expect(page.locator("main [data-magic-item]")).toHaveCount(0);
  // The single effects list on the main sheet is the only way to record it.
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const draft = page.locator(".active-effect-draft");
  await draft
    .getByLabel("Название воздействия", { exact: true })
    .fill("Турмалин · Поглощение света");
  await draft.getByLabel("Цель", { exact: true }).fill("Вокруг Альберта");
  await draft
    .getByLabel("Сведения: условия, срок, поддержание и напоминания", {
      exact: true,
    })
    .fill("Тьма в радиусе 30 м на три раунда.");
  await draft
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  const active = await checkpoint(page, browser);
  expect(active.items.find((x) => x.id === tour.id)?.magic.activeMode).toBe("");
  expect(
    active.magic.effects.some(
      (e) => e.name.startsWith("Турмалин") && e.active,
    ),
  ).toBe(true);
  expect(
    active.items
      .filter((x) => x.catalogId === "arrows")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(99);
  const effect = active.magic.effects.find(
    (e) => e.name.startsWith("Турмалин") && e.active,
  )!;
  const effectCard = page.locator(`[data-effect="${effect.id}"]`);
  await expect(effectCard).toContainText("Цель: Вокруг Альберта");
  await effectCard.getByRole("button", { name: "Завершить", exact: true }).click();
  await expect(
    page.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(`[data-effect="${effect.id}"]`)).toHaveCount(0);
  await waitForSaved(page);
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
  const ended = await checkpoint(page, browser);
  expect(ended.items.find((x) => x.id === tour.id)?.magic.activeMode).toBe("");
  expect(ended.magic.effects.some((e) => e.active)).toBe(false);
  // History stays collapsed after reload and opens to the full record.
  await expect(
    page.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(`[data-effect="${effect.id}"]`)).toHaveCount(0);
  await page
    .getByText("Завершённые воздействия · 1", { exact: true })
    .click();
  await expect(page.locator(`[data-effect="${effect.id}"]`)).toContainText(
    "Турмалин · Поглощение света",
  );
  await expect(page.locator(`[data-effect="${effect.id}"]`)).toContainText(
    "Тьма в радиусе 30 м на три раунда.",
  );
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
    .getByText("Дополнительно: ручной ввод и броски", { exact: true })
    .click();
  await page
    .getByLabel("Ручной режим всего создания по решению Рефери", { exact: true })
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
      name: "Проверить наследство",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await page.getByLabel("Поиск обучения").fill("Егерь");
  await page
    .getByRole("button", { name: "Добавить: Егерь", exact: true })
    .click();
  await confirmCourse(page);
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

test("B/C/E: Ержан — запасы, обучение и заметки с контрольными точками", async ({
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
  // Сводка припасов и пути одна — на вкладке имущества, а не на главном листе.
  await expect(page.locator(".logistics-summary")).toHaveCount(0);
  await expect(page.getByText("Припасы и путь")).toHaveCount(0);
  // На листе остаётся только расход; пополнение воды живёт в имуществе.
  await expect(
    page.getByRole("button", { name: "Наполнить бурдюк", exact: true }),
  ).toHaveCount(0);
  const water = (state: typeof original) =>
    state.items
      .filter((x) => x.catalogId === "waterskin")
      .reduce((n, x) => n + waterAmount(x), 0);
  expect(water(await saved(page))).toBe(1);
  await page
    .getByRole("button", { name: "Выпить воду из бурдюка", exact: true })
    .click();
  expect(water(await saved(page))).toBe(0);
  await expect(
    page.locator(".supply-row").filter({ hasText: "Вода" }),
  ).toContainText("1 пустой бурдюк при себе · запас 0 из 1 дневной нормы");
  await expect(
    page.getByRole("button", { name: "Выпить воду из бурдюка", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "Израсходовать: рацион", exact: true })
    .click();
  expect(
    (await saved(page)).items
      .filter((x) => x.catalogId === "ration")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(13);
  // Наполнение — поштучно, в имуществе; здесь же единственная сводка пути.
  await tab(page, "Имущество");
  await expect(page.locator(".logistics-summary")).toHaveCount(1);
  await page
    .locator('[data-catalog="waterskin"]')
    .getByRole("button", { name: "Вода", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Наполнить один", exact: true })
    .click();
  expect(water(await saved(page))).toBe(1);
  await tab(page, "Персонаж");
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
    await note(page, dayNote(day));
    await checkpoint(page, browser);
  }
  await tab(page, "Персонаж");
  const education = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
  await education
    .getByRole("button", { name: "Добавить", exact: true })
    .click();
  const addDialog = page.getByRole("dialog", {
    name: "Добавить запись",
    exact: true,
  });
  await expect(addDialog).toBeVisible();
  await addDialog.getByLabel("Поиск обучения", { exact: true }).fill("Плавание");
  await addDialog
    .getByRole("button", { name: "Добавить: Плавание", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).education.filter((x) => x.courseId === "swim").length)
    .toBe(1);
  const learned = await saved(page);
  const swim = learned.education.filter((x) => x.courseId === "swim");
  expect(swim).toHaveLength(1);
  expect(swim[0]).toMatchObject({
    completed: true,
    assignedDays: 0,
    studiedDays: 0,
    requirementsConfirmed: false,
    breaks: [],
  });
  await checkpoint(page, browser);
  await note(page, yearNote);
  const year = await checkpoint(page, browser);
  const yearSwim = year.education.filter((x) => x.courseId === "swim");
  expect(yearSwim).toHaveLength(1);
  expect(yearSwim[0]).toMatchObject({ completed: true, breaks: [] });
  // Семь событий кампании живут в заметках листа, а не в отдельных карточках.
  expect(year.identity.notes.split("\n")).toEqual([
    ...[5, 10, 15, 20, 25, 30].map(dayNote),
    yearNote,
  ]);
  expect(year.records).toEqual(original.records);
  await expect(page.locator(".record-card")).toHaveCount(0);
  // Лист с заметками не прокручивается по горизонтали на узких экранах.
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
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
  const strain = page.getByLabel("Текущее Напряжение", { exact: true });
  await strain.fill("4");
  await strain.blur();
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const draft = page.locator(".active-effect-draft");
  await draft
    .getByLabel("Название воздействия", { exact: true })
    .fill("Зрение Мага");
  await draft
    .getByLabel("Сведения: условия, срок, поддержание и напоминания", {
      exact: true,
    })
    .fill("Поддержание ведётся вручную; срок согласован с Рефери.");
  await draft
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  const recorded = await checkpoint(page, browser);
  expect(recorded.magic.strain).toBe(4);
  expect(
    recorded.magic.effects.some((e) => e.name === "Зрение Мага" && e.active),
  ).toBe(true);
  const afterReload = page.getByLabel("Текущее Напряжение", { exact: true });
  await expect(afterReload).toHaveValue("4");
  await afterReload.fill("0");
  await afterReload.blur();
  const cleared = await checkpoint(page, browser);
  expect(cleared.magic.strain).toBe(0);
});

test("D: Бык — 7→14→7, снятие зачарования очищает режим, повторная отметка не возвращает эффект", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = person();
  c.mode = "campaign";
  c.identity.name = "Носитель Быка";
  c.traits.base.strength = 7;
  const bull = charm("Бык");
  c.items.push(bull);
  equip(c, bull.id, true);
  await page.goto("./");
  await importCharacter(page, c, "bull.json");
  const strength = page
    .locator(".trait-table .trait-cell")
    .filter({ hasText: "Сила" })
    .locator(".trait-value");
  await expect(strength).toHaveText("7");
  await expect(
    page.getByRole("heading", { name: "Применяемые свойства предметов", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("main [data-magic-item]")).toHaveCount(0);
  const openBullRow = async () => {
    await tab(page, "Имущество");
    const row = page.locator(`[data-item="${bull.id}"]`);
    await row
      .getByRole("button", { name: "Подробнее: Бык", exact: true })
      .click();
    return row;
  };
  let row = await openBullRow();
  let card = page.locator(`[data-magic-item="${bull.id}"]`);
  await expect(card).toBeVisible();
  const property = card.getByLabel("Активное свойство предмета", {
    exact: true,
  });
  await expect(property).toHaveValue("");
  await property.selectOption("strength");
  await tab(page, "Персонаж");
  await expect(strength).toHaveText("14");
  const applied = page.locator(`[data-applied-item="${bull.id}"]`);
  await expect(applied).toBeVisible();
  await expect(applied).toContainText("Удвоение Силы");
  await expect(applied).toContainText("Источник: Бык");
  await expect(page.locator("main [data-magic-item]")).toHaveCount(0);
  await waitForSaved(page);
  await page.reload();
  await expect(strength).toHaveText("14");
  await expect(page.locator(`[data-applied-item="${bull.id}"]`)).toBeVisible();
  // Removing enchantment clears the temporary mode and keeps name/notes.
  row = await openBullRow();
  card = page.locator(`[data-magic-item="${bull.id}"]`);
  await expect(card).toBeVisible();
  await row.getByLabel("Предмет зачарован", { exact: true }).uncheck();
  await expect(page.locator(`[data-magic-item="${bull.id}"]`)).toHaveCount(0);
  await waitForSaved(page);
  await page.reload();
  await expect(strength).toHaveText("7");
  await expect(page.locator(`[data-applied-item="${bull.id}"]`)).toHaveCount(0);
  let stored = await saved(page);
  expect(stored.items.find((x) => x.id === bull.id)!.magic).toMatchObject({
    enchanted: false,
    activeMode: "",
  });
  // Re-checking enchantment alone never revives the old temporary effect.
  row = await openBullRow();
  await expect(page.locator(`[data-magic-item="${bull.id}"]`)).toHaveCount(0);
  await row.getByLabel("Предмет зачарован", { exact: true }).check();
  await waitForSaved(page);
  await tab(page, "Персонаж");
  await expect(strength).toHaveText("7");
  await expect(page.locator(`[data-applied-item="${bull.id}"]`)).toHaveCount(0);
  stored = await saved(page);
  expect(stored.items.find((x) => x.id === bull.id)!.magic).toMatchObject({
    enchanted: true,
    activeMode: "",
  });
  expect(stored.items.find((x) => x.id === bull.id)!.name).toBe("Бык");
});

test("D: применяемые свойства — запас и применения правятся на главном листе", async ({
  page,
}) => {
  const c = caster(10);
  c.identity.name = "Носитель зачарований";
  const yellow = charm("Жёлтый");
  yellow.magic.activeMode = "yellow";
  yellow.magic.poolUsed = 0;
  c.items.push(yellow);
  equip(c, yellow.id, true);
  const sword = makeItem("shortsword");
  sword.equipped = true;
  sword.magic.enchanted = true;
  sword.magic.usesMax = 3;
  sword.magic.usesLeft = 2;
  sword.magic.absorbs = 3;
  c.items.push(sword);
  await page.goto("./");
  await importCharacter(page, c, "applied.json");
  const yellowCard = page.locator(`[data-applied-item="${yellow.id}"]`);
  await expect(yellowCard).toBeVisible();
  await expect(yellowCard).toContainText("Усиление Заклинателя");
  await expect(yellowCard).toContainText("Отдельный запас Напряжения: 0 / 3");
  await expect(yellowCard).toContainText("Доступно: 3");
  const poolInput = yellowCard.getByLabel("Накоплено в предмете", {
    exact: true,
  });
  await poolInput.fill("2");
  await poolInput.blur();
  await expect(yellowCard).toContainText("Доступно: 1");
  const swordCard = page.locator(`[data-applied-item="${sword.id}"]`);
  await expect(swordCard).toContainText(
    "Применений с фиксированным поглощением: 2 / 3",
  );
  await expect(swordCard).toContainText("Поглощение: 3");
  const usesInput = swordCard.getByLabel("Осталось применений", {
    exact: true,
  });
  await usesInput.fill("1");
  await usesInput.blur();
  await expect(page.locator("main [data-magic-item]")).toHaveCount(0);
  await waitForSaved(page);
  const stored = await saved(page);
  expect(stored.items.find((x) => x.id === yellow.id)!.magic.poolUsed).toBe(2);
  expect(stored.items.find((x) => x.id === sword.id)!.magic.usesLeft).toBe(1);
  await page.reload();
  const reloadedYellow = page.locator(`[data-applied-item="${yellow.id}"]`);
  await expect(reloadedYellow).toContainText(
    "Отдельный запас Напряжения: 2 / 3",
  );
  await expect(
    reloadedYellow.getByLabel("Накоплено в предмете", { exact: true }),
  ).toHaveValue("2");
  const reloadedSword = page.locator(`[data-applied-item="${sword.id}"]`);
  await expect(
    reloadedSword.getByLabel("Осталось применений", { exact: true }),
  ).toHaveValue("1");
});

test("C: повышения и редкое исправление разделены, старый покровитель переносится в заметку", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = caster(40);
  c.identity.name = "Старый покровитель";
  Object.assign(c.magic.animalPatron!, {
    species: "Волк",
    active: true,
    activity: "Стаи лесных волков",
    obligations: "Не нападать на волков",
    abilities: "Облик волка",
    call: "Зов стаи",
    loss: "Союз разорван",
    notes: "Запись Рефери",
  });
  await page.goto("./");
  await importCharacter(page, c, "old-patron.json");
  await tab(page, "Магия");
  await expect(
    page.getByRole("heading", { name: "Повышения", exact: true }),
  ).toBeVisible();
  const promotion = page.getByLabel(
    "Завершённая магическая подготовка для повышения",
    { exact: true },
  );
  const promote = page.getByRole("button", {
    name: "Записать повышение +3",
    exact: true,
  });
  await expect(promote).toBeDisabled();
  // The rare correction lives in its own collapsed section and requires a reason.
  await expect(
    page.getByLabel("Основание решения Рефери", { exact: true }),
  ).not.toBeVisible();
  await page
    .getByText("Редкое исправление листа · решение Рефери", { exact: true })
    .click();
  const fixReason = page.getByLabel("Основание решения Рефери", {
    exact: true,
  });
  await expect(fixReason).toBeVisible();
  const initialLimit = page.getByLabel(
    "Первоначальный предел: колдовство",
    { exact: true },
  );
  await expect(initialLimit).toBeDisabled();
  await fixReason.fill("Решение Рефери по журналу кампании");
  await expect(initialLimit).toBeEnabled();
  await initialLimit.fill("5");
  await initialLimit.blur();
  // Patron: old prose fields are folded into the single note without loss.
  await page
    .getByText("Покровители животных · Волк · союз действует", {
      exact: true,
    })
    .click();
  await expect(page.getByLabel("Вид покровителя", { exact: true })).toHaveValue(
    "Волк",
  );
  await expect(
    page.getByLabel("Союз действует: +1 к спасброскам против Чар", {
      exact: true,
    }),
  ).toBeChecked();
  await expect(
    page.getByRole("textbox", {
      name: "Заметка о покровителе",
      exact: true,
    }),
  ).toHaveValue(
    [
      "Активность и обычаи вида: Стаи лесных волков",
      "Обязательства: Не нападать на волков",
      "Способности: Облик волка",
      "Зов: Зов стаи",
      "Последствия нарушения: Союз разорван",
      "Заметки: Запись Рефери",
    ].join("\n"),
  );
  await expect(
    page.getByLabel("Активность и обычаи вида", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Обязательства перед покровителем", { exact: true }),
  ).toHaveCount(0);
  await waitForSaved(page);
  await page.reload();
  await tab(page, "Магия");
  let stored = await saved(page);
  expect(stored.magic.arts[0].initialLimit).toBe(5);
  expect(
    stored.rulings.some(
      (r) =>
        r.field === "Первоначальный Предел Напряжения" &&
        r.reason === "Решение Рефери по журналу кампании",
    ),
  ).toBe(true);
  await promotion.fill("Завершённая подготовка в академии");
  await expect(promote).toBeEnabled();
  await promote.click();
  await waitForSaved(page);
  stored = await saved(page);
  expect(stored.magic.increases).toHaveLength(1);
  expect(stored.magic.increases[0]).toMatchObject({ amount: 3, effective: false });
  await expect(
    page.getByLabel(
      "Вступило в силу после полноценного отдыха (вручную)",
      { exact: true },
    ),
  ).toBeVisible();
});
