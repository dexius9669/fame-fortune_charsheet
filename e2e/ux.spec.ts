import {
  confirmCourse,
  savedCharacter as saved,
  waitForSaved,
  importCharacter,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { createCharacter, traits } from "../src/model/character";
import { catalogs } from "../src/data";
import { makeItem } from "../src/engine/equipment";
import { setCreationStage, finishCreation } from "../src/engine/character";
import { STORAGE_KEY, THEME_KEY } from "../src/storage";
import { person, trained, magician, randomDice } from "../tests/helpers";
import { doubleAge, rollOrigin, rollTraits } from "../src/engine/core";
import { rollInheritance } from "../src/engine/inheritance";
import { mkdir } from "node:fs/promises";

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

async function openActions(page: Page) {
  await page.locator(".character-menu > summary").click();
}

test("A и D: создание без ручных полей, припасы и одно нажатие ранения", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await page.evaluate(() => {
    Math.random = () => 3.5 / 6;
  });
  await page
    .getByRole("button", { name: "Создать персонажа", exact: true })
    .click();
  expect(await page.locator("main input:visible").count()).toBe(0);
  await page
    .getByRole("button", { name: "Бросить Черты", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Бросить Черты", exact: true }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Далее: Происхождение →", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Бросить 2к6", exact: true })
    .click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await page
    .getByRole("button", { name: "Далее: Образование →", exact: true })
    .click();
  await page.getByLabel("Поиск обучения").fill("Копьё");
  await page
    .getByRole("button", {
      name: "Добавить: Владение: Копьё",
      exact: true,
    })
    .click();
  await confirmCourse(page);
  await page
    .getByRole("button", { name: "Далее: Снаряжение →", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Определить начальный капитал", exact: true })
    .click();
  for (const id of ["spear", "torches", "waterskin"]) {
    const good = catalogs.gear.find((g) => g.id === id)!;
    await page.getByLabel("Поиск товара").fill(good.name);
    await page
      .getByRole("button", { name: `Купить ${good.name}`, exact: true })
      .click();
  }
  await page
    .getByRole("button", { name: "Далее: Завершение →", exact: true })
    .click();
  await page
    .getByLabel("Имя персонажа", { exact: true })
    .fill("Молодой путешественник");
  await page
    .getByRole("button", { name: "Завершить создание персонажа", exact: true })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  const before = await saved(page);
  await page.getByRole("button", { name: "Ранение +1", exact: true }).click();
  expect((await saved(page)).vitals.wounds).toBe(before.vitals.wounds + 1);
  await page
    .getByRole("button", { name: "Израсходовать: факел", exact: true })
    .click();
  expect(
    (await saved(page)).items.find(
      (x: { catalogId: string }) => x.catalogId === "torches",
    )!.quantity,
  ).toBe(5);
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page
    .getByLabel("Добавляемое состояние", { exact: true })
    .selectOption("injury");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page.getByLabel("Закрыть диалог").click();
  await expect(page.locator(".active-conditions")).toContainText("Увечье");
  await waitForSaved(page);
  await page.reload();
  expect((await saved(page)).vitals.wounds).toBe(1);
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("B: возраст, раннее наследство, связанные курсы и удаление профессии", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  c.generation.origin = "common";
  c.generation.baseAge = 26;
  c.age = 26;
  c.traits.base.strength = 11;
  setCreationStage(c, "origin");
  await importCharacter(page, c, "ux.json");
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await expect(
    page.getByText(
      "52 года · 96 месяцев · потеря 2 пунктов · проверка наследства",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Удвоить возраст", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Снизить: Сила", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Снизить: Здоровье", exact: true })
    .click();
  await page.evaluate(() => {
    Math.random = () => 0.6;
  });
  await page
    .getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  const inheritance = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Наследство", exact: true }),
  });
  await expect(inheritance.locator("ul.inheritance-summary > li")).toHaveText([
    "80 сер.",
  ]);
  await inheritance
    .getByLabel("Прежний владелец", { exact: true })
    .fill("Отец");
  await inheritance
    .getByLabel("Обстоятельства получения", { exact: true })
    .fill("Семейное имущество");
  await expect(inheritance.locator("details, table")).toHaveCount(0);
  await expect(inheritance.locator(".magic-item-card")).toHaveCount(0);
  const inherited = (await saved(page)).generation.inheritance;
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await page.getByLabel("Поиск обучения").fill("Егерь");
  await page
    .getByRole("button", { name: "Добавить: Егерь", exact: true })
    .click();
  await confirmCourse(page);
  await page.getByLabel("Поиск обучения").fill("Копьё");
  await expect(page.locator('[data-course="weapon:spear"]')).toContainText(
    "4 месяца",
  );
  await page
    .getByRole("button", {
      name: "Частичная подготовка: Владение: Копьё",
      exact: true,
    })
    .click();
  const courses = await saved(page);
  expect(
    courses.education.find(
      (x: { courseId: string }) => x.courseId === "weapon:spear",
    )!.studiedDays,
  ).toBe(60);
  if (
    !(await page
      .getByRole("button", { name: "Удалить курс Егерь", exact: true })
      .isVisible())
  )
    await page.locator(".mobile-selection-disclosure > summary").click();
  await page
    .getByRole("button", { name: "Удалить курс Егерь", exact: true })
    .click();
  await expect(page.locator(".education-selection")).toContainText(
    "Не завершено",
  );
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page.reload();
  expect((await saved(page)).generation.inheritance).toEqual(inherited);
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);
});

test("C: колдовское ученичество и три доступные начальные формулы", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  c.traits.base.mind = 10;
  setCreationStage(c, "education");
  await importCharacter(page, c, "ux.json");
  await page.getByLabel("Поиск обучения").fill("Заклинатель");
  await page
    .getByRole("button", { name: "Добавить: Заклинатель", exact: true })
    .click();
  await confirmCourse(page);
  await expect(
    page.getByRole("heading", { name: /Выберите три Общие формулы/ }),
  ).toBeVisible();
  for (const formula of catalogs.spells
    .filter((s) => s.group === "common")
    .slice(0, 3))
    await page.getByLabel(formula.name, { exact: true }).check();
  await expect(page.getByRole("heading", { name: /3 \/ 3/ })).toBeVisible();
  expect(
    await page
      .getByRole("button", {
        name: "Начать подготовку и накопить Напряжение",
        exact: true,
      })
      .count(),
  ).toBe(0);
  await waitForSaved(page);
  await page.reload();
  expect((await saved(page)).magic.known).toHaveLength(3);
});

test("фэйри: условия и независимая последовательность первоначального обучения", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  c.traits.base.mind = 10;
  trained(c, "craft:певец");
  setCreationStage(c, "education");
  await importCharacter(page, c, "ux.json");
  await page
    .getByRole("button", { name: "Начальное искусство фэйри", exact: true })
    .click();
  await page
    .getByLabel("Народная традиция фэйри", { exact: true })
    .selectOption("дварф");
  await page
    .getByLabel("Язык традиции фэйри", { exact: true })
    .selectOption("Общий");
  await page
    .getByLabel("Наставник искусства фэйри", { exact: true })
    .fill("Лесной певец");
  await page
    .getByLabel(
      "Язык, наставник и соответствующая подготовка согласованы с Рефери",
      { exact: true },
    )
    .check();
  const first = catalogs.spells.find((s) => s.group === "song")!;
  await page
    .getByRole("button", { name: `Изучить: ${first.name}`, exact: true })
    .click();
  expect(
    (await saved(page)).education.some(
      (x: { courseId: string }) => x.courseId === "formula:" + first.id,
    ),
  ).toBe(true);
  await expect(
    page.getByRole("button", { name: `Изучить: ${first.name}`, exact: true }),
  ).toHaveCount(0);
});

test("магазин: количество в строке, наследство, возврат и понятный отказ", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  c.money.silver = 40;
  c.generation.capitalRoll = [2, 2];
  setCreationStage(c, "equipment");
  await importCharacter(page, c, "ux.json");
  await page.getByLabel("Поиск товара").fill("Кинжал");
  await page
    .getByRole("button", { name: "Массовая закупка: Кинжал", exact: true })
    .click();
  await page
    .getByLabel("Количество комплектов: Кинжал", { exact: true })
    .fill("2");
  await page
    .getByRole("button", { name: "Купить комплекты", exact: true })
    .click();
  expect((await saved(page)).items[0].quantity).toBe(2);
  await page.locator(".purchase-history > summary").click();
  await page
    .getByRole("button", { name: "Отменить покупку: Кинжал", exact: true })
    .click();
  expect((await saved(page)).money.silver).toBe(40);
  await page
    .getByRole("button", { name: "Массовая закупка: Кинжал", exact: true })
    .click();
  await page
    .getByLabel("Количество комплектов: Кинжал", { exact: true })
    .fill("1000");
  await expect(
    page.getByRole("button", { name: "Купить комплекты", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("dialog")).toContainText("Не хватает");
});

test("журнал: компактная запись, категории и общие заметки", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  finishCreation(c);
  await importCharacter(page, c, "ux.json");
  await page.getByRole("button", { name: "Журнал", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Журнал", exact: true }),
  ).toBeVisible();
  const add = page.getByRole("button", {
    name: "+ Новая запись",
    exact: true,
  });
  await expect(add).toBeVisible();
  const box = await add.boundingBox();
  expect(box!.width).toBeLessThan(240);
  await add.click();
  await page.getByLabel("Название записи").fill("Вернуть клинок отца");
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(page.locator(".record-card")).toContainText(
    "Вернуть клинок отца",
  );
  await page
    .getByRole("button", { name: "Общие заметки", exact: true })
    .click();
  await expect(page.locator(".empty-state")).toContainText(
    "Общих заметок пока нет",
  );
  await page
    .getByRole("button", { name: "Редактировать заметки", exact: true })
    .click();
  await page
    .getByLabel("Общие заметки персонажа")
    .fill("Держать путь на север до заморозков.");
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await waitForSaved(page);
  await page.reload();
  await page.getByRole("button", { name: "Журнал", exact: true }).click();
  await page
    .getByRole("button", { name: "Общие заметки", exact: true })
    .click();
  await expect(page.locator(".notes-text")).toContainText(
    "Держать путь на север",
  );
  await noOverflow(page);
});

test("E: после приключения обучение, добыча, экспорт и повторный импорт", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  finishCreation(c);
  await importCharacter(page, c, "ux.json");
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
    .poll(async () => (await saved(page)).education.length)
    .toBe(1);
  const learned = (await saved(page)).education[0];
  expect(learned.initial).toBe(false);
  expect(learned.completed).toBe(true);
  expect(learned.assignedDays).toBe(0);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page.getByRole("button", { name: "Свой предмет", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Название нового предмета", { exact: true })
    .fill("Золотой кубок");
  await page
    .getByRole("dialog")
    .getByLabel("Свойства и основание добавления", { exact: true })
    .fill("Добыча после приключения, Нагрузка согласована");
  const buttons = page.getByRole("dialog").getByRole("button");
  await buttons
    .filter({ hasText: /Добавить/ })
    .last()
    .click();
  expect(
    (await saved(page)).items.some(
      (x: { name: string }) => x.name === "Золотой кубок",
    ),
  ).toBe(true);
  const download = page.waitForEvent("download");
  await openActions(page);
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  expect((await download).suggestedFilename()).toContain(".json");
  const after = await saved(page);
  await importCharacter(page, after, "ux.json");
  await expect(
    page.getByRole("heading", { name: "Кенхельм", exact: true }),
  ).toBeVisible();
  expect(await saved(page)).toEqual(after);
});

test("обе темы и восемь размеров: фактические экраны и ресурсы", async ({
  page,
}, testInfo) => {
  test.setTimeout(120000);
  const errors: string[] = [],
    resources: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) resources.push(r.url());
  });
  await page.goto("./");
  const key = STORAGE_KEY;
  const c = createCharacter();
  rollTraits(c, randomDice(...traits.flatMap(() => [5, 5])));
  rollOrigin(c, randomDice(4, 4, 4, 4));
  const older = structuredClone(c);
  doubleAge(older);
  older.traits.ageLoss.strength = 2;
  rollInheritance(older, randomDice(4, 4, 1, 1, 3, 3, 3, 3, 3));
  older.generation.inheritance.owner = "Отец";
  older.generation.inheritance.circumstances = "Семейное оружие";
  const selected = structuredClone(c);
  trained(selected, "ranger");
  trained(selected, "weapon:spear");
  selected.generation.educationApproved = true;
  const mage = magician();
  setCreationStage(mage, "education");
  const play = structuredClone(selected);
  play.identity.name = "Кенхельм";
  play.generation.manual = true;
  play.generation.manualReason = "Визуальная проверка";
  play.items.push(makeItem("torches"), makeItem("dagger"));
  finishCreation(play);
  const scenes = [
    ["first", createCharacter(), "traits"],
    ["traits", c, "traits"],
    ["origin", c, "origin"],
    ["inheritance", older, "origin"],
    ["education", c, "education"],
    ["selected", selected, "education"],
    ["magic", mage, "education"],
    ["shop", c, "equipment"],
    ["sheet", play, "review"],
  ] as const;
  const evidence = test.info().outputPath("ux");
  await mkdir(evidence, { recursive: true });
  for (const theme of ["dark", "light"])
    for (const width of [320, 360, 390, 430, 768, 1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const [name, source, stage] of scenes) {
        const character = structuredClone(source);
        setCreationStage(character, stage);
        await page.evaluate(
          ({ key, character, theme, themeKey }) => {
            localStorage.setItem(
              key,
              JSON.stringify({
                version: 2,
                revision: 0,
                character,
              }),
            );
            localStorage.setItem(themeKey, theme);
          },
          { key, character, theme, themeKey: THEME_KEY },
        );
        await page.reload();
        await noOverflow(page);
        if ([390, 1440].includes(width) && testInfo.project.name === "desktop")
          await page.screenshot({
            path: `${evidence}/${name}-${width}-${theme}.png`,
            fullPage: false,
          });
      }
    }
  expect(errors).toEqual([]);
  expect(resources).toEqual([]);
});

test("UI-03: смена раздела начинает новый экран сверху", async ({ page }) => {
  await page.goto("./");
  const c = magician();
  finishCreation(c);
  await importCharacter(page, c, "ux.json");
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page.evaluate(() =>
    window.scrollTo(0, document.documentElement.scrollHeight),
  );
  expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await page
    .locator(".tab-bar button", { hasText: "Магия" })
    .evaluate((el) => (el as HTMLElement).click());
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
