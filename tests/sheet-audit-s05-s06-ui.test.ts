import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { Character } from "../src/model/character";
import {
  assignFeed,
  buyItem,
  equip,
  makeItem,
  makePrimary,
  movement,
} from "../src/engine/equipment";
import { modifiers, weakened, weakenedActive } from "../src/engine/core";
import { logisticsRecommendations as recommendations } from "../src/engine/logistics";
import { LoadSummary } from "../src/ui/Inventory";
import { Health, Summary } from "../src/ui/Sheet";
import { LogisticsSummary } from "../src/ui/inventory/LogisticsSummary";
import { TransferItemDialog } from "../src/ui/inventory/TransferItemDialog";
import { purchasePreview } from "../src/ui/Shop";
import { person } from "./helpers";

const noChange = () => {};
/** Видимый текст разметки: теги заменяются пробелом, пробелы схлопываются. */
const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const summary = (c: Character) =>
  renderToStaticMarkup(
    createElement(Summary, { c, change: noChange, notice: noChange }),
  );
const loadSummary = (c: Character) =>
  renderToStaticMarkup(createElement(LoadSummary, { c }));
const restSections = (c: Character) =>
  renderToStaticMarkup(
    createElement(Health, {
      c,
      change: noChange,
      notice: noChange,
      view: "rest",
    }),
  );
const conditionSections = (
  c: Character,
  props: { conditionId?: string; onEditingDone?: () => void } = {},
) =>
  renderToStaticMarkup(
    createElement(Health, {
      c,
      change: noChange,
      notice: noChange,
      view: "conditions",
      ...props,
    }),
  );
const logisticsSummary = (c: Character) =>
  renderToStaticMarkup(createElement(LogisticsSummary, { c }));
const transferDialog = (c: Character, ids: string[]) =>
  renderToStaticMarkup(
    createElement(TransferItemDialog, {
      c,
      change: noChange,
      notice: noChange,
      ids,
      initialQuantity: 1,
      carriers: [
        { value: "self", label: "При себе" },
        ...c.companions.map((x) => ({ value: x.id, label: x.name })),
      ],
      close: noChange,
    }),
  );
/** Сила 7 даёт вместимость 11 и строку таблицы снаряжения source-rules.md:1342. */
const strong = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  c.traits.base.strength = 7;
  return c;
};
/** Кошелёк пуст: проверки Нагрузки идут без веса монет. */
const paid = (c: Character) => {
  c.money = { gold: 0, silver: 0, bronze: 0 };
  return c;
};
const skins = (c: Character, quantity: number, level: number) => {
  const row = makeItem("waterskin");
  row.quantity = quantity;
  row.waterLevel = level;
  row.full = level > 0;
  c.items.push(row);
  return row;
};
const rations = (c: Character, quantity: number) => {
  const row = makeItem("ration");
  row.quantity = quantity;
  c.items.push(row);
  return row;
};
/** Сила 7, надетый тяжёлый доспех, составной лук основным и булава. */
const armored = () => {
  const c = strong();
  buyItem(c, "armor-heavy");
  const armor = c.items.find((x) => x.catalogId === "armor-heavy")!;
  equip(c, armor.id, true);
  buyItem(c, "compositebow");
  const bow = c.items.find((x) => x.catalogId === "compositebow")!;
  makePrimary(c, bow.id);
  buyItem(c, "mace");
  return paid(c);
};
/** Персонаж, боевой конь, шесть рационов, двенадцать полных бурдюков, фураж. */
const camp = () => {
  const c = person();
  c.money.gold = 100;
  c.generation.capitalRoll = [6, 6];
  buyItem(c, "warhorse");
  const horse = c.companions.find((x) => x.kind === "animal")!;
  rations(c, 6);
  skins(c, 12, 1);
  assignFeed(c, buyItem(c, "fodder", 4), horse.id, 4);
  return c;
};
const halfNorm = (c: Character) => {
  c.vitals.foodRate = "half";
  c.vitals.waterRate = "half";
  c.vitals.foodFactor = 2;
  c.vitals.waterFactor = 2;
  return c;
};
const wounded = () => {
  const c = person();
  c.vitals.initialWoundLimit = 3;
  c.vitals.wounds = 2;
  return c;
};
const enrage = (c: Character) => {
  c.vitals.conditions.push({
    id: "berserk-1",
    name: "Ярость берсерка",
    kind: "berserk",
    notes: "",
    action: 0,
    physical: 0,
    ranged: 0,
    defense: 0,
    speed: 1,
    blocksMagic: true,
    active: true,
  });
  return c;
};

