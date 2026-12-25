import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import {
  importCharacter,
  importRaw,
  savedCharacter as saved,
  waitForSaved,
} from "./helpers";
import {
  createCharacter,
  traitNames,
  traits,
  type Character,
} from "../src/model/character";
import { parseCharacterJson } from "../src/storage";
import { setCreationStage } from "../src/engine/character";
import { makeItem } from "../src/engine/equipment";
import { person } from "../tests/helpers";

const TRAIT_NAMES = traits.map((t) => traitNames[t]);

function traitDraft(
  options: { skipAppearance?: boolean; extra?: boolean } = {},
): Character {
  const c = createCharacter();
  for (const t of traits) {
    if (options.skipAppearance && t === "appearance") continue;
    c.generation.traitRolls[t] = [4, 4];
    c.traits.base[t] = 8;
  }
  if (options.extra) c.generation.traitRolls.extra = [2, 2];
  return c;
}

function completeDraft(): Character {
  const c = traitDraft({ extra: true });
  c.identity.name = "Искатель";
  c.generation.originRoll = [4, 4];
  c.generation.ageRoll = [4, 4];
  c.generation.baseAge = 26;
  c.age = 26;
  c.generation.origin = "common";
  c.generation.capitalRoll = [4, 4];
  c.money.silver = 80;
  setCreationStage(c, "review");
  return c;
}

function traitDetails(page: Page) {
  return page.locator("details.section.details").filter({
    has: page.locator("summary", {
      hasText: "Дополнительно: ручной ввод и броски",
    }),
  });
}

async function openTraitDetails(page: Page) {
  const outer = traitDetails(page);
  await expect(outer).toHaveCount(1);
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!(await outer.evaluate((el: HTMLDetailsElement) => el.open)))
      await outer.locator("summary").first().click();
    const history = outer.locator("details.trait-roll-history");
    if (await history.evaluate((el: HTMLDetailsElement) => el.open)) return;
    await history
      .locator("summary")
      .click({ timeout: 5000 })
      .catch(() => undefined);
  }
  await expect(outer.locator("details.trait-roll-history")).toHaveJSProperty(
    "open",
    true,
  );
}

async function expectTraitTable(page: Page, acceptedStrength = 8) {
  const rows = page.locator("table.traits-results tbody tr");
  await expect(rows).toHaveCount(7);
  for (let i = 0; i < traits.length; i++) {
    await expect(rows.nth(i).locator("th")).toHaveText(TRAIT_NAMES[i]);
    const valueCell = rows.nth(i).locator("td").first();
    await expect(valueCell).toContainText("4 + 4 = 8");
    if (i === 0 && acceptedStrength !== 8)
      await expect(valueCell.locator("small")).toHaveText(
        `Принято ${acceptedStrength}`,
      );
    else await expect(valueCell.locator("small")).toHaveCount(0);
  }
}

async function expectRollsStored(page: Page, strengthBase: number) {
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        rolls: traits.map((t) => c.generation.traitRolls[t] ?? null),
        strengthBase: c.traits.base.strength,
      };
    })
    .toEqual({
      rolls: traits.map(() => [4, 4]),
      strengthBase,
    });
}

async function expectHistoryAndStored(page: Page, strengthBase: number) {
  await expectRollsStored(page, strengthBase);
  await openTraitDetails(page);
  const rows = page.locator("details.trait-roll-history tbody tr");
  await expect(rows).toHaveCount(7);
  for (let i = 0; i < traits.length; i++) {
    const row = rows.nth(i);
    await expect(row.locator("th")).toHaveText(TRAIT_NAMES[i]);
    await expect(row.locator("td").nth(0)).toHaveText("4 + 4 = 8");
    await expect(row.locator("td").nth(1)).toHaveText(
      i === 0 ? String(strengthBase) : "8",
    );
  }
}

async function openTraitDraft(page: Page, c: Character, name = "draft.json") {
  await page.goto("./");
  await importCharacter(page, c, name);
  await expect(page.locator("table.traits-results")).toBeVisible();
}

test("C01 удалённая Внешность: неполный набор бросков блокирует шаг", async ({
  page,
}) => {
  await openTraitDraft(
    page,
    traitDraft({ skipAppearance: true }),
    "missing-appearance.json",
  );
  const rows = page.locator("table.traits-results tbody tr");
  await expect(rows).toHaveCount(7);
  await expect(rows.nth(0).locator("td").first()).toHaveText("4 + 4 = 8");
  const appearance = rows.nth(6);
  await expect(appearance.locator("th")).toHaveText("Внешность");
  await expect(appearance.locator("td")).toHaveText(["—", "—"]);
  await expect(traitDetails(page)).toHaveJSProperty("open", true);
  await expect(
    page.getByText("Нет броска для Черты „Внешность“.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Далее: Происхождение →",
      exact: true,
    }),
  ).toBeDisabled();
  const firstStep = page.getByRole("button", { name: "1 Черты", exact: true });
  await expect(firstStep.locator("small")).toHaveCount(0);
});

test("C01 посторонний ключ extra вместо Внешности не засчитывается за Черту", async ({
  page,
}) => {
  await openTraitDraft(
    page,
    traitDraft({ skipAppearance: true, extra: true }),
    "extra-instead-of-appearance.json",
  );
  const rows = page.locator("table.traits-results tbody tr");
  await expect(rows).toHaveCount(7);
  await expect(page.locator("table.traits-results")).not.toContainText("2 + 2");
  const appearance = rows.nth(6);
  await expect(appearance.locator("th")).toHaveText("Внешность");
  await expect(appearance.locator("td")).toHaveText(["—", "—"]);
  await expect(traitDetails(page)).toHaveJSProperty("open", true);
  await expect(
    page.getByText("Нет броска для Черты „Внешность“.", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Далее: Происхождение →",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "1 Черты", exact: true }).locator("small"),
  ).toHaveCount(0);

  const extraOnly = createCharacter();
  extraOnly.generation.traitRolls.extra = [2, 2];
  await importCharacter(page, extraOnly, "extra-only.json");
  await expect(
    page.getByRole("button", { name: "Бросить Черты", exact: true }),
  ).toBeVisible();
  await expect(page.locator("table.traits-results")).toHaveCount(0);
  await expect(
    page.getByText("Определите все семь Черт.", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("main .warning")).toHaveCount(0);
});

test("C01 семь Черт и extra: полный набор открывает шаг и завершение", async ({
  page,
}) => {
  await openTraitDraft(page, traitDraft({ extra: true }), "full-with-extra.json");
  await expectTraitTable(page);
  await expect(
    page.getByText("Определите все семь Черт.", { exact: true }),
  ).toHaveCount(0);
  await expect(page.getByText(/Нет броска для/)).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Далее: Происхождение →",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "1 Черты", exact: true }).locator("small"),
  ).toHaveText("✓");

  await importCharacter(page, completeDraft(), "review-ready.json");
  await expect(
    page.getByRole("heading", {
      name: "Проверьте готового персонажа",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Завершить создание персонажа",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(page.locator("main dl.review dt")).toHaveText([
    "Черты",
    "Профессии и подготовка",
    "Образование",
    "Языки",
    "Нагрузка",
    "Остаток денег",
  ]);
  await expect(page.getByRole("button", { name: /Изменить/ })).toHaveCount(0);
});

test("C03 пустой черновик: шапка без шаблонных лет и происхождения", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(page, createCharacter(), "empty-draft.json");
  await expect(page.locator(".character-meta")).toHaveText(
    "Создание персонажа · Черты",
  );
  await expect(
    page.getByRole("button", { name: "Бросить Черты", exact: true }),
  ).toBeVisible();
  expect(await page.locator("main input:visible").count()).toBe(0);
  await expect(page.locator(".dice-tool")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Бросить 2к6", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Определите все семь Черт.", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("main .warning")).toHaveCount(0);
  await expect(page.locator("table.traits-results")).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Далее: Происхождение →",
      exact: true,
    }),
  ).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "1 Черты", exact: true }).locator("small"),
  ).toHaveCount(0);
});

