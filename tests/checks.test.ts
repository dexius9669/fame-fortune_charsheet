import { describe, it, expect } from "vitest";
import { person } from "./helpers";
import { makeItem, equip } from "../src/engine/equipment";
import {
  armorSaveModifier,
  checkModifiers,
  courageModifier,
  moraleOutcome,
  sanityOutcome,
} from "../src/engine/checks";

describe("Проверки: Храбрость и доспех", () => {
  it.each([
    [2, -2],
    [3, -1],
    [4, -1],
    [5, 0],
    [9, 0],
    [10, 1],
    [11, 1],
    [12, 2],
    [13, 2],
  ])("поправка Храбрости %s", (value, modifier) =>
    expect(courageModifier(value)).toBe(modifier),
  );

  it("без доспеха уклонение +1, щит сам по себе не меняет", () => {
    const c = person();
    expect(armorSaveModifier(c)).toBe(1);
    const shield = makeItem("shield");
    c.items.push(shield);
    equip(c, shield.id, true);
    expect(armorSaveModifier(c)).toBe(1);
  });

  it.each([
    ["armor-light", 0],
    ["armor-medium", 0],
    ["armor-heavy", -1],
    ["armor-plate", -1],
  ])("доспех %s даёт поправку %s", (id, modifier) => {
    const c = person();
    const armor = makeItem(id);
    c.items.push(armor);
    equip(c, armor.id, true);
    expect(armorSaveModifier(c)).toBe(modifier);
  });

  it("собирает модификаторы спасброска, Морали и Рассудка", () => {
    const c = person();
    c.traits.base.courage = 11;
    expect(checkModifiers(c)).toMatchObject({
      saveArmor: 1,
      saveMagic: 0,
      morale: 1,
      sanity: 1,
    });
  });
});

describe("Проверки: исходы", () => {
  it.each([
    [12, "Контратака"],
    [10, "Строй держится, бой идёт как шёл"],
    [7, "Активная оборона"],
    [5, "Отряд сломлен"],
    [4, "Паника"],
  ])("Мораль %s", (total, text) =>
    expect(moraleOutcome(total)).toContain(text),
  );
  it.each([
    [8, "Рассудок сохранён"],
    [7, "Временно теряет рассудок"],
  ])("Рассудок %s", (total, text) =>
    expect(sanityOutcome(total)).toBe(text),
  );
});
