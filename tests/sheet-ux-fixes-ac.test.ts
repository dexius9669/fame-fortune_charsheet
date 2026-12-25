import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { catalogs } from "../src/data";
import { createCharacter, type Character, type Companion, type Item } from "../src/model/character";
import { setCreationStage } from "../src/engine/character";
import {
  buyItem,
  makeItem,
} from "../src/engine/equipment";
import { rollOrigin, rollTraits } from "../src/engine/core";
import { loadView } from "../src/engine/expedition";
import { makeNaturalMaterialItem } from "../src/engine/natural-materials";
import { Shop, travelRecommendations } from "../src/ui/Shop";
import { Inventory } from "../src/ui/Inventory";
import { InventoryItemRow } from "../src/ui/inventory/InventoryItemRow";
import { InventoryWallet } from "../src/ui/inventory/InventoryWallet";
import { CreationEducation } from "../src/ui/CreationEducation";
import { lossPlural, OriginStep } from "../src/ui/Generation";
import { Overview } from "../src/ui/PlaySheet";
import { Health } from "../src/ui/Sheet";
import { ActiveEffects } from "../src/ui/MagicEffects";
import { SheetSupplies } from "../src/ui/SheetSupplies";
import { count } from "../src/presentation/text";
import { normalizeShopSearch, shopGoods } from "../src/presentation/shop";
import { creationMetaText } from "../src/ui/App";
import { person, randomDice } from "./helpers";

const noop = () => {};
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const renderShop = (c: Character) =>
  renderToStaticMarkup(createElement(Shop, { c, change: noop, notice: noop }));
const renderInventory = (c: Character) =>
  renderToStaticMarkup(
    createElement(Inventory, { c, change: noop, notice: noop }),
  );
const renderOverview = (c: Character) =>
  renderToStaticMarkup(
    createElement(Overview, {
      c,
      change: noop,
      notice: noop,
      openInventory: noop,
    }),
  );
const renderItemRow = (c: Character, item: Item, expanded = true) =>
  renderToStaticMarkup(
    createElement(InventoryItemRow, {
      c,
      change: noop,
      notice: noop,
      item,
      carriers: [{ value: "self", label: "При себе" }],
      details: loadView(c, [item.id]),
      expanded,
      onToggle: noop,
      onTransfer: noop,
      onSale: noop,
      onWater: noop,
      renderStock: () => null,
    }),
  );