test("C02 ручной ввод 11 сохраняет броски 4 + 4 через шаг, перезагрузку и экспорт с импортом", async ({
  page,
}) => {
  await openTraitDraft(page, traitDraft(), "roundtrip.json");
  await expectTraitTable(page);
  await expectHistoryAndStored(page, 8);

  await openTraitDetails(page);
  await page
    .getByLabel("Ручной режим всего создания по решению Рефери", { exact: true })
    .check();
  await expect(page.locator(".character-meta")).toContainText(
    "ручной режим по решению Рефери",
  );
  const strength = page.getByLabel("Сила", { exact: true });
  await expect(strength).toHaveValue("8");
  await strength.fill("11");
  await strength.blur();
  await expectHistoryAndStored(page, 11);
  const edited = await saved(page);
  expect(edited.traits.base.strength).toBe(11);
  expect(edited.traits.permanent.strength).toBe(0);
  expect(edited.traits.temporary.strength).toBe(0);
  expect(edited.traits.ageLoss.strength).toBe(0);

  await page
    .getByLabel("Ручной режим всего создания по решению Рефери", { exact: true })
    .uncheck();
  await expectTraitTable(page, 11);
  await expectHistoryAndStored(page, 11);
  await expect(
    page.getByRole("button", {
      name: "Далее: Происхождение →",
      exact: true,
    }),
  ).toBeEnabled();

  await page
    .getByRole("button", { name: "Далее: Происхождение →", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "2 Происхождение", exact: true }),
  ).toHaveAttribute("aria-current", "step");
  await page.getByRole("button", { name: "1 Черты", exact: true }).click();
  await expect(page.locator("table.traits-results")).toBeVisible();
  await expectTraitTable(page, 11);
  await expectHistoryAndStored(page, 11);

  await waitForSaved(page);
  await page.reload();
  await expect(page.locator("table.traits-results")).toBeVisible();
  await expect(page.locator(".character-meta")).toHaveText(
    "Создание персонажа · Черты",
  );
  await expectTraitTable(page, 11);
  await expectHistoryAndStored(page, 11);

  await page.locator(".character-menu > summary").click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const file = await downloadEvent;
  const exported = parseCharacterJson(
    readFileSync((await file.path())!, "utf8"),
  ).character;
  expect(traits.map((t) => exported.generation.traitRolls[t])).toEqual(
    traits.map(() => [4, 4]),
  );
  expect(exported.traits.base.strength).toBe(11);
  await importCharacter(page, exported, "roundtrip-import.json");
  await expect(page.locator("table.traits-results")).toBeVisible();
  await expectTraitTable(page, 11);
  await expectHistoryAndStored(page, 11);
});

