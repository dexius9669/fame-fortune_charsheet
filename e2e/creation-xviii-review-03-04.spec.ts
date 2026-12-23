import { test, expect, type Locator, type Page } from "@playwright/test";
import {
  confirmCourse,
  importCharacter,
  savedCharacter as saved,
  waitForSavedCharacter,
} from "./helpers";
import {
  createCharacter,
  traits,
  type Character,
} from "../src/model/character";
import { setCreationStage } from "../src/engine/character";
import { makeItem } from "../src/engine/equipment";
import { trained } from "../tests/helpers";

function traitDraft(): Character {
  const c = createCharacter();
  for (const t of traits) {
    c.generation.traitRolls[t] = [4, 4];
    c.traits.base[t] = 8;
  }
  return c;
}

function stepTwoDraft(): Character {
  const c = traitDraft();
  c.identity.name = "Искатель";
  setCreationStage(c, "origin");
  return c;
}

function manualDoubledDraft(): Character {
  const c = stepTwoDraft();
  c.generation.manual = true;
  c.generation.manualReason = "Согласовано с Рефери";
  c.generation.origin = "common";
  c.generation.originChosen = true;
  c.generation.baseAge = 26;
  c.age = 52;
  c.generation.doubled = true;
  c.traits.ageLoss.strength = 1;
  c.traits.ageLoss.health = 1;
  return c;
}

function legacyMismatchDraft(): Character {
  const c = stepTwoDraft();
  c.generation.origin = "common";
  c.generation.originRoll = [4, 4];
  c.generation.ageRoll = [4, 4];
  c.generation.baseAge = 29;
  c.age = 58;
  c.generation.doubled = true;
  c.generation.capitalRoll = [4, 4];
  c.traits.ageLoss.strength = 1;
  c.traits.ageLoss.health = 1;
  c.generation.inheritance = {
    ...c.generation.inheritance,
    checked: true,
    age: 52,
    received: false,
    category: null,
    rolls: [{ label: "Основная проверка наследства", dice: [1, 1] }],
  };
  c.items.push(makeItem("dagger"));
  c.money.silver = 120;
  c.money.bronze = 30;
  return c;
}

function campaignHistoryDraft(): Character {
  const c = traitDraft();
  c.identity.name = "Ветеран";
  c.generation.origin = "common";
  c.generation.originRoll = [4, 4];
  c.generation.ageRoll = [4, 4];
  c.generation.baseAge = 29;
  c.age = 58;
  c.generation.doubled = true;
  c.generation.capitalRoll = [4, 4];
  c.traits.ageLoss.strength = 1;
  c.traits.ageLoss.health = 1;
  c.generation.inheritance = {
    ...c.generation.inheritance,
    checked: true,
    age: 52,
    received: false,
  };
  c.mode = "campaign";
  c.vitals.initialWoundLimit = 3;
  return c;
}

function blockedEducationDraft(): Character {
  const c = stepTwoDraft();
  trained(c, "weapon:dagger", "");
  return c;
}

function seniorInvalidLossDraft(): Character {
  const c = stepTwoDraft();
  c.identity.name = "Старейшина";
  c.generation.origin = "common";
  c.generation.originRoll = [4, 4];
  c.generation.ageRoll = [6, 6];
  c.generation.baseAge = 30;
  c.age = 60;
  c.generation.doubled = true;
  c.traits.base.strength = 2;
  c.traits.base.dexterity = 2;
  c.traits.base.health = 3;
  c.traits.ageLoss.strength = 1;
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
  if (!(await outer.evaluate((el: HTMLDetailsElement) => el.open)))
    await outer.locator("summary").first().click();
  await expect(outer).toHaveJSProperty("open", true);
}

async function setDice(page: Page, seq: number[]) {
  await page.evaluate((dice) => {
    let index = 0;
    Math.random = () => ((dice[index++] ?? 3) - 0.5) / 6;
  }, seq);
}

async function setConstantDie(page: Page, die: number) {
  await page.evaluate((value) => {
    Math.random = () => (value - 0.5) / 6;
  }, die);
}

async function expectNotUsable(locator: Locator) {
  if ((await locator.count()) > 0) await expect(locator).toBeDisabled();
}

async function showBudgetValues(page: Page) {
  const budget = page.locator(".budget-values");
  if (!(await budget.isVisible()))
    await page.locator(".mobile-selection-disclosure > summary").click();
  await expect(budget).toBeVisible();
  return budget;
}

