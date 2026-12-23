import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  importCharacter,
  savedCharacter as saved,
  waitForSaved,
  waitForSavedCharacter,
} from "./helpers";
import type { Character, Origin } from "../src/model/character";
import { createCharacter } from "../src/model/character";
import { setCreationStage } from "../src/engine/character";
import { rollCapital, rollOrigin, rollTraits } from "../src/engine/core";
import {
  campaignEducation,
  educationResult,
  makeStudy,
} from "../src/engine/education";
import { parseCharacterJson } from "../src/storage";
import { magician, person, trained } from "../tests/helpers";

function courseRow(page: Page, id: string) {
  return page.locator(
    `.creation-catalog-list .course-catalog-row[data-course="${id}"]`,
  );
}

async function search(page: Page, query: string) {
  await page.getByLabel("Поиск обучения").fill(query);
}

async function openSelection(page: Page) {
  const details = page.locator(".mobile-selection-disclosure");
  if (!(await details.evaluate((el: HTMLDetailsElement) => el.open)))
    await page.locator(".mobile-selection-disclosure > summary").click();
  await expect(page.locator(".selected-courses")).toBeVisible();
}

/** Manual creation draft with a known budget, ready for the education step. */
function educationDraft(options: { age?: number; origin?: Origin } = {}) {
  const c = person();
  c.mode = "creation";
  c.generation.manual = true;
  c.generation.origin = options.origin ?? "common";
  c.age = options.age ?? 26;
  c.generation.baseAge = c.age;
  setCreationStage(c, "education");
  return c;
}

async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "xviii06.json");
}

