import { test, expect, type Page } from "@playwright/test";
import { createCharacter, newId, makeRecord } from "../src/model/character";
import { exportCharacter, STORAGE_KEY } from "../src/storage";
import { catalogs } from "../src/data";
import { person, magician, trained } from "../tests/helpers";
import { makeItem, buyItem, makePrimary } from "../src/engine/equipment";
import { arts } from "../src/engine/magic";
import { finishCreation } from "../src/engine/character";
import { makeStudy } from "../src/engine/education";

async function importCharacter(
  page: Page,
  character: ReturnType<typeof createCharacter>,
) {
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "character.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportCharacter(character)),
  });
}
async function openActions(page: Page) {
  await page.locator(".character-menu > summary").click();
}
async function assertNoOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

test("применение чужой традиции, отмена и сохранение Напряжения", async ({
  page,
}) => {
  await page.goto("./");
  const c = magician();
  finishCreation(c);
  c.magic.path = "light";
  c.magic.adjustment = 3;
  const special = catalogs.spells.find((x) => x.name === "Беззаботность")!;
  c.magic.known.push(special.id);
  await importCharacter(page, c);
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await page
    .getByRole("combobox", {
      name: "Известная формула для применения",
      exact: true,
    })
    .selectOption(special.id);
  await page
    .getByRole("button", {
      name: "Начать подготовку и накопить Напряжение",
      exact: true,
    })
    .click();
  await expect(page.locator(".preparation")).toContainText("из 1 раунда");
  await expect(page.locator(".summary-strip")).toContainText("4 / 6");
  await page
    .getByRole("button", { name: "Отменить подготовку", exact: true })
    .click();
  await expect(page.locator(".preparation")).toHaveCount(0);
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  expect(
    await page.evaluate((key) => {
      const r = JSON.parse(localStorage.getItem(key)!);
      return r.characters.find((c: { id: string }) => c.id === r.activeId).magic
        .preparation.status;
    }, STORAGE_KEY),
  ).toBe("Отменено добровольно");
  await page.reload();
  await expect(page.locator(".summary-strip")).toContainText("4 / 6");
});