test("C02 маркер 8 → 11 и ручной путь создания до кампании", async ({
  page,
}) => {
  const modified = traitDraft();
  modified.identity.name = "Отличия";
  modified.traits.permanent.strength = 3;
  await openTraitDraft(page, modified, "modified.json");
  await openTraitDetails(page);
  await page
    .getByLabel("Ручной режим всего создания по решению Рефери", { exact: true })
    .check();
  const rows = page.locator("table.traits-results tbody tr");
  await expect(rows.nth(0).locator("input")).toHaveValue("8");
  await expect(rows.nth(0).locator("small")).toHaveText("8 → 11");
  await expect(rows.nth(1).locator("small")).toHaveCount(0);

  const direct = traitDraft();
  direct.identity.name = "Равные";
  await importCharacter(page, direct, "equal-values.json");
  await expect(
    page.getByRole("heading", { name: "Равные", exact: true }),
  ).toBeVisible();
  await openTraitDetails(page);
  await page
    .getByLabel("Ручной режим всего создания по решению Рефери", { exact: true })
    .check();
  for (let i = 0; i < traits.length; i++)
    await expect(rows.nth(i).locator("small")).toHaveCount(0);

  const manual = person();
  for (const t of traits) {
    manual.generation.traitRolls[t] = [4, 4];
    manual.traits.base[t] = 8;
  }
  await importCharacter(page, manual, "manual-path.json");
  await expect(
    page.getByRole("heading", { name: "Кенхельм", exact: true }),
  ).toBeVisible();
  await expect(page.locator("table.traits-results tbody tr")).toHaveCount(7);
  await expect(page.locator(".character-meta")).toContainText(
    "Создание персонажа · Черты · 23 года · бедное происхождение · ручной режим по решению Рефери",
  );
  await expect(
    page.getByRole("button", { name: "Бросить Черты", exact: true }),
  ).toHaveCount(0);
  const manualStrength = page.getByLabel("Сила", { exact: true });
  await expect(manualStrength).toHaveValue("8");
  await manualStrength.fill("11");
  await manualStrength.blur();
  await expect(manualStrength).toHaveValue("11");
  await expectRollsStored(page, 11);

  for (const label of [
    "Далее: Происхождение →",
    "Далее: Образование →",
    "Далее: Снаряжение →",
    "Далее: Завершение →",
  ]) {
    const next = page.getByRole("button", { name: label, exact: true });
    await expect(next).toBeEnabled();
    await next.click();
  }
  await expect(
    page.getByRole("heading", {
      name: "Проверьте готового персонажа",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".character-meta")).toContainText(
    "ручной режим по решению Рефери",
  );
  await expect(
    page.getByRole("button", {
      name: "Завершить создание персонажа",
      exact: true,
    }),
  ).toBeEnabled();
  await expect(page.getByRole("button", { name: /Изменить/ })).toHaveCount(0);
  await expect(page.locator("main dl.review dt")).toHaveText([
    "Черты",
    "Профессии и подготовка",
    "Образование",
    "Языки",
    "Нагрузка",
    "Остаток денег",
  ]);
  await expect(page.locator("main dl.review")).toContainText("Сила 11");

  await page
    .getByRole("button", {
      name: "Завершить создание персонажа",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  const strengthCell = page.locator(".trait-cell").nth(0);
  await expect(strengthCell.locator(".trait-name")).toHaveText("Сила");
  await expect(strengthCell.locator(".trait-value")).toHaveText("11");
  await waitForSaved(page);
  const finished = await saved(page);
  expect(finished.mode).toBe("campaign");
  expect(finished.traits.base.strength).toBe(11);
  expect(traits.map((t) => finished.generation.traitRolls[t])).toEqual(
    traits.map(() => [4, 4]),
  );
});

function stepTwoDraft(): Character {
  const c = traitDraft();
  c.identity.name = "Искатель";
  setCreationStage(c, "origin");
  return c;
}

function rolledOriginDraft(): Character {
  const c = stepTwoDraft();
  c.generation.originRoll = [4, 4];
  c.generation.ageRoll = [4, 4];
  c.generation.baseAge = 26;
  c.age = 26;
  c.generation.origin = "common";
  return c;
}

function inheritanceSection(page: Page) {
  return page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Наследство", exact: true }),
  });
}

async function setDice(page: Page, seq: number[]) {
  await page.evaluate((dice) => {
    let index = 0;
    Math.random = () => ((dice[index++] ?? 3) - 0.5) / 6;
  }, seq);
}

function doubledInheritanceDraft(manual = false): Character {
  let c: Character;
  if (manual) {
    c = person();
    c.identity.name = "Искатель";
    for (const t of traits) {
      c.generation.traitRolls[t] = [4, 4];
      c.traits.base[t] = 8;
    }
    c.generation.origin = "common";
    c.generation.originChosen = true;
  } else {
    c = rolledOriginDraft();
  }
  c.generation.baseAge = 26;
  c.age = 52;
  c.generation.doubled = true;
  c.traits.ageLoss.strength = 1;
  c.traits.ageLoss.health = 1;
  setCreationStage(c, "origin");
  return c;
}

function manualPendingDraft(): Character {
  const c = person();
  c.identity.name = "Искатель";
  for (const t of traits) {
    c.generation.traitRolls[t] = [4, 4];
    c.traits.base[t] = 8;
  }
  c.generation.origin = "common";
  c.generation.baseAge = 51;
  c.age = 51;
  c.generation.doubled = false;
  setCreationStage(c, "origin");
  return c;
}

async function addForeignEnchantedKey(page: Page) {
  await page
    .getByRole("button", { name: "4 Снаряжение", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Имущество", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Свой предмет", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Свой предмет",
    exact: true,
  });
  await dialog
    .getByLabel("Название нового предмета", { exact: true })
    .fill("Ключ");
  await dialog
    .getByLabel("Свойства и основание добавления", { exact: true })
    .fill("Бесплатный чужой ключ");
  await dialog
    .getByRole("button", {
      name: "Добавить предмет по решению Рефери",
      exact: true,
    })
    .click();
  await expect(dialog).toHaveCount(0);
  await page
    .getByRole("button", { name: "Подробнее: Ключ", exact: true })
    .click();
  await page.getByLabel("Предмет зачарован", { exact: true }).check();
  await expect(
    page.getByRole("heading", { name: "Ключ", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Наследство", exact: true }),
  ).toBeVisible();
}

function legacySpellSwordSave(): string {
  const c = doubledInheritanceDraft();
  c.generation.inheritance = {
    ...c.generation.inheritance,
    checked: true,
    received: true,
    category: 12,
    age: 52,
    pending:
      "Выпал меч заклинаний, доступный только Заклинателю. Награда не заменена; требуется решение Рефери.",
  };
  const raw = JSON.parse(JSON.stringify(c)) as Record<string, unknown>;
  raw.schemaVersion = 1;
  raw.rulesVersion = "3.3.16";
  raw.step = 1;
  delete raw.creationStage;
  const generation = raw.generation as Record<string, unknown>;
  delete generation.ageChoiceMade;
  delete generation.educationApproved;
  delete (generation.inheritance as Record<string, unknown>).itemIds;
  return JSON.stringify(
    {
      format: "psiu-character",
      schemaVersion: 1,
      rulesVersion: "3.3.16",
      exportedAt: new Date().toISOString(),
      character: raw,
    },
    null,
    2,
  );
}

async function expectRemovedStepTwo(page: Page) {
  await expect(
    page.getByRole("button", { name: "Сохранить возраст", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Возраст сохранён ✓", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText(
      "Дополнительно: происхождение, возраст и недоступное для обучения время",
      { exact: true },
    ),
  ).toHaveCount(0);
  await expect(page.getByText("Шанс наследства", { exact: true })).toHaveCount(0);
  await expect(
    page.getByLabel("Время, когда обучение было невозможно, дней", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Время, когда обучение было невозможно, дней", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel(
      "Ручной выбор происхождения и возраста по решению Рефери",
      { exact: true },
    ),
  ).toHaveCount(0);
  await expect(page.locator(".age-comparison")).toHaveCount(0);
}

test("Шаг 2: один список, одна кнопка броска, итог и два нажатия до «Далее»", async ({
  page,
}) => {
  await page.goto("./");
  await page.evaluate(() => {
    Math.random = () => 3.5 / 6;
  });
  await importCharacter(page, stepTwoDraft(), "step-two.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const origin = page.getByLabel("Происхождение", { exact: true });
  await expect(origin).toHaveValue("");
  await expect(origin.locator("option")).toHaveText([
    "Бросить 2к6",
    "Бедное · 48 месяцев",
    "Простонародное · 60 месяцев",
    "Состоятельное · 84 месяца",
    "Знатное · 108 месяцев",
  ]);
  const roll = page.getByRole("button", { name: "Бросить 2к6", exact: true });
  await expect(roll).toHaveCount(1);

  await roll.click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await expect(roll).toHaveCount(0);

  for (const label of [
    "1 Черты",
    "2 Происхождение",
    "3 Образование",
    "4 Снаряжение",
    "5 Завершение",
  ]) {
    await page.getByRole("button", { name: label, exact: true }).click();
    await expectRemovedStepTwo(page);
  }
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );

  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(() =>
        page.evaluate(() => {
          const el = document.documentElement;
          return {
            fitsClient: el.scrollWidth <= el.clientWidth,
            fitsWindow: el.scrollWidth <= window.innerWidth,
          };
        }),
      )
      .toEqual({ fitsClient: true, fitsWindow: true });
  }

  await page.setViewportSize({ width: 390, height: 900 });
  const box = await page.locator("main").boundingBox();
  expect(box!.height).toBeGreaterThan(0);
  // Regression guard: the pre-change measurement on commit 7f03edb with this
  // exact fixture and the main selector is 1574.75 px (the assignment quoted
  // 1503 px for its own measurement). The simplified step is far shorter; the
  // 1575 bound keeps a large margin.
  expect(box!.height).toBeLessThan(1575);

  const next = page.getByRole("button", {
    name: "Далее: Образование →",
    exact: true,
  });
  await expect(next).toBeEnabled();
  await next.click();
  await expect(
    page.getByRole("heading", {
      name: "Выберите, чему вы научились",
      exact: true,
    }),
  ).toBeVisible();
});

test("Шаг 2: удвоение возраста показывает последствие, убирает кнопку и открывает наследство после двух потерь", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(page, rolledOriginDraft(), "origin-rolled.json");
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await expect(
    page.getByText(
      "52 года · 96 месяцев · потеря 2 пункта · проверка наследства",
      { exact: true },
    ),
  ).toBeVisible();
  const double = page.getByRole("button", {
    name: "Удвоить возраст",
    exact: true,
  });
  await expect(double).toBeEnabled();
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);

  await double.click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 52 года · 96 месяцев",
  );
  await expect(double).toHaveCount(0);
  await expect(
    page.getByText("Наследство проверяется после распределения потерь.", {
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Снизить: Сила", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Снизить: Здоровье", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("Наследство проверяется после распределения потерь.", {
      exact: true,
    }),
  ).toHaveCount(0);
});

test("Шаг 2 в ручном режиме: правка происхождения и возраста без переключателя и основания", async ({
  page,
}) => {
  await page.goto("./");
  const c = person();
  for (const t of traits) {
    c.generation.traitRolls[t] = [4, 4];
    c.traits.base[t] = 8;
  }
  c.generation.manual = true;
  c.generation.manualReason = "Согласовано с Рефери";
  c.generation.origin = "common";
  c.generation.baseAge = 23;
  c.age = 23;
  setCreationStage(c, "origin");
  await importCharacter(page, c, "manual-origin.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const origin = page.getByLabel("Происхождение", { exact: true });
  await expect(origin).toBeEnabled();
  await expect(origin).toHaveValue("common");
  await expect(origin.locator("option")).toHaveText([
    "Бедное · 48 месяцев",
    "Простонародное · 60 месяцев",
    "Состоятельное · 84 месяца",
    "Знатное · 108 месяцев",
  ]);
  await expect(
    page.getByRole("button", { name: "Бросить 2к6", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel(
      "Ручной выбор происхождения и возраста по решению Рефери",
      { exact: true },
    ),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Основание ручного выбора происхождения и возраста", {
      exact: true,
    }),
  ).toHaveCount(0);
  const age = page.getByLabel("Возраст, лет", { exact: true });
  await expect(age).toHaveValue("23");

  await origin.selectOption("noble");
  await age.fill("24");
  await age.blur();
  await expect
    .poll(async () => {
      const stored = await saved(page);
      return {
        origin: stored.generation.origin,
        originChosen: stored.generation.originChosen,
        baseAge: stored.generation.baseAge,
        age: stored.age,
        manual: stored.generation.manual,
        manualReason: stored.generation.manualReason,
      };
    })
    .toEqual({
      origin: "noble",
      originChosen: true,
      baseAge: 24,
      age: 24,
      manual: true,
      manualReason: "Согласовано с Рефери",
    });
  await expect(page.locator(".origin-result")).toHaveText(
    "Знатное · 24 года · 108 месяцев",
  );
});

test("Шаг 2: выбранное «Знатное» и бросок 2к6 определяют только возраст", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(page, stepTwoDraft(), "chosen-origin.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  await page.evaluate(() => {
    let calls = 0;
    Math.random = () => {
      calls++;
      return 3.5 / 6;
    };
    (window as unknown as { originDiceCalls: () => number }).originDiceCalls =
      () => calls;
  });
  await page.getByLabel("Происхождение", { exact: true }).selectOption("noble");
  const before = await page.evaluate(() =>
    (window as unknown as { originDiceCalls: () => number }).originDiceCalls(),
  );
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Знатное · 26 лет · 108 месяцев",
  );
  const after = await page.evaluate(() =>
    (window as unknown as { originDiceCalls: () => number }).originDiceCalls(),
  );
  expect(after - before).toBe(2);
  await expect
    .poll(async () => {
      const stored = await saved(page);
      return {
        origin: stored.generation.origin,
        originChosen: stored.generation.originChosen,
        originRoll: stored.generation.originRoll,
        ageRoll: stored.generation.ageRoll,
        baseAge: stored.generation.baseAge,
        age: stored.age,
      };
    })
    .toEqual({
      origin: "noble",
      originChosen: true,
      originRoll: null,
      ageRoll: [4, 4],
      baseAge: 26,
      age: 26,
    });
});