describe("S06: обе сводки называют причину ограничения скорости", () => {
  it("сводка листа и имущество показывают «4/11 · Обременён из-за доспеха»", () => {
    const c = armored(),
      pace = movement(c);
    expect(pace).toMatchObject({
      load: 4,
      capacity: 11,
      // S06: движок — единственный писатель действующей степени и подписи.
      rank: 1,
      name: "Обременён из-за доспеха",
      burdenRank: 0,
      burdenName: "Обычное",
      factor: 0.5,
      round: 6,
      tooHeavyArmor: true,
    });
    expect(pace.speedLimit).toEqual({
      factor: 0.5,
      rank: 1,
      name: "Обременён из-за доспеха",
      cause: "armor",
    });
    const strip = plain(summary(c));
    expect(strip).toContain("4 / 11 Обременён из-за доспеха");
    expect(strip).not.toContain("Обычное");
    const inventory = plain(loadSummary(c));
    expect(inventory).toContain("При себе: 4/11 · Обременён из-за доспеха");
    expect(inventory).not.toContain("Не обременён");
  });
  it("перенос и рекомендация читают ту же действующую степень", () => {
    const c = strong();
    buyItem(c, "armor-heavy");
    equip(c, c.items.find((x) => x.catalogId === "armor-heavy")!.id, true);
    buyItem(c, "mace");
    buyItem(c, "mule");
    const mule = c.companions[0];
    paid(c);
    const torches = makeItem("torches");
    c.items.push(torches);
    const preview = plain(transferDialog(c, [torches.id]));
    expect(preview).toContain("При себе: 4/11 · Обременён из-за доспеха");
    expect(preview).toContain(`${mule.name}: 1/18 · Обычное`);
    expect(preview).not.toContain("Обременение");
    expect(recommendations(c).find((x) => x.id === "burden:self")?.text).toBe(
      "Персонаж обременён из-за доспеха: скорость не выше половины.",
    );
  });
  it("предпросмотр покупки в магазине называет ту же причину", () => {
    const c = strong();
    buyItem(c, "armor-heavy");
    equip(c, c.items.find((x) => x.catalogId === "armor-heavy")!.id, true);
    buyItem(c, "mule");
    const mule = c.companions[0];
    // Кошелёк остаётся на покупку: сто монет занимают одну единицу Нагрузки.
    c.money = { gold: 0, silver: 0, bronze: 100 };
    expect(purchasePreview(c, "self", "torches", 1)).toBe(
      "После покупки: при себе 5/11 · Обременён из-за доспеха",
    );
    expect(purchasePreview(c, mule.id, "torches", 1)).toBe(
      `После покупки: при себе 4/11 · Обременён из-за доспеха · ${mule.name} 1/18 · Не обременён`,
    );
  });
  it("БЗ и штрафы к броскам не меняются: −2 за доспех не вводится", () => {
    const c = armored(),
      strip = plain(summary(c));
    expect(strip).toContain("6 м/раунд");
    expect(strip).not.toContain("Ослаблен");
    expect(modifiers(c)).toMatchObject({ action: 0, physical: 0, weak: 0 });
  });
  it("перегрузка остаётся строже доспеха в обеих сводках", () => {
    const c = armored();
    skins(c, 20, 1);
    expect(movement(c).speedLimit).toEqual({
      factor: 0.25,
      rank: 2,
      name: "Перегрузка",
      cause: "burden",
    });
    expect(plain(summary(c))).toContain("24 / 11 Перегрузка");
    expect(plain(loadSummary(c))).toContain("При себе: 24/11 · Перегрузка");
  });
  it("обременение грузом и обычная Нагрузка остаются прежними", () => {
    const burdened = paid(strong());
    skins(burdened, 12, 1);
    expect(plain(summary(burdened))).toContain("12 / 11 Обременение");
    expect(plain(loadSummary(burdened))).toContain(
      "При себе: 12/11 · Обременение",
    );
    const normal = paid(strong());
    skins(normal, 5, 1);
    expect(plain(summary(normal))).toContain("5 / 11 Обычное");
    expect(plain(loadSummary(normal))).toContain(
      "При себе: 5/11 · Не обременён",
    );
  });
});

