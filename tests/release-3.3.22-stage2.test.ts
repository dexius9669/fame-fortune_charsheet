import { describe, expect, it } from "vitest";
import { catalogs } from "../src/data";
import { effectiveScores } from "../src/engine/core";
import {
  itemDefinition,
  makeItem,
  consumeSupply,
  transferItem,
} from "../src/engine/equipment";
import {
  householdEnchantmentCosts,
  permanentConsecrationCost,
  recordEnchantment,
  recordPermanentConsecration,
  starterFormulas,
  dedicatedWeaponBonus,
  weaponAnnualCost,
  weaponDedicationSummary,
  enchantmentUsage,
} from "../src/engine/magic";
import { savingBonus } from "../src/engine/magic-items";
import {
  makeNaturalMaterialItem,
  naturalMaterialAwakened,
  naturalMaterialCatalogId,
  naturalMaterialEffectActive,
  naturalMaterialOf,
  recordNaturalMaterialOutcome,
  setNaturalMaterialActive,
  setNaturalMaterialAwakened,
  setNaturalMaterialMode,
} from "../src/engine/natural-materials";
import { logistics } from "../src/engine/logistics";
import { waterStock } from "../src/engine/expedition";
import { exportCharacter, importJson, validateCharacter } from "../src/storage";
import { caster } from "./viii-1-helpers";
import { person } from "./helpers";
import type { Character } from "../src/model/character";

const roundtrip = (c: Character) =>
  importJson(exportCharacter(c)).characters[0];

describe("3.3.22: каталог формул и обереги", () => {
  it("содержит 131 формулу и шесть новых формул с режимами", () => {
    expect(catalogs.spells).toHaveLength(131);
    for (const [id, group, cost] of [
      ["common:взаимопонимание", "common", 2],
      ["special:проклятие-или-запрет", "special", 8],
      ["light:освящение", "light", 4],
      ["light:экзорцизм", "light", 7],
      ["dark:управление-мёртвыми", "dark", 3],
      ["dark:оживление-мёртвых", "dark", 6],
    ] as const) {
      const spell = catalogs.spells.find((x) => x.id === id);
      expect(spell, id).toMatchObject({ group });
      expect(spell!.modes[0].cost, id).toBe(cost);
    }
    expect(
      catalogs.spells.find((x) => x.id === "special:проклятие-или-запрет")!
        .body,
    ).toContain("Проклятие");
  });
  it("начальные Общие формулы включают Взаимопонимание при Пределе 3", () => {
    const c = person();
    c.traits.base.mind = 10;
    expect(starterFormulas(c).map((x) => x.id)).toContain(
      "common:взаимопонимание",
    );
  });
  it("обереги 3.3.22 сохраняют 36 позиций и обновлённые формулировки", () => {
    expect(catalogs.magicItems).toHaveLength(36);
    const text = (name: string) =>
      catalogs.magicItems.find((x) => x.name === name)!.body;
    expect(text("Алмаз")).toContain("При полной и частичной защите удар безвреден");
    expect(text("Петух")).toContain("При равенстве повторите бросок");
    expect(text("Красный коралл")).toContain(
      "В схватке его делают каждый раунд, вне схватки — каждую минуту",
    );
    expect(text("Кровь")).toContain("могут превысить свои естественные пределы");
  });
});

describe("3.3.22: покровители животных", () => {
  it("+1 к спасброскам против Чар только у действующего союза", () => {
    const c = person();
    expect(savingBonus(c, "magic")).toEqual({ bonus: 0, immune: false });
    c.magic.animalPatron = {
      species: "Волк",
      active: true,
      activity: "Стаи лесных волков",
      obligations: "Не нападать на волков",
      abilities: "Облик волка без Напряжения",
      call: "Зов стаи за 2 Напряжения",
      loss: "Союз разорван",
      notes: "Запись Рефери",
    };
    expect(savingBonus(c, "magic").bonus).toBe(1);
    expect(savingBonus(c, "general").bonus).toBe(0);
    const restored = roundtrip(c);
    expect(restored.magic.animalPatron).toEqual(c.magic.animalPatron);
    restored.magic.animalPatron!.active = false;
    expect(savingBonus(restored, "magic").bonus).toBe(0);
  });
  it("не требует обязательного поля в старом JSON", () => {
    const c = person();
    delete c.magic.animalPatron;
    expect(() => validateCharacter(JSON.parse(exportCharacter(c)).character)).not.toThrow();
  });
});

