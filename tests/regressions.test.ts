import { describe, it, expect } from "vitest";
import {
  makeItem,
  equip,
  inventoryLoad,
  addWounds,
  healthStatus,
} from "../src/engine/equipment";
import { fatigueState, modifiers, woundLimit } from "../src/engine/core";
import {
  activateRenewable,
  resolveMagicEffect,
  activateTalisman,
  advancePreparation,
  rechargeWard,
  rest,
  startCast,
  strainLimit,
  tickMagicRound,
  triggerWard,
  useScroll,
} from "../src/engine/magic";
import { attackProfile } from "../src/engine/combat";
import { finishCreation } from "../src/engine/character";
import { person, magician, formula } from "./helpers";
import {
  completeStudy,
  educationResult,
  makeStudy,
} from "../src/engine/education";

describe("Регрессии комплексной проверки", () => {
  it("свиток сохраняет усиленный режим и его базовое время вместо первого режима формулы", () => {
    const c = magician();
    finishCreation(c);
    const item = makeItem("writing"),
      f = formula("Бодрость");
    item.magic.formulaIds = [f.id];
    item.magic.formulaModes[f.id] = 6;
    c.items.push(item);
    useScroll(c, item.id, f.id, item.magic.formulaModes[f.id]);
    expect(c.magic.preparation?.rounds).toBe(5);
    expect(c.magic.preparation?.baseCost).toBe(6);
    expect(c.magic.strain).toBe(0);
  });
  it("продолжение незавершённого курса в кампании не меняет исторический расход начального образования", () => {
    const c = person(),
      entry = makeStudy(c, "smith");
    entry.completed = false;
    entry.studiedDays = 100;
    entry.requirementsConfirmed = true;
    c.education.push(entry);
    finishCreation(c);
    expect(educationResult(c).initialSpent).toBe(100);
    entry.studiedDays = entry.assignedDays;
    completeStudy(c, entry.id);
    expect(educationResult(c).initialSpent).toBe(100);
  });
  it("совместная переноска делит громоздкий груз с округлением вверх каждому", () => {
    const c = person(),
      item = makeItem("tent");
    item.loadOverride = 5;
    item.sharedWith = ["porter"];
    c.items.push(item);
    expect(inventoryLoad(c).load).toBe(3);
    expect(inventoryLoad(c, "porter").load).toBe(3);
  });
  it("закрытый шлем появляется с тяжёлой бронёй и снимается вместе с ней", () => {
    const c = person(),
      armor = makeItem("armor-heavy");
    c.items.push(armor);
    expect(c.combat.closedHelmet).toBe(false);
    equip(c, armor.id, true);
    expect(c.combat.closedHelmet).toBe(true);
    equip(c, armor.id, false);
    expect(c.combat.closedHelmet).toBe(false);
  });
  it("неранящий приём не получает ранений от Б", () => {
    const c = person(),
      club = makeItem("club");
    club.magic.B = 3;
    expect(attackProfile(c, club).wounds).toBe(0);
  });
  it("лекарь и Спаситель жизни дают однократное ×2 заживление, не ×4", () => {
    const c = person();
    c.vitals.initialWoundLimit = 4;
    c.vitals.wounds = 3;
    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.gift = "Спаситель жизни";
    c.items.push(sword);
    rest(c, 24, true, true);
    expect(c.vitals.wounds).toBe(1);
    rest(c, 24, true, true);
    expect(c.vitals.wounds).toBe(0);
  });
  it("повторные одинаковые штрафы одного состояния не складываются", () => {
    const c = person(),
      state = {
        id: "a",
        name: "Один яд",
        kind: "poison",
        notes: "",
        action: -1,
        physical: 0,
        ranged: 0,
        defense: 0,
        speed: 0.5,
        blocksMagic: false,
        active: true,
      };
    c.vitals.conditions.push(state, { ...state, id: "b", action: -2 });
    expect(modifiers(c).physical).toBe(-2);
    expect(modifiers(c).speed).toBe(0.5);
  });
  it("получение пищи не снимает голодную Усталость раньше суток питания и отдыха", () => {
    const c = person();
    c.vitals.foodLackHours = 80;
    c.vitals.foodRate = "full";
    expect(fatigueState(c)).toBe(1);
    rest(c, 8, true);
    expect(fatigueState(c)).toBe(1);
    rest(c, 24, true);
    expect(fatigueState(c)).toBe(0);
  });
  it("Жёлтый временно пересчитывает пределы и не дублирует естественное повышение", () => {
    const c = magician();
    finishCreation(c);
    c.vitals.initialWoundLimit = 2;
    c.vitals.naturalRaised = true;
    const item = makeItem("writing");
    item.magic.enchanted = true;
    item.magic.effectId = "Жёлтый";
    item.magic.useKind = "talisman";
    c.items.push(item);
    activateTalisman(c, item.id, "yellow", true);
    advancePreparation(c);
    expect(woundLimit(c)).toBe(5);
    expect(strainLimit(c)).toBe(5);
    expect(c.vitals.initialWoundLimit).toBe(2);
  });
  it("временный рост Ума не перезаписывает первоначальный предел искусства", () => {
    const c = magician();
    finishCreation(c);
    const item = makeItem("writing");
    item.magic.enchanted = true;
    item.magic.effectId = "Изумруд";
    item.magic.useKind = "talisman";
    c.items.push(item);
    activateTalisman(c, item.id, "mind");
    for (let i = 0; i < 3; i++) advancePreparation(c);
    expect(strainLimit(c)).toBe(5);
    for (let i = 0; i < 3; i++) tickMagicRound(c);
    expect(strainLimit(c)).toBe(3);
    expect(c.magic.arts[0].initialLimit).toBe(3);
  });
  it("после спада временного предела гибель сохраняется", () => {
    const c = magician();
    finishCreation(c);
    const item = makeItem("writing");
    item.magic.enchanted = true;
    item.magic.effectId = "Жёлтый";
    item.magic.useKind = "talisman";
    item.equipped = true;
    item.magic.activeMode = "yellow";
    item.magic.remainingRounds = 1;
    c.items.push(item);
    addWounds(c, 4);
    expect(healthStatus(c)).toBe("Ранен");
    tickMagicRound(c);
    expect(healthStatus(c)).toBe("Погиб");
    expect(c.vitals.dead).toBe(true);
  });
  it("возобновляемая формула не тратит собственное Напряжение и соблюдает 24 часа", () => {
    const c = person(),
      item = makeItem("writing"),
      f = formula("Создание плодов");
    item.magic.enchanted = true;
    item.magic.useKind = "renewable";
    item.magic.formulaIds = [f.id];
    c.items.push(item);
    activateRenewable(c, item.id, f.id, 1);
    advancePreparation(c);
    expect(c.magic.strain).toBe(0);
    resolveMagicEffect(c, c.magic.effects[0].id, true);
    expect(() => activateRenewable(c, item.id, f.id, 1)).toThrow("24");
    c.magic.timeHours = 24;
    expect(() => activateRenewable(c, item.id, f.id, 1)).not.toThrow();
  });
  it("охранный узор расходует один заряд и возобновляется за 1 Напряжение", () => {
    const c = magician(),
      item = makeItem("writing");
    item.magic.useKind = "ward";
    item.magic.usesLeft = 1;
    c.items.push(item);
    triggerWard(c, item.id);
    expect(item.magic.usesLeft).toBe(0);
    rechargeWard(c, item.id);
    expect(item.magic.usesLeft).toBe(1);
    expect(c.magic.strain).toBe(1);
  });
  it("Луна сокращает фактическую стоимость одной формулы и расходуется при начале", () => {
    const c = magician(),
      item = makeItem("writing"),
      f = formula("Снятие чар");
    c.magic.known.push(f.id);
    item.magic.effectId = "Луна";
    item.magic.activeMode = "discount";
    item.equipped = true;
    c.items.push(item);
    startCast(c, f.id, 3, item.id);
    expect(c.magic.strain).toBe(2);
    expect(c.magic.preparation?.rounds).toBe(1);
    expect(item.magic.activeMode).toBe("");
  });
});