test("R01: возраст до удвоения подписан, проверка фиксирует возраст, кампания и история отделяют правку Рефери", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("./");

  // Creation: manual doubled age has an unambiguous label and freezes after
  // the one-time inheritance check.
  const manual = manualDoubledDraft();
  await importCharacter(page, manual, "r01-manual-doubled.json");
  await waitForSavedCharacter(page, manual.id);
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const ageInput = page.getByLabel("Возраст до удвоения, лет", {
    exact: true,
  });
  await expect(ageInput).toBeVisible();
  await expect(ageInput).toBeEnabled();
  await expect(ageInput).toHaveValue("26");
  await expect(page.getByLabel("Возраст, лет", { exact: true })).toHaveCount(0);

  await setDice(page, [1, 1]);
  await page
    .getByRole("button", { name: "Проверить наследство", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  await expect(ageInput).toBeDisabled();
  await expect(
    page
      .getByText("Возраст зафиксирован после проверки наследства.", {
        exact: true,
      })
      .first(),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        checked: c.generation.inheritance.checked,
        received: c.generation.inheritance.received,
        inheritanceAge: c.generation.inheritance.age,
        age: c.age,
        baseAge: c.generation.baseAge,
      };
    })
    .toEqual({
      checked: true,
      received: false,
      inheritanceAge: 52,
      age: 52,
      baseAge: 26,
    });

  // Legacy mismatch: show both ages and restore the checked age without
  // rerolling or touching items, money or the inheritance result.
  const legacy = legacyMismatchDraft();
  await importCharacter(page, legacy, "r01-legacy-mismatch.json");
  await waitForSavedCharacter(page, legacy.id);
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const mismatchWarning = page
    .locator("main .warning")
    .filter({ hasText: "52" })
    .filter({ hasText: "58" });
  await expect(mismatchWarning.first()).toBeVisible();
  const beforeRestore = await saved(page);
  expect(beforeRestore.age).toBe(58);
  expect(beforeRestore.generation.baseAge).toBe(29);
  await page.evaluate(() => {
    const state = window as unknown as { reviewRandomCalls: number };
    state.reviewRandomCalls = 0;
    Math.random = () => {
      state.reviewRandomCalls++;
      return 0.5;
    };
  });
  const restore = page.getByRole("button", {
    name: "Вернуть возраст проверки",
    exact: true,
  });
  await expect(restore).toBeVisible();
  await restore.click();
  await expect
    .poll(async () => {
      const c = await saved(page);
      return { age: c.age, baseAge: c.generation.baseAge };
    })
    .toEqual({ age: 52, baseAge: 26 });
  const afterRestore = await saved(page);
  expect(afterRestore.generation.doubled).toBe(true);
  expect(afterRestore.generation.inheritance).toEqual(
    beforeRestore.generation.inheritance,
  );
  expect(afterRestore.items).toEqual(beforeRestore.items);
  expect(afterRestore.money).toEqual(beforeRestore.money);
  expect(afterRestore.generation.traitRolls).toEqual(
    beforeRestore.generation.traitRolls,
  );
  expect(afterRestore.generation.origin).toBe(beforeRestore.generation.origin);
  expect(await restore.count()).toBe(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { reviewRandomCalls: number }).reviewRandomCalls,
    ),
  ).toBe(0);
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 52 года · 96 месяцев",
  );

  // Campaign: the age remains editable in the sheet, and the history separates
  // the dice sum from the referee edit.
  const campaign = campaignHistoryDraft();
  await importCharacter(page, campaign, "r01-campaign-history.json");
  await waitForSavedCharacter(page, campaign.id);
  // Редактор Черты и общих сведений теперь инлайн на листе.
  const traitsEditor = page
    .locator("details")
    .filter({
      has: page.locator("summary", { hasText: "Черты и общие сведения" }),
    });
  await page
    .locator("main summary")
    .filter({ hasText: "Черты и общие сведения" })
    .click();
  const originSection = traitsEditor.locator("section.section").filter({
    has: page.getByRole("heading", {
      name: "Происхождение и возраст",
      exact: true,
    }),
  });
  await expect(originSection).toHaveCount(1);
  await expect(originSection).toContainText("4 + 4 + 18 = 26");
  await expect(originSection).toContainText(/правка Рефери:\s*29/i);
  await expect(originSection).not.toContainText("4 + 4 + 18 = 29");
  const campaignAge = originSection.getByLabel("Возраст, лет", {
    exact: true,
  });
  await expect(campaignAge).toBeEnabled();
  await expect(campaignAge).toHaveValue("58");
  await campaignAge.fill("59");
  await campaignAge.blur();
  await expect
    .poll(async () => {
      const c = await saved(page);
      return { age: c.age, baseAge: c.generation.baseAge };
    })
    .toEqual({ age: 59, baseAge: 29 });
});

