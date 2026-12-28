import {
  importCharacter,
  savedCharacter as saved,
  waitForSaved,
} from "./helpers";
import { test, expect, type Page, type Locator } from "@playwright/test";
import type { Character } from "../src/model/character";
import { equip, makeItem, buyItem } from "../src/engine/equipment";
import { followupCharacter, followupMage } from "../tests/ux-followup-fixtures";
import { catalogs } from "../src/data";
import { addMagicEffect } from "../src/engine/magic";
import { caster, charm } from "../tests/viii-1-helpers";

async function load(page: Page, c: Character) {
  await page.goto("./");
  await importCharacter(page, c, "ix1.json");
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
  // Редакторы листа — инлайн-секции: модалов больше нет ни у кого.
  await expect(
    page.getByRole("button", { name: "Изменить Черты и общие сведения", exact: true }),
  ).toHaveCount(0);
  await expect(section(page, "Особые состояния")).toBeVisible();
  await expect(section(page, "Усталость")).toBeVisible();
  await expect(section(page, "Отдых и припасы")).toHaveCount(0);
  await expect(
    page.locator("main summary").filter({ hasText: "Черты и общие сведения" }),
  ).toBeVisible();
  await expect(
    page
      .locator("main summary")
      .filter({ hasText: "Изменение предела ранений по решению Рефери" }),
  ).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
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
      .getByRole("button", { name: "Снять шлем", exact: true })
      .click();
    await expect(protection).toContainText(`Базовый БЗ +${bonus - 1}`);
    await expect(bow.locator(".weapon-ba")).toHaveText("+1");
    await waitForSaved(page);
    await page.reload();
    await expect(
      page.getByRole("button", { name: "Надеть шлем", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Надеть шлем", exact: true })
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
  await expect(page.locator("main [data-magic-item]")).toHaveCount(0);
  // The full item card stays in inventory.
  await page.getByRole("button", { name: "Имущество", exact: true }).click();
  await page
    .getByRole("button", { name: "Подробнее: Колокольчики", exact: true })
    .click();
  const card = page.locator("[data-magic-item]");
  await expect(card).toContainText(
    "+1 к спасброскам против Чар и +2 к БЗ против физических атак существ, владеющих магией",
  );
  await expand(card);
  await expect(card.getByText("Полное описание", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  await page.locator(".checks > summary").click();
  const row = page.locator('tr[data-save="magic"]');
  await expect(row.locator("td").last()).toHaveText("+1 · Колокольчики");
  await expect(page.locator(".checks").getByText("Против Чар")).toHaveCount(1);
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
    // Добавление состояния инлайн: выбор и кнопка на самом листе.
    await page.locator("#special-conditions > summary").click();
    await page
      .getByLabel("Добавляемое состояние", { exact: true })
      .selectOption(flag);
    await page
      .getByRole("button", { name: "Добавить состояние", exact: true })
      .click();
    await expect(page.getByRole("checkbox", { name })).toHaveCount(0);
    expect((await saved(page)).combat[flag]).toBe(true);
    expect((await saved(page)).vitals.conditions).toHaveLength(0);
    await expect(
      page.locator(".active-conditions").getByText(name, { exact: true }),
    ).toBeVisible();
    const defense = section(page, "Защита");
    await expect(defense).toContainText(
      flag === "paralyzed"
        ? "Нет применимого БЗ"
        : flag === "blind"
          ? "Базовый БЗ +1"
          : "Базовый БЗ +3",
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

test("IX.1 ручной список воздействий: один список на листе, вкладка Магии его не дублирует", async ({
  page,
}) => {
  const c = followupMage();
  await load(page, c);
  const effects = section(page, "Действующие воздействия");
  await expect(effects.locator("[data-effect]")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const draft = page.locator(".active-effect-draft");
  await draft
    .getByLabel("Название воздействия", { exact: true })
    .fill("Управление мёртвыми");
  await draft.getByLabel("Цель", { exact: true }).fill("Кладбище");
  await draft
    .getByLabel("Сведения: условия, срок, поддержание и напоминания", {
      exact: true,
    })
    .fill("Подчинено 5 мертвецов. Следующая оплата 17 марта в 14:00.");
  await draft
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  await expect(effects.locator("[data-effect]")).toHaveCount(2);
  const second = effects.locator("[data-effect]").nth(1);
  await expect(second).toContainText("Управление мёртвыми");
  await expect(second).toContainText("Цель: Кладбище");
  await expect(second.locator("input, textarea, select")).toHaveCount(0);
  await second.getByRole("button", { name: "Завершить", exact: true }).click();
  await expect(
    effects.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toBeVisible();
  await expect(effects.locator("[data-effect]")).toHaveCount(1);
  expect(
    (await saved(page)).magic.effects.find(
      (e) => e.name === "Управление мёртвыми",
    )?.active,
  ).toBe(false);
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Действующие воздействия", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator("main [data-effect]")).toHaveCount(0);
  await expect(
    page.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  await expect(
    effects.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toBeVisible();
  await clean(page);
});

test("IX.1 воздействия: пять компактных строк, редактор выбранной, история и черновик", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = caster(40);
  c.identity.name = "Пять воздействий";
  const longNote =
    "Первая строка заметки.\n" +
    "Полный текст воздействия. ".repeat(30) +
    "Конец.";
  const ids: string[] = [];
  for (let i = 1; i <= 5; i++) {
    const id = addMagicEffect(c, `Воздействие ${i}`);
    const effect = c.magic.effects.find((x) => x.id === id)!;
    effect.target = `Цель ${i}`;
    effect.notes = i === 1 ? longNote : `Короткая заметка ${i}`;
    ids.push(id);
  }
  await load(page, c);
  const effects = section(page, "Действующие воздействия");
  const rows = effects.locator("[data-effect]");
  await expect(rows).toHaveCount(5);
  // Compact rows: nothing is editable until a row is explicitly chosen.
  await expect(effects.locator("input, textarea, select")).toHaveCount(0);
  await expect(effects.getByLabel("Название воздействия", { exact: true })).toHaveCount(0);
  await expect(effects.getByLabel("Цель", { exact: true })).toHaveCount(0);
  await expect(
    effects.getByLabel(/^Сведения: условия, срок, поддержание и напоминания/),
  ).toHaveCount(0);
  await expect(rows.nth(0)).toContainText("Воздействие 1");
  await expect(rows.nth(0)).toContainText("Цель: Цель 1");
  await expect(rows.nth(0)).toContainText("Конец.");
  // "Изменить" opens the editor of the chosen row only; the full note is there.
  await rows
    .nth(0)
    .getByRole("button", { name: "Изменить", exact: true })
    .click();
  await expect(
    rows.nth(0).getByLabel("Название воздействия", { exact: true }),
  ).toHaveValue("Воздействие 1");
  await expect(
    rows
      .nth(0)
      .getByLabel(/^Сведения: условия, срок, поддержание и напоминания/),
  ).toHaveValue(longNote);
  await expect(rows.nth(0).locator("input, textarea")).toHaveCount(3);
  for (let i = 1; i < 5; i++)
    await expect(rows.nth(i).locator("input, textarea, select")).toHaveCount(0);
  await rows
    .nth(0)
    .getByRole("button", { name: "Готово", exact: true })
    .click();
  await expect(rows.nth(0).locator("input, textarea")).toHaveCount(0);
  // "Добавить воздействие" → "Отмена" leaves no record behind.
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const draft = page.locator(".active-effect-draft");
  await draft
    .getByLabel("Название воздействия", { exact: true })
    .fill("Не сохранять");
  await draft.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(draft).toHaveCount(0);
  await expect(rows).toHaveCount(5);
  await waitForSaved(page);
  expect((await saved(page)).magic.effects).toHaveLength(5);
  // An empty name is rejected without creating a record.
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  await expect(draft).toBeVisible();
  await draft
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  await expect(draft.getByRole("alert")).toContainText(
    "Укажите название воздействия.",
  );
  await expect(rows).toHaveCount(5);
  expect((await saved(page)).magic.effects).toHaveLength(5);
  await draft.getByRole("button", { name: "Отмена", exact: true }).click();
  // "Завершить" moves the row to collapsed history, which survives reload.
  await rows
    .nth(1)
    .getByRole("button", { name: "Завершить", exact: true })
    .click();
  await expect(rows).toHaveCount(4);
  const history = effects.locator("details").filter({
    has: page.getByText("Завершённые воздействия · 1", { exact: true }),
  });
  await expect(history).not.toHaveAttribute("open", "");
  await expect(page.locator(`[data-effect="${ids[1]}"]`)).toHaveCount(0);
  await waitForSaved(page);
  await page.reload();
  const reloadedEffects = section(page, "Действующие воздействия");
  await expect(reloadedEffects.locator("[data-effect]")).toHaveCount(4);
  await expect(
    reloadedEffects.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toBeVisible();
  await expect(page.locator(`[data-effect="${ids[1]}"]`)).toHaveCount(0);
  await reloadedEffects
    .getByText("Завершённые воздействия · 1", { exact: true })
    .click();
  await expect(page.locator(`[data-effect="${ids[1]}"]`)).toContainText(
    "Воздействие 2",
  );
  await expect(page.locator(`[data-effect="${ids[1]}"]`)).toContainText(
    "Цель: Цель 2",
  );
  // The Magic tab exposes none of the effects and does not grow with them.
  await page.getByRole("button", { name: "Магия", exact: true }).click();
  await expect(page.locator("main [data-effect]")).toHaveCount(0);
  await expect(
    page.getByText("Завершённые воздействия · 1", { exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Персонаж", exact: true }).click();
  // A new record saves trimmed fields and the full multiline note.
  await page
    .getByRole("button", { name: "Добавить воздействие", exact: true })
    .click();
  const draft2 = page.locator(".active-effect-draft");
  await draft2
    .getByLabel("Название воздействия", { exact: true })
    .fill("  Длинная заметка  ");
  await draft2.getByLabel("Цель", { exact: true }).fill("Стража");
  await draft2
    .getByLabel("Сведения: условия, срок, поддержание и напоминания", {
      exact: true,
    })
    .fill(longNote);
  await draft2
    .getByRole("button", { name: "Сохранить воздействие", exact: true })
    .click();
  const created = page.locator("[data-effect]").filter({
    hasText: "Длинная заметка",
  });
  await expect(created).toHaveCount(1);
  await waitForSaved(page);
  const stored = await saved(page);
  const record = stored.magic.effects.find(
    (e) => e.name === "Длинная заметка",
  )!;
  expect(record.notes).toBe(longNote);
  expect(record.target).toBe("Стража");
  await page.reload();
  const createdReloaded = page.locator(`[data-effect="${record.id}"]`);
  await expect(createdReloaded).toContainText("Длинная заметка");
  await expect(createdReloaded).toContainText("Конец.");
  await createdReloaded
    .getByRole("button", { name: "Изменить", exact: true })
    .click();
  await expect(
    createdReloaded.getByLabel(
      /^Сведения: условия, срок, поддержание и напоминания/,
    ),
  ).toHaveValue(longNote);
});

test("IX.1 персонаж без искусств: Магия скрыта, первое обучение доступно в Образовании", async ({
  page,
}) => {
  const c = followupCharacter();
  c.identity.name = "Обычный ученик";
  c.traits.base.mind = 10;
  await load(page, c);
  const nav = page.getByRole("navigation", { name: "Разделы листа" });
  await expect(
    nav.getByRole("button", { name: "Магия", exact: true }),
  ).toHaveCount(0);
  await expect(
    nav.getByRole("button", { name: "Образование", exact: true }),
  ).toHaveCount(0);
  const tabBar = page.locator(".tab-bar");
  await expect(
    tabBar.getByRole("button", { name: "Персонаж", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await section(page, "Образование")
    .getByRole("button", { name: "Сверхъестественное обучение", exact: true })
    .click();
  await expect(
    tabBar.getByRole("button", { name: "Образование", exact: true }),
  ).toHaveCount(0);
  await expect(
    tabBar.getByRole("button", { name: "Магия", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("heading", {
      name: "Сверхъестественное обучение",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByText(/Сверхъестественные искусства ещё не освоены/),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Изученные формулы", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Текущее Напряжение", { exact: true }),
  ).toHaveCount(0);
  const start = page.getByRole("button", {
    name: "Перейти к курсу «Заклинатель»",
    exact: true,
  });
  await expect(start).toBeEnabled();
  await start.click();
  await waitForSaved(page);
  const stored = await saved(page);
  expect(
    stored.education.some((e) => e.courseId === "sorcery" && !e.completed),
  ).toBe(true);
  expect(stored.magic.arts).toHaveLength(0);
  await expect(
    nav.getByRole("button", { name: "Магия", exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByText(/Курс «Заклинатель» уже начат/),
  ).toBeVisible();
});

test("IX.1 каталог формул в Образовании: «Начать изучение» и ручное основание", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const c = caster(40);
  const known = new Set(c.magic.known);
  const common = catalogs.spells.filter(
    (s) => s.group === "common" && !known.has(s.id),
  );
  const study = common[0];
  const manualTarget = common[1];
  await load(page, c);
  const tabBar = page.locator(".tab-bar");
  await expect(
    tabBar.getByRole("button", { name: "Персонаж", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    tabBar.getByRole("button", { name: "Образование", exact: true }),
  ).toHaveCount(0);
  await section(page, "Образование")
    .getByRole("button", { name: "Сверхъестественное обучение", exact: true })
    .click();
  await page.getByLabel("Поиск магической формулы").fill(study.name);
  const studyCard = page
    .locator(".spell-list > details.spell")
    .filter({ has: page.locator("summary", { hasText: study.name }) });
  await expect(studyCard).toHaveCount(1);
  await studyCard.locator(":scope > summary").click();
  await studyCard
    .getByRole("button", { name: "Начать изучение · 14 дней", exact: true })
    .click();
  await expect(
    studyCard.locator(".badge", { hasText: "обучение" }),
  ).toBeVisible();
  await waitForSaved(page);
  let stored = await saved(page);
  expect(
    stored.education.some(
      (e) => e.courseId === `formula:${study.id}` && !e.completed,
    ),
  ).toBe(true);
  // Manual transfer into the known list requires its own reason.
  await page.getByLabel("Поиск магической формулы").fill(manualTarget.name);
  const manualCard = page
    .locator(".spell-list > details.spell")
    .filter({ has: page.locator("summary", { hasText: manualTarget.name }) });
  await expect(manualCard).toHaveCount(1);
  await manualCard.locator(":scope > summary").click();
  const reason = manualCard.getByLabel(
    `Основание внесения: ${manualTarget.name}`,
    { exact: true },
  );
  const add = manualCard.getByRole("button", {
    name: "Внести изученную ранее",
    exact: true,
  });
  await expect(add).toBeDisabled();
  await reason.fill("Перенос из бумажного листа");
  await expect(add).toBeEnabled();
  await add.click();
  await waitForSaved(page);
  stored = await saved(page);
  expect(stored.magic.known).toContain(manualTarget.id);
  expect(
    stored.rulings.some(
      (r) =>
        r.field === `Изученная формула: ${manualTarget.name}` &&
        r.reason === "Перенос из бумажного листа",
    ),
  ).toBe(true);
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
  for (const tab of ["Персонаж", "Имущество", "Магия"]) {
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
  await page
    .locator(".tab-bar")
    .getByRole("button", { name: "Персонаж", exact: true })
    .click();
  await section(page, "Образование")
    .getByRole("button", { name: "Добавить", exact: true })
    .click();
  const addDialog = page.getByRole("dialog", {
    name: "Добавить запись",
    exact: true,
  });
  await expect(addDialog).toBeVisible();
  await expect(
    addDialog.getByLabel("Курс или профессия", { exact: true }),
  ).toHaveCount(0);
  await addDialog.getByText("Своя запись", { exact: true }).click();
  await expect(
    addDialog.getByLabel("Название записи", { exact: true }),
  ).toBeVisible();
  await expand(addDialog);
  await clean(page);
  await page.getByLabel("Закрыть диалог").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("IX.1 Заклинатель с нуля: пять этапов, покупка и вложенные игровые представления", async ({
  page,
}) => {
  await page.goto("./");
  await page
    .getByRole("button", { name: "Создать персонажа", exact: true })
    .click();
  await page
    .getByText("Дополнительно: ручной ввод и броски", { exact: true })
    .click();
  await page
    .getByLabel("Ручной режим всего создания по решению Рефери", { exact: true })
    .check();
  await page.getByLabel("Ум", { exact: true }).fill("10");
  await page.getByLabel("Ум", { exact: true }).blur();
  await page
    .getByRole("button", { name: "2 Происхождение", exact: true })
    .click();
  await page.getByLabel("Возраст, лет").fill("23");
  await page.getByLabel("Возраст, лет").blur();
  await page
    .getByRole("button", { name: "3 Образование", exact: true })
    .click();
  await page.getByLabel("Поиск обучения").fill("Заклинатель");
  await page
    .getByRole("button", { name: "Добавить: Заклинатель", exact: true })
    .click();
  for (const formula of catalogs.spells
    .filter((s) => s.group === "common")
    .slice(0, 3))
    await page.getByLabel(formula.name, { exact: true }).check();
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
  // Усталость — инлайн-секция листа: модал не открывается.
  await expect(section(page, "Усталость")).toBeVisible();
  await expect(section(page, "Отдых и припасы")).toHaveCount(0);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page
    .locator(".tab-bar")
    .getByRole("button", { name: "Магия", exact: true })
    .click();
  await expand(page.locator("main"));
  await clean(page);
  expect((await saved(page)).magic.known).toHaveLength(3);
  const tabBar = page.locator(".tab-bar");
  await tabBar
    .getByRole("button", { name: "Персонаж", exact: true })
    .click();
  const magicToggle = page.getByRole("button", {
    name: "Сверхъестественное обучение",
    exact: true,
  });
  if ((await magicToggle.getAttribute("aria-expanded")) !== "true")
    await magicToggle.click();
  await expect(
    tabBar.getByRole("button", { name: "Персонаж", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    tabBar.getByRole("button", { name: "Магия", exact: true }),
  ).not.toHaveAttribute("aria-current", "page");
  await expect(
    page.getByRole("heading", {
      name: "Сверхъестественное обучение",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", {
      name: "Каталог Чар, Песен и Рун · обучение",
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Группа магических формул", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Изученные формулы", exact: true }),
  ).toHaveCount(0);
  await clean(page);
});

test("IX.1 редактор выбранного состояния: изменения и прекращение отражаются в показателях", async ({
  page,
}) => {
  await load(page, followupCharacter());
  // Добавление и правка состояния — инлайн: поля стоят прямо на листе.
  await page
    .getByLabel("Добавляемое состояние", { exact: true })
    .selectOption("injury");
  await page
    .getByRole("button", { name: "Добавить состояние", exact: true })
    .click();
  await expect(page.locator(".active-conditions")).toContainText("Увечье");
  await page
    .getByRole("button", { name: "Изменить состояние: Увечье", exact: true })
    .click();
  // Открытый инлайн-редактор сразу получает фокус на первом поле.
  await expect(
    page.getByLabel("Название состояния", { exact: true }),
  ).toBeFocused();
  await page
    .getByLabel("Поправка к применимым действиям", { exact: true })
    .fill("-1");
  await page
    .getByLabel("Поправка к дальним атакам", { exact: true })
    .fill("-1");
  await page.getByLabel("Особая поправка к БЗ", { exact: true }).fill("-1");
  await page
    .getByLabel("Ограничение скорости состоянием", { exact: true })
    .selectOption("0.5");
  await clean(page);
  await page.getByRole("button", { name: "Готово", exact: true }).click();
  // «Готово» закрывает редактор, возвращая форму добавления и фокус на неё.
  await expect(
    page.getByLabel("Название состояния", { exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByLabel("Добавляемое состояние", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByLabel("Добавляемое состояние", { exact: true }),
  ).toBeFocused();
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
