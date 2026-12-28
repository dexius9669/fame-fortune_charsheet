import { importCharacter } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { makeItem } from "../src/engine/equipment";
import { setCreationStage } from "../src/engine/character";

import type { Character } from "../src/model/character";
import { creationStages } from "../src/model/character";
import { person, formula } from "../tests/helpers";
import { caster } from "../tests/viii-1-helpers";
import { addMagicEffect } from "../src/engine/magic";
import { uxCharacter } from "../tests/ux-fixtures";

async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "ux.json");
}

function creationAtEducation() {
  const c = person();
  c.mode = "creation";
  setCreationStage(c, "education");
  c.money.gold = 50;
  return c;
}

test("UX-01 вооружение: одинаковые кинжалы в одной строке, в руке отмечено один раз", async ({
  page,
}) => {
  await load(page, uxCharacter());
  const table = page.getByRole("table", { name: "Вооружение" });
  await expect(table).toBeVisible();
  const rows = table.locator("tbody > tr.weapon-row");
  await expect(rows).toHaveCount(4);
  await expect(table).toContainText("Кинжал ×2");
  await expect(table).toContainText("Меч, полуторный");
  const held = table.locator("tr[data-held]");
  await expect(held).toHaveCount(1);
  await expect(held).toContainText("В руке");
  await expect(held).toContainText("одноручный хват");
  await expect(
    page.getByRole("button", { name: "Расчёт", exact: true }),
  ).toHaveCount(0);

  await rows.filter({ hasText: "Кинжал" }).getByRole("button").click();
  const details = page.locator("#selected-weapon");
  await expect(details).toBeVisible();
  await expect(details).toContainText("2 ранения по цели, лежащей на земле");
  await expect(
    details.getByLabel("Способ применения: Кинжал", { exact: true }),
  ).toBeVisible();
  await expect(
    details.getByLabel(/Посвящение оружия: /),
  ).toHaveCount(0);
});

test("Дротики сохраняют описание оружия при Нагрузке 2 за комплект", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  c.items.push(makeItem("javelins"));
  await load(page, c);
  await page.locator(".weapon-choice").filter({ hasText: "Дротики" }).click();
  await expect(page.locator("#selected-weapon")).toContainText(
    "Метательное. Можно подобрать.",
  );
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await expect(page.getByLabel("Нагрузка носильщиков")).toContainText("2/11");
});

test("UX-01 группировка не смешивает зачарованный кинжал с обычными", async ({
  page,
}) => {
  const c = uxCharacter();
  const magicDagger = makeItem("dagger");
  magicDagger.magic.enchanted = true;
  magicDagger.magic.defense = 1;
  c.items.push(magicDagger);
  await load(page, c);
  const table = page.getByRole("table", { name: "Вооружение" });
  await expect(table.locator("tbody > tr.weapon-row")).toHaveCount(5);
  await expect(table).toContainText("Кинжал ×2");
  await expect(
    table.locator(`tr[data-weapon="${magicDagger.id}"]`),
  ).toBeVisible();
});