function legacyLossDraft(
  age: number,
  doubled: boolean,
  baseAge: number,
): Character {
  const c = rolledOriginDraft();
  c.generation.baseAge = baseAge;
  c.age = age;
  c.generation.doubled = doubled;
  c.traits.ageLoss.strength = 1;
  c.traits.ageLoss.dexterity = 1;
  c.traits.ageLoss.health = 1;
  return c;
}

function seniorLossDraft(): Character {
  const c = rolledOriginDraft();
  c.generation.ageRoll = [6, 6];
  c.generation.baseAge = 30;
  c.age = 60;
  c.generation.doubled = true;
  c.traits.base.strength = 2;
  c.traits.base.dexterity = 2;
  c.traits.base.health = 3;
  return c;
}

const NO_LOSSES = {
  strength: 0,
  dexterity: 0,
  health: 0,
  mind: 0,
  insight: 0,
  courage: 0,
  appearance: 0,
};

test("Шаг 2: старый черновик с лишними потерями при нуле требуемых — статус избытка и ручной возврат", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(
    page,
    legacyLossDraft(26, false, 26),
    "legacy-excess-26.json",
  );
  await expect(
    page.getByRole("heading", {
      name: "Распределите возрастные потери",
      exact: true,
    }),
  ).toBeVisible();
  const status = page.locator(".age-loss [role=status]");
  await expect(status).toHaveText("Лишние пункты: 3");
  await expect(
    page.getByText("Распределите возрастные потери физических Черт.", {
      exact: true,
    }),
  ).toBeVisible();
  // Validation must not normalize the legacy allocation by itself.
  await expect
    .poll(async () => (await saved(page)).traits.ageLoss)
    .toEqual({ ...NO_LOSSES, strength: 1, dexterity: 1, health: 1 });

  const back = page.getByRole("button", {
    name: "Вернуть пункт: Сила",
    exact: true,
  });
  await expect(back).toBeEnabled();
  await back.click();
  await expect(status).toHaveText("Лишние пункты: 2");
  await expect
    .poll(async () => (await saved(page)).traits.ageLoss)
    .toEqual({ ...NO_LOSSES, dexterity: 1, health: 1 });
});

test("Шаг 2: старый черновик 52 лет с 3 потерями при 2 требуемых — возврат избытка открывает «Далее»", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(
    page,
    legacyLossDraft(52, false, 52),
    "legacy-excess-52.json",
  );
  const status = page.locator(".age-loss [role=status]");
  await expect(status).toHaveText("Лишние пункты: 1");
  await expect(
    page.getByText("Распределите возрастные потери физических Черт.", {
      exact: true,
    }),
  ).toBeVisible();
  const next = page.getByRole("button", {
    name: "Далее: Образование →",
    exact: true,
  });
  await expect(next).toBeDisabled();

  const back = page.getByRole("button", {
    name: "Вернуть пункт: Сила",
    exact: true,
  });
  await expect(back).toBeEnabled();
  await back.click();
  await expect(status).toHaveText("Осталось распределить: 0");
  await expect(
    page.getByText("Распределите возрастные потери физических Черт.", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(next).toBeEnabled();
  await expect
    .poll(async () => (await saved(page)).traits.ageLoss)
    .toEqual({ ...NO_LOSSES, dexterity: 1, health: 1 });
});

test("Шаг 2: 60 лет с исходными Чертами 2, 2, 3 — потерю принимает только Здоровье", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(page, seniorLossDraft(), "senior-loss.json");
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 60 лет · 108 месяцев",
  );
  const status = page.locator(".age-loss [role=status]");
  await expect(status).toHaveText("Осталось распределить: 1");
  const lower = (name: string) =>
    page.getByRole("button", { name: `Снизить: ${name}`, exact: true });
  await expect(lower("Сила")).toBeDisabled();
  await expect(lower("Ловкость")).toBeDisabled();
  await expect(lower("Здоровье")).toBeEnabled();
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);

  await lower("Здоровье").click();
  await expect(status).toHaveText("Осталось распределить: 0");
  for (const name of ["Сила", "Ловкость", "Здоровье"])
    await expect(lower(name)).toBeDisabled();
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText("Наследство проверяется после распределения потерь.", {
      exact: true,
    }),
  ).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).traits.ageLoss)
    .toEqual({ ...NO_LOSSES, health: 1 });
});


