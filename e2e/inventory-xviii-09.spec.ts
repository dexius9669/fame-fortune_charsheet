import { importCharacter, importRaw, savedCharacter as saved } from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { person } from "../tests/helpers";
import { makeItem } from "../src/engine/equipment";
import { carrierLoads, inventoryLoad } from "../src/engine/equipment";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import type { Character } from "../src/model/character";

async function openInventory(page: Page) {
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
}
async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "porters-09.json");
}
/** Пустой лист Кампании: ни вещей, ни денег, ни спутников. */
const blank = (name = "Пустой лист") => {
  const c = person();
  c.mode = "campaign";
  c.identity.name = name;
  c.money = { gold: 0, silver: 0, bronze: 0 };
  return c;
};
const row = (page: Page, id: string) => page.locator(`[data-porter="${id}"]`);
const coinValue = (c: Character) =>
  c.money.gold * 20000 +
  c.money.silver * 200 +
  c.money.bronze +
  (c.coinPiles ?? []).reduce(
    (n, x) => n + x.coins.gold * 20000 + x.coins.silver * 200 + x.coins.bronze,
    0,
  ) +
  c.companions.reduce(
    (n, x) => n + x.coins.gold * 20000 + x.coins.silver * 200 + x.coins.bronze,
    0,
  );
const denominations = (c: Character) => ({
  money: { ...c.money },
  piles: (c.coinPiles ?? [])
    .map((x) => ({ ...x.coins }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  own: c.companions.map((x) => ({ ...x.coins })),
  total: coinValue(c),
});
const quantities = (c: Character) =>
  c.items
    .map(
      (x) => [x.catalogId, x.name, x.quantity, x.location, x.status] as const,
    )
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));

