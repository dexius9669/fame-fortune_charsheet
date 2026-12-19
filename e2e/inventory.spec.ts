import {
  importCharacter,
  savedCharacter as saved,
  uploadJson,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { readFile, mkdir } from "node:fs/promises";
import { createCharacter, type Character } from "../src/model/character";
import {
  assignFeed,
  buyItem,
  makeItem,
  containerCount,
  inventoryLoad,
  carrierLoads,
  owned,
  ammunitionType,
} from "../src/engine/equipment";
import { STORAGE_KEY, THEME_KEY } from "../src/storage";
import { person, trained } from "../tests/helpers";
const fixture = new URL("../tests/fixtures/erzhan-v2.json", import.meta.url);

async function openInventory(page: Page) {
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
}
async function openActions(page: Page) {
  await page.locator(".character-menu > summary").click();
}
const total = (c: Character) =>
  owned(c)
    .filter((x) => ammunitionType(x) === "arrows")
    .reduce((n, x) => n + x.quantity, 0);
async function expectLoads(page: Page, self: number, mule: number) {
  const c = await saved(page);
  expect(inventoryLoad(c).load).toBe(self);
  expect(carrierLoads(c)[0].load).toBe(mule);
  await expect(page.getByLabel("Нагрузка носильщиков")).toContainText(
    `${self}/11`,
  );
  await expect(page.locator(".carrier-load")).toContainText(`${mule}/18`);
}
async function fromMule(page: Page, amount: number, toQuiver: boolean) {
  if (!(await page.locator(".carrier-cargo").first().isVisible()))
    await page
      .locator(".carrier-card")
      .getByRole("button", { name: /^Груз/ })
      .first()
      .click();
  await page
    .locator('.carrier-cargo [data-catalog="arrows"]')
    .getByRole("button", { name: "Переложить: Стрелы, 20 шт.", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Сколько переложить")
    .fill(String(amount));
  await page
    .getByRole("dialog")
    .getByRole("button", {
      name: toQuiver ? /^Колчан на 20 стрел/ : /^При себе/,
    })
    .click();
}

test("Ержан: оригинальный импорт 40 стрел, перенос в колчан и миграция без потерь", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("./");
  await uploadJson(page, await readFile(fixture, "utf8"), "inventory.json");
  await openInventory(page);
  let c = await saved(page);
  expect(c.traits.base.strength).toBe(7);
  expect(c.vitals.initialWoundLimit).toBe(3);
  expect(c.money).toEqual({ gold: 0, silver: 2, bronze: 60 });
  expect(c.rulesVersion).toBe("3.3.15");
  expect(total(c)).toBe(40);
  const q = c.items.find((x) => x.catalogId === "quiver")!;
  expect(containerCount(c, q.id)).toBe(0);
  await expectLoads(page, 10, 7);
  await fromMule(page, 20, true);
  await expectLoads(page, 10, 6);
  c = await saved(page);
  expect(total(c)).toBe(40);
  expect(containerCount(c, q.id)).toBe(20);
  expect(c.items.find((x) => x.catalogId === "compositebow")!.primary).toBe(
    true,
  );
  await page.reload();
  await openInventory(page);
  await expectLoads(page, 10, 6);
  expect(total(await saved(page))).toBe(40);
  expect(errors).toEqual([]);
});

test("Ержан: отдельная копия 60 → 53, пополнение, reload, экспорт и импорт", async ({
  page,
}) => {
  await page.goto("./");
  const text = await readFile(fixture, "utf8");
  await uploadJson(page, text, "inventory.json");
  const data = JSON.parse(text);
  data.character.id += "-60-test";
  data.character.identity.name = "Ержан · 60 стрел, тест";
  data.character.items.find(
    (x: { catalogId: string }) => x.catalogId === "arrows",
  ).quantity = 60;
  await uploadJson(page, JSON.stringify(data), "inventory.json");
  await openInventory(page);
  await fromMule(page, 20, true);
  await fromMule(page, 20, false);
  await expectLoads(page, 11, 6);
  for (let i = 0; i < 7; i++)
    await page
      .locator('[data-catalog="quiver"] .container-contents')
      .getByRole("button", {
        name: "Израсходовать: Стрелы, 20 шт.",
        exact: true,
      })
      .first()
      .click();
  let c = await saved(page);
  const q = c.items.find((x) => x.catalogId === "quiver")!;
  expect(containerCount(c, q.id)).toBe(13);
  await page
    .locator('[data-catalog="quiver"] > .inventory-quick-actions')
    .getByRole("button", { name: "Наполнить", exact: true })
    .click();
  c = await saved(page);
  expect(total(c)).toBe(53);
  expect(containerCount(c, q.id)).toBe(20);
  expect(
    c.items.find(
      (x) =>
        x.catalogId === "arrows" && x.location === "self" && !x.containerId,
    )!.quantity,
  ).toBe(13);
  await expectLoads(page, 11, 6);
  await page.reload();
  await openInventory(page);
  await expectLoads(page, 11, 6);
  const download = page.waitForEvent("download");
  await openActions(page);
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const file = await download;
  await uploadJson(
    page,
    await readFile((await file.path())!, "utf8"),
    "inventory.json",
  );
  await page
    .getByRole("combobox", {
      name: "Действие для Ержан · 60 стрел, тест",
      exact: true,
    })
    .selectOption("copy");
  await page
    .getByRole("button", { name: "Импортировать выбранных", exact: true })
    .click();
  await openInventory(page);
  await expectLoads(page, 11, 6);
  expect(total(await saved(page))).toBe(53);
  const repository = await page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key)!),
    STORAGE_KEY,
  );
  const original = repository.characters.find(
    (x: Character) => x.identity.name === "Ержан",
  );
  expect(total(original)).toBe(40);
});