test("R02: отменённое происхождение не оплачивает образование до определения возраста и происхождения", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("./");

  const draft = blockedEducationDraft();
  await importCharacter(page, draft, "r02-blocked-education.json");
  await waitForSavedCharacter(page, draft.id);
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  const origin = page.getByLabel("Происхождение", { exact: true });
  await origin.selectOption("noble");
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        origin: c.generation.origin,
        originChosen: c.generation.originChosen,
        originRoll: c.generation.originRoll,
        ageRoll: c.generation.ageRoll,
      };
    })
    .toEqual({
      origin: "noble",
      originChosen: true,
      originRoll: null,
      ageRoll: null,
    });
  await origin.selectOption("");
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        origin: c.generation.origin,
        originChosen: c.generation.originChosen,
        originRoll: c.generation.originRoll,
        ageRoll: c.generation.ageRoll,
      };
    })
    .toEqual({
      origin: "noble",
      originChosen: false,
      originRoll: null,
      ageRoll: null,
    });

  const hint = page
    .getByText("Сначала определите происхождение и возраст на шаге 2.", {
      exact: true,
    })
    .first();
  const expectBlockedEducation = async () => {
    await expect(
      page.getByRole("heading", {
        name: "Выберите, чему вы научились",
        exact: true,
      }),
    ).toBeVisible();
    await expect(hint).toBeVisible();
    await expect(page.locator("main")).not.toContainText("Осталось");
    await page.getByLabel("Поиск обучения").fill("Пеший копейщик");
    await expectNotUsable(
      page.getByRole("button", {
        name: "Добавить: Пеший копейщик",
        exact: true,
      }),
    );
    await page.getByLabel("Поиск обучения").fill("Булава");
    await expectNotUsable(
      page.getByRole("button", {
        name: "Добавить: Владение: Булава",
        exact: true,
      }),
    );
    await expectNotUsable(
      page.getByRole("button", {
        name: "Повысить Силу за счёт образования",
        exact: true,
      }),
    );
    const stored = await saved(page);
    expect(stored.education).toHaveLength(1);
    expect(stored.education[0].courseId).toBe("weapon:dagger");
    await expect(page.locator(".selected-course").first()).toContainText(
      "Владение: Кинжал",
    );
  };

  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await expectBlockedEducation();

  // The blocked state survives a reload, including the stored origin value
  // that must not be silently replaced with the template "poor".
  const educationBeforeReload = (await saved(page)).education;
  await page.reload();
  await expectBlockedEducation();
  const afterReload = await saved(page);
  expect(afterReload.generation.origin).toBe("noble");
  expect(afterReload.generation.originChosen).toBe(false);
  expect(afterReload.education).toEqual(educationBeforeReload);

  // Rolling age and origin restores the real budget and allows spending it.
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await setDice(page, [1, 1, 4, 4]);
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Бедное · 26 лет · 48 месяцев",
  );
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        origin: c.generation.origin,
        originRoll: c.generation.originRoll,
        ageRoll: c.generation.ageRoll,
        baseAge: c.generation.baseAge,
        age: c.age,
      };
    })
    .toEqual({
      origin: "poor",
      originRoll: [1, 1],
      ageRoll: [4, 4],
      baseAge: 26,
      age: 26,
    });
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  const budget = await showBudgetValues(page);
  await expect(budget).toContainText("Осталось");
  await expect(budget).toContainText("3 года 6 месяцев");
  await expect(page.locator(".selected-course").first()).toContainText(
    "Владение: Кинжал",
  );
  await page.getByLabel("Поиск обучения").fill("Булава");
  const addMace = page.getByRole("button", {
    name: "Добавить: Владение: Булава",
    exact: true,
  });
  await expect(addMace).toBeEnabled();
  const strengthUp = page.getByRole("button", {
    name: "Повысить Силу за счёт образования",
    exact: true,
  });
  await expect(strengthUp).toBeEnabled();
  await strengthUp.click();
  await addMace.click();
  await confirmCourse(page);
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        courses: c.education.map((x) => x.courseId),
        training: c.generation.strengthTraining?.levels ?? 0,
      };
    })
    .toEqual({
      courses: ["weapon:dagger", "weapon:mace"],
      training: 1,
    });

  // Explicit origin choice with an age-only roll still works.
  const explicit = blockedEducationDraft();
  await importCharacter(page, explicit, "r02-explicit-origin.json");
  await waitForSavedCharacter(page, explicit.id);
  await page.getByLabel("Происхождение", { exact: true }).selectOption("noble");
  await setDice(page, [4, 4]);
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Знатное · 26 лет · 108 месяцев",
  );
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        origin: c.generation.origin,
        originChosen: c.generation.originChosen,
        originRoll: c.generation.originRoll,
        ageRoll: c.generation.ageRoll,
        baseAge: c.generation.baseAge,
        age: c.age,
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
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  const explicitBudget = await showBudgetValues(page);
  await expect(explicitBudget).toContainText("Осталось");
  await expect(explicitBudget).toContainText("8 лет 6 месяцев");
  await page.getByLabel("Поиск обучения").fill("Пеший копейщик");
  await expect(
    page.getByRole("button", {
      name: "Добавить: Пеший копейщик",
      exact: true,
    }),
  ).toBeEnabled();
});