function rowThreeReloadDraft(): Character {
  const c = rolledOriginDraft();
  c.generation.ageChoiceMade = false;
  return c;
}

function doubledWithoutRollDraft(): Character {
  const c = rolledOriginDraft();
  c.generation.ageRoll = null;
  c.generation.doubled = true;
  c.generation.baseAge = 26;
  c.age = 52;
  return c;
}

test("Шаг 2: удвоение, потери и наследство переживают перезагрузку, экспорт и импорт с ложным ageChoiceMade", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(page, rowThreeReloadDraft(), "row-three-reload.json");
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await page
    .getByRole("button", { name: "Удвоить возраст", exact: true })
    .click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 52 года · 96 месяцев",
  );
  await page.getByRole("button", { name: "Снизить: Сила", exact: true }).click();
  await page
    .getByRole("button", { name: "Снизить: Здоровье", exact: true })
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
  await expect(
    page.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  const next = page.getByRole("button", {
    name: "Далее: Образование →",
    exact: true,
  });
  await expect(next).toBeEnabled();

  await waitForSaved(page);
  await page.reload();
  await expect(page.locator(".character-meta")).toContainText("Создание персонажа · Происхождение");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 52 года · 96 месяцев",
  );
  await expect(
    page.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  const nextAfterReload = page.getByRole("button", {
    name: "Далее: Образование →",
    exact: true,
  });
  await expect(nextAfterReload).toBeEnabled();
  await nextAfterReload.click();
  await expect(
    page.getByRole("heading", {
      name: "Выберите, чему вы научились",
      exact: true,
    }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();

  await waitForSaved(page);
  await page.locator(".character-menu > summary").click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const file = await downloadEvent;
  const exported = parseCharacterJson(
    readFileSync((await file.path())!, "utf8"),
  ).character;
  expect(exported.generation.ageChoiceMade).toBe(false);
  expect(exported.generation.doubled).toBe(true);
  expect(exported.generation.inheritance.checked).toBe(true);

  await importCharacter(page, exported, "row-three-reload-import.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 52 года · 96 месяцев",
  );
  await expect(
    page.getByRole("button", { name: "Далее: Образование →", exact: true }),
  ).toBeEnabled();
  await expect
    .poll(async () => (await saved(page)).generation.ageChoiceMade)
    .toBe(false);
});

test("Шаг 2: выбранное происхождение можно сменить после броска возраста", async ({
  page,
}) => {
  await page.goto("./");
  await page.evaluate(() => {
    Math.random = () => 3.5 / 6;
  });
  await importCharacter(page, stepTwoDraft(), "origin-change.json");
  const origin = page.getByLabel("Происхождение", { exact: true });
  await origin.selectOption("noble");
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Знатное · 26 лет · 108 месяцев",
  );
  await expect(
    page.getByRole("button", { name: "Бросить 2к6", exact: true }),
  ).toHaveCount(0);
  await expect(origin).toBeEnabled();
  await origin.selectOption("common");
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await expect
    .poll(async () => {
      const stored = await saved(page);
      return {
        origin: stored.generation.origin,
        originChosen: stored.generation.originChosen,
        originRoll: stored.generation.originRoll,
        ageRoll: stored.generation.ageRoll,
        baseAge: stored.generation.baseAge,
        age: stored.age,
      };
    })
    .toEqual({
      origin: "common",
      originChosen: true,
      originRoll: null,
      ageRoll: [4, 4],
      baseAge: 26,
      age: 26,
    });
});

test("Шаг 2: возраст удвоен без броска — нет броска, потерь и наследства", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(
    page,
    doubledWithoutRollDraft(),
    "doubled-without-roll.json",
  );
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Возраст удвоен без броска. Включите ручной режим на шаге 1, чтобы задать возраст, или начните лист заново.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Бросить 2к6", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".age-loss")).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: "Распределите возрастные потери",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Снизить: Сила", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);
});

test("Шаг 2: возраст удвоен без броска и происхождение не брошено — список активен, шаг не завершён", async ({
  page,
}) => {
  await page.goto("./");
  const c = doubledWithoutRollDraft();
  c.generation.originRoll = null;
  c.generation.originChosen = false;
  c.generation.origin = "poor";
  await importCharacter(page, c, "doubled-no-rolls.json");
  await expect(
    page.getByText(
      "Возраст удвоен без броска. Включите ручной режим на шаге 1, чтобы задать возраст, или начните лист заново.",
      { exact: true },
    ),
  ).toBeVisible();
  const origin = page.getByLabel("Происхождение", { exact: true });
  await expect(origin).toBeEnabled();
  await expect(origin).toHaveValue("");
  await expect(origin.locator("option")).toHaveText([
    "Бросить 2к6",
    "Бедное · 48 месяцев",
    "Простонародное · 60 месяцев",
    "Состоятельное · 84 месяца",
    "Знатное · 108 месяцев",
  ]);
  await origin.selectOption("noble");
  await expect(origin).toHaveValue("noble");
  await expect(page.locator(".origin-result")).toHaveCount(0);
  await expect(
    page.getByRole("button", {
      name: "Далее: Образование →",
      exact: true,
    }),
  ).toBeDisabled();
  await expect
    .poll(async () => {
      const stored = await saved(page);
      return {
        origin: stored.generation.origin,
        originChosen: stored.generation.originChosen,
        originRoll: stored.generation.originRoll,
        ageRoll: stored.generation.ageRoll,
        doubled: stored.generation.doubled,
      };
    })
    .toEqual({
      origin: "noble",
      originChosen: true,
      originRoll: null,
      ageRoll: null,
      doubled: true,
    });
});

type LayoutSnapshot = {
  overflow: number;
  windowOverflow: number;
  controls: number;
  buttons: number;
  h2: { fontSize: string; minHeight: string; height: number } | null;
  h3: { fontSize: string; minHeight: string; height: number } | null;
  input: { fontSize: string; minHeight: string; height: number } | null;
  textarea: { fontSize: string; minHeight: string; height: number } | null;
  button: { fontSize: string; minHeight: string; height: number } | null;
  unreachable: number[];
};

async function layoutSnapshot(page: Page): Promise<LayoutSnapshot> {
  return page.evaluate(() => {
    const section = [...document.querySelectorAll("section.section")].find(
      (el) => el.querySelector("h2")?.textContent?.trim() === "Наследство",
    ) as HTMLElement | undefined;
    if (!section) throw new Error("Блок наследства не найден.");
    const style = (el: Element | null) => {
      if (!el) return null;
      const computed = getComputedStyle(el);
      return {
        fontSize: computed.fontSize,
        minHeight: computed.minHeight,
        height: el.getBoundingClientRect().height,
      };
    };
    const doc = document.documentElement;
    return {
      overflow: doc.scrollWidth - doc.clientWidth,
      windowOverflow: doc.scrollWidth - window.innerWidth,
      controls: section.querySelectorAll("input, select, textarea").length,
      buttons: section.querySelectorAll("button").length,
      h2: style(section.querySelector("h2")),
      h3: style(section.querySelector("h3")),
      input: style(section.querySelector("input")),
      textarea: style(section.querySelector("textarea")),
      button: style(section.querySelector("button")),
      unreachable: [
        ...section.querySelectorAll(
          "button:enabled, input:enabled, select:enabled, textarea:enabled",
        ),
      ]
        .map((el) => (el as HTMLElement).tabIndex)
        .filter((n) => n < 0),
    };
  });
}

