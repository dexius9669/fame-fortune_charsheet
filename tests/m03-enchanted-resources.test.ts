import { describe, expect, it } from "vitest";
import { charm, caster } from "./viii-1-helpers";
import { equip } from "../src/engine/equipment";
import {
  assistanceAvailable,
  itemPool,
  strainLimit,
} from "../src/engine/magic";

describe("M02 additive: activeMode учитывает признак enchanted", () => {
  it("Жёлтый: без отметки «зачарован» режим не пересчитывает предел и запас", () => {
    const c = caster(3);
    const item = charm("Жёлтый");
    c.items.push(item);
    equip(c, item.id, true);
    item.magic.activeMode = "yellow";
    expect(strainLimit(c)).toBe(5);
    expect(itemPool(c, item)).toBe(3);
    expect(assistanceAvailable(c, item)).toBe(0);
    item.magic.enchanted = false;
    expect(strainLimit(c)).toBe(3);
    expect(itemPool(c, item)).toBe(0);
    expect(assistanceAvailable(c, item)).toBe(0);
  });
  it("Изумруд: без отметки «зачарован» Ум не удваивается для предела", () => {
    const c = caster(3);
    c.traits.base.mind = 12;
    const item = charm("Изумруд");
    c.items.push(item);
    equip(c, item.id, true);
    item.magic.activeMode = "mind";
    expect(strainLimit(c)).toBe(5);
    item.magic.enchanted = false;
    expect(strainLimit(c)).toBe(3);
    item.magic.enchanted = true;
    expect(strainLimit(c)).toBe(5);
  });
  it("Жемчужина и Луна: режим без отметки «зачарован» не даёт помощь", () => {
    const c = caster(11);
    const pearl = charm("Жемчужина");
    c.items.push(pearl);
    equip(c, pearl.id, true);
    pearl.magic.activeMode = "reserve";
    expect(assistanceAvailable(c, pearl)).toBeGreaterThan(0);
    pearl.magic.enchanted = false;
    expect(assistanceAvailable(c, pearl)).toBe(0);

    const moon = charm("Луна");
    c.items.push(moon);
    equip(c, moon.id, true);
    moon.magic.activeMode = "discount";
    expect(assistanceAvailable(c, moon)).toBe(Infinity);
    moon.magic.enchanted = false;
    expect(assistanceAvailable(c, moon)).not.toBe(Infinity);
  });
});