test("UX-02 защита: только БЗ, источники и фактические поправки; полей противника нет", async ({
  page,
}) => {
  const c = uxCharacter();
  await load(page, c);
  const defense = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Защита", exact: true }),
  });
  await expect(defense).toContainText("Базовый БЗ +3");
  await expect(defense).toContainText("2к6 на 9+");
  await expect(defense).toContainText("Средний доспех +2");
  await expect(defense).toContainText("Щит +1");
  await expect(
    page.getByText("Вид входящей атаки", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Контекст входящей атаки", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Доспех цели для профиля атаки", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Контекст посвящения оружия", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText(/оружие противника|свой топор|магия 0/),
  ).toHaveCount(0);
  await expect(page.getByText(/Класс[а-я]* брони/)).toHaveCount(0);
  // Списка из пяти видов входящей атаки и расшифровки компонентов нет.
  await expect(defense).not.toContainText("Ситуативные варианты защиты");
  await expect(page.getByLabel("Контекст защиты", { exact: true })).toHaveCount(
    0,
  );

  const table = page.getByRole("table", { name: "Вооружение" });
  const axe = c.items.find((x) => x.catalogId === "greataxe")!;
  await table
    .locator(`tr[data-weapon="${axe.id}"]`)
    .getByRole("button")
    .click();
  await page.getByRole("button", { name: "Взять в руку", exact: true }).click();
  await expect(defense).toContainText("Двуручный топор в руках");
  await expect(defense).toContainText("Выбранное оружие требует двух рук");
  await expect(defense).not.toContainText("Щит +1");
  // Исключение надетого комплекта остаётся короткой строкой, а не выбором.
  await expect(defense).toContainText(
    "Против бронебойного выстрела вблизи: Средний доспех не даёт БЗ.",
  );
});

test("UX-02 свойство оружия — подпись, а не выбор обстоятельств броска", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  c.traits.base.strength = 7;
  const mace = makeItem("mace");
  const sword = makeItem("shortsword");
  sword.magic.enchanted = true;
  sword.magic.B = 2;
  sword.magic.dedicationTarget = "Тролли";
  c.items.push(mace, sword);
  await load(page, c);
  const table = page.getByRole("table", { name: "Вооружение" });
  const swordRow = table.locator(`tr[data-weapon="${sword.id}"]`);
  const maceRow = table.locator(`tr[data-weapon="${mace.id}"]`);
  const maceWounds = await maceRow.locator(".weapon-wounds").textContent();
  await expect(
    page.getByLabel("Доспех цели для профиля атаки", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Контекст посвящения оружия", { exact: true }),
  ).toHaveCount(0);
  await swordRow.getByRole("button").click();
  const details = page.locator("#selected-weapon");
  // Свойство предмета остаётся краткой подписью, противника выбирать негде.
  await expect(details).toContainText(
    "посвящение против «Тролли»: Б +4; против остальных: Б +1",
  );
  await expect(
    details.getByLabel(`Посвящение оружия: ${sword.name}`, { exact: true }),
  ).toHaveCount(0);
  await expect(details.locator("select")).toHaveCount(0);
  await expect(maceRow.locator(".weapon-wounds")).toHaveText(maceWounds ?? "");
  await maceRow.getByRole("button").click();
  const maceDetails = page.locator("#selected-weapon");
  // Условие пробития булавы видно надписью свойства.
  await expect(maceDetails).toContainText(
    "Против сверхтяжёлого доспеха считается тяжёлой",
  );
  await expect(
    maceDetails.getByLabel(`Посвящение оружия: ${mace.name}`, { exact: true }),
  ).toHaveCount(0);
  await expect(
    maceDetails.getByLabel(`Доспех цели: ${mace.name}`, { exact: true }),
  ).toHaveCount(0);
  await expect(maceDetails.locator("select")).toHaveCount(0);
  // Фразы о тяжести оружия и защите цели больше не выводятся.
  await expect(page.getByText("Контекст атаки")).toHaveCount(0);
  await expect(page.getByText("Защита цели")).toHaveCount(0);
});

test("UX-03 проверки: значения и особые защиты без списков выбора и таблиц", async ({
  page,
}) => {
  await load(page, uxCharacter());
  const checks = page.locator(".checks");
  await checks.locator(":scope > summary").click();
  await expect(checks).toContainText("Уклонение");
  await expect(checks).toContainText("Яды и болезни");
  await expect(checks).toContainText("Против Чар");
  await expect(checks).toContainText("Мораль");
  await expect(checks).toContainText("Рассудок");
  // Осталась одна числовая таблица: списков выбора и таблиц исходов нет.
  await expect(checks.locator("table")).toHaveCount(1);
  await expect(checks.locator("select")).toHaveCount(0);
  for (const gone of [
    "Ситуативный спасбросок",
    "Источник воздействия",
    "Паника · к6",
    "Бегство",
    "Ярость берсерка",
    "Формы Безумия",
    "Восстановление",
    "Хуже не представить",
  ])
    await expect(checks).not.toContainText(gone);
  await expect(checks).not.toContainText("Правила спасброска");
  await expect(checks).not.toContainText("Правила Морали");
  await expect(checks).not.toContainText("Правила Рассудка");
  await expect(checks).not.toContainText("воспринимаемая опасность");
});

