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
  c.generation.ageChoiceMade = true;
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