const renderEducation = (c: Character, compact = false) => {
  const target = globalThis as unknown as { matchMedia?: typeof matchMedia };
  const previous = target.matchMedia;
  target.matchMedia = ((query: string) => ({
    matches: compact,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof matchMedia;
  try {
    return renderToStaticMarkup(
      createElement(CreationEducation, { c, change: noop, notice: noop }),
    );
  } finally {
    if (previous === undefined) Reflect.deleteProperty(target, "matchMedia");
    else target.matchMedia = previous;
  }
};
const creation = (manual = false) => {
  const c = person();
  c.mode = "creation";
  c.generation.manual = manual;
  c.generation.manualReason = manual ? "Тест" : "";
  c.generation.capitalRoll = manual ? null : [4, 4];
  setCreationStage(c, "equipment");
  return c;
};
const condition = (id: string, name: string) => ({
  id,
  name,
  kind: "injury",
  notes: "",
  action: 0,
  physical: 0,
  ranged: 0,
  defense: 0,
  speed: 1,
  blocksMagic: false,
  active: true,
});
const porter = (c: Character, name = "Илья"): Companion => {
  const record: Companion = {
    id: `porter-${c.companions.length + 1}`,
    name,
    kind: "companion",
    capacity: 0,
    speed: 0,
    roundSpeed: 0,
    feed: 0,
    water: 0,
    rider: false,
    passengers: 0,
    coins: { gold: 0, silver: 0, bronze: 0 },
    notes: "",
    presence: "party",
  };
  c.companions.push(record);
  return record;
};
const item = (id: string) => {
  const row = makeItem(id);
  return row;
};

describe("sheet-ux-fixes: AC создания", () => {
  it("до капитала нет поиска, категорий и строк; после капитала — поиск, категории и подсказка @ac-gear-capital-gate", () => {
    const c = person();
    c.mode = "creation";
    c.generation.manual = false;
    c.generation.manualReason = "";
    c.generation.capitalRoll = null;
    setCreationStage(c, "equipment");
    const before = renderShop(c);
    expect(before).toContain("Определить начальный капитал");
    expect(before).not.toContain("Поиск товара");
    expect(before).not.toContain("Категории товаров");
    expect(before).not.toContain("shop-row");
    c.generation.capitalRoll = [4, 4];
    const after = renderShop(c);
    expect(after).not.toContain("Определить начальный капитал");
    expect(after).toContain("Поиск товара");
    expect(after).toContain("Категории товаров");
    expect(after).toContain(
      "Введите название или выберите категорию, чтобы найти товар.",
    );
    expect(after).not.toContain("shop-row");
  });

  it("ручной режим: «Кошелёк» и поиск доступны, кампанийные действия скрыты @ac-gear-manual-mode", () => {
    const c = creation(true);
    c.money.gold = 1;
    const html = renderInventory(c);
    const text = plain(html);
    expect(text).toContain("Кошелёк");
    expect(text).toContain("Золотые монеты");
    expect(text).toContain("Серебряные монеты");
    expect(text).toContain("Бронзовые монеты");
    expect(text).toContain("Поиск товара");
    expect(html).toContain('aria-label="Категории товаров"');
    expect(html).not.toContain("shop-row");
    for (const hidden of [
      "Выбрать несколько",
      "Свой предмет",
      "Переложить",
      "Израсходовать",
      "Вода",
      "Выпить",
      "Наполнить",
      "Хранилище",
    ])
      expect(html).not.toContain(hidden);
    const wallet = renderToStaticMarkup(
      createElement(InventoryWallet, {
        c,
        change: noop,
        notice: noop,
        carriers: [{ value: "self", label: "При себе" }],
      }),
    );
    expect(wallet).toContain("Золотые монеты");
    expect(wallet).not.toContain("disabled");
    expect(wallet).not.toContain("Где находится кошелёк");
    expect(wallet).not.toContain("Переложить");
  });

  it("в создании до запроса каталог свёрнут и показана подсказка @ac-gear-catalog-collapsed", () => {
    const c = creation(false);
    const html = renderShop(c);
    expect(html).toContain(
      "Введите название или выберите категорию, чтобы найти товар.",
    );
    expect(html).not.toContain("shop-row");
  });

  it("«Все» в создании отдаёт весь каталог, кроме услуг @ac-gear-catalog-all", () => {
    const c = creation(false);
    const goods = shopGoods(c, "", "", false, false);
    const expected = catalogs.gear.filter((x) => x.category !== "service");
    expect(goods.map((x) => x.id)).toEqual(expected.map((x) => x.id));
    expect(goods.some((x) => x.category === "service")).toBe(false);
  });

  it("в создании скрыты кампанийные разделы и действия, нужные действия видны @ac-gear-creation-only", () => {
    const c = creation(false);
    c.money.gold = 10;
    buyItem(c, "dagger");
    buyItem(c, "waterskin");
    buyItem(c, "waterskin");
    buyItem(c, "shirt-linen");
    buyItem(c, "club");
    const material = makeNaturalMaterialItem("бирюза", 1);
    c.items.push(material);
    const dagger = c.items.find((x) => x.catalogId === "dagger")!;
    const waterskin = c.items.find((x) => x.catalogId === "waterskin")!;
    const html = renderInventory(c);
    const text = plain(html);
    expect(text).toContain("Кинжал");
    expect(html).toContain('data-stock="waterskin"');
    expect(text).toContain("Нагрузка");
    expect(html).toContain('aria-label="Бюджет и нагрузка"');
    // Первая покупка оружия сразу основная и экипированная: пара действий
    // «Сделать основным/Убрать из основных» и «Надеть/Снять» доступна.
    expect(text).toContain("Убрать из основных");
    expect(text).toContain("Сделать основным");
    expect(text).toContain("Снять");
    expect(html).toContain("Подробнее: Кинжал");
    expect(text).toContain("Капитал и история закупки");
    for (const hidden of [
      "Выбрать несколько",
      "Свой предмет",
      "Израсходованное, потерянное и переданное",
      "Хранилище",
      "Носильщики",
      "Добавить носильщика",
      "Кошелёк",
      "Припасы и путь",
      "Местонахождение вещи",
      "Переложить",
      "Израсходовать",
      "Вода",
      "Выпить",
      "Наполнить",
    ])
      expect(text).not.toContain(hidden);
    const daggerRow = renderItemRow(c, dagger);
    expect(plain(daggerRow)).toContain("Отменить исходную покупку");
    for (const hidden of [
      "Переложить",
      "Израсходовать",
      "Местонахождение вещи",
      "Корм предназначен",
      "Вода",
      "Выпить",
      "Наполнить",
    ])
      expect(daggerRow).not.toContain(hidden);
    const skinRow = renderItemRow(c, waterskin);
    for (const hidden of [
      "Вода",
      "Выпить",
      "Наполнить",
      "Наполненность",
      "Переложить",
    ])
      expect(skinRow).not.toContain(hidden);
    const materialRow = renderItemRow(c, material);
    expect(materialRow).not.toContain("Израсходовать 1 дозу");
    expect(materialRow).not.toContain("Записать исход");
  });

  it("наследуемое имущество видно, есть предупреждение и краткая карточка животного @ac-gear-legacy-visible", () => {
    const c = creation(false);
    c.money.gold = 100;
    c.generation.capitalRoll = [6, 6];
    const inherited = item("dagger");
    inherited.name = "Кинжал деда";
    c.items.push(inherited);
    const stashed = item("rope");
    stashed.location = "stashed";
    c.items.push(stashed);
    porter(c, "Илья");
    buyItem(c, "mule");
    const mule = c.companions.find((x) => x.kind === "animal")!;
    const cargo = item("torches");
    cargo.name = "Факелы в грузе";
    cargo.location = mule.id;
    c.items.push(cargo);
    const html = renderInventory(c);
    const text = plain(html);
    expect(text).toContain("Кинжал деда");
    expect(text).toContain("Носильщики и хранилище скрыты в создании");
    expect(text).toContain("Данные сохранятся");
    expect(html).not.toContain("Куда складывать покупки");
    expect(html).toContain("carrier-card");
    expect(text).toContain("Нагрузка");
    expect(text).toContain("Корм:");
    expect(text).toContain("Факелы в грузе");
    for (const hidden of [
      "Подробнее · состояние и параметры",
      "Сесть верхом",
      "Запрячь",
      "Продать / удалить",
      "Записать полученный корм",
    ])
      expect(text).not.toContain(hidden);
  });

  it("в кампании разделы и действия имущества сохраняются @ac-gear-campaign-unchanged", () => {
    const c = person();
    c.mode = "campaign";
    c.items.push(item("dagger"), item("torches"));
    const html = renderInventory(c);
    for (const text of [
      "Выбрать несколько",
      "Свой предмет",
      "Израсходованное, потерянное и переданное",
      "Носильщики",
      "Добавить носильщика",
      "Кошелёк",
      "Припасы и путь",
      "Переложить",
    ])
      expect(plain(html)).toContain(text);
    expect(html).toContain("Израсходовать");
  });

  it("пустое состояние образования сообщает про «Все» и фильтр доступности @ac-education-empty-hint", () => {
    const c = person();
    c.mode = "creation";
    setCreationStage(c, "education");
    const html = renderEducation(c);
    const text = plain(html);
    expect(text).toContain(
      "Введите название или выберите категорию, чтобы найти обучение.",
    );
    expect(text).toContain(
      "«Все» показывает весь доступный каталог с учётом фильтра «Только доступное обучение».",
    );
    expect(html).not.toContain("course-catalog-row");
  });

  it("мобильное образование: выбранное и «Повышение Силы» вне свёрнутого блока @ac-education-mobile", () => {
    const c = person();
    c.mode = "creation";
    c.generation.manual = true;
    setCreationStage(c, "education");
    const html = renderEducation(c, true);
    const start = html.indexOf('<details class="mobile-selection-disclosure"');
    expect(start).toBeGreaterThan(-1);
    const openTag = html.slice(start, html.indexOf(">", start) + 1);
    expect(openTag).not.toContain("open");
    const end = html.indexOf("</details>", start);
    expect(end).toBeGreaterThan(start);
    expect(html.indexOf("Повышение Силы")).toBeGreaterThan(end);
    expect(html.indexOf('class="selected-courses"')).toBeGreaterThan(end);
    expect(html).toContain("Осталось");
    expect(html).toContain("Выбрано:");
  });

  it("на шаге «Происхождение» формы «потеря N пункта/пунктов» верны @ac-points-plural", () => {
    const draft = createCharacter();
    draft.identity.name = "Искатель";
    const rng = randomDice();
    rollTraits(draft, rng);
    rollOrigin(draft, rng);
    const withAge = (baseAge: number) => {
      const c = structuredClone(draft);
      c.generation.baseAge = baseAge;
      c.age = baseAge;
      c.generation.doubled = false;
      return c;
    };
    const html2 = renderToStaticMarkup(
      createElement(OriginStep, {
        c: withAge(25),
        change: noop,
        notice: noop,
      }),
    );
    expect(html2).toContain("потеря 2 пункта");
    const html3 = renderToStaticMarkup(
      createElement(OriginStep, {
        c: withAge(30),
        change: noop,
        notice: noop,
      }),
    );
    expect(html3).toContain("потеря 3 пункта");
    const forms = (n: number) => `потеря ${n} ${lossPlural(n)}`;
    expect(forms(1)).toBe("потеря 1 пункта");
    expect(forms(4)).toBe("потеря 4 пункта");
    expect(forms(5)).toBe("потеря 5 пунктов");
    expect(forms(11)).toBe("потеря 11 пунктов");
    expect(forms(21)).toBe("потеря 21 пункта");
  });

  it("поиск магазина нормализует «ё» в «е» @ac-search-yo", () => {
    const c = creation(false);
    expect(normalizeShopSearch("КОПЬЁ")).toBe("копье");
    const withoutYo = shopGoods(c, "копье", "", false, false).map((x) => x.id);
    const withYo = shopGoods(c, "копьё", "", false, false).map((x) => x.id);
    expect(withYo).toEqual(withoutYo);
    expect(withYo).toContain("spear");
  });

  it("шапка создания показывает название этапа без «шаг N из 5» @ac-stage-header", () => {
    const c = createCharacter();
    c.mode = "creation";
    c.generation.manual = false;
    expect(creationMetaText(c, 3)).toContain("Создание персонажа · Снаряжение");
    expect(creationMetaText(c, 0)).toContain("Создание персонажа · Черты");
    expect(creationMetaText(c, 3)).not.toMatch(/шаг \d+ из 5/);
  });

  it("склонение рекомендаций: 1/2/3 в UI и 5/11/21 формой @ac-recommendations-plural", () => {
    const empty = creation(false);
    expect(travelRecommendations(empty)).toHaveLength(3);
    const two = creation(false);
    two.items.push(item("ration"));
    expect(travelRecommendations(two)).toHaveLength(2);
    const one = creation(false);
    one.items.push(item("torches"), item("lantern"), item("ration"));
    const skin = item("waterskin");
    skin.waterLevel = 1;
    skin.full = true;
    one.items.push(skin);
    expect(travelRecommendations(one)).toHaveLength(1);
    expect(renderShop(empty)).toContain("3 рекомендации");
    expect(renderShop(two)).toContain("2 рекомендации");
    expect(renderShop(one)).toContain("1 рекомендация");
    expect(count(5, "рекомендация", "рекомендации", "рекомендаций")).toBe(
      "5 рекомендаций",
    );
    expect(count(11, "рекомендация", "рекомендации", "рекомендаций")).toBe(
      "11 рекомендаций",
    );
    expect(count(21, "рекомендация", "рекомендации", "рекомендаций")).toBe(
      "21 рекомендация",
    );
  });
});

describe("sheet-ux-fixes: AC игрового листа", () => {
  it("блок «Состояние» расположен выше «Образования» @ac-sheet-state-first", () => {
    const c = person();
    c.mode = "campaign";
    const html = renderOverview(c);
    const state = html.indexOf(">Состояние</h2>");
    const education = html.indexOf(">Образование</h2>");
    expect(state).toBeGreaterThan(-1);
    expect(education).toBeGreaterThan(-1);
    expect(state).toBeLessThan(education);
    expect(html).toContain("Ранение +1");
    expect(html).toContain("Лечение −1");
  });

  it("активные состояния видны в «Состоянии» без раскрытия секции @ac-sheet-conditions-in-state", () => {
    const c = person();
    c.mode = "campaign";
    c.vitals.conditions.push(condition("c1", "Увечье"), condition("c2", "Болезнь"));
    c.combat.knockedDown = true;
    const html = renderOverview(c);
    const text = plain(html);
    expect(text).toContain("Увечье");
    expect(text).toContain("Болезнь");
    expect(text).toContain("Сбит с ног");
    expect(html).toContain("Изменить состояние: Увечье");
    expect(html).toContain("Завершить состояние: Увечье");
    expect(html).toContain("Изменить состояние: Болезнь");
    expect(html).toContain("Завершить состояние: Болезнь");
    expect(html).not.toContain("Изменить состояние: Сбит с ног");
    expect(html).toContain("Завершить состояние: Сбит с ног");
    const tag =
      html.match(/<details[^>]*id="special-conditions"[^>]*>/)?.[0] ?? "";
    expect(tag).not.toBe("");
    expect(tag).not.toContain("open");
  });

  it("«Особые состояния» и «Усталость» сворачиваются с заголовками-статусами @ac-sheet-conditions-collapsed", () => {
    const c = person();
    c.mode = "campaign";
    c.vitals.conditions.push(condition("c1", "Увечье"), condition("c2", "Болезнь"));
    c.vitals.fatigue = "tired";
    const conditionsHtml = renderToStaticMarkup(
      createElement(Health, {
        c,
        change: noop,
        notice: noop,
        view: "conditions",
      }),
    );
    expect(plain(conditionsHtml)).toContain("Особые состояния · 2");
    const closedTag =
      conditionsHtml.match(/<details[^>]*id="special-conditions"[^>]*>/)?.[0] ??
      "";
    expect(closedTag).not.toContain("open");
    const editingHtml = renderToStaticMarkup(
      createElement(Health, {
        c,
        change: noop,
        notice: noop,
        view: "conditions",
        conditionId: "c1",
        onEditingDone: noop,
      }),
    );
    expect(editingHtml).toContain("Изменение состояния: Увечье");
    expect(editingHtml).toContain("Готово");
    const openTag =
      editingHtml.match(/<details[^>]*id="special-conditions"[^>]*>/)?.[0] ??
      "";
    expect(openTag).toContain("open");
    const restHtml = renderToStaticMarkup(
      createElement(Health, {
        c,
        change: noop,
        notice: noop,
        view: "rest",
      }),
    );
    expect(plain(restHtml)).toContain("Усталость · Утомлённый");
    const emptyHtml = renderToStaticMarkup(
      createElement(Health, {
        c: (() => {
          const empty = person();
          empty.mode = "campaign";
          return empty;
        })(),
        change: noop,
        notice: noop,
        view: "conditions",
      }),
    );
    expect(plain(emptyHtml)).toContain("Особые состояния · нет");
    const restedHtml = renderToStaticMarkup(
      createElement(Health, {
        c: (() => {
          const rested = person();
          rested.mode = "campaign";
          return rested;
        })(),
        change: noop,
        notice: noop,
        view: "rest",
      }),
    );
    expect(plain(restedHtml)).toContain("Усталость · Отдохнувший");
  });

  it("«Действующие воздействия» видны и без записей, кнопка — в секции @ac-effect-add-inline", () => {
    const c = person();
    c.mode = "campaign";
    const empty = renderToStaticMarkup(
      createElement(ActiveEffects, { c, change: noop, notice: noop }),
    );
    expect(empty).toContain("Действующие воздействия");
    expect(empty).toContain("Добавить воздействие");
    expect(empty).toContain("Действующих воздействий нет.");
    const overview = renderOverview(c);
    expect(overview.match(/Добавить воздействие/g) ?? []).toHaveLength(1);
    expect(overview).toContain("Действующие воздействия");
    const draft = renderToStaticMarkup(
      createElement(ActiveEffects, {
        c,
        change: noop,
        notice: noop,
        creating: true,
      }),
    );
    expect(draft).toContain("Название воздействия");
    expect(draft).toContain("Сохранить воздействие");
    expect(draft).toContain("Отмена");
  });

  it("подсказка «Расход — в имуществе» и пустое состояние припасов @ac-ammo-hint", () => {
    const withAmmo = person();
    withAmmo.mode = "campaign";
    withAmmo.items.push(item("arrows"));
    const ammo = renderToStaticMarkup(
      createElement(SheetSupplies, {
        c: withAmmo,
        change: noop,
        notice: noop,
      }),
    );
    expect(ammo).toContain("Расход — в имуществе");
    const empty = person();
    empty.mode = "campaign";
    const none = renderToStaticMarkup(
      createElement(SheetSupplies, { c: empty, change: noop, notice: noop }),
    );
    expect(plain(none)).toContain(
      "Запас воды, пищи и боеприпасов ведётся в имуществе.",
    );
  });
});