async function finishFromShop(page: Page) {
  await page
    .getByRole("button", { name: "Далее: Завершение →", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Проверьте готового персонажа",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", {
      name: "Завершить создание персонажа",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  return saved(page);
}

test("EDU-01: фильтр доступности скрывает курсы, не влезающие в остаток", async ({
  page,
}) => {
  const c = educationDraft();
  rollTraits(c, () => 3.5 / 6);
  c.generation.unavailableDays = (c.age - 6) * 360 - 10;
  await load(page, c);
  const filter = page.getByLabel("Только доступное обучение", {
    exact: true,
  });
  await expect(filter).toBeChecked();
  for (const [query, id] of [
    ["Плавание", "swim"],
    ["Область знаний", "lore"],
  ] as const) {
    await search(page, query);
    await expect(courseRow(page, id)).toHaveCount(0);
    await filter.uncheck();
    const row = courseRow(page, id);
    await expect(row).toBeVisible();
    await expect(row).toContainText("Недостаточно времени");
    await expect(
      row.getByRole("button", { name: /^Добавить:/ }),
    ).toBeDisabled();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await filter.check();
  }
});

test("EDU-02: границы подготовки кинжала и доступ к Кавалерийскому бою", async ({
  page,
}) => {
  await load(page, educationDraft());
  await page
    .getByLabel("Только доступное обучение", { exact: true })
    .uncheck();
  await search(page, "Кинжал");
  await courseRow(page, "weapon:dagger")
    .getByRole("button", { name: /^Частичная/ })
    .click();
  await openSelection(page);
  await search(page, "Кавалерийский бой");
  const cavalry = courseRow(page, "cavalry").getByRole("button", {
    name: /^Добавить:/,
  });
  const progress = page.getByLabel("Пройдено, дней");
  await progress.fill("181");
  await expect(
    page.getByRole("button", { name: "Далее: Снаряжение →" }),
  ).toBeDisabled();
  for (const [days, modifier] of [
    [89, -1],
    [90, 0],
    [179, 0],
    [180, 1],
  ]) {
    await progress.fill(String(days));
    expect(educationResult(await saved(page)).weaponModifiers.dagger).toBe(
      modifier,
    );
    await expect(cavalry).toBeEnabled({ enabled: modifier === 1 });
  }
  await page.getByRole("button", { name: "Далее: Снаряжение →" }).click();
  expect(
    campaignEducation(await finishFromShop(page)).weaponModifiers.dagger,
  ).toBe(1);
});

for (const keepRanger of [true, false]) {
  const scenario = keepRanger ? "с Егерем" : "после удаления Егеря";
  test(`EDU-03: 60 дней копья ${scenario} в магазине и на листе`, async ({ page }) => {
    await load(page, educationDraft());
    await search(page, "Егерь");
    await courseRow(page, "ranger")
      .getByRole("button", { name: /^Добавить:/ })
      .click();
    await search(page, "Копьё");
    await courseRow(page, "weapon:spear")
      .getByRole("button", { name: /^Частичная/ })
      .click();
    const shop = page.getByRole("button", { name: "Далее: Снаряжение →" });
    const spear = page.locator('[data-good="spear"]');
    await shop.click();
    await expect(spear).toContainText("Подготовка 0");
    if (keepRanger) {
      const sheet = await finishFromShop(page);
      expect(campaignEducation(sheet).weaponModifiers.spear).toBe(0);
      return;
    }
    await page.getByRole("button", { name: "3 Образование" }).click();
    await openSelection(page);
    await page.getByRole("button", { name: "Удалить курс Егерь" }).click();
    await shop.click();
    await expect(spear).toContainText("Без подготовки");
    await waitForSaved(page);
    await page.reload();
    await expect(spear).toContainText("Без подготовки");
    expect(
      campaignEducation(await finishFromShop(page)).weaponModifiers.spear,
    ).toBe(-1);
  });
}

test("EDU-04: тема лука выбирается в строке, модалка не открывается", async ({
  page,
}) => {
  await load(page, educationDraft());
  await search(page, "Лучник");
  const row = courseRow(page, "soldier-bow");
  await row.getByLabel("Вид лука", { exact: true }).selectOption("longbow");
  await row.getByRole("button", { name: /^Добавить:/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => {
      const entry = (await saved(page)).education.find(
        (x) => x.courseId === "soldier-bow",
      );
      return entry ? [entry.topic, entry.completed] : null;
    })
    .toEqual(["longbow", true]);
  await openSelection(page);
  const selected = page.locator(".selected-courses .selected-course");
  await expect(selected).toContainText("Лучник");
  await expect(selected).toContainText("Лук, длинный");
});

test("XVIII-06 a: 26 лет и Черты 8, Егерь, удаление, остаток и удвоение возраста", async ({
  page,
}) => {
  test.setTimeout(90_000);
  test.slow();
  await page.goto("./");
  await page.evaluate(() => {
    Math.random = () => 3.5 / 6;
  });
  await page
    .getByRole("button", { name: "Создать персонажа", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Бросить Черты", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Далее: Происхождение →", exact: true })
    .click();
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await expect(
    page.getByRole("button", { name: "Далее: Образование →", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Далее: Образование →", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Выберите, чему вы научились",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".creation-catalog-list")).toHaveCount(0);
  await expect(
    page.getByText(
      "Введите название или выберите категорию, чтобы найти обучение.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByLabel("Начальное образование согласовано с Рефери", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Только доступное обучение", { exact: true }),
  ).toBeChecked();
  await expect(
    page.getByText("Что входит в образование", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      "Дополнительно: свои курсы, зачёт, прогресс и решения Рефери",
      { exact: true },
    ),
  ).toHaveCount(0);

  await search(page, "Егерь");
  const ranger = courseRow(page, "ranger");
  await expect(ranger).toContainText("Егерь");
  await expect(ranger).toContainText("3 года");
  await expect(ranger).toContainText("Охота, следопытство");
  await ranger
    .getByRole("button", { name: "Добавить: Егерь", exact: true })
    .click();
  await openSelection(page);
  const values = page.locator(".budget-values");
  await expect(values).toContainText("Всего 5 лет");
  await expect(values).toContainText("Использовано 3 года");
  await expect(values).toContainText("Осталось 2 года");
  const selected = page.locator(".selected-courses .selected-course");
  await expect(selected).toHaveCount(1);
  await expect(selected).toContainText("Егерь");
  await expect(selected).toContainText("3 года");
  await page
    .getByRole("button", { name: "Удалить курс Егерь", exact: true })
    .click();
  await expect(selected).toHaveCount(0);
  await expect(values).toContainText("Осталось 5 лет");
  expect((await saved(page)).education).toHaveLength(0);

  // Continue without a profession, leaving the remaining time unused.
  await page
    .getByRole("button", { name: "Далее: Снаряжение →", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "4 Снаряжение", exact: true }),
  ).toHaveAttribute("aria-current", "step");

  // Back to step 2 without courses or Strength training: doubling is available.
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Удвоить возраст", exact: true }),
  ).toBeEnabled();

  // With a selected course doubling is unavailable and the program survives.
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await search(page, "Егерь");
  await page
    .getByRole("button", { name: "Добавить: Егерь", exact: true })
    .click();
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Удвоить возраст", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await openSelection(page);
  await expect(
    page.locator(".selected-courses .selected-course"),
  ).toContainText("Егерь");
  await expect(page.locator(".budget-values")).toContainText("Осталось 2 года");
  expect((await saved(page)).education.map((x) => x.courseId)).toEqual([
    "ranger",
  ]);
});

test("XVIII-06 b: Животновод, Дрессировка 12/6 месяцев и бюджет 60 месяцев", async ({
  page,
}) => {
  test.setTimeout(90_000);
  test.slow();
  await load(page, educationDraft());

  // Without Животновод the familiar species option is unavailable.
  await search(page, "Дрессировка");
  let row = courseRow(page, "animal-training");
  const familiar = () =>
    row.getByLabel("Знакомый вид домашних животных — 6 месяцев вместо 12", {
      exact: true,
    });
  await expect(familiar()).toBeDisabled();
  await expect(row).toContainText(
    "Сокращённый срок доступен после подготовки Животновода.",
  );
  await expect(row).toContainText("1 год");

  await search(page, "Животновод");
  row = courseRow(page, "breeder");
  await expect(row).toContainText("2 года");
  await row.getByLabel("Область подготовки", { exact: true }).fill("Коровы");
  await row
    .getByRole("button", { name: "Добавить: Животновод", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openSelection(page);
  const values = page.locator(".budget-values");
  await expect(values).toContainText("Осталось 3 года");
  const breederSelected = page
    .locator(".selected-courses .selected-course")
    .filter({ hasText: "Животновод" });
  await expect(breederSelected).toContainText("Коровы");
  await expect(breederSelected).toContainText("2 года");
  await expect(
    breederSelected.getByRole("button", {
      name: "Удалить курс Животновод",
      exact: true,
    }),
  ).toBeVisible();

  for (const [query, name] of [
    ["Пеший копейщик", "Пеший копейщик"],
    ["Булава", "Владение: Булава"],
  ]) {
    await search(page, query);
    await page
      .getByRole("button", { name: `Добавить: ${name}`, exact: true })
      .click();
  }
  await expect(values).toContainText("Осталось 6 месяцев");

  // Default Дрессировка is 12 months (360 days): 66 months total does not fit.
  await search(page, "Дрессировка");
  row = courseRow(page, "animal-training");
  await row.getByLabel("Вид животного", { exact: true }).fill("Собаки");
  await expect(familiar()).toBeEnabled();
  await expect(familiar()).not.toBeChecked();
  await expect(row).toContainText("1 год");
  const addTraining = row.getByRole("button", { name: /^Добавить:/ });
  await expect(addTraining).toBeDisabled();
  await expect(row).toContainText("Недостаточно времени");

  // Familiar species after Животновод shortens to 6 months: exactly 60 months.
  await familiar().check();
  await expect(addTraining).toBeEnabled();
  await addTraining.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openSelection(page);
  await expect(values).toContainText("Использовано 5 лет");
  await expect(values).toContainText("Осталось 0 дней");
  await expect(
    page.getByText("Всё доступное время распределено.", { exact: true }),
  ).toBeVisible();
  const stored = await saved(page);
  expect(stored.education.map((x) => x.courseId)).toEqual([
    "breeder",
    "soldier-spear",
    "weapon:mace",
    "animal-training",
  ]);
  const training = stored.education.find(
    (x) => x.courseId === "animal-training",
  )!;
  expect(training.familiar).toBe(true);
  expect(training.assignedDays).toBe(180);
  expect(training.studiedDays).toBe(180);
});

test("XVIII-06 c: удаление Пешего копейщика оставляет Кавалерийский бой с ошибкой", async ({
  page,
}) => {
  test.setTimeout(90_000);
  test.slow();
  await load(page, educationDraft());
  for (const [query, name] of [
    ["Пеший копейщик", "Пеший копейщик"],
    ["Кавалерийский бой", "Кавалерийский бой"],
    ["Плавание", "Плавание"],
  ]) {
    await search(page, query);
    await page
      .getByRole("button", { name: `Добавить: ${name}`, exact: true })
      .click();
  }
  await openSelection(page);
  const rows = page.locator(".selected-courses .selected-course");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Пеший копейщик");
  await expect(rows.nth(1)).toContainText("Кавалерийский бой");
  await expect(rows.nth(2)).toContainText("Плавание");
  await expect(rows.nth(1).locator(".danger")).toHaveCount(0);
  expect((await saved(page)).education.map((x) => x.courseId)).toEqual([
    "soldier-spear",
    "cavalry",
    "swim",
  ]);

  await page
    .getByRole("button", { name: "Удалить курс Пеший копейщик", exact: true })
    .click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Кавалерийский бой");
  await expect(rows.nth(1)).toContainText("Плавание");
  await expect(rows.nth(0).locator(".danger")).toContainText(
    "Кавалерийский бой требует завершённого владения используемым оружием.",
  );
  const stored = await saved(page);
  expect(stored.education.map((x) => x.courseId)).toEqual(["cavalry", "swim"]);
  const result = educationResult(stored);
  expect(result.known.has("riding")).toBe(false);
  expect(
    result.entries.find((x) => x.entry.courseId === "cavalry")?.grants,
  ).toEqual([]);
});

test("XVIII-06 d: три примера из книги — сроки и остатки", async ({ page }) => {
  test.setTimeout(120_000);
  test.slow();
  await page.goto("./");
  const examples = [
    {
      name: "Егерь",
      make: () => {
        const c = educationDraft({ age: 23, origin: "poor" });
        for (const [id, topic] of [
          ["ranger", ""],
          ["literacy", "Общий"],
          ["arithmetic", ""],
          ["riding", "Лошади"],
          ["swim", ""],
        ] as const)
          trained(c, id, topic);
        return c;
      },
      courses: ["ranger", "literacy", "arithmetic", "riding", "swim"],
      total: "4 года",
      used: "3 года 10 месяцев 12 дней",
      remaining: "1 месяц 18 дней",
    },
    {
      name: "Ветеран",
      make: () => {
        const c = educationDraft({ age: 52, origin: "common" });
        for (const [id, topic] of [
          ["soldier-spear", ""],
          ["cavalry", ""],
          ["wrestling", ""],
          ["unarmed", ""],
          ["arithmetic", ""],
        ] as const)
          trained(c, id, topic);
        return c;
      },
      courses: [
        "soldier-spear",
        "cavalry",
        "wrestling",
        "unarmed",
        "arithmetic",
      ],
      total: "8 лет",
      used: "6 лет 6 месяцев",
      remaining: "1 год 6 месяцев",
    },
    {
      name: "Альрик",
      make: () => {
        const c = magician(10);
        c.mode = "creation";
        c.identity.name = "Альрик";
        c.generation.manual = true;
        c.generation.origin = "wealthy";
        c.age = 25;
        c.generation.baseAge = 25;
        setCreationStage(c, "education");
        for (const [id, topic] of [
          ["language", "Эльфийский"],
          ["literacy", "Эльфийский"],
          ["lore", "История"],
          ["weapon:sword", ""],
        ] as const)
          trained(c, id, topic);
        return c;
      },
      courses: ["sorcery", "language", "literacy", "lore", "weapon:sword"],
      total: "7 лет",
      used: "6 лет 2 месяца 8 дней",
      remaining: "9 месяцев 22 дня",
    },
  ];
  for (const example of examples) {
    const character = example.make();
    await importCharacter(page, character, "xviii06-example.json");
    await waitForSavedCharacter(page, character.id);
    await expect(
      page.getByRole("heading", {
        name: "Выберите, чему вы научились",
        exact: true,
      }),
    ).toBeVisible();
    await openSelection(page);
    const values = page.locator(".budget-values");
    await expect(
      values,
      `${example.name}: всего ${example.total}`,
    ).toContainText(`Всего ${example.total}`);
    await expect(
      values,
      `${example.name}: использовано ${example.used}`,
    ).toContainText(`Использовано ${example.used}`);
    await expect(
      values,
      `${example.name}: осталось ${example.remaining}`,
    ).toContainText(`Осталось ${example.remaining}`);
    await expect(
      page.locator(".selected-courses .selected-course"),
    ).toHaveCount(example.courses.length);
    await expect(
      page.getByLabel("Начальное образование согласовано с Рефери", {
        exact: true,
      }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Далее: Снаряжение →", exact: true }),
    ).toBeEnabled();
    expect((await saved(page)).education.map((x) => x.courseId)).toEqual(
      example.courses,
    );
  }
});

test("XVIII-06 d: завершение с частичным курсом, перезагрузка, экспорт и импорт", async ({
  page,
}) => {
  test.setTimeout(120_000);
  test.slow();
  await load(page, educationDraft());
  await search(page, "Егерь");
  await page
    .getByRole("button", { name: "Добавить: Егерь", exact: true })
    .click();
  await search(page, "Копьё");
  const spear = courseRow(page, "weapon:spear");
  await expect(spear).toContainText("4 месяца");
  await expect(spear).toContainText("Половина: 2 месяца · БА 0");
  await spear
    .getByRole("button", {
      name: "Частичная подготовка: Владение: Копьё",
      exact: true,
    })
    .click();
  await openSelection(page);
  const partialRow = page
    .locator(".selected-courses .selected-course")
    .filter({ hasText: "Владение: Копьё" });
  await expect(partialRow).toContainText("Не завершено");
  await expect(partialRow).toContainText("Пройдено 2 месяца из 4 месяца");
  const progress = partialRow.getByLabel("Пройдено, дней", {
    exact: true,
  });
  await expect(progress).toHaveValue("60");
  await progress.fill("90");
  await progress.blur();
  await expect
    .poll(
      async () =>
        (await saved(page)).education.find((x) => x.courseId === "weapon:spear")
          ?.studiedDays,
    )
    .toBe(90);
  await expect(partialRow).toContainText("Пройдено 3 месяца из 4 месяца");

  await page
    .getByRole("button", { name: "Далее: Снаряжение →", exact: true })
    .click();
  const finished = await finishFromShop(page);
  expect(finished.mode).toBe("campaign");
  const rangerEntry = finished.education.find((x) => x.courseId === "ranger")!;
  const partialEntry = finished.education.find(
    (x) => x.courseId === "weapon:spear",
  )!;
  expect(rangerEntry.completed).toBe(true);
  expect(rangerEntry.assignedDays).toBe(1080);
  expect(partialEntry.completed).toBe(false);
  expect(partialEntry.assignedDays).toBe(120);
  expect(partialEntry.studiedDays).toBe(90);
  expect(partialEntry.initialDays).toBe(90);
  expect(partialEntry.requirementsConfirmed).toBe(false);

  const sheetEducation = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
  await expect(sheetEducation).toBeVisible();
  for (const text of [
    "Егерь",
    "Лесная подготовка",
    "Топор, ручной · Владение +1",
    "Владение: Копьё · изучается · пройдено 90 дней",
  ])
    await expect(sheetEducation).toContainText(text);

  await page.reload();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  await expect(sheetEducation).toBeVisible();
  for (const text of [
    "Егерь",
    "Лесная подготовка",
    "Топор, ручной · Владение +1",
    "Владение: Копьё · изучается · пройдено 90 дней",
  ])
    await expect(sheetEducation).toContainText(text);
  expect(await saved(page)).toEqual(finished);

  await page.locator(".character-menu > summary").click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const json = readFileSync((await (await downloadEvent).path())!, "utf8");
  const exported = parseCharacterJson(json).character;
  expect(exported.mode).toBe("campaign");
  expect(exported.education).toEqual(finished.education);
  const exportedResult = educationResult(exported);
  expect(exportedResult.known.has("forest")).toBe(true);
  expect(exportedResult.known.has("weapon:handaxe")).toBe(true);
  expect(exportedResult.known.has("weapon:spear")).toBe(false);
  const exportedPartial = exportedResult.entries.find(
    (x) => x.entry.courseId === "weapon:spear",
  )!;
  expect(exportedPartial.complete).toBe(false);
  expect(exportedPartial.progress).toBe(90);
  expect(exportedPartial.plan.days).toBe(120);

  await importCharacter(page, exported, "xviii06-partial.json");
  await expect
    .poll(async () => (await saved(page)).education)
    .toEqual(exported.education);
  await expect(sheetEducation).toBeVisible();
  for (const text of [
    "Егерь",
    "Лесная подготовка",
    "Топор, ручной · Владение +1",
    "Владение: Копьё · изучается · пройдено 90 дней",
  ])
    await expect(sheetEducation).toContainText(text);
});

test("XVIII-06 e: поиск «копье»/«копьё», «ручной топор» и скрытый каталог", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await load(page, educationDraft());
  await expect(page.locator(".creation-catalog-list")).toHaveCount(0);
  await expect(
    page.getByText(
      "Введите название или выберите категорию, чтобы найти обучение.",
      { exact: true },
    ),
  ).toBeVisible();
  const catalogIds = () =>
    page
      .locator(".creation-catalog-list .course-catalog-row")
      .evaluateAll((rows) =>
        rows.map((row) => row.getAttribute("data-course")),
      );
  await search(page, "копье");
  await expect(courseRow(page, "weapon:spear")).toBeVisible();
  const withoutYo = await catalogIds();
  await search(page, "копьё");
  await expect(courseRow(page, "weapon:spear")).toBeVisible();
  const withYo = await catalogIds();
  expect(withYo).toEqual(withoutYo);
  expect(withoutYo).toEqual(
    expect.arrayContaining([
      "weapon:spear",
      "weapon:pike",
      "weapon:throw-spear",
    ]),
  );

  await search(page, "ручной топор");
  await expect(courseRow(page, "weapon:handaxe")).toBeVisible();
  await expect(courseRow(page, "weapon:throw-handaxe")).toBeVisible();
  const handaxe = courseRow(page, "weapon:handaxe");
  await expect(handaxe).toContainText("Владение: Топор, ручной");
  await expect(handaxe).toContainText("1 год");
  await expect(
    handaxe.getByRole("button", {
      name: "Добавить: Владение: Топор, ручной",
      exact: true,
    }),
  ).toBeVisible();
  await expect(handaxe).toContainText(
    "Полный курс: +1 к Броску Атаки; половина: 0",
  );
  await expect(handaxe).toContainText("Топор, ручной — Владение +1 к БА.");

  // Category selection shows results without a query.
  await search(page, "");
  await expect(page.locator(".creation-catalog-list")).toHaveCount(0);
  const categories = page.getByRole("group", {
    name: "Категории обучения",
  });
  await categories.getByRole("button", { name: "Оружие", exact: true }).click();
  await expect(courseRow(page, "weapon:dagger")).toBeVisible();
  await categories
    .getByRole("button", { name: "Профессии", exact: true })
    .click();
  await expect(courseRow(page, "ranger")).toBeVisible();
});

test("XVIII-06 f: 320 px, клавиатура и ограниченный по высоте каталог", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 320, height: 900 });
  await load(page, educationDraft());
  const noOverflow = async () =>
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  await noOverflow();

  // Keyboard path: type in search, Tab to "Оружие", Enter selects category.
  const field = page.getByLabel("Поиск обучения");
  await field.focus();
  await page.keyboard.type("копьё");
  await expect(courseRow(page, "weapon:spear")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.locator(".filter-tabs button:focus")).toHaveText("Все");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.locator(".filter-tabs button:focus")).toHaveText("Оружие");
  await page.keyboard.press("Enter");
  await expect(
    page
      .getByRole("group", { name: "Категории обучения" })
      .getByRole("button", { name: "Оружие", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  // The results list is height-limited and scrolls internally.
  await field.fill("");
  const list = page.locator(".creation-catalog-list");
  await expect(list).toBeVisible();
  const metrics = await list.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      maxHeight: cs.maxHeight,
      overflowY: cs.overflowY,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    };
  });
  expect(metrics.overflowY).toBe("auto");
  expect(metrics.maxHeight).not.toBe("none");
  const maxHeight = Number.parseFloat(metrics.maxHeight);
  expect(maxHeight).toBeGreaterThan(420);
  expect(metrics.scrollHeight).toBeGreaterThan(metrics.clientHeight);
  const box = await list.boundingBox();
  expect(box!.height).toBeLessThanOrEqual(maxHeight);

  // Keyboard reaches the action and adds the course.
  await field.focus();
  await page.keyboard.type("Копьё");
  await expect(courseRow(page, "weapon:spear")).toBeVisible();
  let reached = false;
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press("Tab");
    const active = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return {
        label: el?.getAttribute("aria-label") ?? "",
        disabled: (el as HTMLButtonElement | null)?.disabled ?? false,
      };
    });
    if (active.label === "Добавить: Владение: Копьё") {
      expect(active.disabled).toBe(false);
      reached = true;
      break;
    }
  }
  expect(reached).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).education.map((x) => x.courseId))
    .toEqual(["weapon:spear"]);

  // «Далее» is reachable without scrolling the catalog itself.
  const next = page.getByRole("button", {
    name: "Далее: Снаряжение →",
    exact: true,
  });
  await expect(next).toBeEnabled();
  await next.scrollIntoViewIfNeeded();
  await expect(next).toBeInViewport();
  expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
  await openSelection(page);
  await expect(
    page.locator(".selected-courses .selected-course"),
  ).toContainText("Владение: Копьё");
  await noOverflow();
});