test("R03: проверка наследства недоступна при недопустимых потерях и расходуется один раз", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.goto("./");
  await setConstantDie(page, 4);
  const draft = createCharacter();
  draft.identity.name = "Искатель";
  await importCharacter(page, draft, "r03-invalid-loss.json");
  await waitForSavedCharacter(page, draft.id);
  await page
    .getByRole("button", { name: "Бросить Черты", exact: true })
    .click();
  await expect(page.locator("table.traits-results tbody tr")).toHaveCount(7);
  await expect(
    page.locator("table.traits-results tbody tr").nth(0).locator("td").first(),
  ).toContainText("4 + 4 = 8");

  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await page
    .getByRole("button", { name: "Удвоить возраст", exact: true })
    .click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 52 года · 96 месяцев",
  );
  const status = page.locator(".age-loss [role=status]");
  await expect(status).toHaveText("Осталось распределить: 2");
  const lower = (name: string) =>
    page.getByRole("button", { name: `Снизить: ${name}`, exact: true });
  const raise = (name: string) =>
    page.getByRole("button", { name: `Вернуть пункт: ${name}`, exact: true });
  const check = page.getByRole("button", {
    name: "Проверить наследство",
    exact: true,
  });
  await lower("Сила").click();
  await expect(status).toHaveText("Осталось распределить: 1");
  await lower("Сила").click();
  await expect(status).toHaveText("Осталось распределить: 0");
  await expect(check).toHaveCount(1);

  // Invalid allocation: base Strength 2 with two losses leaves 0.
  await page.getByRole("button", { name: "1 Черты", exact: true }).click();
  await openTraitDetails(page);
  const manualCheck = page.getByLabel(
    "Ручной режим всего создания по решению Рефери",
    { exact: true },
  );
  await manualCheck.check();
  const strength = page.getByLabel("Сила", { exact: true });
  await strength.fill("2");
  await strength.blur();
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        base: c.traits.base.strength,
        loss: c.traits.ageLoss.strength,
        manual: c.generation.manual,
      };
    })
    .toEqual({ base: 2, loss: 2, manual: true });
  await manualCheck.uncheck();
  await expect
    .poll(async () => (await saved(page)).generation.manual)
    .toBe(false);
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await expect(status).toHaveText("Осталось распределить: 0");
  await expect(check).toHaveCount(0);
  const untouched = await saved(page);
  expect(untouched.generation.inheritance.checked).toBe(false);
  expect(untouched.generation.inheritance.rolls).toEqual([]);

  // Moving both losses to Dexterity makes the check available exactly once.
  await raise("Сила").click();
  await expect(status).toHaveText("Осталось распределить: 1");
  await raise("Сила").click();
  await expect(status).toHaveText("Осталось распределить: 2");
  await expect(check).toHaveCount(0);
  await lower("Ловкость").click();
  await expect(status).toHaveText("Осталось распределить: 1");
  await lower("Ловкость").click();
  await expect(status).toHaveText("Осталось распределить: 0");
  await expect(check).toHaveCount(1);
  await expect(check).toBeVisible();
  await expect
    .poll(async () => (await saved(page)).traits.ageLoss)
    .toEqual({
      strength: 0,
      dexterity: 2,
      health: 0,
      mind: 0,
      insight: 0,
      courage: 0,
      appearance: 0,
    });
  await setDice(page, [1, 1]);
  await check.click();
  await expect(
    page.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  await expect(check).toHaveCount(0);
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        checked: c.generation.inheritance.checked,
        received: c.generation.inheritance.received,
        age: c.generation.inheritance.age,
      };
    })
    .toEqual({ checked: true, received: false, age: 52 });

  // 60 years with base traits 2, 2, 3: one valid loss is enough; the same
  // single loss on Strength is invalid and must not expose the check.
  const senior = seniorInvalidLossDraft();
  await importCharacter(page, senior, "r03-senior-invalid-loss.json");
  await waitForSavedCharacter(page, senior.id);
  await expect(
    page.getByRole("heading", {
      name: "Происхождение и прожитые годы",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 60 лет · 108 месяцев",
  );
  await expect(status).toHaveText("Осталось распределить: 0");
  await expect(check).toHaveCount(0);
  await raise("Сила").click();
  await expect(status).toHaveText("Осталось распределить: 1");
  await lower("Здоровье").click();
  await expect(status).toHaveText("Осталось распределить: 0");
  await expect(check).toHaveCount(1);
  await setDice(page, [1, 1]);
  await check.click();
  await expect(
    page.getByRole("heading", { name: "Наследства нет", exact: true }),
  ).toBeVisible();
  await expect(check).toHaveCount(0);
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        checked: c.generation.inheritance.checked,
        loss: c.traits.ageLoss,
      };
    })
    .toEqual({
      checked: true,
      loss: {
        strength: 0,
        dexterity: 0,
        health: 1,
        mind: 0,
        insight: 0,
        courage: 0,
        appearance: 0,
      },
    });
});