async function expectNoOverflow(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await expect
    .poll(async () => {
      const snapshot = await layoutSnapshot(page);
      return {
        overflow: snapshot.overflow,
        windowOverflow: snapshot.windowOverflow,
      };
    })
    .toEqual({ overflow: 0, windowOverflow: 0 });
}

test("Шаг 2: наследство из трёх вещей показывает предметы один раз, 2 поля и 0 кнопок управления", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(
    page,
    doubledInheritanceDraft(),
    "inheritance-three-items.json",
  );
  const section = inheritanceSection(page);
  await expect(section).toHaveCount(1);
  await setDice(page, [4, 4, 6, 6, 1, 1, 1, 1, 1, 3, 3, 3, 4, 3, 2, 2]);
  await section
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  await expect(section.locator("ul.inheritance-summary > li")).toHaveText([
    "Распятие",
    "Жемчужина",
    "Меч заклинаний · Б 0 · дар «Меч заклинаний»",
  ]);
  await expect(section.getByText("См. Снаряжение", { exact: true })).toHaveCount(
    0,
  );
  await expect(section.locator("input, select, textarea")).toHaveCount(2);
  await expect(section.locator("button")).toHaveCount(0);
  await expect(section.locator(".magic-item-card, details, table")).toHaveCount(
    0,
  );
  await expect(section.getByText(/История наследства/)).toHaveCount(0);
  await expect(section.getByText("Провести одну проверку наследства")).toHaveCount(
    0,
  );
  await expect(
    section.getByLabel("Прежний владелец", { exact: true }),
  ).toBeVisible();
  await expect(
    section.getByLabel("Обстоятельства получения", { exact: true }),
  ).toBeVisible();
  const stored = await saved(page);
  expect(stored.generation.inheritance.received).toBe(true);
  expect(stored.generation.inheritance.category).toBe(12);
  expect(stored.generation.inheritance.itemIds).toHaveLength(3);
  expect(new Set(stored.generation.inheritance.itemIds).size).toBe(3);
  expect(stored.items.map((x) => x.name)).toEqual([
    "Распятие",
    "Жемчужина",
    "Меч заклинаний",
  ]);
  const sword = stored.items.find((x) => x.name === "Меч заклинаний")!;
  expect(sword.magic.B).toBe(0);
  expect(sword.magic.gift).toBe("Меч заклинаний");
});

test("Шаг 2: чужой бесплатный зачарованный «Ключ» не попадает в наследство", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const scenarios = [
    {
      name: "failure",
      dice: [1, 1],
      heading: "Наследства нет",
      summary: [] as string[],
      linked: 0,
    },
    {
      name: "money-only",
      dice: [4, 4, 4, 4, 6, 6],
      heading: "Наследство получено",
      summary: ["120 сер."],
      linked: 0,
    },
    {
      name: "money-amulet",
      dice: [4, 4, 3, 4, 3, 1, 3, 3],
      heading: "Наследство получено",
      summary: ["60 сер.", "Соль"],
      linked: 1,
    },
  ];
  for (const scenario of scenarios) {
    if (scenario === scenarios[0]) await page.goto("./");
    await importCharacter(
      page,
      doubledInheritanceDraft(true),
      `foreign-key-${scenario.name}.json`,
    );
    const section = inheritanceSection(page);
    await expect(section).toHaveCount(1);
    await setDice(page, scenario.dice);
    await section
      .getByRole("button", { name: "Проверить наследство", exact: true })
      .click();
    await expect(
      section.getByRole("heading", { name: scenario.heading, exact: true }),
    ).toBeVisible();
    await addForeignEnchantedKey(page);
    await expect(
      section.getByRole("heading", { name: scenario.heading, exact: true }),
    ).toBeVisible();
    if (scenario.summary.length) {
      await expect(section.locator("ul.inheritance-summary > li")).toHaveText(
        scenario.summary,
      );
    } else {
      await expect(section.locator("ul.inheritance-summary")).toHaveCount(0);
    }
    await expect(section.getByText("Ключ", { exact: true })).toHaveCount(0);
    expect(await section.innerText()).not.toContain("Ключ");
    await expect(section.locator(".magic-item-card")).toHaveCount(0);
    await expect(section.locator("button")).toHaveCount(0);
    const stored = await saved(page);
    expect(
      stored.items.some(
        (x) => x.name === "Ключ" && x.magic.enchanted && x.paidBronze === 0,
      ),
    ).toBe(true);
    expect(stored.generation.inheritance.itemIds).toHaveLength(scenario.linked);
    expect(
      stored.items.some(
        (x) =>
          stored.generation.inheritance.itemIds.includes(x.id) &&
          x.name === "Ключ",
      ),
    ).toBe(false);
  }
});

test("Шаг 2: старое наследство без связей сохраняет имущество и показывает «См. Снаряжение»", async ({
  page,
}) => {
  await page.goto("./");
  const c = doubledInheritanceDraft();
  const kept = makeItem("dagger");
  kept.name = "Кинжал до наследства";
  c.items.push(kept);
  c.generation.inheritance = {
    itemIds: [],
    checked: true,
    age: 52,
    rolls: [
      { label: "Основная проверка наследства", dice: [4, 4] },
      { label: "Категория наследства", dice: [3, 4] },
      { label: "Серебро наследства", dice: [3] },
      { label: "Дополнительный амулет", dice: [1] },
    ],
    received: true,
    category: 7,
    owner: "",
    circumstances: "",
    pending: "",
    resolution: "",
  };
  await importCharacter(page, c, "lost-inheritance-links.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const section = inheritanceSection(page);
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  await expect(section.locator("ul.inheritance-summary > li")).toHaveText([
    "60 сер.",
  ]);
  await expect(
    section.getByText("См. Снаряжение", { exact: true }),
  ).toHaveCount(1);
  await expect(section.getByText("Распятие", { exact: true })).toHaveCount(0);
  await expect(section.locator("button")).toHaveCount(0);
  const before = await saved(page);
  expect(before.items.map((x) => x.name)).toEqual(["Кинжал до наследства"]);
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    inheritanceSection(page).getByText("См. Снаряжение", { exact: true }),
  ).toHaveCount(1);
  const after = await saved(page);
  expect(after.items.map((x) => x.name)).toEqual(["Кинжал до наследства"]);
  expect(after.generation.inheritance.itemIds).toEqual([]);
});

test("Шаг 2: миграция старой записи связывает восстановленный меч заклинаний один раз", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("./");
  await importRaw(page, legacySpellSwordSave(), "legacy-spell-sword.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  let section = inheritanceSection(page);
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  let stored = await saved(page);
  expect(stored.generation.inheritance.pending).toBe("");
  const restored = stored.items.filter((x) => x.magic.gift === "Меч заклинаний");
  expect(restored).toHaveLength(1);
  expect(stored.generation.inheritance.itemIds).toEqual([restored[0].id]);
  expect(restored[0].magic.profilePending).toBe(true);
  await expect(section.locator("ul.inheritance-summary > li")).toHaveCount(1);
  await expect(section.locator("ul.inheritance-summary > li").first()).toContainText(
    "Меч заклинаний · Б 0 · дар «Меч заклинаний»",
  );
  await expect(
    section.getByText("См. Снаряжение", { exact: true }),
  ).toHaveCount(1);
  const beforeReload = await saved(page);
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  stored = await saved(page);
  expect(stored.items).toEqual(beforeReload.items);
  expect(stored.generation.inheritance.itemIds).toEqual(
    beforeReload.generation.inheritance.itemIds,
  );
  await importRaw(page, legacySpellSwordSave(), "legacy-spell-sword-2.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  stored = await saved(page);
  expect(
    stored.items.filter((x) => x.magic.gift === "Меч заклинаний"),
  ).toHaveLength(1);
  expect(stored.generation.inheritance.itemIds).toHaveLength(1);
  await page
    .getByRole("button", { name: "4 Снаряжение", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Подробнее: Меч заклинаний",
      exact: true,
    }),
  ).toHaveCount(1);
  section = inheritanceSection(page);
  await expect(section).toHaveCount(0);
});