test("XVIII-06 F5: ширины 390 и 1280 px — поиск, добавление, список и бюджет", async ({
  page,
}) => {
  test.setTimeout(120_000);
  test.slow();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("./");
    const draft = educationDraft();
    await importCharacter(page, draft, "xviii06-width.json");
    await waitForSavedCharacter(page, draft.id);
    await expect(
      page.getByRole("heading", {
        name: "Выберите, чему вы научились",
        exact: true,
      }),
    ).toBeVisible();
    const noOverflow = async () =>
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
        `overflow at ${viewport.width}px`,
      ).toBe(true);
    await noOverflow();
    await search(page, "Плавание");
    const swim = courseRow(page, "swim");
    await expect(swim).toBeVisible();
    await expect(swim).toContainText("2 месяца");
    await swim
      .getByRole("button", { name: "Добавить: Плавание", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await noOverflow();
    await openSelection(page);
    await expect(
      page.locator(".selected-courses .selected-course"),
    ).toContainText("Плавание");
    await expect(page.locator(".budget-values")).toContainText("Всего 5 лет");
    await expect(page.locator(".budget-values")).toContainText(
      "Использовано 2 месяца",
    );
    await expect(page.locator(".budget-values")).toContainText(
      "Осталось 4 года 10 месяцев",
    );
    await noOverflow();
  }
});

