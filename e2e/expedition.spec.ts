import {
  importCharacter,
  savedCharacter as saved,
  waitForSaved,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { person } from "../tests/helpers";
import { setCreationStage } from "../src/engine/character";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import type { Character } from "../src/model/character";
const fixture = (name: string) =>
  parseCharacterJson(
    readFileSync(new URL("../tests/fixtures/" + name, import.meta.url), "utf8"),
  ).character;
async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "control.json");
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
  expect(parseCharacterJson(exportCharacter(after)).character).toEqual(after);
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
test("VII Альберт: магические предметы без колдовства и Турмалин через общий список воздействий", async ({
  page,
}) => {
  const c = fixture("albert-v3.json");
  await load(page, c);
  // No arts — no Magic tab; effects are recorded on the main sheet only.
  await expect(
    page.getByRole("button", { name: "Магия", exact: true }),
  ).toHaveCount(0);
  const bell = c.items.find((x) => x.name === "Колокольчики")!,
    tour = c.items.find((x) => x.name === "Турмалин")!;
  await inventory(page);
  const bellRow = page.locator(`[data-item="${bell.id}"]`);
  await bellRow
    .getByRole("button", { name: "Подробнее: Колокольчики", exact: true })
    .click();
  const bc = page.locator(`[data-magic-item="${bell.id}"]`);
  await expect(bc).toBeVisible();
  await bc.getByRole("button", { name: "Снять", exact: true }).click();
  await bc.getByRole("button", { name: "Носить амулет", exact: true }).click();
  await expect(bc).toContainText(
    "+2 к БЗ против физических атак существ, владеющих магией",
  );
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  await expect(
    page.getByLabel("Атакующее существо владеет магией", { exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".defense-value")).toContainText("БЗ +2");
  await page.locator(".checks > summary").click();
  // Прибавка к спасброскам против Чар показана один раз и со своим источником.
  const charm = page.locator('tr[data-save="magic"]');
  await expect(charm.locator("td").last()).toHaveText("+1 · Колокольчики");
  await expect(page.locator(".checks").getByText("Против Чар")).toHaveCount(1);
  await expect(page.locator("main [data-magic-item]")).toHaveCount(0);
  // Турмалин stays a full card in inventory; its reference property has no
  // active-mode selector, because it changes no game values.
  await inventory(page);
  const tourRow = page.locator(`[data-item="${tour.id}"]`);
  await tourRow
    .getByRole("button", { name: "Подробнее: Турмалин", exact: true })
    .click();
  const tc = page.locator(`[data-magic-item="${tour.id}"]`);
  await expect(tc).toBeVisible();
  await expect(tc).toContainText("На три раунда поглощает весь свет");
  await expect(
    tc.getByLabel("Активное свойство предмета", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const draft = page.locator(".active-effect-draft");
  await draft
    .getByLabel("Название воздействия", { exact: true })
    .fill("Турмалин · Поглощение света");
  await draft.getByLabel("Цель", { exact: true }).fill("Вокруг Альберта");
  await draft
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  await waitForSaved(page);
  await page.reload();
  expect(
    (await saved(page)).items.find((x) => x.id === tour.id)?.magic.activeMode,
  ).toBe("");
  expect((await saved(page)).magic.arts).toHaveLength(0);
  expect((await saved(page)).magic.effects).toHaveLength(1);
  const record = page.locator("[data-effect]");
  await expect(record).toContainText("Турмалин · Поглощение света");
  await expect(record).toContainText("Цель: Вокруг Альберта");
});
test("VII магусс: старая подготовка не исполняется, воздействие ведётся вручную", async ({
  page,
}) => {
  await load(page, fixture("maguss-v3.json"));
  await expect(
    page.getByText("Уточнить старую подготовку · решение Рефери", {
      exact: true,
    }),
  ).toHaveCount(0);
  const magicTab = page.getByRole("button", { name: "Магия", exact: true });
  await expect(magicTab).toBeVisible();
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const draft = page.locator(".active-effect-draft");
  await draft
    .getByLabel("Название воздействия", { exact: true })
    .fill("Зрение Мага");
  await draft
    .getByLabel("Сведения: условия, срок, поддержание и напоминания", {
      exact: true,
    })
    .fill("Осталось 25 минут; окончание отмечается вручную.");
  await draft
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  await waitForSaved(page);
  await page.reload();
  const record = page.locator("[data-effect]");
  await expect(record).toContainText("Зрение Мага");
  await expect(record).toContainText("Осталось 25 минут");
  const stored = await saved(page);
  expect(stored.magic.effects[0]).toMatchObject({
    name: "Зрение Мага",
    active: true,
  });
  expect(stored.magic.effects[0].notes).toBe(
    "Осталось 25 минут; окончание отмечается вручную.",
  );
  await magicTab.click();
  await expect(page.locator("main [data-effect]")).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: "Действующие воздействия",
      exact: true,
    }),
  ).toHaveCount(0);
  await expect(
    page.getByText("Уточнить старую подготовку · решение Рефери", {
      exact: true,
    }),
  ).toHaveCount(0);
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