describe("3.3.22: природные магические материалы", () => {
  it("каталог и инвентарная единица roundtrip без потери учёта", () => {
    expect(catalogs.naturalMaterials).toHaveLength(16);
    const c = person();
    const item = makeNaturalMaterialItem("бирюза", 2);
    c.items.push(item);
    expect(item.catalogId).toBe(naturalMaterialCatalogId("бирюза"));
    expect(naturalMaterialOf(item)?.name).toBe("Бирюза");
    expect(itemDefinition(item)).toMatchObject({
      category: "natural-material",
      load: 0,
    });
    const restored = roundtrip(c);
    expect(restored.items[0]).toMatchObject({
      naturalMaterialId: "бирюза",
      naturalAwakened: false,
      naturalActive: false,
      quantity: 2,
    });
    expect(itemDefinition(restored.items[0]).category).toBe("natural-material");
  });
  it("отклоняет неизвестный природный материал при импорте", () => {
    const c = person();
    const item = makeNaturalMaterialItem("бирюза");
    item.naturalMaterialId = "несуществующий";
    item.catalogId = "natural:несуществующий";
    c.items.push(item);
    expect(() =>
      validateCharacter(JSON.parse(exportCharacter(c)).character),
    ).toThrow(/природный материал/);
  });
  it("пассивные свойства включаются только явно и после пробуждения", () => {
    const c = person();
    const turquoise = makeNaturalMaterialItem("бирюза");
    c.items.push(turquoise);
    const before = structuredClone(c);
    expect(() => setNaturalMaterialActive(c, turquoise.id, true)).toThrow(
      /пробужд/,
    );
    expect(c).toEqual(before);
    setNaturalMaterialAwakened(c, turquoise.id, true);
    expect(naturalMaterialAwakened(turquoise)).toBe(true);
    expect(naturalMaterialEffectActive(turquoise)).toBe(false);
    expect(savingBonus(c, "hatred").immune).toBe(false);
    setNaturalMaterialActive(c, turquoise.id, true);
    expect(naturalMaterialEffectActive(turquoise)).toBe(true);
    expect(savingBonus(c, "hatred").immune).toBe(true);
    setNaturalMaterialActive(c, turquoise.id, false);
    expect(savingBonus(c, "hatred").immune).toBe(false);
  });
  it.each([
    ["беитириус", "lightning", 3, false],
    ["лисья-шкура", "enchantment", 2, false],
    ["портулак", "enchantment", 2, false],
    ["портулак", "madness", 2, false],
    ["рябина", "magic", 1, false],
    ["шкура-беитира", "weather", 3, false],
    ["белый-кремень", "soul", 0, true],
    ["бирюза", "hatred", 0, true],
    ["лазурит", "madness", 0, true],
    ["сердце-чибиса", "memory", 0, true],
    ["пух-птенца-рух", "fear", 0, true],
  ] as const)(
    "%s: пассивный вклад в контексте %s",
    (materialId, context, bonus, immune) => {
      const c = person();
      const item = makeNaturalMaterialItem(materialId);
      c.items.push(item);
      if (naturalMaterialOf(item)!.awakeningRequired)
        setNaturalMaterialAwakened(c, item.id, true);
      setNaturalMaterialActive(c, item.id, true);
      expect(savingBonus(c, context)).toEqual({ bonus, immune });
      if (materialId === "беитириус")
        expect(savingBonus(c, "magic").bonus).toBe(0);
    },
  );
  it("Лунная роза: явный плод временно усиливает Черты по постоянным значениям", () => {
    const c = person();
    Object.assign(c.traits.base, {
      strength: 10,
      health: 10,
      mind: 10,
      insight: 7,
    });
    const rose = makeNaturalMaterialItem("лунная-роза");
    c.items.push(rose);
    expect(naturalMaterialAwakened(rose)).toBe(true);
    expect(() => setNaturalMaterialAwakened(c, rose.id, false)).toThrow();
    expect(effectiveScores(c).strength).toBe(10);
    setNaturalMaterialMode(c, rose.id, "light-fruit");
    expect(effectiveScores(c)).toMatchObject({
      strength: 12,
      health: 12,
      mind: 10,
      insight: 7,
    });
    expect(c.traits.permanent.strength).toBe(0);
    setNaturalMaterialMode(c, rose.id, "dark-fruit");
    expect(effectiveScores(c)).toMatchObject({
      strength: 10,
      health: 10,
      mind: 12,
      insight: 9,
    });
    expect(() => setNaturalMaterialMode(c, rose.id, "что-то")).toThrow();
  });
  it("перенос, расход дозы и отключение снимают пассивный вклад", () => {
    const c = person();
    const rowan = makeNaturalMaterialItem("рябина", 2);
    c.items.push(rowan);
    setNaturalMaterialAwakened(c, rowan.id, true);
    setNaturalMaterialActive(c, rowan.id, true);
    expect(savingBonus(c, "magic").bonus).toBe(1);
    transferItem(c, rowan.id, 1, "stashed");
    expect(savingBonus(c, "magic").bonus).toBe(1);
    consumeSupply(c, rowan.id);
    expect(savingBonus(c, "magic").bonus).toBe(0);
  });
  it("ручной исход пишется в журнал без автоматических бросков и правок Черт", () => {
    const c = person();
    const henbane = makeNaturalMaterialItem("белена");
    c.items.push(henbane);
    const before = structuredClone(c.traits);
    recordNaturalMaterialOutcome(
      c,
      henbane.id,
      "Сжечь ночью",
      "9–11: является призрак",
    );
    expect(c.records.at(-1)).toMatchObject({
      kind: "material",
      name: "Белена · Сжечь ночью",
      result: "9–11: является призрак",
    });
    expect(c.traits).toEqual(before);
    expect(() =>
      recordNaturalMaterialOutcome(c, henbane.id, "", ""),
    ).toThrow();
  });
});