test("планшет, ноутбук и узкий телефон: ресурсы, клавиатура и адаптивность", async ({
  page,
}) => {
  const resources: string[] = [];
  page.on("response", (r) => {
    if (r.status() >= 400) resources.push(r.url());
  });
  await page.goto("./");
  const c = person();
  finishCreation(c);
  await importCharacter(page, c);
  for (const width of [320, 600, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await assertNoOverflow(page);
    await page
      .getByRole("navigation", { name: "Разделы листа" })
      .getByRole("button", { name: "Персонаж", exact: true })
      .click();
    await page
      .getByRole("button", {
        name: "Изменить Черты и общие сведения",
        exact: true,
      })
      .click();
    await assertNoOverflow(page);
    await page.getByLabel("Закрыть диалог").click();
    await page.getByRole("button", { name: "Имущество", exact: true }).click();
    await assertNoOverflow(page);
  }
  await page.locator(".skip-link").focus();
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#workspace$/);
  expect(resources).toEqual([]);
});

test("полный генератор, восстановление черновика и сохранение кампании", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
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
  await page
    .getByLabel("Примечание к ручному вводу (необязательно)")
    .fill("Согласованное создание для проверки");
  await page.getByLabel("Сила", { exact: true }).fill("11");
  await page.getByLabel("Сила", { exact: true }).blur();
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page
    .getByText(
      "Дополнительно: происхождение, возраст и недоступное для обучения время",
      { exact: true },
    )
    .click();
  await page.getByLabel("Возраст, лет").fill("23");
  await page.getByLabel("Возраст, лет").blur();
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
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Образование", exact: true }),
  ).toBeVisible();
  if (!(await page.locator(".selected-course").first().isVisible()))
    await page.locator(".mobile-selection-disclosure > summary").click();
  await expect(page.locator(".selected-course").first()).toContainText("Егерь");
  expect(
    await page.evaluate((key) => {
      const r = JSON.parse(localStorage.getItem(key)!);
      return r.characters.find(
        (x: ReturnType<typeof createCharacter>) => x.id === r.activeId,
      ).education[0].completed;
    }, STORAGE_KEY),
  ).toBe(true);
  await page.getByRole("button", { name: "4 Снаряжение", exact: true }).click();
  await page
    .getByRole("button", { name: "Определить начальный капитал", exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Кинжал");
  await page
    .getByRole("button", { name: "Купить Кинжал", exact: true })
    .click();
  await page.getByRole("button", { name: "5 Завершение", exact: true }).click();
  await page.getByLabel("Имя персонажа", { exact: true }).fill("Хальвдан");
  await page
    .getByRole("button", {
      name: "Завершить создание персонажа",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await expect(
    page.locator(".summary-strip").getByText("1 / 4", { exact: false }),
  ).toBeVisible();
  await assertNoOverflow(page);
  expect(errors).toEqual([]);
});

test("браузерный сценарий девяти разных персонажей, обе темы и разделы", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  const poor = person();
  poor.identity.name = "Бедный молодой";
  finishCreation(poor);
  const veteran = person();
  veteran.identity.name = "Ветеран";
  veteran.age = 52;
  veteran.traits.ageLoss.strength = 2;
  veteran.generation.origin = "common";
  trained(veteran, "soldier-spear");
  finishCreation(veteran);
  const ranger = person();
  ranger.identity.name = "Егерь с копьём";
  trained(ranger, "ranger");
  trained(ranger, "weapon:spear");
  finishCreation(ranger);
  const mage = magician();
  mage.identity.name = "Заклинатель";
  finishCreation(mage);
  const fae = person();
  fae.identity.name = "Певец фэйри";
  fae.traits.base.mind = 10;
  trained(fae, "craft:певец");
  trained(
    fae,
    "formula:" + catalogs.spells.find((x) => x.group === "song")!.id,
  );
  finishCreation(fae);
  const dual = magician();
  dual.identity.name = "Два искусства";
  trained(
    dual,
    "formula:" + catalogs.spells.find((x) => x.group === "rune")!.id,
  );
  finishCreation(dual);
  const pack = person();
  pack.identity.name = "Караван";
  pack.money.gold = 2;
  buyItem(pack, "mule");
  buyItem(pack, "armor-heavy");
  buyItem(pack, "shortsword");
  makePrimary(pack, pack.items.at(-1)!.id);
  pack.companions[0].rider = true;
  finishCreation(pack);
  const unfinished = person();
  unfinished.identity.name = "Ученик";
  const e = makeStudy(unfinished, "smith");
  e.completed = false;
  e.studiedDays = 300;
  e.requirementsConfirmed = true;
  unfinished.education.push(e);
  finishCreation(unfinished);
  const developed = magician();
  developed.identity.name = "Развитый персонаж";
  finishCreation(developed);
  const item = makeItem("shortsword");
  item.magic.enchanted = true;
  item.magic.B = 2;
  item.magic.notes = "ᚠ ᛏ — старый клинок";
  developed.items.push(item);
  developed.vitals.conditions.push({
    id: newId(),
    name: "Повреждённая нога",
    kind: "injury",
    notes: "До восстановления",
    action: 0,
    physical: -1,
    ranged: 0,
    defense: 0,
    speed: 0.5,
    blocksMagic: false,
    active: true,
  });
  developed.records.push(makeRecord("goal", "Победить зимнего князя"));
  for (const c of [
    poor,
    veteran,
    ranger,
    mage,
    fae,
    dual,
    pack,
    unfinished,
    developed,
  ]) {
    await importCharacter(page, c);
    await expect(
      page.getByRole("heading", { name: c.identity.name, exact: true }),
    ).toBeVisible();
    for (const name of [
      "Имущество",
      "Образование",
      ...(arts(c).length ? ["Магия"] : []),
      "Журнал",
    ]) {
      await page
        .getByRole("navigation", { name: "Разделы листа" })
        .getByRole("button", { name, exact: true })
        .click();
      await assertNoOverflow(page);
    }
    await page
      .getByRole("button", { name: "Включить светлую тему", exact: true })
      .click();
    await assertNoOverflow(page);
    await page
      .getByRole("button", { name: "Включить тёмную тему", exact: true })
      .click();
  }
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Развитый персонаж", exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("JSON, конфликт идентификаторов, повреждение и копирование", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  c.identity.name = "Герой JSON";
  finishCreation(c);
  await importCharacter(page, c);
  await importCharacter(page, c);
  await page
    .getByRole("combobox", { name: "Действие для Герой JSON", exact: true })
    .selectOption("copy");
  await page
    .getByRole("button", { name: "Импортировать выбранных", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Герой JSON (импорт)", exact: true }),
  ).toBeVisible();
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "broken.json",
    mimeType: "application/json",
    buffer: Buffer.from("{broken"),
  });
  await expect(page.getByRole("alert")).toContainText("повреждённый JSON");
  await page
    .getByRole("button", { name: /Персонажи/ })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("button", { name: "Копировать Герой JSON", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByText("Герой JSON (копия)", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Закрыть диалог").click();
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Герой JSON (копия)", exact: true }),
  ).toBeVisible();
  const download = page.waitForEvent("download");
  await openActions(page);
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  expect((await download).suggestedFilename()).toContain(".json");
  const saved = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!).characters.length,
    STORAGE_KEY,
  );
  expect(saved).toBe(3);
});

test("большой лист и длинные русские строки", async ({ page }, testInfo) => {
  await page.goto("./");
  const c = magician();
  c.identity.name = "Альрик — хранитель северного пограничья";
  finishCreation(c);
  c.magic.known = catalogs.spells.slice(0, 40).map((x) => x.id);
  for (let i = 0; i < 80; i++) {
    const item = makeItem("rope");
    item.name = "Длинное русское наименование походного предмета № " + i;
    item.notes = "Подробная заметка с кириллицей и рунами ᚠ ᛏ ᚨ.";
    c.items.push(item);
  }
  await importCharacter(page, c);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await assertNoOverflow(page);
  await page
    .getByRole("button", { name: "Включить светлую тему", exact: true })
    .click();
  await assertNoOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath("large-light.png"),
    fullPage: true,
  });
  await page
    .getByRole("button", { name: "Включить тёмную тему", exact: true })
    .click();
  await page.screenshot({
    path: testInfo.outputPath("large-dark.png"),
    fullPage: true,
  });
});
