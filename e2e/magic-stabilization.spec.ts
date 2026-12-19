import {
  importCharacter,
  savedCharacter as saved,
  uploadJson,
} from "./helpers";
import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { caster, charm, cast } from "../tests/viii-1-helpers";
import { person, formula } from "../tests/helpers";
import type { Character } from "../src/model/character";
import { exportCharacter, importJson, THEME_KEY } from "../src/storage";
import { buyItem, makeItem } from "../src/engine/equipment";
import { setCreationStage } from "../src/engine/character";
import { assignHarness } from "../src/engine/expedition";
import { declineMaintenance } from "../src/engine/magic";
async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "stabilization.json");
}

async function magic(page: Page) {
  await page.getByRole("button", { name: "Магия", exact: true }).click();
}
async function inventory(page: Page) {
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
}
async function prepare(
  page: Page,
  name: string,
  group = "common",
  target = "Цель",
) {
  const f = formula(name, group);
  await page.getByLabel("Известная формула для применения").selectOption(f.id);
  await page.getByLabel("Цель и выбранный способ применения").fill(target);
  await page
    .getByRole("button", {
      name: "Начать подготовку и накопить Напряжение",
      exact: true,
    })
    .click();
  for (let n = 0; n < f.modes[0].rounds; n++)
    await page
      .getByRole("button", { name: "Завершить раунд подготовки", exact: true })
      .first()
      .click();
  const e = page
    .locator("[data-effect]")
    .filter({ has: page.getByRole("heading", { name, exact: true }) })
    .last();
  await e
    .getByRole("button", { name: "Зафиксировать применение", exact: true })
    .click();
  return e;
}
async function time(page: Page, name: string, scope = "section") {
  const details = page
    .locator(`${scope} details`)
    .filter({
      has: page.locator("summary", { hasText: "Учёт игрового времени" }),
    })
    .last();
  if ((await details.getAttribute("open")) === null)
    await details.locator(":scope > summary").click();
  await details.getByRole("button", { name, exact: true }).click();
}
test("VIII-R01 Зрение Мага сотворяется без оплаты поддержания, срок истекает", async ({
  page,
}) => {
  const c = caster();
  c.magic.known = [formula("Зрение Мага").id];
  await load(page, c);
  await magic(page);
  const e = await prepare(page, "Зрение Мага");
  await expect(e).toContainText("25 минут");
  await expect(e.locator(".maintenance")).toHaveCount(0);
  await time(page, "Учесть игровой час");
  expect((await saved(page)).magic.effects.at(-1)?.active).toBe(false);
});
test("VIII-R01/R02 Подчинение: 1 за 24 часа, срок, отказ и восстановление за 5/два раунда", async ({
  page,
}) => {
  const c = caster(100);
  c.magic.known = [formula("Подчинение разума").id];
  await load(page, c);
  await magic(page);
  const e = await prepare(page, "Подчинение разума", "common", "Стражник");
  await expect(e).toContainText("1 Напряжение каждые 24 часа");
  await expect(e).toContainText("через 1 день");
  await time(page, "Учесть игровые сутки");
  await expect(e).toContainText("Наступил срок оплаты");
  expect((await saved(page)).magic.timeHours).toBe(24);
  await e
    .getByRole("button", { name: "Отказаться от поддержания", exact: true })
    .click();
  await expect(e).toContainText("Цель действует свободно");
  await e.getByLabel("Расстояние до цели", { exact: true }).fill("48");
  await e
    .getByLabel("Цель и расстояние подтверждены Рефери", {
      exact: true,
    })
    .check();
  await e
    .getByRole("button", { name: "Начать восстановление власти", exact: true })
    .click();
  expect((await saved(page)).magic.strain).toBe(13);
  for (let i = 0; i < 2; i++)
    await page
      .getByRole("button", { name: "Завершить раунд подготовки", exact: true })
      .first()
      .click();
  await expect(e).toContainText("Власть действует");
  expect((await saved(page)).magic.effects[0].nextDueHour).toBe(48);
});
test("VIII-R01 Ветер для парусов: следующий час оплачивается до прекращения", async ({
  page,
}) => {
  const c = caster();
  c.magic.path = "independent";
  c.magic.known = [formula("Ветер", "special").id];
  await load(page, c);
  await magic(page);
  await page
    .getByLabel("Применение Ветра", { exact: true })
    .selectOption("sails");
  const e = await prepare(page, "Ветер", "special", "Паруса корабля");
  await expect(e).toContainText("за каждый последующий час");
  await time(page, "Учесть игровой час");
  await expect(
    e.getByRole("button", { name: "Оплатить поддержание", exact: true }),
  ).toBeVisible();
  await e
    .getByRole("button", { name: "Оплатить поддержание", exact: true })
    .click();
  expect((await saved(page)).magic.strain).toBe(7);
  expect((await saved(page)).magic.effects[0].nextDueHour).toBe(2);
  await expect(e).toContainText("через 1 час");
});
test("VIII-R03 Луна: пробуждение в браузере и поинтервальный расход 4 из 5", async ({
  page,
}) => {
  const c = caster(5),
    item = charm("Луна");
  c.items.push(item);
  await load(page, c);
  const card = page.locator(`[data-magic-item="${item.id}"]`);
  await card.getByText("Пробудить талисман", { exact: true }).click();
  await card.getByLabel("Цель", { exact: true }).fill("Водные существа");
  await card
    .getByRole("button", { name: "Пробудить · 3 раунда", exact: true })
    .click();
  for (let i = 0; i < 3; i++)
    await page
      .getByRole("button", { name: "Завершить раунд подготовки", exact: true })
      .click();
  const e = page.locator("[data-effect]").last();
  await e
    .getByRole("button", { name: "Зафиксировать применение", exact: true })
    .click();
  for (let i = 0; i < 3; i++) await time(page, "Учесть игровой раунд");
  expect((await saved(page)).magic.strain).toBe(4);
  expect((await saved(page)).magic.effects[0].active).toBe(false);
});
test("VIII-R04 ненадетый Зелёный переносится; ношение блокирует снятие и редактор; Рефери снимает и разрешает продажу", async ({
  page,
}) => {
  const c = person(),
    item = charm("Зелёный");
  c.mode = "campaign";
  item.equipped = false;
  c.items.push(item);
  await load(page, c);
  await inventory(page);
  const detail = page.getByRole("button", {
    name: "Подробнее: Зелёный",
    exact: true,
  });
  await detail.click();
  await page
    .getByLabel("Местонахождение вещи", { exact: true })
    .selectOption("stashed");
  expect((await saved(page)).items[0].location).toBe("stashed");
  await page
    .getByLabel("Местонахождение вещи", { exact: true })
    .selectOption("self");
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  const card = page.locator(`[data-magic-item="${item.id}"]`);
  await card
    .getByRole("button", { name: "Носить талисман", exact: true })
    .click();
  await expect(
    card.getByRole("button", { name: "Снять", exact: true }),
  ).toBeDisabled();
  await inventory(page);
  await page
    .getByRole("button", { name: "Подробнее: Зелёный", exact: true })
    .click();
  await page.getByLabel("Количество единиц", { exact: true }).fill("0");
  expect((await saved(page)).items[0].quantity).toBe(1);
  await expect(page.getByRole("alert")).toContainText("Зелёный");
  const currentCard = page.locator(`[data-magic-item="${item.id}"]`);
  await currentCard
    .getByText("Принудительное снятие · решение Рефери", { exact: true })
    .click();
  await currentCard
    .getByLabel("Основание принудительного снятия", { exact: true })
    .fill("Спутник снял талисман по решению Рефери");
  await currentCard
    .getByRole("button", { name: "Снять по решению Рефери", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Продать / передать", exact: true })
    .click();
  await page
    .getByLabel("Фактически получено бронзовых монет", { exact: true })
    .fill("100");
  await page
    .getByRole("button", { name: "Записать передачу", exact: true })
    .click();
  const after = await saved(page);
  expect(after.items[0].status).toBe("given");
  expect(after.rulings.at(-1)?.reason).toContain("Спутник");
});
test("VIII-R05 первое применение вне схватки и два последовательных начала/окончания", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  const item = charm("Алмаз");
  c.items.push(item);
  await load(page, c);
  for (let turn = 0; turn < 3; turn++) {
    if (turn) {
      await page
        .getByRole("button", { name: "Начать схватку", exact: true })
        .click();
    }
    const card = page.locator(`[data-magic-item="${item.id}"]`);
    await card.getByText("Пробудить талисман", { exact: true }).click();
    await card
      .getByLabel("Свойство талисмана: Алмаз", { exact: true })
      .selectOption("protection");
    await card
      .getByRole("button", { name: "Пробудить · 3 раунда", exact: true })
      .click();
    for (let i = 0; i < 3; i++)
      await page
        .getByRole("button", {
          name: "Завершить раунд подготовки",
          exact: true,
        })
        .click();
    const e = (await saved(page)).magic.effects.at(-1)!;
    expect(e.durationKind).toBe(turn ? "encounter" : "minutes");
    if (!turn) await time(page, "Учесть игровую минуту");
    else
      await page
        .getByRole("button", { name: "Завершить схватку", exact: true })
        .first()
        .click();
    expect((await saved(page)).magic.effects.at(-1)?.active).toBe(false);
    // Open details are retained between awakenings; close them explicitly for the next turn.
    if (turn < 2)
      await card.getByText("Пробудить талисман", { exact: true }).click();
  }
});
test("VIII-R06 отмена покупки запряжённой телеги сохраняет груз мула и снимает назначение", async ({
  page,
}) => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  setCreationStage(c, "equipment");
  buyItem(c, "mule");
  buyItem(c, "cart");
  const cart = c.companions.find((x) => x.kind === "transport")!,
    mule = c.companions.find((x) => x.kind === "animal")!;
  assignHarness(c, cart.id, [mule.id]);
  const cargo = makeItem("dagger");
  cargo.location = mule.id;
  c.items.push(cargo);
  await load(page, c);
  await page
    .getByRole("button", {
      name: "Отменить один комплект: Телега",
      exact: true,
    })
    .click();
  const after = await saved(page);
  expect(after.companions.some((x) => x.id === cart.id)).toBe(false);
  expect(after.companions.find((x) => x.id === mule.id)?.assignment).toBe(
    "pack",
  );
  expect(after.items.find((x) => x.id === cargo.id)?.location).toBe(mule.id);
  await page.reload();
  expect((await saved(page)).companions).toEqual(after.companions);
});
test("VIII QA JSON экспортирует и импортирует действующую и приостановленную связи", async ({
  page,
}) => {
  const c = caster(100);
  cast(c, "Подчинение разума", "common", "А");
  const b = cast(c, "Подчинение разума", "common", "Б");
  declineMaintenance(c, b.id);
  await load(page, c);
  await page.getByLabel("Действия персонажа", { exact: true }).click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Экспорт JSON", exact: true }).click();
  const d = await download;
  const path = await d.path();
  const raw = readFileSync(path!, "utf8");
  expect(
    importJson(raw).characters[0].magic.effects.map((e) => e.linkState),
  ).toEqual(["active", "suspended"]);
  // New browser context: the real input path performs migration and activation.
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await uploadJson(page, raw, "returned.json");
  expect((await saved(page)).magic.effects.map((e) => e.linkState)).toEqual([
    "active",
    "suspended",
  ]);
});
test("VIII.1 редактор Черт: шапка и семь строк не перекрываются в обеих темах", async ({
  page,
}, testInfo) => {
  const c = person();
  c.mode = "campaign";
  await load(page, c);
  for (const theme of ["dark", "light"]) {
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_KEY, theme],
    );
    await page.reload();
    await page
      .getByRole("button", {
        name: "Изменить Черты и общие сведения",
        exact: true,
      })
      .click();
    const table = page.locator("table.trait-table");
    const bounds = await table.evaluate((el) => {
      const h = el.querySelector("thead")!.getBoundingClientRect();
      const rows = [...el.querySelectorAll("tbody tr")].map((x) => {
        const r = x.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      });
      return {
        headBottom: h.bottom,
        rows,
        display: getComputedStyle(el).display,
      };
    });
    expect(bounds.display).toBe("table");
    expect(bounds.rows).toHaveLength(7);
    expect(bounds.headBottom).toBeLessThanOrEqual(bounds.rows[0].top + 0.5);
    for (let i = 1; i < 7; i++)
      expect(bounds.rows[i - 1].bottom).toBeLessThanOrEqual(
        bounds.rows[i].top + 0.5,
      );
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByLabel("Ум", { exact: true })).toBeVisible();
    await dialog.screenshot({
      path: `docs/viii-1/traits-${testInfo.project.name}-${theme}.png`,
    });
    await page.keyboard.press("Escape");
  }
});
test("оружие: метание дротика выбирается в своей строке, булава остаётся +1; вооружение и JSON согласованы", async ({
  page,
}) => {
  const { trained } = await import("../tests/helpers");
  const c = person();
  trained(c, "weapon:mace");
  trained(c, "weapon:throw-javelin");
  c.mode = "campaign";
  const mace = makeItem("mace"),
    javelin = makeItem("javelins");
  c.items.push(mace, javelin);
  await load(page, c);
  const jrow = page.locator(`.weapon-row[data-weapon="${javelin.id}"]`),
    mrow = page.locator(`.weapon-row[data-weapon="${mace.id}"]`);
  await expect(jrow.locator(".weapon-ba")).toHaveText("+1");
  await expect(mrow.locator(".weapon-ba")).toHaveText("+1");
  await jrow.getByRole("button").click();
  await expect(
    page.getByLabel(`Способ применения: ${javelin.name}`, { exact: true }),
  ).toHaveValue("throw");
  await page
    .getByLabel(`Способ применения: ${javelin.name}`, { exact: true })
    .selectOption("melee");
  await expect(jrow.locator(".weapon-ba")).toHaveText("-1");
  await expect(mrow.locator(".weapon-ba")).toHaveText("+1");
  await page
    .getByLabel(`Способ применения: ${javelin.name}`, { exact: true })
    .selectOption("throw");
  await page
    .getByLabel(`Дистанция: ${javelin.name}`, { exact: true })
    .selectOption("medium");
  await expect(jrow.locator(".weapon-ba")).toHaveText("0");
  await expect(mrow.locator(".weapon-ba")).toHaveText("+1");
  await expect(
    page.getByLabel(`Способ применения: ${javelin.name}`, { exact: true }),
  ).toHaveValue("throw");
  await expect(
    page.getByLabel(`Дистанция: ${javelin.name}`, { exact: true }),
  ).toHaveValue("medium");
  await expect(
    page.getByLabel("Показать подготовку к метанию", { exact: true }),
  ).toHaveCount(0);
  await page.reload();
  await expect(jrow.locator(".weapon-ba")).toHaveText("0");
  expect(
    importJson(exportCharacter(await saved(page))).characters[0].combat
      .weaponModes?.[javelin.id],
  ).toBe("throw");
});
test("VIII.1 журнал воздействий читается на ПК и телефоне в обеих темах", async ({
  page,
}, testInfo) => {
  const c = caster(100);
  cast(c, "Подчинение разума", "common", "Стражник");
  const b = cast(c, "Подчинение разума", "common", "Огр");
  declineMaintenance(c, b.id);
  await load(page, c);
  for (const theme of ["dark", "light"]) {
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_KEY, theme],
    );
    await page.reload();
    await magic(page);
    await expect(page.locator(".maintenance").first()).toContainText(
      "1 Напряжение каждые 24 часа",
    );
    await expect(page.locator(".restoration")).toContainText("два раунда");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth + 1,
    );
    expect(overflow).toBe(false);
    await page.locator("main").screenshot({
      path: `docs/viii-1/magic-${testInfo.project.name}-${theme}.png`,
    });
  }
});
test("VIII-R05 старое отсутствие контекста требует явного выбора перед новым пробуждением", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  delete c.combat.inEncounter;
  const item = charm("Алмаз");
  c.items.push(item);
  await load(page, c);
  const card = page.locator(`[data-magic-item="${item.id}"]`);
  await expect(
    card.getByLabel("Контекст применения талисмана", { exact: true }),
  ).toBeVisible();
  await card
    .getByLabel("Контекст применения талисмана", { exact: true })
    .selectOption("outside");
  expect((await saved(page)).combat.inEncounter).toBe(false);
});
test("RR02: старая запись Управления мёртвыми уточняет выбранную связь", async ({
  page,
}) => {
  const c = caster(100);
  c.magic.path = "dark";
  const a = cast(c, "Оживление мёртвых", "dark", "Труп А");
  const control = cast(c, "Управление мёртвыми", "dark", "Труп А");
  delete control.undeadTargets;
  delete control.targetCount;
  delete control.timingVersion;
  control.animationEffectId = a.id;
  control.maintenance = {
    cost: 1,
    intervalHours: 24,
    failure: "end",
    choice: "ask",
  };
  await load(page, c);
  await magic(page);
  const row = page.locator(`[data-effect="${control.id}"]`);
  await row.getByText("Подробнее · условия и результат", { exact: true }).click();
  await expect(row.locator(".check").filter({ hasText: "прежняя подсказка" })).toContainText(
    "Труп А",
  );
  await row
    .getByLabel("Основание уточнения старого воздействия", { exact: true })
    .fill("Связь с выбранным оживлением подтверждена Рефери");
  await row
    .getByRole("button", { name: "Уточнить старое воздействие", exact: true })
    .click();
  const after = await saved(page);
  const reviewed = after.magic.effects.find((x) => x.id === control.id)!;
  expect(reviewed.reviewRequired).toEqual([]);
  expect(reviewed.undeadTargets).toHaveLength(1);
  expect(reviewed.undeadTargets![0]).toMatchObject({
    animationEffectId: a.id,
    nextDueHour: 24,
  });
  expect(reviewed.animationEffectId).toBeUndefined();
  await page.reload();
  await magic(page);
  const reloaded = (await saved(page)).magic.effects.find(
    (x) => x.id === control.id,
  )!;
  expect(reloaded.undeadTargets).toHaveLength(1);
  expect(reloaded.undeadTargets![0].animationEffectId).toBe(a.id);
});