test("UX-04 приобретённое образование: только факты курса, без общей статьи", async ({
  page,
}) => {
  await load(page, uxCharacter());
  const education = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
  await expect(education).toBeVisible();
  await expect(
    page
      .locator(".tab-bar")
      .getByRole("button", { name: "Образование", exact: true }),
  ).toHaveCount(0);
  await expect(education).toContainText("Купец");
  await expect(education).toContainText("Владение: Кинжал");
  await expect(education).toContainText("Владение +1");
  await expect(education).not.toContainText("Булава");
  await expect(education).not.toContainText("Средний срок: по виду оружия");
});

test("UX-04 каталог образования: строка результата показывает краткую сводку", async ({
  page,
}) => {
  await load(page, creationAtEducation());
  await expect(page.locator(".creation-catalog-list")).toHaveCount(0);
  await page.getByLabel("Поиск обучения").fill("Кинжал");
  const row = page.locator('[data-course="weapon:dagger"]');
  await expect(row).toBeVisible();
  await expect(row).toContainText("Владение: Кинжал");
  await expect(row).toContainText("6 месяцев");
  await expect(row).toContainText(
    "Ближний бой и метание. Полный курс даёт +1 к БА, половина курса — 0.",
  );
  await expect(row).toContainText("Кинжал — Владение +1 к БА.");
  await expect(row).not.toContainText("Булава");
  await expect(row).not.toContainText("Средний срок: по виду оружия");
});

