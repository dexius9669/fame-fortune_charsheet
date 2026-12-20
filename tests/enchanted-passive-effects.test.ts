import { describe, expect, it } from "vitest";
import {
  activeYellow,
  effectiveScores,
  hasSorcery,
  woundLimit,
} from "../src/engine/core";
import { addWounds, equip, healthStatus, makeItem } from "../src/engine/equipment";
import { attackProfile, weaponUse } from "../src/engine/combat";
import {
  itemPool,
  assistanceAvailable,
  strainLimit,
  spellSaveModifier,
  weaponDedicationSummary,
} from "../src/engine/magic";
import {
  itemProperties,
  savingBonus,
  setItemEnchanted,
} from "../src/engine/magic-items";
import { appliedItemProperties } from "../src/engine/magic/item-properties";
import { charm, caster } from "./viii-1-helpers";
import { formula, person, trained } from "./helpers";

function wear(name: string, c = caster(10)) {
  const item = charm(name);
  c.items.push(item);
  equip(c, item.id, true);
  return { c, item };
}

describe("P1: незачарованный предмет не даёт пассивных магических эффектов", () => {
  it("Колокольчики, Жабий камень, Воздух, Топаз и Распятие теряют бонусы и иммунитеты", () => {
    const bells = wear("Колокольчики");
    expect(savingBonus(bells.c, "magic").bonus).toBe(1);
    setItemEnchanted(bells.item, false);
    expect(savingBonus(bells.c, "magic").bonus).toBe(0);

    const toad = wear("Жабий камень");
    expect(savingBonus(toad.c, "curse").immune).toBe(true);
    expect(savingBonus(toad.c, "magic").bonus).toBe(1);
    setItemEnchanted(toad.item, false);
    expect(savingBonus(toad.c, "curse").immune).toBe(false);
    expect(savingBonus(toad.c, "magic").bonus).toBe(0);

    const air = wear("Воздух");
    expect(savingBonus(air.c, "soul").immune).toBe(true);
    expect(savingBonus(air.c, "magic").bonus).toBe(1);
    setItemEnchanted(air.item, false);
    expect(savingBonus(air.c, "soul").immune).toBe(false);
    expect(savingBonus(air.c, "magic").bonus).toBe(0);

    const topaz = wear("Топаз");
    expect(savingBonus(topaz.c, "fear").immune).toBe(true);
    setItemEnchanted(topaz.item, false);
    expect(savingBonus(topaz.c, "fear").immune).toBe(false);

    const cross = wear("Распятие");
    expect(savingBonus(cross.c, "magic").bonus).toBe(1);
    expect(savingBonus(cross.c, "dark-disaster").bonus).toBe(1);
    setItemEnchanted(cross.item, false);
    expect(savingBonus(cross.c, "magic").bonus).toBe(0);
    expect(savingBonus(cross.c, "dark-disaster").bonus).toBe(0);
  });

  it("Агат и Жёлудь теряют иммунитеты и бонусы спасбросков", () => {
    const agate = wear("Агат");
    expect(savingBonus(agate.c, "poison").immune).toBe(true);
    expect(savingBonus(agate.c, "weather").bonus).toBe(2);
    expect(savingBonus(agate.c, "lightning").bonus).toBe(2);
    setItemEnchanted(agate.item, false);
    expect(savingBonus(agate.c, "poison").immune).toBe(false);
    expect(savingBonus(agate.c, "weather").bonus).toBe(0);
    expect(savingBonus(agate.c, "lightning").bonus).toBe(0);

    const acorn = wear("Жёлудь");
    expect(savingBonus(acorn.c, "lightning").bonus).toBe(3);
    expect(savingBonus(acorn.c, "general").bonus).toBe(1);
    setItemEnchanted(acorn.item, false);
    expect(savingBonus(acorn.c, "lightning").bonus).toBe(0);
    expect(savingBonus(acorn.c, "general").bonus).toBe(0);
  });

  it("общие М и прибавка к спасброскам и дар Меча заклинаний требуют зачарования", () => {
    const c = person();
    c.mode = "campaign";
    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.enchanted = true;
    sword.magic.save = 2;
    sword.magic.M = 2;
    c.items.push(sword);
    expect(savingBonus(c, "magic").bonus).toBe(2);
    setItemEnchanted(sword, false);
    expect(savingBonus(c, "magic").bonus).toBe(0);

    const bearer = person();
    bearer.mode = "campaign";
    const gift = makeItem("shortsword");
    gift.equipped = true;
    gift.magic.enchanted = true;
    gift.magic.gift = "Меч заклинаний";
    bearer.items.push(gift);
    expect(savingBonus(bearer, "magic").bonus).toBe(1);
    setItemEnchanted(gift, false);
    expect(savingBonus(bearer, "magic").bonus).toBe(0);
  });

  it("отдельный запас, дар Меча заклинаний и −1 к спасброску формул требуют зачарования", () => {
    const c = caster(3);
    const hair = charm("Волосы");
    c.items.push(hair);
    equip(c, hair.id, true);
    expect(itemPool(c, hair)).toBe(1);
    expect(assistanceAvailable(c, hair)).toBe(1);
    setItemEnchanted(hair, false);
    expect(itemPool(c, hair)).toBe(0);
    expect(assistanceAvailable(c, hair)).toBe(0);

    const fixed = makeItem("dagger");
    fixed.equipped = true;
    fixed.magic.enchanted = true;
    fixed.magic.poolKind = "fixed";
    fixed.magic.poolFixed = 5;
    c.items.push(fixed);
    expect(itemPool(c, fixed)).toBe(5);
    expect(assistanceAvailable(c, fixed)).toBe(5);
    setItemEnchanted(fixed, false);
    expect(itemPool(c, fixed)).toBe(0);
    expect(assistanceAvailable(c, fixed)).toBe(0);

    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.enchanted = true;
    sword.magic.gift = "Меч заклинаний";
    c.items.push(sword);
    expect(itemPool(c, sword)).toBe(2);
    expect(assistanceAvailable(c, sword)).toBe(2);
    expect(spellSaveModifier(c, formula("Создание плодов"))).toBe(-1);
    setItemEnchanted(sword, false);
    expect(itemPool(c, sword)).toBe(0);
    expect(assistanceAvailable(c, sword)).toBe(0);
    expect(spellSaveModifier(c, formula("Создание плодов"))).toBe(0);
  });

  it("Спаситель жизни не спасает незачарованный меч", () => {
    const plain = person();
    plain.mode = "campaign";
    plain.vitals.initialWoundLimit = 2;
    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.gift = "Спаситель жизни";
    plain.items.push(sword);
    addWounds(plain, 2);
    expect(healthStatus(plain)).toBe("Погиб");

    const blessed = person();
    blessed.mode = "campaign";
    blessed.vitals.initialWoundLimit = 2;
    const relic = makeItem("shortsword");
    relic.equipped = true;
    relic.magic.enchanted = true;
    relic.magic.gift = "Спаситель жизни";
    blessed.items.push(relic);
    addWounds(blessed, 2);
    expect(healthStatus(blessed)).toContain("Жив благодаря мечу");
    setItemEnchanted(relic, false);
    expect(healthStatus(blessed)).toBe("Погиб");
  });

  it("незачарованное оружие с magic.attack и magic.B не меняет БА и ранения", () => {
    const c = person();
    trained(c, "weapon:sword");
    const plain = makeItem("shortsword");
    const magic = makeItem("shortsword");
    magic.magic.attack = 2;
    magic.magic.B = 3;
    magic.magic.dedicationTarget = "Нежить";
    c.items.push(plain, magic);
    const normal = attackProfile(c, plain, false, "close", {
      dedication: "favored",
    });
    const unenchanted = attackProfile(c, magic, false, "close", {
      dedication: "favored",
    });
    expect(unenchanted.magic).toBe(0);
    expect(unenchanted.modifier).toBe(normal.modifier);
    expect(unenchanted.wounds).toBe(normal.wounds);
    expect(unenchanted.dedication).toEqual({
      dedicated: false,
      context: "favored",
      baseB: 0,
      favored: 0,
      other: 0,
    });
    magic.magic.enchanted = true;
    const enchanted = attackProfile(c, magic, false, "close", {
      dedication: "favored",
    });
    expect(enchanted.magic).toBe(2);
    expect(enchanted.modifier).toBe(normal.modifier + 2);
    expect(enchanted.wounds).toBe(normal.wounds + 6);
    expect(weaponUse(c, magic).profile.wounds).toBe(normal.wounds + 3);
    expect(
      weaponUse(c, magic, { dedication: "other" }).profile.wounds,
    ).toBe(normal.wounds + 2);
  });
});