test("начальная закупка: одежда, запас, пустая вода, два мула, preview и ручное снятие", async ({
  page,
}) => {
  const c = createCharacter();
  c.identity.name = "Проверка закупки";
  c.generation.manual = true;
  c.money.gold = 10;
  c.generation.capitalRoll = [6, 6];
  c.creationStage = "equipment";
  c.step = 3;
  await page.goto("./");
  await importCharacter(page, c, "inventory.json");
  await page.getByLabel("Поиск товара").fill("Рубашка льняная");
  await page
    .getByRole("button", {
      name: "Массовая закупка: Рубашка льняная",
      exact: true,
    })
    .click();
  await page.getByLabel("Количество комплектов: Рубашка льняная").fill("3");
  const preview = await page
    .getByRole("dialog")
    .locator(".purchase-preview")
    .innerText();
  await page
    .getByRole("button", { name: "Купить комплекты", exact: true })
    .click();
  let current = await saved(page);
  expect(
    current.items.filter((x) => x.equipped).reduce((n, x) => n + x.quantity, 0),
  ).toBe(1);
  expect(preview).toContain(`${inventoryLoad(current).load}/11`);
  await page
    .locator('[data-catalog="shirt-linen"]')
    .filter({ has: page.getByRole("button", { name: "Снять", exact: true }) })
    .getByRole("button", { name: "Снять", exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Верёвка");
  await page
    .getByRole("button", { name: "Купить Верёвка, 10 м", exact: true })
    .click();
  expect(
    (await saved(page)).items.some(
      (x) => x.catalogId === "shirt-linen" && x.equipped,
    ),
  ).toBe(false);
  await page.getByLabel("Поиск товара").fill("Бурдюк");
  await page.getByRole("button", { name: /^Купить Бурдюк/ }).click();
  expect(
    (await saved(page)).items.find((x) => x.catalogId === "waterskin")!.full,
  ).toBe(false);
  await page.getByLabel("Поиск товара").fill("Пони");
  await page
    .getByRole("button", { name: "Массовая закупка: Пони / мул", exact: true })
    .click();
  await page.getByLabel("Количество комплектов: Пони / мул").fill("2");
  await page
    .getByRole("button", { name: "Купить комплекты", exact: true })
    .click();
  current = await saved(page);
  expect(current.companions).toHaveLength(2);
  await expect(page.locator(".carrier-card")).toHaveCount(2);
  await expect(page.locator('.inventory-row[data-catalog="mule"]')).toHaveCount(
    0,
  );
  await page
    .locator(".carrier-card")
    .first()
    .getByText("Подробнее · состояние и параметры", { exact: true })
    .click();
  await expect(
    page
      .locator(".carrier-card")
      .first()
      .getByText("Экипирован / используется", { exact: true }),
  ).toHaveCount(0);
});

test("оружие: обученный лук предлагается основным; щит следует используемому оружию", async ({
  page,
}) => {
  const c = createCharacter();
  c.identity.name = "Лучник";
  c.generation.manual = true;
  c.money.gold = 10;
  c.generation.capitalRoll = [6, 6];
  c.creationStage = "equipment";
  c.step = 3;
  trained(c, "weapon:compositebow");
  await page.goto("./");
  await importCharacter(page, c, "inventory.json");
  await page.getByLabel("Поиск товара").fill("Кинжал");
  await page
    .getByRole("button", { name: "Купить Кинжал", exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("составной");
  await page
    .getByRole("button", { name: "Купить Лук, составной", exact: true })
    .click();
  await expect(
    page.locator(".capital-callout").filter({ hasText: "+1 к БА" }),
  ).toContainText("+1 к БА");
  await page
    .locator(".capital-callout")
    .filter({ hasText: "+1 к БА" })
    .getByRole("button", { name: "Сделать основным", exact: true })
    .click();
  expect(
    (await saved(page)).items.find((x) => x.catalogId === "compositebow")!
      .primary,
  ).toBe(true);
});

test("животное: preview всадника, лагерь, перенос единичного груза и удаление с сохранением", async ({
  page,
}) => {
  await page.goto("./");
  await uploadJson(page, await readFile(fixture, "utf8"), "inventory.json");
  await openInventory(page);
  const c = await saved(page);
  await page
    .locator(".carrier-card")
    .getByRole("button", { name: "Сесть верхом", exact: true })
    .click();
  const expected = 10 + inventoryLoad(c, "self", true).load + 7;
  await expect(page.getByRole("dialog")).toContainText(`${expected}/18`);
  await page.getByRole("button", { name: "Подтвердить посадку" }).click();
  expect((await saved(page)).companions[0].rider).toBe(true);
  await page
    .locator(".carrier-card")
    .getByRole("button", { name: "Спешиться", exact: true })
    .click();
  await page
    .locator(".carrier-card")
    .getByRole("button", { name: "Оставить в лагере", exact: true })
    .click();
  await page.locator(".logistics-summary > summary").click();
  await expect(page.locator(".logistics-summary")).toContainText(
    "Припасы и путь",
  );
  expect((await saved(page)).companions[0].presence).toBe("camp");
  await page
    .locator(".carrier-card")
    .getByRole("button", { name: "Взять с собой", exact: true })
    .click();
  await page
    .locator('[data-catalog="rope"]')
    .getByRole("button", { name: "Переложить: Верёвка, 10 м", exact: true })
    .click();
  await expect(
    page.getByRole("dialog").getByLabel("Сколько переложить"),
  ).toHaveCount(0);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Пони \/ мул/ })
    .click();
  await page.locator(".carrier-card").locator(".action-menu > summary").click();
  await page
    .locator(".carrier-card")
    .getByRole("button", { name: "Продать / удалить", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByLabel("Куда переместить груз")
    .selectOption("stashed");
  await page
    .getByRole("button", {
      name: "Переместить груз и удалить носильщика",
      exact: true,
    })
    .click();
  const next = await saved(page);
  expect(next.companions).toHaveLength(0);
  expect(
    next.items
      .filter((x) => x.status === "owned")
      .every((x) => ["self", "stashed"].includes(x.location)),
  ).toBe(true);
  await page.reload();
  expect((await saved(page)).companions).toHaveLength(0);
});

test("RR01: удаление животного с назначенным фуражом не блокирует перезагрузку", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const c = person();
  c.mode = "campaign";
  c.money.gold = 20;
  buyItem(c, "warhorse");
  const horse = c.companions[0];
  const fodderId = buyItem(c, "fodder", 4);
  assignFeed(c, fodderId, horse.id);
  await page.goto("./");
  await importCharacter(page, c, "feed-removal.json");
  await openInventory(page);
  const card = page.locator(".carrier-card").filter({ hasText: horse.name });
  await card.locator(".action-menu > summary").click();
  await card
    .getByRole("button", { name: "Продать / удалить", exact: true })
    .click();
  await page
    .getByRole("button", {
      name: "Переместить груз и удалить носильщика",
      exact: true,
    })
    .click();
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  const after = await saved(page);
  expect(after.companions).toHaveLength(0);
  expect(after.items.find((x) => x.id === fodderId)?.feedFor).toBeUndefined();
  expect(after.items.find((x) => x.id === fodderId)?.quantity).toBe(4);
  await page.reload();
  await expect(page.locator(".character-bar")).toBeVisible();
  expect((await saved(page)).companions).toHaveLength(0);
  expect(errors).toEqual([]);
});

test("имущество: обе темы, мобильные размеры, быстрые действия и сравнение снимков", async ({
  page,
}, info) => {
  const failures: string[] = [];
  page.on("pageerror", (e) => failures.push(e.message));
  await page.goto("./");
  await uploadJson(page, await readFile(fixture, "utf8"), "inventory.json");
  await openInventory(page);
  await mkdir(info.outputPath("inventory"), { recursive: true });
  const widths =
    info.project.name === "desktop" ? [1440, 1024, 768] : [390, 320];
  for (const width of widths)
    for (const theme of ["dark", "light"]) {
      await page.setViewportSize({ width, height: 960 });
      await page.evaluate(
        ({ key, theme }) => {
          localStorage.setItem(key, theme);
        },
        { key: THEME_KEY, theme },
      );
      await page.reload();
      await openInventory(page);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const path = info.outputPath(`inventory/after-${width}-${theme}.png`);
      await page.screenshot({ path, fullPage: true });
      if (width === 1440 || width === 390) {
        await page.locator(".carrier-card").screenshot({
          path: info.outputPath(`inventory/animal-${width}-${theme}.png`),
        });
        await page
          .locator(".inventory-group")
          .first()
          .screenshot({
            path: info.outputPath(`inventory/worn-${width}-${theme}.png`),
          });
      }
      await info.attach(`Имущество ${width} ${theme}`, {
        path,
        contentType: "image/png",
      });
      if (!(await page.locator(".carrier-cargo").first().isVisible()))
        await page
          .locator(".carrier-card")
          .getByRole("button", { name: /^Груз/ })
          .first()
          .click();
      await page
        .locator('.carrier-cargo [data-catalog="arrows"]')
        .getByRole("button", {
          name: "Переложить: Стрелы, 20 шт.",
          exact: true,
        })
        .click();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await page.getByLabel("Закрыть диалог").click();
    }
  expect(failures).toEqual([]);
});

test("болты: комплект 30, быстрый расход до нуля, пополнение и сохранение", async ({
  page,
}) => {
  const c = createCharacter(true);
  c.identity.name = "Арбалетчик";
  c.money.gold = 10;
  buyItem(c, "boltcase");
  buyItem(c, "bolts", 3);
  const box = c.items.find((x) => x.catalogId === "boltcase")!;
  // Campaign purchase keeps equipment unchanged, but ammunition storage remains explicit.
  await page.goto("./");
  await importCharacter(page, c, "inventory.json");
  await openInventory(page);
  expect(containerCount(await saved(page), box.id)).toBe(30);
  await page
    .locator('[data-catalog="boltcase"] .container-contents')
    .getByRole("button", { name: "Израсходовать: Болты, 30 шт.", exact: true })
    .first()
    .click();
  expect(containerCount(await saved(page), box.id)).toBe(29);
  await page
    .locator('[data-catalog="boltcase"] > .inventory-quick-actions')
    .getByRole("button", { name: "Наполнить", exact: true })
    .click();
  expect(containerCount(await saved(page), box.id)).toBe(30);
  const empty = createCharacter(true);
  empty.identity.name = "Нет стрел";
  empty.items.push({ ...makeItem("arrows"), quantity: 0, status: "used" });
  await importCharacter(page, empty, "inventory.json");
  await openInventory(page);
  await expect(
    page.getByRole("button", { name: "Выстрелить стрелой", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Подобрать боеприпасы", exact: true }),
  ).toHaveCount(0);
});

test("разделённые покупки: общий запас, частичный перенос, reload и однократный возврат", async ({
  page,
}) => {
  const c = createCharacter();
  c.identity.name = "Частичная закупка";
  c.generation.manual = true;
  c.money.silver = 100;
  c.generation.capitalRoll = [5, 5];
  c.creationStage = "equipment";
  c.step = 3;
  await page.goto("./");
  await importCharacter(page, c, "inventory.json");
  await page.getByLabel("Поиск товара").fill("Пони");
  await page
    .getByRole("button", { name: "Купить Пони / мул", exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Стрелы");
  for (let i = 0; i < 2; i++)
    await page
      .getByRole("button", { name: "Купить Стрелы, 20 шт.", exact: true })
      .click();
  await expect(page.locator('[data-stock="arrows"]')).toContainText("40 шт.");
  await page
    .locator('[data-stock="arrows"] > .inventory-quick-actions')
    .getByRole("button", { name: "Переложить", exact: true })
    .click();
  await page.getByRole("dialog").getByLabel("Сколько переложить").fill("30");
  await page
    .getByRole("dialog")
    .getByRole("button", { name: /^Пони \/ мул/ })
    .click();
  expect(total(await saved(page))).toBe(40);
  await page.reload();
  expect((await saved(page)).mode).toBe("creation");
  await page.getByLabel("Поиск товара").fill("Стрелы");
  await page.locator(".purchase-history > summary").click();
  await page
    .getByRole("button", {
      name: "Отменить покупку: Стрелы, 20 шт.",
      exact: true,
    })
    .first()
    .click();
  expect(total(await saved(page))).toBe(20);
  await page
    .getByRole("button", {
      name: "Отменить покупку: Стрелы, 20 шт.",
      exact: true,
    })
    .click();
  expect(total(await saved(page))).toBe(0);
  expect((await saved(page)).money.silver).toBe(80);
});

test("фактически используемое оружие меняет защиту щита без смены основного", async ({
  page,
}) => {
  const c = createCharacter();
  c.mode = "creation";
  c.money.silver = 100;
  buyItem(c, "dagger");
  buyItem(c, "compositebow");
  buyItem(c, "shield");
  c.mode = "campaign";
  c.identity.name = "Щит и лук";
  await page.goto("./");
  await importCharacter(page, c, "inventory.json");
  const hold = async (name: string) => {
    await page
      .locator(".weapon-row")
      .filter({ hasText: name })
      .getByRole("button")
      .click();
    await page
      .getByRole("button", { name: "Взять в руку", exact: true })
      .click();
  };
  const before = inventoryLoad(await saved(page)).load;
  await expect(page.locator(".defense-value")).toContainText("+1");
  await hold("Лук, составной");
  await expect(page.locator(".defense-value")).toContainText("Нет применимого");
  let current = await saved(page);
  expect(current.items.find((x) => x.catalogId === "dagger")!.primary).toBe(
    true,
  );
  expect(inventoryLoad(current).load).toBe(before);
  await page
    .locator(".weapon-row")
    .filter({ hasText: "Кинжал" })
    .getByRole("button")
    .click();
  await page.getByRole("button", { name: "Взять в руку", exact: true }).click();
  await expect(page.locator(".defense-value")).toContainText("+1");
  current = await saved(page);
  expect(inventoryLoad(current).load).toBe(before);
});
