import { test, expect, type Page, type Locator } from "@playwright/test";
import type { Character } from "../src/model/character";
import { exportCharacter, STORAGE_KEY } from "../src/storage";
import { equip, makeItem, buyItem } from "../src/engine/equipment";
import { followupCharacter, followupMage } from "../tests/ux-followup-fixtures";
import { catalogs } from "../src/data";
import { charm } from "../tests/viii-1-helpers";

async function load(page: Page, c: Character) {
  await page.goto("./");
  const exists = await page.evaluate(
    ({ key, id }) =>
      JSON.parse(
        localStorage.getItem(key) ?? '{"characters":[]}',
      ).characters.some((x: { id: string }) => x.id === id),
    { key: STORAGE_KEY, id: c.id },
  );
  await page.getByLabel("Импорт JSON", { exact: true }).setInputFiles({
    name: "ix1.json",
    mimeType: "application/json",
    buffer: Buffer.from(exportCharacter(c)),
  });
  if (exists) {
    await page
      .getByRole("combobox", {
        name: `Действие для ${c.identity.name || "Без имени"}`,
        exact: true,
      })
      .selectOption("replace");
    await page
      .getByRole("button", { name: "Импортировать выбранных", exact: true })
      .click();
  }
}
async function saved(page: Page): Promise<Character> {
  await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
  return page.evaluate((key) => {
    const r = JSON.parse(localStorage.getItem(key)!);
    return r.characters.find((c: Character) => c.id === r.activeId);
  }, STORAGE_KEY);
}
function section(page: Page, name: string) {
  return page
    .locator("section.section")
    .filter({ has: page.getByRole("heading", { name, exact: true }) });
}
async function clean(page: Page) {
  await expect(
    page.getByRole("button", { name: "Боевые условия", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("dialog", { name: "Боевые показатели и условия" }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Контекст входящей атаки", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Атакующее существо владеет магией", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText(/Владение [-\d]+; сила|закрытый шлем 0|Б 0 прибавляется/),
  ).toHaveCount(0);
}
async function expand(scope: Locator) {
  // Open the actual nested UI, including descendants mounted by onToggle handlers.
  for (let pass = 0; pass < 3; pass++) {
    const summaries = scope.locator("details > summary");
    for (let i = 0; i < (await summaries.count()); i++) {
      const summary = summaries.nth(i);
      if (
        (await summary.isVisible()) &&
        !((await summary.locator("..").getAttribute("open")) !== null)
      ) {
        await summary.click();
        if (
          await summary
            .locator("..")
            .evaluate((el) => el.classList.contains("action-menu"))
        ) {
          await expect(
            summary.locator("..").locator("button").first(),
          ).toBeVisible();
          await summary.click();
        }
      }
    }
  }
}
async function dialog(page: Page, button: Locator) {
  await button.click();
  const modal = page.getByRole("dialog");
  await expect(modal).toBeVisible();
  await expand(modal);
  await clean(page);
  await page.getByLabel("Закрыть диалог").click();
}

test("IX.1 средний доспех и дубина: свойства без боевого редактора и отладки", async ({
  page,
}) => {
  const c = followupCharacter();
  const unused = makeItem("armor-heavy");
  unused.location = "stashed";
  c.items.push(unused);
  await load(page, c);
  const club = page.locator(".weapon-row").filter({ hasText: "Дубина" });
  await expect(club.locator(".weapon-ba")).toHaveText("+1");
  await club.getByRole("button").click();
  await expect(page.locator("#selected-weapon")).toContainText(
    "Вместо ранений оглушает до конца следующего раунда",
  );
  await expect(section(page, "Защита")).toContainText("Базовый БЗ +2");
  await expect(page.getByRole("button", { name: /шлем/ })).toHaveCount(0);
  await expand(page.locator("main"));
  for (const name of [
    "Изменить Черты и общие сведения",
    "Добавить состояние",
    "Отдых и усталость",
    "Особые изменения пределов",
  ]) {
    await dialog(page, page.getByRole("button", { name, exact: true }));
  }
  await clean(page);
});

for (const [armorId, bonus] of [
  ["armor-heavy", 3],
  ["armor-plate", 4],
] as const) {
  test(`IX.1 ${armorId}: шлем меняет БЗ и дальний БА, снятие убирает управление`, async ({
    page,
  }) => {
    const c = followupCharacter();
    c.traits.base.strength = 11;
    const armor = makeItem(armorId);
    c.items.push(armor);
    equip(c, armor.id, true);
    await load(page, c);
    const protection = section(page, "Защита");
    const bow = page
      .locator(".weapon-row")
      .filter({ hasText: "Лук, короткий" });
    await expect(protection).toContainText(`Базовый БЗ +${bonus}`);
    await expect(bow.locator(".weapon-ba")).toHaveText("0");
    await page
      .getByRole("button", { name: "Открыть шлем", exact: true })
      .click();
    await expect(protection).toContainText(`Базовый БЗ +${bonus - 1}`);
    await expect(bow.locator(".weapon-ba")).toHaveText("+1");
    await expect(page.locator('[data-save-state="saved"]')).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Закрыть шлем", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Закрыть шлем", exact: true })
      .click();
    await expect(bow.locator(".weapon-ba")).toHaveText("0");
    await page.getByRole("button", { name: "Имущество", exact: true }).click();
    await page
      .locator(`[data-item="${armor.id}"]`)
      .getByRole("button", { name: "Снять", exact: true })
      .click();
    await page.getByRole("button", { name: "Персонаж", exact: true }).click();
    await expect(page.getByRole("button", { name: /шлем/ })).toHaveCount(0);
    await expect(bow.locator(".weapon-ba")).toHaveText("+1");
    await clean(page);
  });
}

test("IX.1 Колокольчики: старый флаг после импорта не даёт постоянные +2", async ({
  page,
}) => {
  const c = followupCharacter();
  c.combat.attackerHasMagic = true;
  await load(page, c);
  await expect(section(page, "Защита")).toContainText("Базовый БЗ +2");
  const card = page.locator("[data-magic-item]");
  await expect(card).toContainText(
    "+1 к спасброскам против Чар и +2 к БЗ против физических атак существ, владеющих магией",
  );
  await expand(card);
  await card
    .getByRole("button", { name: "Полное описание в справочнике", exact: true })
    .click();
  await expect(
    page
      .getByRole("dialog")
      .getByLabel("Поиск раздела правил", { exact: true }),
  ).toHaveValue("Колокольчики");
  await page.getByLabel("Закрыть диалог").click();
  await page.locator(".checks > summary").click();
  const row = page
    .locator(".memo-table--numeric tr")
    .filter({ hasText: "Против Чар" });
  await expect(row.locator("td").last()).toHaveText("+1");
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .getByRole("button", { name: "Подробнее: Колокольчики", exact: true })
    .click();
  await expand(page.locator("main"));
  await clean(page);
});

test("IX.1 состояния: один источник, нормативные ограничения и прекращение", async ({
  page,
}) => {
  const c = followupCharacter();
  const shield = makeItem("shield");
  c.items.push(shield);
  equip(c, shield.id, true);
  await load(page, c);
  for (const [flag, name] of [
    ["knockedDown", "Сбит с ног"],
    ["blind", "Полная Слепота"],
    ["paralyzed", "Паралич"],
  ] as const) {
    await page
      .getByRole("button", { name: "Добавить состояние", exact: true })
      .click();
    const modal = page.getByRole("dialog");
    await modal
      .getByLabel("Добавляемое состояние", { exact: true })
      .selectOption(flag);
    await modal
      .getByRole("button", { name: "Добавить состояние", exact: true })
      .click();
    await expect(modal.getByRole("checkbox", { name })).toHaveCount(0);
    await page.getByLabel("Закрыть диалог").click();
    expect((await saved(page)).combat[flag]).toBe(true);
    expect((await saved(page)).vitals.conditions).toHaveLength(0);
    await expect(
      page.locator(".active-conditions").getByText(name, { exact: true }),
    ).toBeVisible();
    const defense = section(page, "Защита");
    await expect(defense).toContainText(
      flag === "paralyzed" ? "Нет применимого БЗ" : "Базовый БЗ +1",
    );
    await expect(
      page
        .locator(".weapon-row")
        .filter({ hasText: "Дубина" })
        .locator(".weapon-ba"),
    ).toHaveText(flag === "knockedDown" ? "+1" : "—");
    if (flag === "paralyzed") {
      await expect(page.locator(".summary-strip")).toContainText("0 м/раунд");
    }
    await page.reload();
    await page
      .getByRole("button", {
        name: `Завершить состояние: ${name}`,
        exact: true,
      })
      .click();
    await expect(defense).toContainText("Базовый БЗ +3");
    expect((await saved(page)).combat[flag]).toBe(false);
    await expect(
      page
        .locator(".weapon-row")
        .filter({ hasText: "Дубина" })
        .locator(".weapon-ba"),
    ).toHaveText("+1");
  }
  // A legacy JSON with pre-existing flags uses the very same list and end actions.
  c.combat.knockedDown = c.combat.blind = c.combat.paralyzed = true;
  await load(page, c);
  await expect(page.locator(".active-conditions > li")).toHaveCount(3);
  for (const name of ["Сбит с ног", "Полная Слепота", "Паралич"])
    await page
      .getByRole("button", {
        name: `Завершить состояние: ${name}`,
        exact: true,
      })
      .click();
  await expect(section(page, "Защита")).toContainText("Базовый БЗ +3");
});

test("IX.1 схватка: один переключатель, независимый срок и единый список воздействий", async ({
  page,
}) => {
  const c = followupMage();
  const diamond = c.items.find((x) => x.magic.effectId === "Алмаз")!;
  await load(page, c);
  await page
    .getByRole("button", { name: "Начать схватку", exact: true })
    .click();
  await expect(
    page.getByRole("button", { name: "Начать схватку", exact: true }),
  ).toHaveCount(0);
  const card = page.locator(`[data-magic-item="${diamond.id}"]`);
  await card.getByText("Пробудить талисман", { exact: true }).click();
  await card.getByLabel("Свойство талисмана: Алмаз").selectOption("protection");
  await card
    .getByRole("button", { name: "Пробудить · 3 раунда", exact: true })
    .click();
  for (let i = 0; i < 3; i++)
    await page
      .getByRole("button", { name: "Завершить раунд подготовки", exact: true })
      .click();
  const effects = section(page, "Действующие воздействия");
  await expect(effects.locator("[data-effect]")).toHaveCount(2);
  await expect(page.locator("[data-effect]")).toHaveCount(2);
  await expand(effects);
  await expect(
    page.getByText("Учёт игрового времени", { exact: true }),
  ).toHaveCount(1);
  const timed = (await saved(page)).magic.effects.find((e) => !e.sourceItemId)!;
  await page
    .getByRole("button", { name: "Завершить схватку", exact: true })
    .click();
  let state = await saved(page);
  expect(state.magic.effects.find((e) => e.sourceItemId)?.active).toBe(false);
  expect(state.magic.effects.find((e) => e.id === timed.id)?.active).toBe(true);
  expect(state.magic.effects.find((e) => e.id === timed.id)?.remaining).toBe(
    timed.remaining,
  );
  await page
    .getByRole("button", { name: "Начать схватку", exact: true })
    .click();
  state = await saved(page);
  expect(state.magic.effects.find((e) => e.sourceItemId)?.active).toBe(false);
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Магические предметы", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Действующие воздействия", exact: true }),
  ).toHaveCount(1);
  await clean(page);
});