describe("3.3.22: начертательная магия", () => {
  it("посвящение оружия: удвоенная/половинная Б и годовая стоимость", () => {
    for (const [b, favored, other, normal, dedicated] of [
      [1, 2, 1, 3, 6],
      [2, 4, 1, 6, 12],
      [3, 6, 2, 9, 18],
    ] as const) {
      expect(dedicatedWeaponBonus(b, true)).toBe(favored);
      expect(dedicatedWeaponBonus(b, false)).toBe(other);
      expect(weaponAnnualCost(b, false)).toBe(normal);
      expect(weaponAnnualCost(b, true)).toBe(dedicated);
    }
    const c = person();
    const sword = makeItem("shortsword");
    sword.magic.enchanted = true;
    sword.magic.B = 3;
    sword.magic.dedicationTarget = "Нежить";
    c.items.push(sword);
    expect(weaponDedicationSummary(sword)).toMatchObject({
      dedicated: true,
      baseB: 3,
      favored: 6,
      other: 2,
      baseAnnualCost: 9,
      annualCost: 18,
    });
    const restored = roundtrip(c);
    expect(restored.items[0].magic.dedicationTarget).toBe("Нежить");
    expect(weaponDedicationSummary(restored.items[0]).annualCost).toBe(18);
  });
  it("бытовое зачарование бурдюка удваивает вместимость воды", () => {
    expect(householdEnchantmentCosts.waterskin).toBe(5);
    const c = person();
    const skin = makeItem("waterskin");
    skin.waterLevel = 1;
    skin.full = true;
    c.items.push(skin);
    expect(waterStock(c, [skin.id]).water).toBe(1);
    expect(logistics(c).water).toBe(1);
    skin.magic.household = "Вмещает два дневных запаса воды";
    skin.magic.householdWater = true;
    expect(waterStock(c, [skin.id]).water).toBe(2);
    expect(logistics(c).water).toBe(2);
    const restored = roundtrip(c);
    expect(restored.items[0].magic.householdWater).toBe(true);
    expect(waterStock(restored, [restored.items[0].id]).water).toBe(2);
  });
  it("«Выпить» из зачарованного бурдюка расходует один дневной запас", () => {
    const c = person();
    const skin = makeItem("waterskin");
    skin.waterLevel = 1;
    skin.full = true;
    skin.magic.householdWater = true;
    c.items.push(skin);
    consumeSupply(c, skin.id);
    expect(skin.waterLevel).toBe(0.5);
    expect(skin.full).toBe(true);
    expect(waterStock(c, [skin.id]).water).toBe(1);
    consumeSupply(c, skin.id);
    expect(skin.waterLevel).toBe(0);
    expect(skin.full).toBe(false);
    expect(waterStock(c, [skin.id]).water).toBe(0);
    const normal = makeItem("waterskin");
    normal.waterLevel = 1;
    normal.full = true;
    c.items.push(normal);
    consumeSupply(c, normal.id);
    expect(normal.waterLevel).toBe(0);
  });
  it("журнал зачарований проверяет предел и записывает постоянное Освящение 4", () => {
    const c = caster(40);
    expect(permanentConsecrationCost).toBe(4);
    recordPermanentConsecration(c, "Алтарь");
    expect(c.magic.enchantments[0]).toMatchObject({
      name: "Постоянное Освящение: Алтарь",
      kind: "item",
      cost: 4,
      pattern: "Освящение",
    });
    expect(enchantmentUsage(c).annual).toBe(4);
    recordEnchantment(c, {
      name: "Бытовое зачарование: плащ",
      kind: "item",
      cost: 1,
      notes: "Плащ не промокает под дождём",
    });
    expect(enchantmentUsage(c).annual).toBe(5);
    const small = caster(4);
    recordPermanentConsecration(small, "Камень");
    expect(() =>
      recordEnchantment(small, {
        name: "Лишнее",
        kind: "item",
        cost: 1,
        notes: "Сверх предела",
      }),
    ).toThrow(/предел/);
  });
});
