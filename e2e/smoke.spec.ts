import { test, expect, type Page } from "@playwright/test";
import { importCharacter, savedCharacter } from "./helpers";
import { person } from "../tests/helpers";
import { setCreationStage } from "../src/engine/character";
import type { Character } from "../src/model/character";

/**
 * Дымовой набор в CI: ключевые пути создания, листа, имущества и вёрстки.
 * Полные e2e-сценарии в CI не запускаются; браузерные AC покрываются этим
 * набором с тегами @ac-* и дополнительно проверяются владельцем вручную.
 */
async function open(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "smoke.json");
}

test("дым: создание — капитал, поиск, покупка и скрытые кампанийные разделы @ac-gear-capital-gate @ac-gear-catalog-collapsed @ac-gear-catalog-all @ac-gear-creation-only @ac-gear-manual-mode @ac-stage-header", async ({
  page,
}) => {
  const c = person();
  c.mode = "creation";
  c.generation.manual = false;
  c.generation.manualReason = "";
  c.generation.capitalRoll = null;
  c.money = { gold: 5, silver: 0, bronze: 0 };
  setCreationStage(c, "equipment");
  await open(page, c);

  await expect(page.locator(".character-meta")).toContainText(
    "Создание персонажа · Снаряжение",
  );
  await expect(page.locator(".character-meta")).not.toContainText("шаг ");
  await expect(
    page.getByRole("button", { name: "4 Снаряжение", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Поиск товара", { exact: true })).toHaveCount(0);
  await page
    .getByRole("button", { name: "Определить начальный капитал", exact: true })
    .click();
  const search = page.getByLabel("Поиск товара", { exact: true });
  await expect(search).toBeVisible();
  await expect(
    page.getByText(
      "Введите название или выберите категорию, чтобы найти товар.",
      { exact: true },
    ),
  ).toBeVisible();
  await expect(page.locator(".shop-row")).toHaveCount(0);

  await expect(
    page.getByRole("button", { name: "Свой предмет", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Выбрать несколько", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".logistics-summary")).toHaveCount(0);

  await page
    .getByRole("group", { name: "Категории товаров" })
    .getByRole("button", { name: "Все", exact: true })
    .click();
  await expect(page.locator(".shop-row").first()).toBeVisible();

  await search.fill("Кинжал");
  await expect(page.locator('.shop-row[data-good="dagger"]')).toBeVisible();
  await expect(page.locator('.shop-row[data-good="torches"]')).toHaveCount(0);
  await page
    .getByRole("button", { name: "Купить Кинжал", exact: true })
    .click();
  expect(
    (await savedCharacter(page)).items.some((x) => x.catalogId === "dagger"),
  ).toBe(true);
  await expect(
    page.locator('.inventory-row[data-catalog="dagger"]'),
  ).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Отменить один комплект: Кинжал",
      exact: true,
    }),
  ).toBeVisible();
  // Первое оружие в создании сразу основное и экипированное: доступна пара
  // действий «Сделать основным/Убрать из основных» и «Надеть/Снять».
  await expect(
    page.getByRole("button", { name: "Убрать из основных", exact: true }),
  ).toBeVisible();
  await search.fill("Рубашка льняная");
  await page
    .getByRole("button", { name: "Купить Рубашка льняная", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Снять", exact: true }),
  ).toBeVisible();
  await search.fill("Дубина");
  await page
    .getByRole("button", { name: "Купить Дубина", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Сделать основным", exact: true }),
  ).toBeVisible();

  await search.fill("Бурдюк");
  await page.getByRole("button", { name: /^Купить Бурдюк/ }).click();
  const skin = page.locator('.inventory-row[data-catalog="waterskin"]');
  await expect(skin).toBeVisible();
  for (const name of [/^Вода$/, /^Выпить$/, /^Наполнить$/, /^Переложить/, /^Израсходовать/])
    await expect(page.getByRole("button", { name })).toHaveCount(0);
  await skin.getByRole("button", { name: /^Подробнее:/ }).click();
  await expect(
    skin.getByLabel("Местонахождение вещи", { exact: true }),
  ).toHaveCount(0);
  await expect(
    skin.getByRole("button", {
      name: "Отменить исходную покупку",
      exact: true,
    }),
  ).toBeVisible();

  // Ручной режим: монеты вводятся в кошельке, покупка доступна без броска.
  const manual = person();
  manual.mode = "creation";
  manual.generation.manual = true;
  manual.generation.manualReason = "Ручной ввод";
  manual.generation.capitalRoll = null;
  manual.money = { gold: 0, silver: 2, bronze: 0 };
  setCreationStage(manual, "equipment");
  await open(page, manual);
  await expect(page.getByLabel("Поиск товара", { exact: true })).toBeVisible();
  const wallet = page.locator("details.section.details").filter({
    has: page.locator("summary", { hasText: "Кошелёк" }),
  });
  await wallet.locator("summary").click();
  await expect(
    wallet.getByLabel("Серебряные монеты", { exact: true }),
  ).toBeEnabled();
  await page.getByLabel("Поиск товара", { exact: true }).fill("Кинжал");
  const buy = page.getByRole("button", {
    name: "Купить Кинжал",
    exact: true,
  });
  await expect(buy).toBeEnabled();
  await buy.click();
  const manualSaved = await savedCharacter(page);
  expect(manualSaved.money).toEqual({ gold: 0, silver: 0, bronze: 0 });
  expect(manualSaved.items.some((x) => x.catalogId === "dagger")).toBe(true);
});

test("дым: завершение создания открывает лист", async ({ page }) => {
  const c = person();
  setCreationStage(c, "review");
  c.money.gold = 10;
  c.generation.capitalRoll = [6, 6];
  await open(page, c);

  await page
    .getByRole("button", {
      name: "Завершить создание персонажа",
      exact: true,
    })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  expect((await savedCharacter(page)).mode).toBe("campaign");
});

test("дым: лист — состояние выше образования, сворачиваемые секции и воздействие @ac-sheet-state-first @ac-sheet-conditions-in-state @ac-sheet-conditions-collapsed @ac-effect-add-inline", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  await open(page, c);

  const state = page.getByRole("heading", {
    name: "Состояние",
    exact: true,
  });
  const education = page.getByRole("heading", {
    name: "Образование",
    exact: true,
  });
  await expect(state).toBeVisible();
  await expect(education).toBeVisible();
  const order = await page.evaluate(() => {
    const headings = [...document.querySelectorAll("main h2")];
    return (
      headings.findIndex((h) => h.textContent === "Состояние") <
      headings.findIndex((h) => h.textContent === "Образование")
    );
  });
  expect(order).toBe(true);

  const conditions = page
    .locator("summary")
    .filter({ hasText: "Особые состояния" });
  await expect(conditions).toContainText("Особые состояния · нет");
  await conditions.click();
  await page
    .getByLabel("Добавляемое состояние", { exact: true })
    .selectOption("injury");
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await expect(page.locator(".active-conditions")).toContainText("Увечье");
  await expect(page.locator(".active-conditions")).toContainText("Изменить");
  await expect(page.locator(".active-conditions")).toContainText("Завершить");
  await expect(conditions).toContainText("Особые состояния · 1");
  await page
    .getByRole("button", { name: "Изменить состояние: Увечье", exact: true })
    .click();
  await expect(page.locator("#special-conditions")).toHaveAttribute("open", "");
  const editName = page.getByLabel("Название состояния", { exact: true });
  await expect(editName).toBeFocused();
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  await expect(editName).toHaveCount(0);
  await expect(
    page.getByLabel("Добавляемое состояние", { exact: true }),
  ).toBeFocused();

  const fatigue = page.locator("summary").filter({ hasText: "Усталость" });
  await expect(fatigue).toContainText("Усталость · Отдохнувший");
  await fatigue.click();
  await page
    .getByLabel("Обычная физическая усталость", { exact: true })
    .selectOption("tired");
  await expect(fatigue).toContainText("Усталость · Утомлённый");

  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const name = page.getByLabel("Название воздействия", { exact: true });
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport();
  await name.fill("Дым");
  await page
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  await expect(page.locator("[data-effect]")).toContainText("Дым");
  await expect(page.locator(".active-effect-draft")).toHaveCount(0);
});

test("дым: имущество в кампании — свой предмет @ac-gear-campaign-unchanged", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  await open(page, c);

  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Выбрать несколько", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Свой предмет", exact: true }),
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
    .fill("Дымный ключ");
  await dialog
    .getByLabel("Свойства и основание добавления", { exact: true })
    .fill("Проверка дымового набора");
  await dialog
    .getByRole("button", {
      name: "Добавить предмет по решению Рефери",
      exact: true,
    })
    .click();
  await expect(page.locator(".inventory-row")).toContainText("Дымный ключ");
});

test("дым: вёрстка — закреплённые кнопки, 320 без прокрутки, мобильное образование @ac-gear-actions-sticky @ac-step-actions-320 @ac-education-mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const edu = person();
  edu.mode = "creation";
  edu.generation.manual = true;
  setCreationStage(edu, "education");
  await open(page, edu);
  await page.getByLabel("Поиск обучения").fill("Плавание");
  await page.getByRole("button", { name: /^Добавить:/ }).first().click();
  await expect(
    page.locator(".selected-courses .selected-course").first(),
  ).toBeVisible();
  await expect(page.locator(".strength-training")).toBeVisible();
  await expect(page.locator(".mobile-education-budget")).toBeVisible();
  expect(
    await page
      .locator(".mobile-selection-disclosure")
      .evaluate((el) => (el as HTMLDetailsElement).open),
  ).toBe(false);

  for (const stage of [
    "traits",
    "origin",
    "education",
    "equipment",
    "review",
  ] as const) {
    const c = person();
    c.mode = "creation";
    c.generation.manual = true;
    if (stage === "equipment") {
      c.generation.capitalRoll = [6, 6];
      c.money.gold = 10;
    }
    setCreationStage(c, stage);
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, c);
    if (stage === "equipment")
      await page
        .getByRole("group", { name: "Категории товаров" })
        .getByRole("button", { name: "Все", exact: true })
        .click();
    const actions = page.locator(".step-actions");
    await expect(actions).toBeInViewport();
    await expect(actions.getByRole("button").first()).toBeVisible();
    await expect(actions.getByRole("button").last()).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(actions).toBeInViewport();
    const lastElementAbove = () =>
      page.evaluate(() => {
        const bar = document.querySelector("main .step-actions");
        const prev = bar?.previousElementSibling;
        if (!bar || !prev) return true;
        return (
          prev.getBoundingClientRect().bottom <=
          bar.getBoundingClientRect().top + 1
        );
      });
    expect(await lastElementAbove()).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(actions).toBeInViewport();
    await page.setViewportSize({ width: 320, height: 900 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(actions).toBeInViewport();
    expect(await lastElementAbove()).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  }
});
