import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { person } from "../tests/helpers";
import { setCreationStage } from "../src/engine/character";
import { exportCharacter, importJson, STORAGE_KEY } from "../src/storage";
import type { Character } from "../src/model/character";
const fixture = (name: string) =>
  importJson(
    readFileSync(new URL("../tests/fixtures/" + name, import.meta.url), "utf8"),
  ).characters[0];
async function load(page: Page, c: Character) {
  await page.goto("./");
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "control.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportCharacter(c)),
  });
}
async function saved(page: Page): Promise<Character> {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  return page.evaluate((key) => {
    const r = JSON.parse(localStorage.getItem(key)!);
    return r.characters.find((c: Character) => c.id === r.activeId);
  }, STORAGE_KEY);
}
async function inventory(page: Page) {
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
}
const rich = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  setCreationStage(c, "equipment");
  return c;
};
test("VII Альберт: 80 стрел и 5 бурдюков показывают Нагрузку всей группы и каждой записи", async ({
  page,
}) => {
  await load(page, fixture("albert-v3.json"));
  await inventory(page);
  const arrows = page.locator('[data-stock="arrows"]'),
    skins = page.locator('[data-stock="waterskin"]');
  await expect(arrows.locator("> .item-load")).toHaveText("4");
  await expect(skins.locator("> .item-load")).toHaveText("5");
  await expect(skins).toContainText("5 бурдюков");
  await arrows.locator("> details > summary").click();
  for (const row of await arrows
    .locator('[data-catalog="arrows"] > .item-load')
    .all())
    await expect(row).toHaveText("1");
  await expect(
    page.locator(
      '[data-catalog="amulet:колокольчики"] > .item-load .load-note',
    ),
  ).toHaveAttribute("title", "Нагрузка не определена");
  await expect(
    page.locator(".item-load").getByText("—", { exact: true }).first(),
  ).toBeVisible();
});
test("VII Альберт: один атомарный перенос, прогноз, reload и JSON", async ({
  page,
}) => {
  const c = fixture("albert-v3.json");
  await load(page, c);
  await inventory(page);
  await page
    .getByRole("button", { name: "Выбрать несколько", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  for (const name of [
    "Стрелы, 20 шт. · 80",
    "Бурдюк на дневной запас человека, продаётся пустым · 5",
    "Шест, 3 м",
    "Спальный мешок",
    "Лом",
    "Молоток",
  ])
    await dialog
      .getByRole("checkbox", {
        name: new RegExp("^" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")),
      })
      .check();
  await dialog
    .getByLabel("Куда переложить выбранное")
    .selectOption(c.companions[0].id);
  await expect(dialog.locator("table")).toContainText("10/11");
  await expect(dialog.locator("table")).toContainText("23/24");
  await dialog
    .getByRole("button", { name: "Переложить выбранное", exact: true })
    .click();
  const after = await saved(page);
  expect(after.money).toEqual(c.money);
  expect(after.items.reduce((n, x) => n + x.paidBronze, 0)).toBe(
    c.items.reduce((n, x) => n + x.paidBronze, 0),
  );
  await page.reload();
  expect((await saved(page)).items).toEqual(after.items);
  expect(importJson(exportCharacter(after)).characters[0]).toEqual(after);
});
test("VII начальная закупка: место назначения сохраняется между поиском, фильтрами и массовой покупкой", async ({
  page,
}) => {
  await load(page, rich());
  await page
    .getByRole("button", { name: "Купить Пони / мул", exact: true })
    .click();
  const mule = (await saved(page)).companions[0].id;
  await page.getByLabel("Куда складывать покупки").selectOption(mule);
  await page.getByLabel("Поиск товара").fill("Бурдюк");
  await page
    .getByRole("button", {
      name: "Массовая закупка: Бурдюк на дневной запас человека, продаётся пустым",
      exact: true,
    })
    .click();
  await page.getByRole("dialog").getByRole("spinbutton").fill("5");
  await expect(page.getByRole("dialog")).toContainText("Пони / мул");
  await expect(page.getByRole("dialog")).toContainText("Останется денег");
  await page
    .getByRole("button", { name: "Купить комплекты", exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Стрелы");
  await page
    .getByRole("button", { name: "Купить Стрелы, 20 шт.", exact: true })
    .click();
  await expect(page.getByLabel("Куда складывать покупки")).toHaveValue(mule);
  const c = await saved(page);
  for (const x of c.items.filter((x) =>
    ["waterskin", "arrows"].includes(x.catalogId),
  )) {
    expect(x.location).toBe(mule);
    expect(x.equipped).toBe(false);
    expect(x.primary).toBe(false);
    expect(x.containerId ?? "").toBe("");
  }
});
test("VII массовая вода: весь запас на доступном носильщике, без изменения оплаты", async ({
  page,
}) => {
  const c = fixture("maguss-v3.json");
  await load(page, c);
  await inventory(page);
  const carrier = c.companions.find(
    (x) => x.id === c.items.find((x) => x.catalogId === "waterskin")?.location,
  )!;
  await page
    .locator(`[data-carrier="${carrier.id}"]`)
    .getByRole("button", { name: /^Груз ·/ })
    .click();
  const stock = page.locator('[data-stock="waterskin"]');
  await stock.getByRole("button", { name: "Вода", exact: true }).click();
  await page
    .getByRole("button", { name: "Наполнить все доступные", exact: true })
    .click();
  const after = await saved(page);
  expect(
    after.items
      .filter((x) => x.catalogId === "waterskin")
      .every((x) => x.waterLevel === 1),
  ).toBe(true);
  expect(after.money).toEqual(c.money);
  expect(after.items.reduce((n, x) => n + x.paidBronze, 0)).toBe(
    c.items.reduce((n, x) => n + x.paidBronze, 0),
  );
});
test("VII магусс: назначение упряжки из карточки транспорта", async ({
  page,
}) => {
  const c = fixture("maguss-v3.json");
  await load(page, c);
  await inventory(page);
  const cart = c.companions.find((x) => x.kind === "transport")!,
    mule = c.companions.find((x) => x.kind === "animal")!;
  const card = page.locator(`[data-carrier="${cart.id}"]`);
  await expect(card).toContainText("Не назначена упряжка");
  await card.getByRole("button", { name: "Запрячь", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByRole("checkbox", { name: mule.name, exact: true })
    .check();
  await page
    .getByRole("button", { name: "Назначить упряжку", exact: true })
    .click();
  expect(
    (await saved(page)).companions.find((x) => x.id === mule.id)?.draftFor,
  ).toBe(cart.id);
  await expect(card).toContainText(mule.name);
  await card.getByRole("button", { name: "Распрячь", exact: true }).click();
  expect(
    (await saved(page)).companions.find((x) => x.id === mule.id)?.draftFor,
  ).toBe("");
});
test("VII Альберт: магические предметы без колдовства, Колокольчики и три раунда Турмалина", async ({
  page,
}) => {
  const c = fixture("albert-v3.json");
  await load(page, c);
  const bell = c.items.find((x) => x.name === "Колокольчики")!,
    tour = c.items.find((x) => x.name === "Турмалин")!;
  const bc = page.locator(`[data-magic-item="${bell.id}"]`);
  await bc.getByRole("button", { name: "Снять", exact: true }).click();
  await bc.getByRole("button", { name: "Носить амулет", exact: true }).click();
  await expect(
    page.getByLabel("Атакующее существо владеет магией", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".defense-value")).toContainText("БЗ +2");
  await expect(bc).toContainText(
    "+2 к БЗ против физических атак существ, владеющих магией",
  );
  await page.locator(".checks > summary").click();
  await expect(
    page
      .locator(".memo-table--numeric tr")
      .filter({ hasText: "Против Чар" })
      .locator("td")
      .last(),
  ).toHaveText("+1");
  const tc = page.locator(`[data-magic-item="${tour.id}"]`);
  await tc.locator("summary").filter({ hasText: "Пробудить талисман" }).click();
  await expect(
    tc.getByRole("button", {
      name: "Пробудить · 1 раунд и 2 Напряжения",
      exact: true,
    }),
  ).toHaveCount(0);
  await tc.getByLabel("Цель", { exact: true }).fill("Вокруг Альберта");
  await tc
    .getByRole("button", { name: "Пробудить · 3 раунда", exact: true })
    .click();
  for (let i = 0; i < 3; i++)
    await page
      .getByRole("button", { name: "Завершить раунд подготовки", exact: true })
      .click();
  await expect(
    page
      .locator("section.section")
      .filter({
        has: page.getByRole("heading", {
          name: "Действующие воздействия",
          exact: true,
        }),
      }),
  ).toContainText(/осталось:?\s*3 раунда/i);
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  for (let i = 0; i < 3; i++) {
    const time = page
      .locator("section.section")
      .filter({
        has: page.getByRole("heading", {
          name: "Действующие воздействия",
          exact: true,
        }),
      })
      .locator("summary")
      .filter({ hasText: "Учёт игрового времени" });
    if (
      (await page
        .locator("section.section")
        .filter({
          has: page.getByRole("heading", {
            name: "Действующие воздействия",
            exact: true,
          }),
        })
        .locator("details")
        .last()
        .getAttribute("open")) === null
    )
      await time.click();
    await page
      .getByRole("button", { name: "Учесть игровой раунд", exact: true })
      .click();
  }
  expect(
    (await saved(page)).items.find((x) => x.id === tour.id)?.magic.activeMode,
  ).toBe("");
  expect((await saved(page)).magic.arts).toHaveLength(0);
});
test("VII магусс: завершённое Зрение Мага становится действующим после разрешения", async ({
  page,
}) => {
  await load(page, fixture("maguss-v3.json"));
  await page
    .getByText("Уточнить старую подготовку · решение Рефери", { exact: true })
    .click();
  await page
    .getByLabel("Основание: подтверждено обычное сотворение", { exact: true })
    .fill("Рефери подтверждает обычное Зрение Мага, осталось 25 минут");
  await page
    .getByLabel("Осталось времени по решению Рефери", { exact: true })
    .fill("25");
  await page
    .getByRole("button", {
      name: "Подтвердить старое обычное сотворение",
      exact: true,
    })
    .click();
  const effect = page.locator("[data-effect]");
  await expect(effect).toContainText("Ожидает разрешения результата");
  await effect
    .getByRole("button", { name: "Зафиксировать применение", exact: true })
    .click();
  await expect(effect).toContainText("25 минут");
  await page
    .locator("summary")
    .filter({ hasText: "Учёт игрового времени" })
    .click();
  await page
    .getByRole("button", { name: "Учесть игровую минуту", exact: true })
    .click();
  await expect(effect).toContainText("24 минуты");
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-effect]")).toContainText("24 минуты");
});
test("VII ручной ввод без причины сохраняет исторические броски отдельно", async ({
  page,
}) => {
  const c = rich();
  setCreationStage(c, "traits");
  c.generation.manualReason = "";
  c.generation.traitRolls.mind = [1, 2];
  await load(page, c);
  await page
    .locator("summary")
    .filter({ hasText: "Дополнительно: ручной ввод, броски и формулы" })
    .click();
  await page.getByLabel("Ум", { exact: true }).fill("10");
  await page
    .locator("summary")
    .filter({ hasText: "Первоначальные броски" })
    .click();
  await expect(page.locator(".trait-roll-history")).toContainText("1 + 2 = 3");
  await expect(page.locator(".trait-roll-history")).toContainText("10");
  await expect(
    page.getByText("Укажите основание ручного ввода по решению Рефери.", {
      exact: true,
    }),
  ).toHaveCount(0);
  expect((await saved(page)).generation.traitRolls.mind).toEqual([1, 2]);
});
test("VII отмена массового переноса сохраняет исходные данные", async ({
  page,
}) => {
  const c = fixture("albert-v3.json");
  await load(page, c);
  await inventory(page);
  const before = await saved(page);
  await page
    .getByRole("button", { name: "Выбрать несколько", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Выбрать всё в разделе", exact: true })
    .click();
  await page
    .getByLabel("Куда переложить выбранное")
    .selectOption(c.companions[0].id);
  await page.getByRole("button", { name: "Отмена", exact: true }).click();
  expect(await saved(page)).toEqual(before);
});
