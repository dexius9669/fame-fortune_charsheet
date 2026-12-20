import { importCharacter, savedCharacter as saved } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { person, trained } from "../tests/helpers";
import { type Character } from "../src/model/character";
import {
  buyItem,
  makeItem,
  splitItem,
  containerCount,
} from "../src/engine/equipment";
import { setCreationStage } from "../src/engine/character";

import { moneyValue } from "../src/engine/core";

const rich = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  setCreationStage(c, "equipment");
  return c;
};
async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "release.json");
}

async function category(page: Page, name: string) {
  await page
    .getByRole("group", { name: "Категории товаров" })
    .getByRole("button", { name, exact: true })
    .click();
}
async function campaignShop(page: Page) {
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .locator("summary")
    .filter({ hasText: "Магазин · приобрести снаряжение" })
    .click();
}

for (const mode of ["creation", "campaign"] as const)
  test(`POL-R01: категории, поиск, стоимость и восстановление фильтра — ${mode}`, async ({
    page,
  }) => {
    const c = rich();
    c.mode = mode;
    trained(c, "weapon:compositebow");
    await load(page, c);
    if (mode === "campaign") await campaignShop(page);
    await page.getByLabel("Только освоенное оружие", { exact: true }).check();
    await expect(page.locator(".shop-row")).toHaveCount(1);
    for (const name of ["Доспехи", "Щиты", "Одежда", "Припасы"]) {
      await category(page, name);
      await expect(
        page.getByLabel("Только освоенное оружие", { exact: true }),
      ).toHaveCount(0);
      expect(await page.locator(".shop-row").count()).toBeGreaterThan(0);
    }
    await category(page, "Оружие");
    await expect(
      page.getByLabel("Только освоенное оружие", { exact: true }),
    ).toBeChecked();
    await expect(page.locator(".shop-row")).toHaveCount(1);
    await page.getByLabel("Поиск товара").fill("Кинжал");
    await expect(page.locator(".shop-row")).toHaveCount(0);
    await page.getByLabel("Поиск товара").fill("Лук");
    await page.getByLabel("Только доступное по средствам").check();
    await expect(page.locator(".shop-row").first()).toHaveAttribute(
      "data-good",
      "compositebow",
    );
  });

test("POL-R02: четыре инженерные области и запись результата", async ({
  page,
}) => {
  const c = rich();
  trained(c, "engineer", "Гражданская");
  c.mode = "campaign";
  await load(page, c);
  const education = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
  await education
    .getByRole("button", { name: "Добавить", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Добавить запись",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Поиск обучения", { exact: true }).fill("Инженер");
  await dialog
    .getByRole("button", { name: "Добавить: Инженер", exact: true })
    .click();
  const topic = dialog.getByLabel("Инженерная область", { exact: true });
  await expect(topic).toHaveValue("Гражданская");
  await expect(dialog).toContainText("Уже записано");
  const add = dialog.getByRole("button", {
    name: "Добавить запись",
    exact: true,
  });
  await expect(add).toBeDisabled();
  await topic.selectOption("Военная");
  await expect(dialog).not.toContainText("Уже записано");
  await expect(add).toBeEnabled();
  await add.click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).education.at(-1)?.topic)
    .toBe("Военная");
  const state = await saved(page);
  expect(state.education.at(-1)?.completed).toBe(true);
  expect(state.education.at(-1)?.assignedDays).toBe(0);
});

