import { readFileSync } from "node:fs";
import { test, expect, type Page } from "@playwright/test";
import {
  importCharacter,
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
    "Создание персонажа · шаг 1 из 5",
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
    "Создание персонажа · шаг 1 из 5",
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
    "Создание персонажа · шаг 1 из 5 · 23 года · бедное происхождение · ручной режим по решению Рефери",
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
      "52 года · 96 месяцев · потеря 2 пунктов · проверка наследства",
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
      name: "Провести одну проверку наследства",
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
      name: "Провести одну проверку наследства",
      exact: true,
    }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Снизить: Сила", exact: true }).click();
  await expect(
    page.getByRole("button", {
      name: "Провести одну проверку наследства",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("button", { name: "Снизить: Здоровье", exact: true })
    .click();
  await expect(
    page.getByRole("button", {
      name: "Провести одну проверку наследства",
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
      name: "Провести одну проверку наследства",
      exact: true,
    }),
  ).toHaveCount(0);

  await lower("Здоровье").click();
  await expect(status).toHaveText("Осталось распределить: 0");
  for (const name of ["Сила", "Ловкость", "Здоровье"])
    await expect(lower(name)).toBeDisabled();
  await expect(
    page.getByRole("button", {
      name: "Провести одну проверку наследства",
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
      name: "Провести одну проверку наследства",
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
  await expect(page.locator(".character-meta")).toContainText("шаг 2 из 5");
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
      name: "Провести одну проверку наследства",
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