test("главный лист: щит и доспех названы в источниках БЗ", async ({
  page,
}, testInfo) => {
  const { equip } = await import("../src/engine/equipment");
  const c = person();
  c.mode = "campaign";
  const armor = makeItem("armor-medium"),
    shield = makeItem("shield"),
    sword = makeItem("shortsword"),
    axe = makeItem("greataxe");
  c.items.push(armor, shield, sword, axe);
  equip(c, armor.id, true);
  equip(c, shield.id, true);
  c.combat.activeWeaponId = sword.id;
  await load(page, c);
  const row = page.locator(`[data-shield="${shield.id}"]`);
  const baseSources = page.locator(".defense-sources-base");
  await expect(row).toContainText(shield.name);
  await expect(baseSources).toContainText(armor.name + " +2");
  await expect(baseSources).toContainText(shield.name + " +1");
  await expect(page.locator(".defense-value")).toContainText("Базовый БЗ +3");
  await expect(page.getByText(/свой топор 0/)).toHaveCount(0);
  for (const theme of ["dark", "light"]) {
    await page.evaluate(
      ([key, value]) => localStorage.setItem(key, value),
      [THEME_KEY, theme],
    );
    await page.reload();
    await row.screenshot({
      path: `docs/viii-1/shield-${testInfo.project.name}-${theme}.png`,
    });
  }
  await page
    .locator(".weapon-row")
    .filter({ hasText: axe.name })
    .getByRole("button")
    .click();
  await page.getByRole("button", { name: "Взять в руку", exact: true }).click();
  await expect(row).toContainText("Выбранное оружие требует двух рук");
  await expect(baseSources).toContainText("Двуручный топор в руках -1");
  await expect(baseSources).not.toContainText(shield.name + " +1");
});
test("действия состояния: Добавить состояние открывает свою форму, Отдых и усталость — свои параметры", async ({
  page,
}) => {
  const c = person();
  c.mode = "campaign";
  await load(page, c);
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  let dialog = page.getByRole("dialog");
  await expect(
    dialog.getByLabel("Добавляемое состояние", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Длительность отдыха, часов", { exact: true }),
  ).toHaveCount(0);
  expect((await saved(page)).vitals.conditions).toHaveLength(0);
  await dialog
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  expect((await saved(page)).vitals.conditions).toHaveLength(1);
  await page.keyboard.press("Escape");
  await page
    .getByRole("button", { name: "Отдых и усталость", exact: true })
    .click();
  dialog = page.getByRole("dialog");
  await expect(
    dialog.getByLabel("Длительность отдыха, часов", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Обычная физическая усталость", { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel("Добавляемое состояние", { exact: true }),
  ).toHaveCount(0);
  await expect(
    dialog.getByLabel("Размер повреждения или лечения", { exact: true }),
  ).toHaveCount(0);
  expect((await saved(page)).vitals.conditions).toHaveLength(1);
});