test("POL-R02: Лучник осваивает другой лук отдельным курсом", async ({
  page,
}) => {
  const c = rich();
  trained(c, "soldier-bow", "shortbow");
  c.mode = "campaign";
  await load(page, c);
  const education = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
  await education
    .getByRole("button", { name: "Добавить", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Добавить запись",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Поиск обучения", { exact: true }).fill("Лучник");
  await dialog
    .getByRole("button", { name: "Добавить: Лучник", exact: true })
    .click();
  await dialog.getByLabel("Вид лука", { exact: true }).selectOption("compositebow");
  await dialog
    .getByRole("button", { name: "Добавить запись", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).education.at(-1)?.topic)
    .toBe("compositebow");
  const state = await saved(page);
  expect(state.education.at(-1)?.courseId).toBe("soldier-bow");
  expect(state.education.at(-1)?.completed).toBe(true);
  expect(state.education.at(-1)?.assignedDays).toBe(0);
  expect(
    state.education.filter((e) => e.courseId === "soldier-bow"),
  ).toHaveLength(2);
  expect(
    state.education.filter(
      (e) => e.courseId === "soldier-bow" && e.topic === "shortbow",
    ),
  ).toHaveLength(1);
});

test("POL-R02: открытая область, дубликат и грамотность на другом языке", async ({
  page,
}) => {
  const c = rich();
  c.mode = "campaign";
  trained(c, "lore", "Геральдика");
  trained(c, "literacy", "Общий");
  trained(c, "language", "Эльфийский");
  await load(page, c);
  const education = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
  const openAdd = async () => {
    await education
      .getByRole("button", { name: "Добавить", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Добавить запись",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    return dialog;
  };
  let dialog = await openAdd();
  await dialog.getByLabel("Поиск обучения", { exact: true }).fill("Область знаний");
  await dialog
    .getByRole("button", { name: "Добавить: Область знаний", exact: true })
    .click();
  const field = dialog.getByLabel("Область знаний", { exact: true });
  await field.fill("Геральдика");
  const add = () => dialog.getByRole("button", { name: "Добавить запись", exact: true });
  await expect(dialog).toContainText("Уже записано");
  await expect(add()).toBeDisabled();
  await field.fill("Право");
  await expect(dialog).not.toContainText("Уже записано");
  await expect(add()).toBeEnabled();
  await add().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).education.at(-1)?.topic)
    .toBe("Право");

  dialog = await openAdd();
  await dialog.getByLabel("Поиск обучения", { exact: true }).fill("Грамотность");
  await dialog
    .getByRole("button", { name: "Добавить: Грамотность", exact: true })
    .click();
  const language = dialog.getByLabel("Язык грамотности", { exact: true });
  await expect(language).toHaveValue("Общий");
  await expect(dialog).toContainText("Уже записано");
  await expect(add()).toBeDisabled();
  await language.selectOption("Эльфийский");
  await expect(dialog).not.toContainText("Уже записано");
  await expect(add()).toBeEnabled();
  await add().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () => (await saved(page)).education.at(-1)?.topic)
    .toBe("Эльфийский");
});

test("POL-R03: однородные покупки расходуются одним нажатием из колчана", async ({
  page,
}) => {
  const c = rich();
  buyItem(c, "shortbow");
  buyItem(c, "quiver");
  buyItem(c, "arrows");
  buyItem(c, "arrows");
  c.mode = "campaign";
  const stocks = c.items.filter((x) => x.catalogId === "arrows");
  await load(page, c);
  await page
    .locator(".weapon-row")
    .filter({ hasText: "Лук, короткий" })
    .getByRole("button")
    .click();
  await page
    .locator(".weapon-actions")
    .getByRole("button", { name: /Израсходовать:/ })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const state = await saved(page);
  expect(state.items.find((x) => x.id === stocks[0].id)?.quantity).toBe(19);
  expect(state.items.find((x) => x.id === stocks[1].id)?.quantity).toBe(20);
  expect(state.items.map((x) => x.paidBronze)).toEqual(
    c.items.map((x) => x.paidBronze),
  );
});

for (const kind of ["arrows", "bolts"] as const)
  test(`POL-R03: выбор ${kind}, отмена, последний особый боеприпас и JSON`, async ({
    page,
  }) => {
    const c = rich();
    buyItem(c, kind === "arrows" ? "shortbow" : "crossbow");
    buyItem(c, kind === "arrows" ? "quiver" : "boltcase");
    buyItem(c, kind);
    const ordinary = c.items.find((x) => x.catalogId === kind)!,
      special = splitItem(c, ordinary.id, 1);
    special.material = "silver";
    special.magic.enchanted = true;
    special.magic.B = 2;
    const poison = makeItem(kind);
    poison.quantity = 3;
    poison.poison = { name: "Сонный яд" };
    poison.magic.element = "Пламя";
    c.items.push(poison);
    buyItem(c, "mule");
    const hidden = makeItem(kind);
    hidden.name = "Боеприпасы мула";
    hidden.material = "gold";
    hidden.location = c.companions[0].id;
    c.items.push(hidden);
    c.mode = "campaign";
    await load(page, c);
    await page.locator(".weapon-row").first().getByRole("button").click();
    const minus = page
      .locator(".weapon-actions")
      .getByRole("button", { name: /Израсходовать:/ });
    const before = await saved(page);
    await minus.click();
    await expect(page.locator(".ammunition-choices > button")).toHaveCount(3);
    await expect(page.getByRole("dialog")).not.toContainText("Боеприпасы мула");
    await expect(page.getByRole("dialog")).toContainText("Сонный яд");
    await expect(page.getByRole("dialog")).toContainText("Пламя");
    await page.getByRole("button", { name: "Отмена", exact: true }).click();
    expect((await saved(page)).items).toEqual(before.items);
    await minus.click();
    await page
      .locator(".ammunition-choices > button")
      .filter({ hasText: "серебро" })
      .click();
    const state = await saved(page);
    expect(state.items.find((x) => x.id === special.id)?.quantity).toBe(0);
    expect(state.items.find((x) => x.id === ordinary.id)?.quantity).toBe(
      ordinary.quantity,
    );
    expect(containerCount(state, special.containerId!)).toBe(ordinary.quantity);
    expect(state.items.find((x) => x.id === special.id)?.paidBronze).toBe(
      special.paidBronze,
    );
    await minus.click();
    await expect(page.locator(".ammunition-choices > button")).toHaveCount(2);
    await page.getByRole("button", { name: "Отмена", exact: true }).click();
    await page.reload();
    await importCharacter(page, state, "roundtrip.json");
    expect((await saved(page)).items).toEqual(state.items);
  });