test("Шаг 2 и магазин: 120 сер. наследства и 160 сер. кошелька после капитала 2 + 2", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(
    page,
    doubledInheritanceDraft(),
    "inheritance-silver.json",
  );
  const section = inheritanceSection(page);
  await setDice(page, [4, 4, 4, 4, 6, 6]);
  await section
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  await expect(section.locator("ul.inheritance-summary > li")).toHaveText([
    "120 сер.",
  ]);
  await expect(section.getByText(/1 зол/)).toHaveCount(0);
  await page
    .getByRole("button", { name: "4 Снаряжение", exact: true })
    .click();
  await expect(
    page.getByText("Наследство уже учтено: 120 сер.", { exact: true }),
  ).toBeVisible();
  await page.locator(".purchase-history > summary").click();
  await expect(page.locator(".purchase-history")).toContainText(
    "Наследство: 120 сер.",
  );
  await setDice(page, [2, 2]);
  await page
    .getByRole("button", {
      name: "Определить начальный капитал",
      exact: true,
    })
    .click();
  await expect
    .poll(async () => (await saved(page)).generation.capitalRoll)
    .toEqual([2, 2]);
  const stored = await saved(page);
  expect(stored.money).toEqual({ gold: 0, silver: 160, bronze: 0 });
  expect(stored.generation.inheritance.category).toBe(8);
  expect(
    stored.generation.inheritance.rolls.find(
      (r) => r.label === "Серебро наследства",
    )?.dice,
  ).toEqual([6]);
  await expect(page.locator(".purchase-history")).toContainText(
    "Наследство: 120 сер.",
  );
  await expect(
    page.locator("summary").filter({ hasText: "Кошелёк" }),
  ).toContainText("Кошелёк · 1 зол. 60 сер.");
});

test("Шаг 2: исключение наследства ждёт решение, записывает его и снова ждёт после очистки", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("./");
  const c = manualPendingDraft();
  c.generation.inheritance.owner = "Отец";
  c.generation.inheritance.circumstances = "Завещание";
  await importCharacter(page, c, "pending-inheritance.json");
  await page
    .getByRole("button", { name: "Удвоить возраст", exact: true })
    .click();
  await expect(page.locator(".origin-result")).toContainText("102");
  const section = inheritanceSection(page);
  await setDice(page, [3, 4]);
  await section
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  const storedPending = (await saved(page)).generation.inheritance.pending;
  expect(storedPending).not.toBe("");
  await expect(
    section.getByRole("heading", {
      name: "Требуется решение Рефери",
      exact: true,
    }),
  ).toBeVisible();
  await expect(section.getByText(storedPending, { exact: true })).toBeVisible();
  const resolution = section.getByRole("textbox", {
    name: "Решение Рефери по исключению наследства",
    exact: true,
  });
  await expect(resolution).toBeVisible();
  await expect(resolution).toHaveValue("");
  await expect(
    section.getByLabel("Прежний владелец", { exact: true }),
  ).toHaveCount(0);
  await expect(
    section.getByLabel("Обстоятельства получения", { exact: true }),
  ).toHaveCount(0);
  await expect(section.locator("input, select, textarea")).toHaveCount(1);
  await expect(section.getByText("Отец", { exact: true })).toHaveCount(0);
  await resolution.fill("Наследства нет");
  await expect(
    section.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  await expect(
    section.getByText("Решение Рефери записано", { exact: true }),
  ).toBeVisible();
  await expect(section.getByText(storedPending, { exact: true })).toHaveCount(0);
  await expect(resolution).toHaveValue("Наследства нет");
  await resolution.fill("");
  await expect(
    section.getByRole("heading", {
      name: "Требуется решение Рефери",
      exact: true,
    }),
  ).toBeVisible();
  await expect(section.getByText(storedPending, { exact: true })).toBeVisible();
  await expect(
    section.getByText("Решение Рефери записано", { exact: true }),
  ).toHaveCount(0);
  await resolution.fill("Наследства нет");
  const stored = await saved(page);
  expect(stored.generation.inheritance.owner).toBe("Отец");
  expect(stored.generation.inheritance.circumstances).toBe("Завещание");
  expect(stored.generation.inheritance.resolution).toBe("Наследства нет");
  await page
    .getByRole("button", { name: "5 Завершение", exact: true })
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
  const finished = await saved(page);
  expect(finished.mode).toBe("campaign");
  expect(finished.generation.inheritance.resolution).toBe("Наследства нет");
});

test("Шаг 2: успех наследства с обоими пустыми полями завершает создание", async ({
  page,
}) => {
  await page.goto("./");
  const c = doubledInheritanceDraft();
  c.generation.capitalRoll = [4, 4];
  await importCharacter(page, c, "inheritance-empty-fields.json");
  const section = inheritanceSection(page);
  await setDice(page, [4, 4, 4, 4, 6, 6]);
  await section
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  await expect(
    section.getByLabel("Прежний владелец", { exact: true }),
  ).toHaveValue("");
  await expect(
    section.getByLabel("Обстоятельства получения", { exact: true }),
  ).toHaveValue("");
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await page
    .getByRole("button", { name: "4 Снаряжение", exact: true })
    .click();
  await page
    .getByRole("button", { name: "5 Завершение", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Проверьте готового персонажа",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(
      "Назовите прежнего владельца наследства и обстоятельства его получения.",
      { exact: true },
    ),
  ).toHaveCount(0);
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
  expect(finished.generation.inheritance.owner).toBe("");
  expect(finished.generation.inheritance.circumstances).toBe("");
  expect(finished.generation.inheritance.received).toBe(true);
});

