import { test, expect, type Locator, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import {
  importCharacter,
  savedCharacter,
  uploadJson,
  waitForSaved,
  waitForSavedCharacter,
} from "./helpers";
import type { Character } from "../src/model/character";
import { finishCreation } from "../src/engine/character";
import { educationResult, makeStudy } from "../src/engine/education";
import { makeItem } from "../src/engine/equipment";
import { parseCharacterJson } from "../src/storage";
import { person, trained } from "../tests/helpers";

test.beforeEach(({ page }) => {
  page.setDefaultTimeout(10_000);
});

function educationSection(page: Page) {
  return page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
}

async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "xviii07.json");
  await waitForSavedCharacter(page, c.id);
  await expect(
    page.getByRole("heading", { name: "Образование", exact: true }),
  ).toBeVisible();
}

async function openAdd(page: Page) {
  await educationSection(page)
    .getByRole("button", { name: "Добавить", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Добавить запись",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function chooseCourse(dialog: Locator, query: string, name: string) {
  await dialog.getByLabel("Поиск обучения", { exact: true }).fill(query);
  await dialog
    .getByRole("button", { name: `Добавить: ${name}`, exact: true })
    .click();
}

async function addSimple(page: Page, query: string, name: string) {
  const dialog = await openAdd(page);
  await chooseCourse(dialog, query, name);
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

async function addStagedWeapon(
  page: Page,
  query: string,
  name: string,
  stageLabel: string,
) {
  const dialog = await openAdd(page);
  await chooseCourse(dialog, query, name);
  await dialog
    .getByLabel("Ступень подготовки", { exact: true })
    .selectOption({ label: stageLabel });
  await dialog
    .getByRole("button", { name: "Добавить запись", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

test("XVIII-07: Плавание добавляется с листа одним выбором, переживает перезагрузку и экспорт", async ({
  page,
  browser,
}) => {
  test.setTimeout(60_000);
  const c = person();
  c.mode = "campaign";
  await load(page, c);
  await expect(
    page
      .locator(".tab-bar")
      .getByRole("button", { name: "Образование", exact: true }),
  ).toHaveCount(0);
  await addSimple(page, "Плавание", "Плавание");
  await waitForSaved(page);
  await expect
    .poll(async () => (await savedCharacter(page)).education.length)
    .toBe(1);
  const learned = await savedCharacter(page);
  expect(learned.education).toHaveLength(1);
  expect(learned.education[0]).toMatchObject({
    courseId: "swim",
    completed: true,
    assignedDays: 0,
    studiedDays: 0,
  });
  const swimRow = educationSection(page).locator(
    '.sheet-education-row[data-course="swim"]',
  );
  await expect(swimRow).toHaveCount(1);
  await expect(swimRow.locator(".sheet-education-line")).toHaveText(
    "Плавание",
  );

  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Образование", exact: true }),
  ).toBeVisible();
  await expect
    .poll(async () => (await savedCharacter(page)).education.length)
    .toBe(1);
  await expect(
    educationSection(page).locator(
      '.sheet-education-row[data-course="swim"]',
    ),
  ).toHaveCount(1);
  expect((await savedCharacter(page)).education[0]?.courseId).toBe("swim");

  await page.locator(".character-menu > summary").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const json = readFileSync((await (await download).path())!, "utf8");
  const exported = parseCharacterJson(json).character;
  expect(exported.education).toHaveLength(1);
  expect(exported.education[0]).toMatchObject({
    courseId: "swim",
    completed: true,
  });

  const clean = await browser.newContext();
  const target = await clean.newPage();
  await target.goto(page.url());
  await uploadJson(target, json, "xviii07.json");
  await waitForSavedCharacter(target, exported.id);
  await expect(
    target.getByRole("heading", { name: "Образование", exact: true }),
  ).toBeVisible();
  await expect(
    educationSection(target).locator(
      '.sheet-education-row[data-course="swim"]',
    ),
  ).toHaveCount(1);
  await expect(educationSection(target)).toContainText("Плавание");
  expect((await savedCharacter(target)).education).toHaveLength(1);
  expect((await savedCharacter(target)).education[0]?.courseId).toBe("swim");
  await clean.close();
});

test("XVIII-07: перенесённое незавершённое обучение сохраняет 10 дней и осваивается без анкеты", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = person();
  const entry = makeStudy(c, "swim");
  entry.completed = false;
  entry.studiedDays = 10;
  c.education.push(entry);
  finishCreation(c);
  await load(page, c);
  const education = educationSection(page);
  const row = education.locator('.sheet-education-row[data-course="swim"]');
  await expect(row.locator(".sheet-education-line")).toHaveText(
    "Плавание · изучается · пройдено 10 дней",
  );
  const before = (await savedCharacter(page)).education[0]!;

  // Changing Mind through the traits editor does not recalculate the days.
  await page
    .getByRole("button", {
      name: "Изменить Черты и общие сведения",
      exact: true,
    })
    .click();
  const traitsDialog = page.getByRole("dialog", {
    name: "Черты и общие сведения",
    exact: true,
  });
  await expect(traitsDialog).toBeVisible();
  const permanentMind = traitsDialog.getByLabel("Постоянное изменение: Ум", {
    exact: true,
  });
  await permanentMind.fill("2");
  await permanentMind.blur();
  await expect
    .poll(async () => (await savedCharacter(page)).traits.permanent.mind)
    .toBe(2);
  await page.getByLabel("Закрыть диалог").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // Editing notes keeps studiedDays and assignedDays untouched.
  await row.getByRole("button", { name: "Изменить", exact: true }).click();
  const editDialog = page.getByRole("dialog", {
    name: "Изменить запись",
    exact: true,
  });
  await expect(editDialog).toBeVisible();
  await editDialog
    .getByLabel("Заметки об обучении", { exact: true })
    .fill("Занятия у реки");
  await expect
    .poll(
      async () => (await savedCharacter(page)).education[0]?.notes,
    )
    .toBe("Занятия у реки");
  await editDialog.getByLabel("Закрыть диалог").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const edited = (await savedCharacter(page)).education[0]!;
  expect(edited.studiedDays).toBe(10);
  expect(edited.assignedDays).toBe(before.assignedDays);
  expect(edited.notes).toBe("Занятия у реки");

  // Marking mastered needs no questionnaire or day correction.
  await row
    .getByRole("button", { name: "Отметить освоенным", exact: true })
    .click();
  await expect
    .poll(async () => (await savedCharacter(page)).education[0]?.completed)
    .toBe(true);
  const after = await savedCharacter(page);
  const learned = after.education[0]!;
  expect(learned.completed).toBe(true);
  expect(learned.studiedDays).toBe(10);
  expect(learned.initialDays).toBe(10);
  expect(educationResult(after).initialSpent).toBe(10);
  await expect(row.locator(".sheet-education-line")).not.toContainText(
    "изучается",
  );
  await expect(
    row.getByRole("button", { name: "Отметить освоенным", exact: true }),
  ).toHaveCount(0);
});

test("XVIII-07: ступени оружия, отдельное метание и правка ступени", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = person();
  c.mode = "campaign";
  c.items.push(makeItem("dagger"), makeItem("mace"), makeItem("shortsword"));
  await load(page, c);
  const education = educationSection(page);

  await addStagedWeapon(
    page,
    "Владение: Кинжал",
    "Владение: Кинжал",
    "Подготовка 0 (половина)",
  );
  await expect
    .poll(
      async () =>
        (await savedCharacter(page)).education.find(
          (x) => x.courseId === "weapon:dagger",
        )?.stage,
    )
    .toBe(0);
  await expect(
    education.locator('.sheet-education-row[data-course="weapon:dagger"]'),
  ).toContainText("Владение: Кинжал · Подготовка 0");
  const dagger = (await savedCharacter(page)).education.find(
    (x) => x.courseId === "weapon:dagger",
  )!;
  expect(dagger.completed).toBe(false);

  await addStagedWeapon(
    page,
    "Метание: Кинжал",
    "Метание: Кинжал",
    "Владение +1",
  );
  await expect
    .poll(
      async () =>
        (await savedCharacter(page)).education.find(
          (x) => x.courseId === "weapon:throw-dagger",
        )?.stage,
    )
    .toBe(1);
  await expect(
    education.locator(
      '.sheet-education-row[data-course="weapon:throw-dagger"]',
    ),
  ).toContainText("Метание: Кинжал · Владение +1");
  const knifeRow = page.locator(".weapon-row").filter({ hasText: "Кинжал" });
  await expect(knifeRow.locator(".weapon-ba")).toHaveText("+1");
  await knifeRow.getByRole("button").first().click();
  await page
    .getByLabel("Способ применения: Кинжал", { exact: true })
    .selectOption("melee");
  await expect(knifeRow.locator(".weapon-ba")).toHaveText("0");

  await addStagedWeapon(
    page,
    "Владение: Булава",
    "Владение: Булава",
    "Владение +1",
  );
  await expect(
    education.locator('.sheet-education-row[data-course="weapon:mace"]'),
  ).toContainText("Владение: Булава · Владение +1");
  await expect(
    page.locator(".weapon-row").filter({ hasText: "Булава" }).locator(".weapon-ba"),
  ).toHaveText("+1");

  const daggerRow = education.locator(
    '.sheet-education-row[data-course="weapon:dagger"]',
  );
  await daggerRow
    .getByRole("button", { name: "Изменить", exact: true })
    .click();
  const editDialog = page.getByRole("dialog", {
    name: "Изменить запись",
    exact: true,
  });
  await expect(editDialog).toBeVisible();
  await editDialog
    .getByLabel("Ступень подготовки", { exact: true })
    .selectOption({ label: "Без подготовки −1" });
  await expect
    .poll(
      async () =>
        (await savedCharacter(page)).education.find(
          (x) => x.courseId === "weapon:dagger",
        )?.stage,
    )
    .toBe(-1);
  await editDialog.getByLabel("Закрыть диалог").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const downgraded = (await savedCharacter(page)).education.find(
    (x) => x.courseId === "weapon:dagger",
  )!;
  expect(downgraded.stage).toBe(-1);
  expect(downgraded.completed).toBe(false);
});

test("XVIII-07: удаление профессии не лишает умения из другого источника", async ({
  page,
}) => {
  const c = person();
  trained(c, "ranger");
  trained(c, "weapon:handaxe");
  c.mode = "campaign";
  await load(page, c);
  const education = educationSection(page);
  await expect(education).toContainText("Егерь");
  await expect(education).toContainText("Лесная подготовка");
  await expect(education).toContainText("Топор, ручной · Владение +1");
  const rangerRow = education.locator('.sheet-education-row[data-course="ranger"]');
  await rangerRow
    .getByRole("button", { name: "Изменить", exact: true })
    .click();
  const editDialog = page.getByRole("dialog", {
    name: "Изменить запись",
    exact: true,
  });
  await expect(editDialog).toBeVisible();
  await editDialog
    .getByRole("button", { name: "Удалить запись", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () =>
      (await savedCharacter(page)).education.some(
        (x) => x.courseId === "ranger",
      ),
    )
    .toBe(false);
  await expect(education).not.toContainText("Егерь");
  await expect(education).not.toContainText("Лесная подготовка");
  await expect(education).toContainText("Топор, ручной · Владение +1");
  expect(
    (await savedCharacter(page)).education.some(
      (x) => x.courseId === "weapon:handaxe",
    ),
  ).toBe(true);
});

test("XVIII-07: ширины 320/390/1280, отсутствие переполнения и добавление с клавиатуры", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = person();
  trained(c, "ranger");
  trained(c, "weapon:dagger");
  trained(c, "language", "Эльфийский");
  const partial = makeStudy(c, "lore", "Право");
  partial.completed = false;
  partial.studiedDays = 10;
  c.education.push(partial);
  c.mode = "campaign";
  await load(page, c);
  const education = educationSection(page);
  const partialRow = education.locator(
    `.sheet-education-row[data-study="${partial.id}"]`,
  );

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(education).toBeVisible();
    await expect(
      education.getByRole("button", { name: "Добавить", exact: true }),
    ).toBeVisible();
    await expect(education).toContainText("Егерь");
    await expect(partialRow).toContainText("изучается");
    await expect(
      partialRow.getByRole("button", {
        name: "Отметить освоенным",
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      partialRow.getByRole("button", { name: "Изменить", exact: true }),
    ).toBeVisible();
  }

  await page.setViewportSize({ width: 320, height: 900 });
  await expect(education).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await page.setViewportSize({ width: 390, height: 900 });
  const addButton = education.getByRole("button", {
    name: "Добавить",
    exact: true,
  });
  await addButton.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", {
    name: "Добавить запись",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  const search = dialog.getByLabel("Поиск обучения", { exact: true });
  await search.focus();
  await page.keyboard.type("Плавание");
  const addSwim = dialog.getByRole("button", {
    name: "Добавить: Плавание",
    exact: true,
  });
  await expect(addSwim).toBeVisible();
  await addSwim.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () =>
      (await savedCharacter(page)).education.some(
        (x) => x.courseId === "swim",
      ),
    )
    .toBe(true);
  await expect(
    education.locator('.sheet-education-row[data-course="swim"]'),
  ).toHaveCount(1);
});