test("POL-R04: частичная отмена заблокирована, полная доступна в истории", async ({
  page,
}) => {
  const c = rich();
  buyItem(c, "arrows", 3);
  c.items[0].paidBronze = 1000;
  await load(page, c);
  await page.getByLabel("Поиск товара").fill("Стрелы");
  const minus = page.getByRole("button", {
    name: "Отменить один комплект: Стрелы, 20 шт.",
    exact: true,
  });
  await expect(minus).toBeDisabled();
  await expect(page.locator(".shop-row")).toContainText(
    "Эту покупку можно отменить только целиком через историю закупки",
  );
  await page.locator(".purchase-history > summary").click();
  const before = moneyValue(await saved(page).then((c) => c.money));
  await page
    .getByRole("button", {
      name: "Отменить покупку: Стрелы, 20 шт.",
      exact: true,
    })
    .click();
  expect(moneyValue((await saved(page)).money)).toBe(before + 1000);
  await expect(
    page.getByRole("button", {
      name: "Отменить покупку: Стрелы, 20 шт.",
      exact: true,
    }),
  ).toHaveCount(0);
});

test("POL-R05: услуги исключены из создания, история сохранена", async ({
  page,
}) => {
  const c = rich();
  c.mode = "campaign";
  buyItem(c, "bed-common");
  c.mode = "creation";
  await load(page, c);
  await expect(
    page
      .getByRole("group", { name: "Категории товаров" })
      .getByRole("button", { name: "Услуги", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('[data-good="bed-common"]')).toHaveCount(0);
  await page.getByLabel("Поиск товара").fill("общем зале");
  await expect(page.locator(".shop-row")).toHaveCount(0);
  expect((await saved(page)).items).toEqual(c.items);
});

test("POL-R05: услуга покупается во время кампании", async ({ page }) => {
  const c = rich();
  c.mode = "campaign";
  await load(page, c);
  await campaignShop(page);
  await category(page, "Услуги");
  const first = page.locator(".shop-row").first(),
    id = await first.getAttribute("data-good");
  const before = moneyValue((await saved(page)).money);
  await first.locator(".qty-button").last().click();
  const state = await saved(page),
    bought = state.items.find((x) => x.catalogId === id)!;
  expect(bought.status).toBe("used");
  expect(moneyValue(state.money)).toBe(before - bought.paidBronze);
});

test("POL-R06: большой бюджет и полные сроки", async ({ page }) => {
  const c = rich();
  c.age = 52;
  c.generation.origin = "wealthy";
  c.generation.doubled = true;
  trained(c, "engineer", "Военная");
  const unfinished = trained(c, "lore", "Астрономия");
  unfinished.completed = false;
  unfinished.studiedDays = 500;
  setCreationStage(c, "education");
  await load(page, c);
  if (!(await page.locator(".budget-values").isVisible()))
    await page.locator(".mobile-selection-disclosure > summary").click();
  await expect(page.locator(".budget-values")).toContainText("10 лет");
  await expect(page.locator(".selected-courses")).toContainText("5 лет");
  await expect(page.locator(".selected-courses")).toContainText(
    "1 год 4 месяца 20 дней",
  );
  const partialRow = page.locator(`[data-study="${unfinished.id}"]`);
  await expect(partialRow).toContainText(
    "Пройдено 1 год 4 месяца 20 дней из 2 года",
  );
  await expect(partialRow).toContainText("Не завершено");
  await expect(
    partialRow.getByLabel("Пройдено, дней", { exact: true }),
  ).toHaveValue("500");
});

test("POL-R04: счётчик находит делимую квитанцию среди нестандартных", async ({
  page,
}) => {
  const c = rich();
  buyItem(c, "arrows");
  buyItem(c, "arrows", 3);
  c.items[1].paidBronze = 1000;
  await load(page, c);
  await page.getByLabel("Поиск товара").fill("Стрелы");
  const minus = page.getByRole("button", {
    name: "Отменить один комплект: Стрелы, 20 шт.",
    exact: true,
  });
  await expect(minus).toBeEnabled();
  await minus.click();
  const state = await saved(page);
  expect(state.items).toHaveLength(1);
  expect(state.items[0].paidBronze).toBe(1000);
  expect(moneyValue(state.money)).toBe(moneyValue(c.money) + 300);
  await expect(minus).toBeDisabled();
});