test("UX-06 магия: изученные формулы первыми, воздействия только на листе, каталог в Образовании", async ({
  page,
}) => {
  const c = caster(40);
  const wind = formula("Ветер", "special");
  c.magic.known = [wind.id];
  addMagicEffect(c, "Зрение Мага");
  await load(page, c);
  const main = page.locator("main");
  // The only effects list lives on the main sheet and is compact until chosen.
  await expect(main).toContainText("Действующие воздействия");
  const effects = main.locator("[data-effect]");
  await expect(effects).toHaveCount(1);
  await expect(effects.locator("input, textarea, select")).toHaveCount(0);
  await expect(main.locator("[data-magic-item]")).toHaveCount(0);
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await expect(main).toContainText("Изученные формулы");
  await expect(main).toContainText("12 Напр.");
  const text = await main.innerText();
  expect(text.indexOf("Изученные формулы")).toBeLessThan(
    text.indexOf("Покровители животных"),
  );
  expect(text.indexOf("Изученные формулы")).toBeLessThan(
    text.indexOf("Повышения"),
  );
  // The magic tab has neither the effects list nor the catalog nor strain.
  await expect(main).not.toContainText("Действующие воздействия");
  await expect(main.locator("[data-effect]")).toHaveCount(0);
  await expect(main.getByLabel("Текущее Напряжение", { exact: true })).toHaveCount(0);
  await expect(main).not.toContainText("Каталог Чар, Песен и Рун · обучение");
  await expect(
    page.getByLabel("Группа магических формул", { exact: true }),
  ).toHaveCount(0);
  const marks = page
    .locator("details")
    .filter({ has: page.getByText("Начертания и постоянные зачарования") });
  await expect(marks).not.toHaveAttribute("open", "");
  const rare = page
    .locator("details")
    .filter({ has: page.getByText("Редкое исправление листа · решение Рефери") });
  await expect(rare).not.toHaveAttribute("open", "");
  const research = page
    .locator("details")
    .filter({ has: page.getByText("Магические исследования · учёт прогресса") });
  await expect(research).not.toHaveAttribute("open", "");
  // "Обучение" switches to the character sheet and opens the magic block.
  await main.getByRole("button", { name: "Обучение", exact: true }).click();
  const tabBar = page.locator(".tab-bar");
  await expect(
    tabBar.getByRole("button", { name: "Персонаж", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    tabBar.getByRole("button", { name: "Образование", exact: true }),
  ).toHaveCount(0);
  await expect(main).toContainText("Образование");
  await expect(
    page.getByRole("button", {
      name: "Сверхъестественное обучение",
      exact: true,
    }),
  ).toHaveAttribute("aria-expanded", "true");
  await expect(
    page.getByRole("heading", {
      name: "Каталог Чар, Песен и Рун · обучение",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Группа магических формул", { exact: true }),
  ).toBeVisible();
});

test("UX-06 магический предмет не показывает нулевые и неприменимые поля", async ({
  page,
}) => {
  const c = uxCharacter();
  const dagger = makeItem("dagger");
  dagger.magic.enchanted = true;
  dagger.magic.B = 0;
  dagger.magic.M = 0;
  c.items.push(dagger);
  await load(page, c);
  // Full item cards stay in inventory; the main sheet shows no card for them.
  await expect(page.locator("main [data-magic-item]")).toHaveCount(0);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  const row = page.locator(`[data-item="${dagger.id}"]`);
  await row
    .getByRole("button", { name: "Подробнее: Кинжал", exact: true })
    .click();
  const card = page.locator(`[data-magic-item="${dagger.id}"]`);
  await expect(card).toBeVisible();
  await expect(card).not.toContainText("Б / М");
  await expect(card).not.toContainText("0 / 0");
  await expect(card).not.toContainText("Отдельный запас Напряжения");
  await expect(card).not.toContainText("effectId");
});

test("UX-07 имущество: количество и состояние не дублируются", async ({
  page,
}) => {
  await load(page, uxCharacter());
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  const arrows = page.locator('[data-catalog="arrows"]').first();
  await expect(arrows.locator(".item-qty")).toContainText("20 шт.");
  await expect(arrows.locator(".inventory-item-main small")).toHaveCount(0);
  const spear = page
    .locator("[data-item]")
    .filter({ hasText: "Копьё" })
    .first();
  await expect(spear).not.toContainText("Запасное оружие");
  const sword = page
    .locator("[data-item]")
    .filter({ hasText: "Меч, полуторный" })
    .first();
  await expect(sword).toContainText("В руке");
});

test("UX-07 магазин: свойства товара показаны один раз", async ({ page }) => {
  await load(page, uxCharacter());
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
  await expect(details.locator(".rule")).toHaveCount(0);
});

test("UX-08 этапы создания не создают горизонтальную прокрутку на 320 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  for (const stage of creationStages) {
    const c = person();
    c.money.gold = 50;
    setCreationStage(c, stage);
    await load(page, c);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(321);
  }
});


test("UX-08 лист не создаёт горизонтальную прокрутку на 320 px", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await load(page, uxCharacter());
  const offenders = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main *")]
      .filter(
        (el) =>
          el.getClientRects().length > 0 &&
          el.getBoundingClientRect().right > innerWidth + 1,
      )
      .map(
        (el) =>
          `${el.tagName.toLowerCase()}.${el.className} "${el.textContent?.trim().slice(0, 40)}" right=${Math.round(el.getBoundingClientRect().right)}`,
      )
      .slice(0, 12),
  );
  expect(offenders).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(321);
});

test("UX-05 технические номера строк исходника не выводятся в интерфейсе", async ({
  page,
}) => {
  await load(page, uxCharacter());
  await expect(
    page.locator(".micro", {
      hasText: /Правила 3\.\d+(?:[._]\d+)*,\s*строка/,
    }),
  ).toHaveCount(0);
});