describe("P2: Жёлтый действует только у владеющего колдовством", () => {
  it("фэйри без колдовства: Черты, пределы, запас и appliedItemProperties не меняются", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 7;
    c.traits.base.dexterity = 7;
    c.traits.base.health = 7;
    c.traits.base.mind = 10;
    c.magic.arts = [
      { id: "fae", initialLimit: 3, acquiredMind: 10, at: "Тест" },
    ];
    c.vitals.initialWoundLimit = 3;
    const item = charm("Жёлтый");
    c.items.push(item);
    equip(c, item.id, true);
    item.magic.activeMode = "yellow";
    expect(hasSorcery(c)).toBe(false);
    expect(activeYellow(c)).toBe(false);
    expect(effectiveScores(c)).toMatchObject({
      strength: 7,
      dexterity: 7,
      health: 7,
      mind: 10,
    });
    expect(strainLimit(c)).toBe(3);
    expect(woundLimit(c)).toBe(3);
    expect(itemPool(c, item)).toBe(0);
    expect(assistanceAvailable(c, item)).toBe(0);
    expect(appliedItemProperties(c)).toEqual([]);
    expect(itemProperties(c, item).map((x) => x.id)).not.toContain("yellow");

    c.magic.arts.push({
      id: "sorcery",
      initialLimit: 3,
      acquiredMind: 10,
      at: "Тест",
    });
    expect(activeYellow(c)).toBe(true);
    expect(effectiveScores(c).strength).toBe(12);
    expect(effectiveScores(c).mind).toBe(12);
    expect(strainLimit(c)).toBe(5);
    expect(woundLimit(c)).toBe(5);
    expect(itemPool(c, item)).toBe(3);
    expect(assistanceAvailable(c, item)).toBe(3);
    item.magic.poolUsed = 1;
    expect(assistanceAvailable(c, item)).toBe(2);
    item.magic.poolUsed = 0;
    const entries = appliedItemProperties(c);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      itemId: item.id,
      effectId: "Жёлтый",
      mode: "yellow",
      propertyName: "Усиление Заклинателя",
      pool: { used: 0, max: 3, available: 3 },
    });
    expect(itemProperties(c, item).map((x) => x.id)).toContain("yellow");
  });

  it("незачарованное оружие с остаточными B и посвящением не даёт годовой учёт", () => {
    const sword = makeItem("shortsword");
    sword.magic.B = 3;
    sword.magic.dedicationTarget = "Нежить";
    expect(weaponDedicationSummary(sword)).toEqual({
      target: "",
      dedicated: false,
      baseB: 0,
      favored: 0,
      other: 0,
      baseAnnualCost: 0,
      annualCost: 0,
    });
    sword.magic.enchanted = true;
    expect(weaponDedicationSummary(sword)).toEqual({
      target: "Нежить",
      dedicated: true,
      baseB: 3,
      favored: 6,
      other: 2,
      baseAnnualCost: 9,
      annualCost: 18,
    });
  });

  it("зачарованное оружие без посвящения считает базовый годовой учёт", () => {
    const sword = makeItem("shortsword");
    sword.magic.enchanted = true;
    sword.magic.B = 2;
    sword.magic.dedicationTarget = "   ";
    expect(weaponDedicationSummary(sword)).toMatchObject({
      target: "",
      dedicated: false,
      baseB: 2,
      favored: 4,
      other: 1,
      baseAnnualCost: 6,
      annualCost: 6,
    });
    sword.magic.dedicationTarget = "Нежить";
    expect(weaponDedicationSummary(sword)).toMatchObject({
      target: "Нежить",
      dedicated: true,
      favored: 4,
      other: 1,
      baseAnnualCost: 6,
      annualCost: 12,
    });
  });

  it("в режиме создания завершённое обучение колдовству включает Жёлтого", () => {
    const c = person();
    c.traits.base.mind = 10;
    c.traits.base.strength = 7;
    trained(c, "sorcery");
    const item = charm("Жёлтый");
    item.equipped = true;
    c.items.push(item);
    item.magic.activeMode = "yellow";
    expect(hasSorcery(c)).toBe(true);
    expect(activeYellow(c)).toBe(true);
    expect(effectiveScores(c).strength).toBe(12);
  });
});