test("09 Илья на пустом листе: скорость 2, одна строка, без пустого раздела животных", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await load(page, blank());
  await openInventory(page);
  await page.getByLabel("Имя носильщика", { exact: true }).fill("Илья");
  await page
    .getByRole("button", { name: "Добавить носильщика", exact: true })
    .click();
  await expect(page.locator(".porter-row")).toHaveCount(1);
  const ilya = page.locator(".porter-row").first();
  await expect(ilya.locator(".porter-name")).toHaveText("Илья");
  await expect(ilya.locator(".porter-load")).toHaveText("Нагрузка 0");
  await expect(ilya).not.toContainText("0/0");
  await expect(ilya).not.toContainText("Перегрузка");
  await expect(page.locator(".carrier-card")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Животные и транспорт" }),
  ).toHaveCount(0);
  // Запись создаётся с видом companion и нулевыми параметрами.
  const next = await saved(page);
  expect(next.companions).toHaveLength(1);
  expect(next.companions[0]).toMatchObject({
    kind: "companion",
    name: "Илья",
    capacity: 0,
    speed: 0,
    roundSpeed: 0,
    feed: 0,
    water: 0,
    rider: false,
    passengers: 0,
    notes: "",
    presence: "party",
  });
  expect(next.companions[0].coins).toEqual({
    gold: 0,
    silver: 0,
    bronze: 0,
  });
  // Скорость отряда не падает с 2 до 0 гексов в день.
  expect(next.companions[0].speed).toBe(0);
  await page.locator(".logistics-summary > summary").click();
  await expect(page.locator(".logistics-summary")).toContainText(
    "Скорость отряда: 2 гекса в день",
  );
  // Одна строка: свёрнутая запись не содержит полей, редактор — 4 поля.
  await expect(ilya.locator("input, select, textarea")).toHaveCount(0);
  await expect(page.locator(".companion")).toHaveCount(0);
  await ilya.getByRole("button", { name: "Изменить", exact: true }).click();
  await expect(ilya.locator("input, select, textarea")).toHaveCount(4);
  await expect(
    page.getByLabel("Вместимость носильщика", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Присутствие носильщика", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Заметка носильщика", { exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});

test("09 прежний наставник с заметкой и всадником: заметка и ID целы, транспортная Нагрузка не применяется", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const c = blank("Наследство 08");
  const rope = makeItem("rope");
  rope.quantity = 2;
  rope.location = "mentor-legacy";
  c.items.push(rope);
  c.companions.push({
    id: "mentor-legacy",
    name: "Наставник Ольг",
    kind: "mentor",
    capacity: 0,
    speed: 0,
    roundSpeed: 0,
    feed: 5,
    water: 3,
    rider: true,
    passengers: 2,
    coins: { gold: 0, silver: 0, bronze: 0 },
    notes: "Условия найма: доля добычи",
    presence: "party",
  });
  await load(page, c);
  await openInventory(page);
  const mentor = row(page, "mentor-legacy");
  await expect(mentor).toBeVisible();
  await expect(mentor.locator(".porter-name")).toHaveText("Наставник Ольг");
  // Только собственные вещи: без 10 за всадника и без пассажиров.
  await expect(mentor.locator(".porter-load")).toHaveText("Нагрузка 2");
  await expect(page.locator(".carrier-card")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Животные и транспорт" }),
  ).toHaveCount(0);
  const savedPorters = await saved(page);
  expect(savedPorters.companions[0]).toMatchObject({
    id: "mentor-legacy",
    kind: "mentor",
    rider: true,
    passengers: 2,
    notes: "Условия найма: доля добычи",
  });
  expect(carrierLoads(savedPorters)[0]).toMatchObject({
    load: 2,
    riderLoad: 0,
    rank: 0,
    capacityKnown: false,
  });
  await page.locator(".logistics-summary > summary").click();
  await expect(page.locator(".logistics-summary")).toContainText(
    "Скорость отряда: 2 гекса в день",
  );
  await expect(page.locator(".logistics-summary")).not.toContainText(
    "Наставник Ольг",
  );
  await mentor.getByRole("button", { name: "Изменить", exact: true }).click();
  await expect(
    page.getByLabel("Заметка носильщика", { exact: true }),
  ).toHaveValue("Условия найма: доля добычи");
  // Экспорт с импортом сохраняет прежние значения JSON и Нагрузку.
  const round = parseCharacterJson(
    exportCharacter(await saved(page)),
  ).character;
  expect(round.companions[0]).toMatchObject({
    id: "mentor-legacy",
    kind: "mentor",
    rider: true,
    passengers: 2,
    feed: 5,
    water: 3,
    notes: "Условия найма: доля добычи",
  });
  expect(carrierLoads(round)[0].load).toBe(2);
  expect(errors).toEqual([]);
});

test("09 вещь и 201 монета: Нагрузка 2 у монет, переименование, reload и удаление без выручки", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const c = blank("Кошелёк 201");
  c.money.bronze = 201;
  const rope = makeItem("rope");
  rope.quantity = 1;
  rope.location = "self";
  c.items.push(rope);
  await load(page, c);
  await openInventory(page);
  await page.getByLabel("Имя носильщика", { exact: true }).fill("Илья");
  await page
    .getByRole("button", { name: "Добавить носильщика", exact: true })
    .click();
  const ilyaId = (await saved(page)).companions[0].id;
  const ilya = row(page, ilyaId);
  // Вещь через существующий перенос.
  await page
    .locator('[data-catalog="rope"]')
    .getByRole("button", { name: "Переложить: Верёвка, 10 м", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Илья: Нагрузка 1");
  await expect(dialog).not.toContainText("/0");
  await dialog.getByRole("button", { name: /^Илья/ }).click();
  // 201 монета через существующий кошелёк.
  const wallet = page
    .locator("details.section.details")
    .filter({ hasText: "Кошелёк" });
  await wallet.locator("> summary").click();
  await wallet.getByText("Переложить часть монет", { exact: true }).click();
  await wallet.getByLabel("Кому передать монеты").selectOption(ilyaId);
  await wallet.getByLabel("Количество передаваемых монет").fill("201");
  await wallet
    .getByRole("button", { name: "Переложить монеты", exact: true })
    .click();
  const moved = await saved(page);
  expect(moved.money.bronze).toBe(0);
  expect(moved.companions[0].coins.bronze).toBe(201);
  expect(moved.items.find((x) => x.id === rope.id)!.location).toBe(ilyaId);
  // Один результат: вещь 1 + монеты ceil(201/200)=2.
  expect(carrierLoads(moved)[0].load).toBe(3);
  expect(inventoryLoad(moved, ilyaId).load).toBe(3);
  await expect(ilya.locator(".porter-load")).toHaveText("Нагрузка 3");
  // Просмотр груза.
  await ilya.getByRole("button", { name: "Груз · 3", exact: true }).click();
  await expect(ilya.locator(".porter-cargo")).toContainText("Верёвка");
  // Переименование и заметка.
  await ilya.getByRole("button", { name: "Изменить", exact: true }).click();
  await ilya.getByLabel("Имя", { exact: true }).fill("Илья-старший");
  await ilya
    .getByLabel("Заметка носильщика", { exact: true })
    .fill("Несёт верёвку и монеты");
  await expect
    .poll(async () => {
      const current = await saved(page);
      return [current.companions[0]?.name, current.companions[0]?.notes];
    })
    .toEqual(["Илья-старший", "Несёт верёвку и монеты"]);
  const renamed = await saved(page);
  expect(renamed.companions[0]).toMatchObject({
    id: ilyaId,
    kind: "companion",
  });
  expect(renamed.items.find((x) => x.id === rope.id)!.location).toBe(ilyaId);
  // Связи после перезагрузки.
  await page.reload();
  await openInventory(page);
  const reloaded = row(page, ilyaId);
  await expect(reloaded.locator(".porter-name")).toHaveText("Илья-старший");
  await expect(reloaded.locator(".porter-load")).toHaveText("Нагрузка 3");
  const afterReload = await saved(page);
  expect(afterReload.items.find((x) => x.id === rope.id)!.location).toBe(
    ilyaId,
  );
  expect(afterReload.companions[0].coins.bronze).toBe(201);
  // Удаление: существующий перенос с выбором назначения, без цены продажи.
  const beforeDelete = await saved(page);
  const coinsBefore = denominations(beforeDelete);
  const quantitiesBefore = quantities(beforeDelete);
  expect(quantitiesBefore).toHaveLength(1);
  await reloaded
    .getByRole("button", { name: "Удалить носильщика", exact: true })
    .click();
  const removal = page.getByRole("dialog");
  await expect(removal).toContainText("Судьба груза носильщика");
  await expect(removal).not.toContainText("Фактически получено бронзовых");
  await expect(removal).not.toContainText("отменить исходную покупку");
  await removal.getByLabel("Куда переместить груз").selectOption("stashed");
  await removal
    .getByRole("button", {
      name: "Переместить груз и удалить носильщика",
      exact: true,
    })
    .click();
  await expect(page.locator(".porter-row")).toHaveCount(0);
  const afterDelete = await saved(page);
  expect(afterDelete.companions).toHaveLength(0);
  // Никакой выручки: кошелёк Персонажа не изменился.
  expect(afterDelete.money).toEqual(beforeDelete.money);
  expect(coinValue(afterDelete)).toBe(coinsBefore.total);
  // Вещь перенесена, свои монеты носильщика и отдельные стопки — на новом месте.
  expect(afterDelete.items.find((x) => x.id === rope.id)!.location).toBe(
    "stashed",
  );
  expect(
    (afterDelete.coinPiles ?? []).some(
      (x) => x.location === "stashed" && x.coins.bronze === 201,
    ),
  ).toBe(true);
  expect(inventoryLoad(afterDelete, "stashed").load).toBe(3);
  // Экспорт с импортом: количества и номиналы совпадают.
  const exported = exportCharacter(afterDelete);
  const round = parseCharacterJson(exported).character;
  expect(quantities(round)).toEqual(quantities(afterDelete));
  expect(denominations(round)).toEqual(denominations(afterDelete));
  await importRaw(page, exported, "porters-09-export.json");
  await expect(page.locator(".character-bar")).toBeVisible();
  const reimported = await saved(page);
  expect(quantities(reimported)).toEqual(quantities(afterDelete));
  expect(denominations(reimported)).toEqual(denominations(afterDelete));
  expect(errors).toEqual([]);
});

test("09 удаление пустого носильщика — одно подтверждение; отмена не меняет лист", async ({
  page,
}) => {
  await load(page, blank("Удаление"));
  await openInventory(page);
  await page.getByLabel("Имя носильщика", { exact: true }).fill("Илья");
  await page
    .getByRole("button", { name: "Добавить носильщика", exact: true })
    .click();
  const id = (await saved(page)).companions[0].id;
  const ilya = row(page, id);
  await ilya
    .getByRole("button", { name: "Удалить носильщика", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Удалить носильщика?");
  await expect(dialog).not.toContainText("Куда переместить груз");
  await dialog.getByLabel("Закрыть диалог").click();
  expect((await saved(page)).companions).toHaveLength(1);
  await expect(ilya).toBeVisible();
  await ilya
    .getByRole("button", { name: "Удалить носильщика", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Удалить носильщика", exact: true })
    .click();
  await expect(page.locator(".porter-row")).toHaveCount(0);
  expect((await saved(page)).companions).toHaveLength(0);
});

test("09 клавиатура и ширины 320/390/1280 без горизонтальной прокрутки", async ({
  page,
}) => {
  const c = blank("Ширины");
  const rope = makeItem("rope");
  rope.quantity = 2;
  rope.location = "self";
  c.items.push(rope);
  await load(page, c);
  await openInventory(page);
  // Клавиатура: поле имени -> Tab -> Добавить -> Enter.
  const name = page.getByLabel("Имя носильщика", { exact: true });
  await name.focus();
  await page.keyboard.type("Илья");
  await page.keyboard.press("Tab");
  await expect(
    page.getByRole("button", { name: "Добавить носильщика", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  const id = (await saved(page)).companions[0].id;
  const ilya = row(page, id);
  await expect(ilya).toHaveCount(1);
  // Клавиатура: Изменить -> Enter, вместимость с клавиатуры.
  await ilya.getByRole("button", { name: "Изменить", exact: true }).focus();
  await page.keyboard.press("Enter");
  const capacity = page.getByLabel("Вместимость носильщика", {
    exact: true,
  });
  await expect(capacity).toBeVisible();
  await capacity.focus();
  await page.keyboard.type("12");
  await page.keyboard.press("Enter");
  await expect(ilya.locator(".porter-load")).toHaveText("Нагрузка 0/12");
  expect((await saved(page)).companions[0].capacity).toBe(12);
  // Клавиатура: Груз -> Enter открывает просмотр.
  const cargo = ilya.getByRole("button", { name: "Груз · 0", exact: true });
  await cargo.focus();
  await page.keyboard.press("Enter");
  await expect(ilya.locator(".porter-cargo")).toBeVisible();
  // Ширины: 320 без переполнения, 390 и 1280 — те же одна строка и действия.
  for (const width of [320, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(page.locator(".porter-row")).toHaveCount(1);
    await expect(ilya.locator(".porter-line")).toHaveCount(1);
    await expect(page.locator(".carrier-card")).toHaveCount(0);
    await expect(
      ilya.getByRole("button", { name: "Груз · 0", exact: true }),
    ).toBeVisible();
    await expect(
      ilya.getByRole("button", { name: "Удалить носильщика", exact: true }),
    ).toBeVisible();
  }
});