test("Шаг 2: заполненный только владелец сохраняется при перезагрузке, экспорте и импорте без повторной выдачи", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(
    page,
    doubledInheritanceDraft(),
    "inheritance-one-field.json",
  );
  const section = inheritanceSection(page);
  await setDice(page, [4, 4, 4, 4, 6, 6]);
  await section
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  await section
    .getByLabel("Прежний владелец", { exact: true })
    .fill("Отец");
  await expect(
    section.getByLabel("Обстоятельства получения", { exact: true }),
  ).toHaveValue("");
  const before = await saved(page);
  expect(before.generation.inheritance.owner).toBe("Отец");
  expect(before.generation.inheritance.circumstances).toBe("");
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const reloaded = inheritanceSection(page);
  await expect(
    reloaded.getByLabel("Прежний владелец", { exact: true }),
  ).toHaveValue("Отец");
  await expect(
    reloaded.getByLabel("Обстоятельства получения", { exact: true }),
  ).toHaveValue("");
  const afterReload = await saved(page);
  expect(afterReload.generation.inheritance).toEqual(
    before.generation.inheritance,
  );
  expect(afterReload.items).toEqual(before.items);
  expect(afterReload.money).toEqual(before.money);
  await expect(
    reloaded.getByRole("button", {
      name: "Проверить наследство",
      exact: true,
    }),
  ).toHaveCount(0);
  await waitForSaved(page);
  await page.locator(".character-menu > summary").click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const file = await downloadEvent;
  const exported = parseCharacterJson(
    readFileSync((await file.path())!, "utf8"),
  ).character;
  expect(exported.generation.inheritance).toEqual(
    before.generation.inheritance,
  );
  expect(exported.items).toEqual(before.items);
  await importCharacter(page, exported, "inheritance-one-field-import.json");
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const imported = inheritanceSection(page);
  await expect(
    imported.getByLabel("Прежний владелец", { exact: true }),
  ).toHaveValue("Отец");
  await expect(
    imported.getByLabel("Обстоятельства получения", { exact: true }),
  ).toHaveValue("");
  const afterImport = await saved(page);
  expect(afterImport.generation.inheritance).toEqual(
    before.generation.inheritance,
  );
  expect(afterImport.items).toEqual(before.items);
  expect(afterImport.money).toEqual(before.money);
});

test("Шаг 2 → Снаряжение: профиль и управление унаследованными вещами остаются в имуществе", async ({
  page,
}) => {
  await page.goto("./");
  await importCharacter(
    page,
    doubledInheritanceDraft(),
    "inheritance-inventory.json",
  );
  const section = inheritanceSection(page);
  await setDice(page, [4, 4, 6, 6, 1, 1, 1, 1, 1, 3, 3, 3, 4, 3, 2, 2]);
  await section
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "4 Снаряжение", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Подробнее: Меч заклинаний",
      exact: true,
    })
    .click();
  const profile = page.getByLabel(
    "Конкретный профиль унаследованного клинка",
    { exact: true },
  );
  await expect(profile).toBeVisible();
  await profile.selectOption("shortsword");
  await expect
    .poll(async () => {
      const item = (await saved(page)).items.find(
        (x) => x.magic.gift === "Меч заклинаний",
      );
      return {
        profilePending: item?.magic.profilePending,
        catalogId: item?.catalogId,
        custom: item?.custom ?? null,
      };
    })
    .toEqual({
      profilePending: false,
      catalogId: "shortsword",
      custom: null,
    });
  await page
    .getByRole("button", { name: "Подробнее: Распятие", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Носить амулет", exact: true }),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Подробнее: Жемчужина", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Носить талисман", exact: true }),
  ).toBeVisible();
});

test("Шаг 2: наследство на ширинах 320, 390 и 1280 px без переполнения и с клавиатурным доступом", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto("./");
  await importCharacter(
    page,
    doubledInheritanceDraft(),
    "responsive-inheritance.json",
  );
  const section = inheritanceSection(page);
  await expect(section).toHaveCount(1);
  for (const width of [320, 390, 1280]) {
    await expectNoOverflow(page, width);
    const snapshot = await layoutSnapshot(page);
    expect(snapshot.controls).toBe(0);
    expect(snapshot.buttons).toBe(1);
    expect(snapshot.unreachable).toEqual([]);
    expect(snapshot.h2?.fontSize).toBe(width === 1280 ? "22px" : "20px");
    expect(snapshot.button?.fontSize).toBe("17px");
    expect(parseFloat(snapshot.button?.minHeight ?? "0")).toBeGreaterThanOrEqual(
      40,
    );
    expect(snapshot.button?.height ?? 0).toBeGreaterThanOrEqual(40);
  }

  await page.setViewportSize({ width: 390, height: 900 });
  await setDice(page, [4, 4, 4, 4, 6, 6]);
  const check = section.getByRole("button", {
    name: "Проверить наследство",
    exact: true,
  });
  await check.focus();
  await page.keyboard.press("Enter");
  await expect(
    section.getByRole("heading", { name: "Наследство получено", exact: true }),
  ).toBeVisible();
  const owner = section.getByLabel("Прежний владелец", { exact: true });
  await owner.focus();
  await page.keyboard.type("Отец");
  await page.keyboard.press("Tab");
  await expect(
    section.getByLabel("Обстоятельства получения", { exact: true }),
  ).toBeFocused();
  await page.keyboard.type("Семейное имущество");
  await expect
    .poll(async () => {
      const record = (await saved(page)).generation.inheritance;
      return {
        owner: record.owner,
        circumstances: record.circumstances,
      };
    })
    .toEqual({ owner: "Отец", circumstances: "Семейное имущество" });

  for (const width of [320, 390, 1280]) {
    await expectNoOverflow(page, width);
    const snapshot = await layoutSnapshot(page);
    expect(snapshot.controls).toBe(2);
    expect(snapshot.buttons).toBe(0);
    expect(snapshot.unreachable).toEqual([]);
    expect(snapshot.h2?.fontSize).toBe(width === 1280 ? "22px" : "20px");
    expect(snapshot.h3?.fontSize).toBe("19px");
    expect(snapshot.input?.fontSize).toBe("17px");
    expect(snapshot.input?.height ?? 0).toBeGreaterThanOrEqual(42);
    expect(snapshot.textarea?.fontSize).toBe("17px");
    expect(snapshot.textarea?.height ?? 0).toBeGreaterThanOrEqual(80);
  }

  await page.goto("./");
  await importCharacter(
    page,
    doubledInheritanceDraft(),
    "responsive-inheritance-failure.json",
  );
  const failure = inheritanceSection(page);
  await setDice(page, [1, 1]);
  await failure
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    failure.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await expectNoOverflow(page, width);
    const snapshot = await layoutSnapshot(page);
    expect(snapshot.controls).toBe(0);
    expect(snapshot.buttons).toBe(0);
    expect(snapshot.unreachable).toEqual([]);
    expect(snapshot.h3?.fontSize).toBe("19px");
  }

  await page.goto("./");
  await importCharacter(
    page,
    manualPendingDraft(),
    "responsive-inheritance-pending.json",
  );
  await page
    .getByRole("button", { name: "Удвоить возраст", exact: true })
    .click();
  await expect(page.locator(".origin-result")).toContainText("102");
  const pending = inheritanceSection(page);
  await setDice(page, [3, 4]);
  await pending
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    pending.getByRole("heading", {
      name: "Требуется решение Рефери",
      exact: true,
    }),
  ).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await expectNoOverflow(page, width);
    const snapshot = await layoutSnapshot(page);
    expect(snapshot.controls).toBe(1);
    expect(snapshot.buttons).toBe(0);
    expect(snapshot.unreachable).toEqual([]);
    expect(snapshot.textarea?.fontSize).toBe("17px");
  }
  const resolution = pending.getByRole("textbox", {
    name: "Решение Рефери по исключению наследства",
    exact: true,
  });
  await resolution.fill("Наследства нет");
  await expect(
    pending.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  await expect(
    pending.getByText("Решение Рефери записано", { exact: true }),
  ).toBeVisible();
  for (const width of [320, 390, 1280]) {
    await expectNoOverflow(page, width);
    const snapshot = await layoutSnapshot(page);
    expect(snapshot.controls).toBe(1);
    expect(snapshot.buttons).toBe(0);
    expect(snapshot.unreachable).toEqual([]);
  }
});