describe("S05: подпись Ослабления только при действующем ограничении", () => {
  it("2 ранения из 3 без Ярости показывают «Ослаблен»", () => {
    const c = wounded();
    expect(weakened(c)).toBe(true);
    expect(weakenedActive(c)).toBe(true);
    expect(plain(summary(c))).toContain("Ранен · Ослаблен");
  });
  it("при Ярости берсерка подписи нет, после её завершения она возвращается", () => {
    const c = enrage(wounded());
    expect(weakened(c)).toBe(true);
    expect(weakenedActive(c)).toBe(false);
    expect(plain(summary(c))).not.toContain("Ослаблен");
    for (const condition of c.vitals.conditions) condition.active = false;
    expect(weakenedActive(c)).toBe(true);
    expect(plain(summary(c))).toContain("Ранен · Ослаблен");
  });
  it("Увечье остаётся самостоятельным состоянием при Ярости", () => {
    const c = enrage(wounded());
    c.vitals.conditions.push({
      id: "injury-1",
      name: "Увечье",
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
    expect(weakenedActive(c)).toBe(false);
    expect(plain(summary(c))).not.toContain("Ослаблен");
    expect(c.vitals.conditions.find((x) => x.kind === "injury")?.active).toBe(
      true,
    );
    expect(c.vitals.conditions.find((x) => x.kind === "berserk")?.active).toBe(
      true,
    );
  });
  it("погибший Персонаж не подписан Ослаблением", () => {
    const c = wounded();
    c.vitals.wounds = 3;
    const strip = plain(summary(c));
    expect(strip).toContain("Погиб");
    expect(strip).not.toContain("Ослаблен");
  });
});

describe("S01: инлайн-секция усталости и сводка показывают остаток и базовую потребность", () => {
  it("на листе остаётся только секция усталости без блока «Отдых и припасы»", () => {
    const text = plain(restSections(halfNorm(camp())));
    expect(text).toContain("Обычная физическая усталость");
    expect(text).toContain("Причина усталости");
    expect(text).not.toContain("Отдых и припасы");
    expect(text).not.toContain("Получаемая суточная норма пищи");
    expect(text).not.toContain("Часов с полной нормы пищи");
    expect(text).not.toContain("Базовая потребность человека");
    expect(text).not.toContain("Полноценный отдых");
    expect(text).not.toContain("Итоговая Усталость");
    expect(text).not.toContain("Поправка к физическим действиям");
  });
  it("половинная норма не меняет физический остаток и базовую потребность", () => {
    const full = plain(logisticsSummary(camp()));
    const half = plain(logisticsSummary(halfNorm(camp())));
    for (const text of [full, half]) {
      expect(text).toContain("пища: 6 дней · вода отряда 2 дня");
      expect(text).toContain("Доступно: 6 дневных рационов · 12 бурдюков воды");
      expect(text).toContain("1 дневной рацион в сутки");
      expect(text).toContain("Вода: 1 бурдюк в сутки");
      expect(text).toContain("Вода: 5 бурдюков в сутки");
      expect(text).toContain("Общая потребность воды: 6 бурдюков в сутки");
    }
    expect(half).toBe(full);
  });
  it("состояния добавляются и правятся инлайн, без модала", () => {
    const c = person();
    const adding = conditionSections(c);
    expect(adding).toContain("Добавляемое состояние");
    expect(adding).toContain("Добавить состояние");
    expect(adding).not.toContain("<dialog");
    c.vitals.conditions.push({
      id: "injury-1",
      name: "Увечье",
      kind: "injury",
      notes: "",
      action: 0,
      physical: 0,
      ranged: 0,
      defense: 0,
      speed: 1,
      active: true,
      blocksMagic: false,
    });
    const editing = conditionSections(c, {
      conditionId: "injury-1",
      onEditingDone: noChange,
    });
    expect(editing).toContain("Название состояния");
    expect(editing).toContain("Поправка к применимым действиям");
    expect(editing).toContain("Готово");
    expect(editing).not.toContain("<dialog");
  });
});