test("IX.1 полный обход вложенных редакторов: имущество, логистика, магазин, образование и магия", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const c = followupMage();
  c.money.gold = 100;
  c.items.push(charm("Колокольчики"), makeItem("waterskin"));
  buyItem(c, "mule");
  buyItem(c, "cart");
  await load(page, c);
  for (const tab of [
    "Персонаж",
    "Имущество",
    "Образование",
    "Магия",
    "Журнал",
  ]) {
    await page
      .locator(".tab-bar")
      .getByRole("button", { name: tab, exact: true })
      .click();
    await expand(page.locator("main"));
    await clean(page);
  }
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  for (const name of ["Выбрать несколько", "Свой предмет"])
    await dialog(page, page.getByRole("button", { name, exact: true }));
  await dialog(page, page.getByRole("button", { name: "Вода", exact: true }));
  await dialog(
    page,
    page.getByRole("button", {
      name: "Переложить: Бурдюк на дневной запас человека, продаётся пустым",
      exact: true,
    }),
  );
  for (const item of c.items.filter((x) => x.magic.enchanted)) {
    await page
      .getByRole("button", { name: `Подробнее: ${item.name}`, exact: true })
      .click();
    await expand(page.locator(`[data-item="${item.id}"]`));
    await clean(page);
  }
  await dialog(
    page,
    page
      .getByRole("button", { name: "Продать / передать", exact: true })
      .first(),
  );
  const mule = page.locator(".carrier-card").filter({ hasText: "Пони / мул" });
  const cart = page.locator(".carrier-card").filter({ hasText: "Телега" });
  await expand(mule);
  await expand(cart);
  await dialog(
    page,
    cart.getByRole("button", { name: "Запрячь", exact: true }),
  );
  await dialog(
    page,
    mule.getByRole("button", { name: "Сесть верхом", exact: true }),
  );
  await mule.locator(".action-menu > summary").click();
  await dialog(
    page,
    mule.getByRole("button", { name: "Записать полученный корм", exact: true }),
  );
  await dialog(
    page,
    mule.getByRole("button", { name: "Продать / удалить", exact: true }),
  );
  await page
    .getByText("Магазин · приобрести снаряжение", { exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Кинжал");
  await page
    .getByRole("button", { name: "Подробнее: Кинжал", exact: true })
    .click();
  await clean(page);
  await page.getByRole("button", { name: "Образование", exact: true }).click();
  await expand(page.locator("main"));
  await expect(
    page.getByLabel("Курс или профессия", { exact: true }),
  ).toHaveCount(0);
  await dialog(
    page,
    page.getByRole("button", { name: "Свой курс", exact: true }),
  );
  await clean(page);
});

test("IX.1 Заклинатель с нуля: пять этапов, покупка и вложенные игровые представления", async ({
  page,
}) => {
  await page.goto("./");
  await page
    .getByRole("button", { name: "Создать персонажа", exact: true })
    .click();
  await page
    .getByText("Дополнительно: ручной ввод, броски и формулы", { exact: true })
    .click();
  await page
    .getByLabel("Ручной ввод по решению Рефери", { exact: true })
    .check();
  await page.getByLabel("Ум", { exact: true }).fill("10");
  await page.getByLabel("Ум", { exact: true }).blur();
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page
    .getByText(
      "Дополнительно: происхождение, возраст и недоступное для обучения время",
      { exact: true },
    )
    .click();
  await page.getByLabel("Возраст, лет").fill("23");
  await page.getByLabel("Возраст, лет").blur();
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Добавить: Заклинатель", exact: true })
    .click();
  for (const formula of catalogs.spells
    .filter((s) => s.group === "common")
    .slice(0, 3))
    await page.getByLabel(formula.name, { exact: true }).check();
  const approval = page.getByLabel(
    "Начальное образование согласовано с Рефери",
    { exact: true },
  );
  if (!(await approval.isVisible()))
    await page.locator(".mobile-selection-disclosure > summary").click();
  await approval.check();
  await page.getByRole("button", { name: "4 Снаряжение", exact: true }).click();
  await page
    .getByRole("button", { name: "Определить начальный капитал", exact: true })
    .click();
  await page.getByLabel("Поиск товара").fill("Кинжал");
  await page
    .getByRole("button", { name: "Купить Кинжал", exact: true })
    .click();
  await page.getByRole("button", { name: "5 Завершение", exact: true }).click();
  await page
    .getByLabel("Имя персонажа", { exact: true })
    .fill("Заклинатель IX.1");
  await page
    .getByRole("button", { name: "Завершить создание персонажа", exact: true })
    .click();
  await expect(
    page.getByRole("navigation", { name: "Разделы листа" }),
  ).toBeVisible();
  await dialog(
    page,
    page.getByRole("button", { name: "Отдых и усталость", exact: true }),
  );
  await page
    .locator(".tab-bar")
    .getByRole("button", { name: "Магия", exact: true })
    .click();
  await expand(page.locator("main"));
  await clean(page);
  expect((await saved(page)).magic.known).toHaveLength(3);
  await page
    .locator(".tab-bar")
    .getByRole("button", { name: "Образование", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Сверхъестественное обучение", exact: true })
    .click();
  await expect(
    page
      .locator(".tab-bar")
      .getByRole("button", { name: "Магия", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", { name: "Подготовка магии", exact: true }),
  ).toHaveCount(1);
});

test("IX.1 редактор выбранного состояния: изменения и прекращение отражаются в показателях", async ({
  page,
}) => {
  await load(page, followupCharacter());
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await page.getByLabel("Закрыть диалог").click();
  await page
    .getByRole("button", { name: "Изменить состояние: Увечье", exact: true })
    .click();
  const modal = page.getByRole("dialog");
  await modal
    .getByLabel("Поправка к применимым действиям", { exact: true })
    .fill("-1");
  await modal
    .getByLabel("Поправка к дальним атакам", { exact: true })
    .fill("-1");
  await modal.getByLabel("Особая поправка к БЗ", { exact: true }).fill("-1");
  await modal
    .getByLabel("Ограничение скорости состоянием", { exact: true })
    .selectOption("0.5");
  await clean(page);
  await page.getByLabel("Закрыть диалог").click();
  await expect(
    page
      .locator(".weapon-row")
      .filter({ hasText: "Дубина" })
      .locator(".weapon-ba"),
  ).toHaveText("0");
  await expect(
    page
      .locator(".weapon-row")
      .filter({ hasText: "Лук, короткий" })
      .locator(".weapon-ba"),
  ).toHaveText("-1");
  await expect(section(page, "Защита")).toContainText("Базовый БЗ +1");
  await expect(page.locator(".summary-strip")).toContainText("6 м/раунд");
  await page
    .getByRole("button", { name: "Завершить состояние: Увечье", exact: true })
    .click();
  await expect(section(page, "Защита")).toContainText("Базовый БЗ +2");
  await expect(
    page
      .locator(".weapon-row")
      .filter({ hasText: "Дубина" })
      .locator(".weapon-ba"),
  ).toHaveText("+1");
  await expect(page.locator(".summary-strip")).toContainText("12 м/раунд");
});