test("XVIII-06 F1/F2: тема курса выбирается инлайн, без модалки", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const draft = educationDraft();
  draft.traits.base.mind = 10;
  await load(page, draft);

  await search(page, "Грамотность");
  const literacyRow = courseRow(page, "literacy");
  const language = literacyRow.getByLabel("Язык грамотности", {
    exact: true,
  });
  await expect(language).toBeVisible();
  await language.selectOption("Общий");
  await literacyRow
    .getByRole("button", { name: "Добавить: Грамотность", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await openSelection(page);
  let stored = await saved(page);
  const literacy = stored.education.find((x) => x.courseId === "literacy")!;
  expect(literacy.topic).toBe("Общий");
  expect(literacy.completed).toBe(true);
  expect(literacy.studiedDays).toBe(literacy.assignedDays);

  // Заклинатель добавляется одной кнопкой, без мастера.
  await search(page, "Заклинатель");
  await page
    .getByRole("button", { name: "Добавить: Заклинатель", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).education.map((x) => x.courseId))
    .toEqual(["literacy", "sorcery"]);
  stored = await saved(page);
  expect(stored.education.every((x) => x.completed)).toBe(true);
});

test("XVIII-06 старый черновик с ложными подтверждениями проходит шаг и завершение", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = createCharacter();
  c.identity.name = "Старый черновик";
  rollTraits(c, () => 0.5);
  rollOrigin(c, () => 0.5);
  rollCapital(c, () => 0.5);
  const entry = makeStudy(c, "ranger", "");
  entry.completed = true;
  entry.studiedDays = entry.assignedDays;
  entry.requirementsConfirmed = false;
  c.education.push(entry);
  c.generation.educationApproved = false;
  setCreationStage(c, "education");
  await load(page, c);
  await expect(
    page.getByRole("heading", {
      name: "Выберите, чему вы научились",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Начальное образование согласовано с Рефери", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(
    "Согласуйте начальное образование",
  );
  await openSelection(page);
  await expect(
    page.locator(".selected-courses .selected-course"),
  ).toContainText("Егерь");
  await expect(
    page.getByRole("button", { name: "Далее: Снаряжение →", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "5 Завершение", exact: true }).click();
  const finish = page.getByRole("button", {
    name: "Завершить создание персонажа",
    exact: true,
  });
  await expect(finish).toBeEnabled();
  await finish.click();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  const finished = await saved(page);
  expect(finished.mode).toBe("campaign");
  expect(finished.generation.educationApproved).toBe(false);
  expect(finished.education[0].requirementsConfirmed).toBe(false);
});
