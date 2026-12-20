import { importCharacter, savedCharacter as saved } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { person, trained } from "../tests/helpers";
import { gearById } from "../src/data";
import { type Character } from "../src/model/character";
import { buyItem, makeItem, containerCount } from "../src/engine/equipment";
import { setCreationStage } from "../src/engine/character";

const rich = () => {
  const c = person();
  c.money.gold = 10;
  c.generation.capitalRoll = [6, 6];
  setCreationStage(c, "equipment");
  return c;
};
async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "polish.json");
}

async function category(page: Page, name: string) {
  await page
    .getByRole("group", { name: "Категории товаров" })
    .getByRole("button", { name, exact: true })
    .click();
}

test("POL: один капитал, наследство и платные счётчики", async ({ page }) => {
  const c = rich();
  c.generation.manual = false;
  c.generation.capitalRoll = null;
  c.money = { gold: 0, silver: 20, bronze: 0 };
  const inherited = makeItem("dagger");
  inherited.name = "Кинжал деда";
  c.items.push(inherited);
  await load(page, c);
  await expect(
    page.getByText("Определите начальный капитал перед закупкой снаряжения.", {
      exact: true,
    }),
  ).toHaveCount(1);
  await expect(
    page.locator(".shop-row .danger").filter({ hasText: "Не хватает" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Купить Кинжал", exact: true }),
  ).toBeDisabled();
  await expect(page.locator('[data-good="dagger"] .shop-count')).toHaveText(
    "0",
  );
  await page
    .getByRole("button", { name: "Определить начальный капитал", exact: true })
    .click();
  const capital = (await saved(page)).generation.capitalRoll;
  await page
    .getByRole("button", { name: "Купить Кинжал", exact: true })
    .click();
  await expect(page.locator('[data-good="dagger"] .shop-count')).toHaveText(
    "1",
  );
  await page
    .getByRole("button", {
      name: "Отменить один комплект: Кинжал",
      exact: true,
    })
    .click();
  expect((await saved(page)).items).toEqual([inherited]);
  await page.reload();
  expect((await saved(page)).generation.capitalRoll).toEqual(capital);
  await expect(
    page.getByRole("button", {
      name: "Определить начальный капитал",
      exact: true,
    }),
  ).toHaveCount(0);
});

test("POL: профессия, поиск, фильтр и возврат к образованию", async ({
  page,
}) => {
  const c = rich();
  trained(c, "ranger");
  trained(c, "weapon:compositebow");
  trained(c, "weapon:dagger");
  c.generation.doubled = true;
  c.generation.educationApproved = true;
  c.age = 46;
  await load(page, c);
  await category(page, "Оружие");
  await expect(page.locator(".shop-row").nth(0)).toHaveAttribute(
    "data-good",
    "dagger",
  );
  await expect(page.locator(".shop-row").nth(1)).toHaveAttribute(
    "data-good",
    "compositebow",
  );
  await expect(page.locator(".shop-row").nth(2)).toHaveAttribute(
    "data-good",
    "handaxe",
  );
  await expect(page.locator('[data-good="handaxe"]')).toContainText(
    "Владение +1",
  );
  await page.getByLabel("Поиск товара").fill("Лук");
  await expect(page.locator(".shop-row").first()).toHaveAttribute(
    "data-good",
    "compositebow",
  );
  await page.getByLabel("Только освоенное оружие", { exact: true }).check();
  await expect(page.locator(".shop-row")).toHaveCount(1);
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  if (!(await page.locator(".selected-course").first().isVisible()))
    await page.locator(".mobile-selection-disclosure > summary").click();
  await page
    .getByRole("button", { name: "Удалить курс Егерь", exact: true })
    .click();
  await page.getByRole("button", { name: "4 Снаряжение", exact: true }).click();
  await category(page, "Оружие");
  await expect(page.locator(".shop-row").nth(0)).toHaveAttribute(
    "data-good",
    "dagger",
  );
  await expect(page.locator('[data-good="handaxe"]')).toContainText(
    "Без подготовки",
  );
});

test("POL: массовые комплекты, автоматическая экипировка и однократная отмена", async ({
  page,
}) => {
  const c = rich();
  await load(page, c);
  await page.getByLabel("Поиск товара").fill("Стрелы");
  await page
    .getByRole("button", {
      name: "Массовая закупка: Стрелы, 20 шт.",
      exact: true,
    })
    .click();
  await page.getByLabel("Количество комплектов: Стрелы, 20 шт.").fill("3");
  await page
    .getByRole("button", { name: "Купить комплекты", exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Колчан");
  await page
    .getByRole("button", { name: "Купить Колчан на 20 стрел", exact: true })
    .click();
  let state = await saved(page),
    quiver = state.items.find((x) => x.catalogId === "quiver")!;
  expect(quiver.equipped).toBe(true);
  expect(containerCount(state, quiver.id)).toBe(20);
  await page.getByLabel("Поиск товара").fill("Стрелы");
  for (let n = 2; n >= 0; n--) {
    await page
      .getByRole("button", {
        name: "Отменить один комплект: Стрелы, 20 шт.",
        exact: true,
      })
      .click();
    await expect(page.locator('[data-good="arrows"] .shop-count')).toHaveText(
      String(n),
    );
  }
  state = await saved(page);
  quiver = state.items.find((x) => x.catalogId === "quiver")!;
  expect(containerCount(state, quiver.id)).toBe(0);
  await expect(
    page.getByRole("button", {
      name: "Отменить один комплект: Стрелы, 20 шт.",
      exact: true,
    }),
  ).toBeDisabled();
  expect(
    state.money.gold * 10000 + state.money.silver * 100 + state.money.bronze,
  ).toBe(100000 - gearById.quiver.priceBronze!);
});

test("POL: пополнение конкретного особого запаса на муле и в хранилище", async ({
  page,
}) => {
  const c = rich();
  buyItem(c, "mule");
  c.mode = "campaign";
  for (const [id, location] of [
    ["silver", c.companions[0].id],
    ["stored", "stashed"],
  ]) {
    const item = makeItem("arrows");
    item.id = id;
    item.quantity = 19;
    item.location = location;
    if (id === "silver") {
      item.name = "Серебряные стрелы";
      item.material = "silver";
      item.magic.enchanted = true;
      item.magic.B = 2;
    }
    c.items.push(item);
  }
  await load(page, c);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .locator(".carrier-card")
    .getByRole("button", { name: /^Груз/ })
    .click();
  page.once("dialog", (d) => d.accept());
  await page
    .locator('[data-item="silver"]')
    .getByRole("button", {
      name: "Записать полученное: Серебряные стрелы",
      exact: true,
    })
    .click();
  await page
    .getByRole("button", {
      name: "Записать полученное: Стрелы, 20 шт.",
      exact: true,
    })
    .click();
  const state = await saved(page),
    silver = state.items.find((x) => x.id === "silver")!;
  expect(silver.quantity).toBe(20);
  expect(silver.location).toBe(c.companions[0].id);
  expect(silver.material).toBe("silver");
  expect(silver.magic.B).toBe(2);
  expect(state.items.find((x) => x.id === "stored")!.quantity).toBe(20);
  expect(state.items.filter((x) => x.catalogId === "arrows")).toHaveLength(2);
  await page.reload();
  expect(
    (await saved(page)).items.find((x) => x.id === "silver")!.magic.B,
  ).toBe(2);
});

test("POL: одинаковая вместимость в имуществе и листе, выбор запаса оружия", async ({
  page,
}) => {
  const c = rich();
  buyItem(c, "quiver");
  buyItem(c, "arrows");
  buyItem(c, "shortbow");
  c.mode = "campaign";
  const quiver = c.items.find((x) => x.catalogId === "quiver")!,
    arrows = c.items.find((x) => x.catalogId === "arrows")!;
  await load(page, c);
  // Ёмкость колчана на листе та же, что в имуществе: 20/20 в колчане.
  const supplies = page.locator(".supply-row").filter({ hasText: "Стрелы" });
  await expect(supplies).toContainText("20/20 в колчане");
  await expect(supplies).not.toContainText("в запасе");
  // Запись полученного и пополнение колчана остались только в имуществе.
  await expect(
    supplies.getByRole("button", { name: /Записать полученное/ }),
  ).toHaveCount(0);
  await expect(
    supplies.getByRole("button", { name: "Наполнить", exact: true }),
  ).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 900 });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBe(true);
  await supplies
    .getByRole("button", { name: "Израсходовать: стрела", exact: true })
    .click();
  await expect(supplies).toContainText("19/20 в колчане");
  expect(containerCount(await saved(page), quiver.id)).toBe(19);
  await page.setViewportSize({ width: 1280, height: 900 });
  // Пополнение колчана до предела — поштучно, в имуществе.
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .locator('.container-contents [data-catalog="arrows"]')
    .getByRole("button", {
      name: "Записать полученное: Стрелы, 20 шт.",
      exact: true,
    })
    .click();
  expect(containerCount(await saved(page), quiver.id)).toBe(20);
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  await expect(supplies).toContainText("20/20 в колчане");
  await page
    .locator(".weapon-row")
    .filter({ hasText: "Лук, короткий" })
    .getByRole("button")
    .click();
  await page
    .locator(".weapon-actions")
    .getByRole("button", { name: /Записать полученное/ })
    .click();
  await page.getByLabel("Какой запас получен").selectOption(arrows.id);
  await expect(page.getByRole("dialog")).toContainText("Ёмкость заполнена");
  await expect(
    page
      .getByRole("dialog")
      .getByRole("button", { name: "Записать полученное", exact: true }),
  ).toBeDisabled();
  await page.getByLabel("Какой запас получен").selectOption("");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Записать полученное", exact: true })
    .click();
  let state = await saved(page);
  expect(containerCount(state, quiver.id)).toBe(20);
  expect(
    state.items
      .filter((x) => x.catalogId === "arrows")
      .reduce((n, x) => n + x.quantity, 0),
  ).toBe(21);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  const inside = page.locator('.container-contents [data-catalog="arrows"]');
  await expect(
    inside.getByRole("button", {
      name: "Записать полученное: Стрелы, 20 шт.",
      exact: true,
    }),
  ).toBeDisabled();
  await page.setViewportSize({ width: 320, height: 900 });
  await inside.locator(".stock-limit > summary").click();
  const inventoryReason = await inside
    .locator(".stock-limit > p")
    .boundingBox();
  expect(inventoryReason!.x).toBeGreaterThanOrEqual(0);
  expect(inventoryReason!.x + inventoryReason!.width).toBeLessThanOrEqual(320);
  await inside.locator(".stock-limit > summary").click();
  await inside
    .getByRole("button", { name: "Израсходовать: Стрелы, 20 шт.", exact: true })
    .click();
  await inside
    .getByRole("button", {
      name: "Записать полученное: Стрелы, 20 шт.",
      exact: true,
    })
    .click();
  state = await saved(page);
  expect(containerCount(state, quiver.id)).toBe(20);
  expect(state.items.find((x) => x.id === arrows.id)!.paidBronze).toBe(
    arrows.paidBronze,
  );
});

test("POL: специализации, частичный курс и защита удаления", async ({
  page,
}) => {
  const c = rich();
  trained(c, "engineer", "Военная");
  trained(c, "soldier-bow", "longbow");
  trained(c, "shield-training");
  const partial = trained(c, "ranger");
  partial.completed = false;
  partial.studiedDays = 500;
  partial.weaponProgress.handaxe = 180;
  c.mode = "campaign";
  await load(page, c);
  const education = page.locator("section.section").filter({
    has: page.getByRole("heading", { name: "Образование", exact: true }),
  });
  await expect(education).toBeVisible();
  await expect(
    page.locator(".education-selection, .education-list"),
  ).toHaveCount(0);
  await expect(
    page
      .locator(".tab-bar")
      .getByRole("button", { name: "Образование", exact: true }),
  ).toHaveCount(0);
  for (const line of [
    "Инженер · Военная",
    "Лучник · Лук, длинный",
    "Егерь · изучается · пройдено 500 дней",
    "Владение Щитом",
  ]) {
    await expect(
      education.locator(".sheet-education-line").filter({ hasText: line }),
    ).toHaveCount(1);
  }
  await expect(education).not.toContainText("longbow");
  const rangerRow = education.locator(
    `.sheet-education-row[data-study="${partial.id}"]`,
  );
  await expect(rangerRow.locator(".sheet-education-line")).toHaveText(
    "Егерь · изучается · пройдено 500 дней",
  );
  await rangerRow
    .getByRole("button", { name: "Изменить", exact: true })
    .click();
  let editDialog = page.getByRole("dialog", {
    name: "Изменить запись",
    exact: true,
  });
  await expect(editDialog).toBeVisible();
  await expect(
    editDialog.getByLabel("Владение: Топор, ручной, дней", { exact: true }),
  ).toHaveValue("180");
  await editDialog.getByLabel("Закрыть диалог").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  const shieldRow = education.locator(
    '.sheet-education-row[data-course="shield-training"]',
  );
  await expect(shieldRow).toHaveCount(1);
  await shieldRow.getByRole("button", { name: "Изменить", exact: true }).click();
  editDialog = page.getByRole("dialog", {
    name: "Изменить запись",
    exact: true,
  });
  await expect(editDialog).toBeVisible();
  let nativeDialog = false;
  page.on("dialog", async (d) => {
    nativeDialog = true;
    await d.dismiss();
  });
  await editDialog
    .getByRole("button", { name: "Удалить запись", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect
    .poll(async () =>
      (await saved(page)).education.some(
        (x) => x.courseId === "shield-training",
      ),
    )
    .toBe(false);
  expect(nativeDialog).toBe(false);
  await expect(
    education.locator('.sheet-education-row[data-course="shield-training"]'),
  ).toHaveCount(0);
  await education.screenshot({
    path: test.info().outputPath("education-details.png"),
  });
});

test("POL: особый шаблон боеприпасов записывают в имуществе", async ({
  page,
}) => {
  const c = rich();
  buyItem(c, "quiver");
  buyItem(c, "arrows");
  c.mode = "campaign";
  const arrow = c.items.find((x) => x.catalogId === "arrows")!;
  arrow.custom = {
    ...gearById.arrows,
    id: "silver-arrows",
    name: "Серебряные стрелы",
    ammunitionType: "arrows",
  };
  arrow.name = "Серебряные стрелы";
  arrow.quantity = 19;
  arrow.material = "silver";
  arrow.magic.enchanted = true;
  arrow.magic.B = 2;
  await load(page, c);
  // На листе остаётся только расход: запись полученного живёт в имуществе.
  await expect(
    page.getByRole("button", {
      name: "Записать полученное: Серебряные стрелы",
      exact: true,
    }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  const control = page.getByRole("button", {
    name: "Записать полученное: Серебряные стрелы",
    exact: true,
  });
  await expect(control).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await control.click();
  const state = await saved(page),
    after = state.items.find((x) => x.id === arrow.id)!;
  expect(after.quantity).toBe(20);
  expect(after.custom).toEqual(arrow.custom);
  expect(after.magic).toEqual(arrow.magic);
  expect(after.location).toBe(arrow.location);
  expect(after.paidBronze).toBe(arrow.paidBronze);
  await expect(control).toBeDisabled();
});

test("POL: выравнивание общих колонок и читаемые Черты", async ({ page }) => {
  const c = rich();
  for (const id of [
    "dagger",
    "compositebow",
    "mace",
    "quiver",
    "shirt-linen",
    "arrows",
    "rope",
  ])
    buyItem(c, id);
  c.mode = "campaign";
  await load(page, c);
  for (const width of [1280, 1366, 1920, 2560]) {
    await page.setViewportSize({ width, height: 900 });
    const result = await page.evaluate(() => {
      const rect = (el: Element) => el.getBoundingClientRect();
      return {
        traits: [...document.querySelectorAll(".trait-cell")].map((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.querySelector(".trait-name")!);
          return {
            cell: rect(el).toJSON(),
            text: range.getBoundingClientRect().toJSON(),
          };
        }),
        columns: [...document.querySelectorAll(".weapon-head,.weapon-row")].map(
          (el) => [...el.children].slice(0, 5).map((x) => rect(x).x),
        ),
      };
    });
    expect(new Set(result.traits.map((x) => Math.round(x.cell.y))).size).toBe(
      1,
    );
    for (const t of result.traits) {
      expect(t.text.left).toBeGreaterThanOrEqual(t.cell.left);
      expect(t.text.right).toBeLessThanOrEqual(t.cell.right);
    }
    for (const row of result.columns.slice(1))
      row.forEach((v, i) =>
        expect(Math.abs(v - result.columns[0][i])).toBeLessThan(1),
      );
  }
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  const columns = await page.evaluate(() =>
    [...document.querySelectorAll(".inventory-group")].map((g) =>
      [
        ...g.querySelectorAll(
          ":scope > .inventory-head,:scope > .inventory-row",
        ),
      ].map((el) =>
        [...el.children].slice(0, 4).map((x) => x.getBoundingClientRect().x),
      ),
    ),
  );
  for (const table of columns)
    for (const row of table.slice(1))
      row.forEach((v, i) => expect(Math.abs(v - table[0][i])).toBeLessThan(1));
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  await page.setViewportSize({ width: 320, height: 900 });
  const values = await page
    .locator(".trait-cell .trait-value")
    .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().y));
  expect(Math.abs(values[4] - values[5])).toBeLessThan(1);
});

test("POL: ручной капитал не требует повторного броска", async ({ page }) => {
  const c = rich();
  c.generation.capitalRoll = null;
  c.money = { gold: 0, silver: 2, bronze: 0 };
  await load(page, c);
  await expect(
    page.getByRole("button", { name: "Купить Кинжал", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Купить Кинжал", exact: true })
    .click();
  const state = await saved(page);
  expect(state.generation.capitalRoll).toBeNull();
  expect(state.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
  await expect(page.locator('[data-good="dagger"] .shop-count')).toHaveText(
    "1",
  );
});
