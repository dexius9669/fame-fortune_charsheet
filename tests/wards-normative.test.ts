import { describe, expect, it } from "vitest";
import { amuletOracle, talismanOracle } from "./fixtures/ward-oracle";
import { charm, caster } from "./viii-1-helpers";
import { person } from "./helpers";
import { equip, defense, makeItem, transferItem } from "../src/engine/equipment";
import {
  amuletActions,
  itemProperties,
  linkedItemDescription,
  savingBonus,
  type SaveContext,
} from "../src/engine/magic-items";
import { assistanceAvailable, itemPool, strainLimit } from "../src/engine/magic";
import { effectiveScores } from "../src/engine/core";
const contexts: SaveContext[] = [
  "general",
  "magic",
  "dark-disaster",
  "lightning",
  "weather",
  "poison",
  "curse",
  "soul",
  "fear",
  "madness",
  "illusion",
];
describe.each(amuletOracle)("независимый оракул амулета $name", (row) => {
  it("правильные действия, числовые бонусы, иммунитеты и полные ручные условия", () => {
    const c = person(),
      item = charm(row.name);
    c.mode = "campaign";
    c.items.push(item);
    equip(c, item.id, true);
    expect(amuletActions(c, item).map((x) => x.id)).toEqual(row.actions);
    expect(amuletActions(caster(), item).map((x) => x.id)).toEqual(row.caster);
    for (const text of row.text)
      expect(linkedItemDescription(item).toLocaleLowerCase("ru")).toContain(
        text.toLocaleLowerCase("ru"),
      );
    const expected = row.saves as Record<string, number>;
    for (const context of contexts) {
      expect(savingBonus(c, context).bonus, context).toBe(
        expected[context] ?? expected.general ?? 0,
      );
      expect(savingBonus(c, context).immune, context).toBe(
        "immune" in row && row.immune === context,
      );
    }
    equip(c, item.id, false);
    for (const context of contexts)
      expect(savingBonus(c, context)).toEqual({ bonus: 0, immune: false });
    transferItem(c, item.id, 1, "stashed");
    expect(effectiveScores(c)).toEqual(c.traits.base);
  });
});
describe.each(talismanOracle)("независимый оракул талисмана $name", (row) => {
  it("обычный носитель и Заклинатель получают точный набор альтернатив", () => {
    expect(itemProperties(person(), charm(row.name)).map((x) => x.id)).toEqual(
      row.ordinary,
    );
    expect(itemProperties(caster(), charm(row.name)).map((x) => x.id)).toEqual(
      row.caster,
    );
    for (const text of row.text)
      expect(
        linkedItemDescription(charm(row.name)).toLocaleLowerCase("ru"),
      ).toContain(text.toLocaleLowerCase("ru"));
  });
});
it("Колокольчики: +2 БЗ только против физических атак владеющего магией, бонус снимается", () => {
  const c = person(),
    item = charm("Колокольчики"),
    armor = makeItem("armor-medium");
  c.items.push(item, armor);
  equip(c, item.id, true);
  equip(c, armor.id, true);
  expect(defense(c, "melee", "", false).modifier).toBe(2);
  expect(defense(c, "melee", "", true).modifier).toBe(4);
  expect(defense(c, "special-piercing", "", true).right).toBe(false);
  expect(savingBonus(c, "poison").bonus).toBe(0);
  equip(c, item.id, false);
  expect(defense(c, "melee", "", true).modifier).toBe(2);
  expect(savingBonus(c, "magic").bonus).toBe(0);
});
it.each([
  ["Пепел", 7, 9],
  ["Пепел", 11, 14],
  ["Ворон", 7, 9],
  ["Ворон", 11, 14],
] as const)("%s: %s → %s независимо от каталога", (name, base, expected) => {
  const c = person(),
    item = charm(name);
  c.traits.base.strength = base;
  c.traits.base.mind = base;
  c.items.push(item);
  equip(c, item.id, true);
  expect(effectiveScores(c)[name === "Пепел" ? "strength" : "mind"]).toBe(
    expected,
  );
  equip(c, item.id, false);
  expect(effectiveScores(c)[name === "Пепел" ? "strength" : "mind"]).toBe(base);
});
it("Жёлудь: БЗ без доспеха, точная прибавка +1, после снятия нет права", () => {
  const c = person(),
    item = charm("Жёлудь");
  c.items.push(item);
  equip(c, item.id, true);
  expect(defense(c).right).toBe(true);
  expect(defense(c).modifier).toBe(1);
  equip(c, item.id, false);
  expect(defense(c).right).toBe(false);
});
it("Бык: ручной активный режим даёт удвоение Силы и +1 против бурь", () => {
  const c = person(),
    item = charm("Бык");
  c.items.push(item);
  equip(c, item.id, true);
  expect(savingBonus(c, "weather").bonus).toBe(0);
  item.magic.activeMode = "strength";
  expect(effectiveScores(c).strength).toBe(14);
  expect(savingBonus(c, "weather").bonus).toBe(1);
  expect(savingBonus(c, "general").bonus).toBe(0);
  item.magic.activeMode = "";
  expect(savingBonus(c, "weather").bonus).toBe(0);
  expect(effectiveScores(c).strength).toBe(7);
});
it("Жёлтый: ручной режим пересчитывает предел и даёт отдельный запас", () => {
  const c = caster(3),
    item = charm("Жёлтый");
  c.items.push(item);
  equip(c, item.id, true);
  item.magic.activeMode = "yellow";
  expect(strainLimit(c)).toBe(5);
  expect(itemPool(c, item)).toBe(3);
  expect(effectiveScores(c).strength).toBe(12);
  c.magic.strain = 4;
  c.vitals.wounds = 1;
  item.magic.activeMode = "";
  expect(effectiveScores(c).strength).toBe(7);
  expect(c.magic.strain).toBe(4);
  expect(c.vitals.wounds).toBe(1);
});
it.each([
  [3, 1, 8, 1, 2],
  [6, 2, 9, 1, 3],
  [11, 3, 10, 2, 6],
] as const)(
  "отдельные запасы при Пределе %s: Волосы %s, Лотос %s, Жемчужина %s, меч %s",
  (limit, hair, lotus, pearl, sword) => {
    const c = caster(limit);
    for (const [name, value] of [
      ["Волосы", hair],
      ["Лотос", lotus],
      ["Жемчужина", pearl],
    ] as const) {
      const item = charm(name);
      c.items.push(item);
      equip(c, item.id, true);
      expect(itemPool(c, item)).toBe(value);
    }
    const item = makeItem("shortsword");
    item.magic.enchanted = true;
    item.magic.gift = "Меч заклинаний";
    c.items.push(item);
    equip(c, item.id, true);
    expect(itemPool(c, item)).toBe(sword);
  },
);
it("Жемчужина: предметная помощь включается только в режиме резерва", () => {
  const c = caster(11),
    item = charm("Жемчужина");
  c.items.push(item);
  equip(c, item.id, true);
  expect(itemPool(c, item)).toBe(2);
  expect(assistanceAvailable(c, item)).toBe(0);
  item.magic.activeMode = "trance";
  expect(assistanceAvailable(c, item)).toBe(0);
  item.magic.activeMode = "reserve";
  expect(itemPool(c, item)).toBe(2);
  expect(assistanceAvailable(c, item)).toBe(2);
});