test("R04: строка Черты сохраняет броски, принятую базу и текущее значение после потерь", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto("./");
  await setConstantDie(page, 4);
  const draft = createCharacter();
  draft.identity.name = "Искатель";
  await importCharacter(page, draft, "r04-trait-row.json");
  await waitForSavedCharacter(page, draft.id);
  await page
    .getByRole("button", { name: "Бросить Черты", exact: true })
    .click();
  await expect(page.locator("table.traits-results tbody tr")).toHaveCount(7);
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page.getByRole("button", { name: "Бросить 2к6", exact: true }).click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 26 лет · 60 месяцев",
  );
  await page.getByRole("button", { name: "1 Черты", exact: true }).click();
  await openTraitDetails(page);
  const manualCheck = page.getByLabel(
    "Ручной режим всего создания по решению Рефери",
    { exact: true },
  );
  await manualCheck.check();
  const strength = page.getByLabel("Сила", { exact: true });
  await strength.fill("10");
  await strength.blur();
  await expect
    .poll(async () => (await saved(page)).traits.base.strength)
    .toBe(10);
  await manualCheck.uncheck();
  await expect
    .poll(async () => (await saved(page)).generation.manual)
    .toBe(false);

  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Удвоить возраст", exact: true })
    .click();
  await expect(page.locator(".origin-result")).toHaveText(
    "Простонародное · 52 года · 96 месяцев",
  );
  const status = page.locator(".age-loss [role=status]");
  const lowerStrength = page.getByRole("button", {
    name: "Снизить: Сила",
    exact: true,
  });
  await lowerStrength.click();
  await expect(status).toHaveText("Осталось распределить: 1");
  await lowerStrength.click();
  await expect(status).toHaveText("Осталось распределить: 0");

  await page.getByRole("button", { name: "1 Черты", exact: true }).click();
  const rows = page.locator("table.traits-results tbody tr");
  await expect(rows).toHaveCount(7);
  const strengthRow = rows.nth(0);
  await expect(strengthRow.locator("th")).toHaveText("Сила");
  const valueCell = strengthRow.locator("td").first();
  await expect(valueCell).toContainText("4 + 4 = 8");
  await expect(valueCell).toContainText(/10\s*→\s*8/);
  await expect(page.locator("main table.traits-results")).toHaveCount(1);
  await expect(page.locator("main table:visible")).toHaveCount(1);
  await expect
    .poll(async () => {
      const c = await saved(page);
      return {
        base: c.traits.base.strength,
        loss: c.traits.ageLoss.strength,
        roll: c.generation.traitRolls.strength,
        age: c.age,
        baseAge: c.generation.baseAge,
        doubled: c.generation.doubled,
      };
    })
    .toEqual({
      base: 10,
      loss: 2,
      roll: [4, 4],
      age: 52,
      baseAge: 26,
      doubled: true,
    });
});
