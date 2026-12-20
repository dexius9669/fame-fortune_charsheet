import { describe, it, expect } from "vitest";
import {
  makeItem,
  equip,
  inventoryLoad,
  addWounds,
  healthStatus,
} from "../src/engine/equipment";
import { fatigueState, modifiers, woundLimit } from "../src/engine/core";
import { strainLimit } from "../src/engine/magic";
import { attackProfile } from "../src/engine/combat";
import { finishCreation } from "../src/engine/character";
import { person, magician } from "./helpers";
import { completeStudy, educationResult, makeStudy } from "../src/engine/education";
import { exportCharacter, parseCharacterJson } from "../src/storage";

describe("Регрессии комплексной проверки", () => {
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
    club.magic.enchanted = true;
    club.magic.B = 3;
    expect(attackProfile(c, club).wounds).toBe(0);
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
  it("Жёлтый временно пересчитывает пределы и не дублирует естественное повышение", () => {
    const c = magician();
    finishCreation(c);
    c.vitals.initialWoundLimit = 2;
    c.vitals.naturalRaised = true;
    const item = makeItem("writing");
    item.magic.enchanted = true;
    item.magic.effectId = "Жёлтый";
    item.magic.useKind = "talisman";
    item.equipped = true;
    item.magic.activeMode = "yellow";
    c.items.push(item);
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
    item.equipped = true;
    c.items.push(item);
    item.magic.activeMode = "mind";
    expect(strainLimit(c)).toBe(5);
    item.magic.activeMode = "";
    expect(strainLimit(c)).toBe(3);
    expect(c.magic.arts[0].initialLimit).toBe(3);
  });
  it("свойство Спаситель жизни сохраняет жизнь один раз до нового ранения", () => {
    const c = person();
    c.vitals.initialWoundLimit = 2;
    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.enchanted = true;
    sword.magic.gift = "Спаситель жизни";
    c.items.push(sword);
    addWounds(c, 2);
    expect(healthStatus(c)).toContain("Жив");
    addWounds(c, 0.5);
    expect(healthStatus(c)).toBe("Погиб");
  });
});

describe("Ручной учёт норм питания", () => {
  it("при полной норме множитель лишений возвращается к 1 после половины", () => {
    const c = person();
    c.vitals.foodRate = "half";
    c.vitals.foodFactor = 2;
    c.vitals.waterRate = "full";
    c.vitals.waterFactor = 2;
    const restored = parseCharacterJson(exportCharacter(c)).character;
    expect(restored.vitals.foodFactor).toBe(2);
    expect(restored.vitals.waterFactor).toBe(1);
    restored.vitals.foodRate = "full";
    restored.vitals.foodFactor = 1;
    expect(fatigueState(restored)).toBe(0);
  });
});
