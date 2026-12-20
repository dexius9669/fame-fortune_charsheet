import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { effectiveScores } from "../src/engine/core";
import { equip, makeItem, transferItem } from "../src/engine/equipment";
import { savingBonus } from "../src/engine/magic-items";
import {
  affectingItemModes,
  appliedItemProperties,
} from "../src/engine/magic/item-properties";
import { AppliedItemProperties } from "../src/ui/AppliedItemProperties";
import { charm, caster } from "./viii-1-helpers";
import { person } from "./helpers";

const noChange = () => {};
const modes = [
  ["Бык", "strength", "Удвоение Силы"],
  ["Изумруд", "mind", "Разум"],
  ["Жёлтый", "yellow", "Усиление Заклинателя"],
  ["Алмаз", "protection", "Защитное воздействие"],
  ["Жемчужина", "reserve", "Запас для одной известной формулы"],
  ["Луна", "discount", "Уменьшение стоимости одной известной формулы"],
] as const;

function carried(c: ReturnType<typeof caster>, name: string) {
  const item = charm(name);
  c.items.push(item);
  equip(c, item.id, true);
  return item;
}

describe("M02b: реестр влияющих свойств предметов", () => {
  it("содержит ровно 6 влияющих режимов", () => {
    expect(
      affectingItemModes.map((x) => [x.effectId, x.mode, x.name]),
    ).toEqual(modes);
  });

  it.each(modes)("%s:%s даёт применяемое свойство «%s»", (effectId, mode, name) => {
    const c = caster(10);
    const item = carried(c, effectId);
    item.magic.activeMode = mode;
    const entries = appliedItemProperties(c);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      itemId: item.id,
      itemName: item.name,
      effectId,
      mode,
      activeMode: mode,
      propertyName: name,
    });
  });

  it("справочные, хранилище, снятые, чужие и незачарованные предметы исключены", () => {
    const c = caster(10);
    const reference = carried(c, "Мандрагора");
    const stashed = carried(c, "Бык");
    stashed.magic.activeMode = "strength";
    transferItem(c, stashed.id, 1, "stashed");
    const removed = charm("Изумруд");
    removed.magic.activeMode = "mind";
    c.items.push(removed);
    const plain = carried(c, "Жёлтый");
    plain.magic.enchanted = false;
    plain.magic.activeMode = "yellow";
    expect(appliedItemProperties(c)).toEqual([]);
    // sanity: the items themselves are still present and unchanged
    expect(reference.location).toBe("self");
    expect(removed.location).toBe("self");
    expect(plain.magic.activeMode).toBe("yellow");
  });

  it("невалидный или устаревший activeMode не даёт скрытых бонусов", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 7;
    const bull = carried(c as unknown as ReturnType<typeof caster>, "Бык");
    bull.magic.activeMode = "darkness";
    expect(appliedItemProperties(c)).toEqual([]);
    expect(effectiveScores(c).strength).toBe(7);
    expect(savingBonus(c, "weather").bonus).toBe(0);
    expect(savingBonus(c, "lightning").bonus).toBe(0);
    const diamond = carried(c as unknown as ReturnType<typeof caster>, "Алмаз");
    diamond.magic.activeMode = "poison";
    expect(appliedItemProperties(c)).toEqual([]);
    expect(savingBonus(c, "madness").immune).toBe(false);
    expect(savingBonus(c, "illusion").immune).toBe(false);
  });

  it("показывает запас Напряжения и число применений, доступные для правки", () => {
    const c = caster(10);
    const yellow = carried(c, "Жёлтый");
    yellow.magic.activeMode = "yellow";
    yellow.magic.poolUsed = 1;
    let entries = appliedItemProperties(c);
    expect(entries).toHaveLength(1);
    expect(entries[0].pool).toEqual({
      kind: "pool",
      used: 1,
      max: 3,
      available: 2,
    });
    const pearl = carried(c, "Жемчужина");
    pearl.magic.activeMode = "reserve";
    entries = appliedItemProperties(c);
    const pearlEntry = entries.find((x) => x.itemId === pearl.id)!;
    expect(pearlEntry.pool).toMatchObject({ used: 0, max: 1, available: 1 });
    const bull = carried(c, "Бык");
    bull.magic.activeMode = "strength";
    bull.magic.usesMax = 3;
    bull.magic.usesLeft = 2;
    bull.magic.absorbs = 1;
    entries = appliedItemProperties(c);
    const bullEntry = entries.find((x) => x.itemId === bull.id)!;
    expect(bullEntry.uses).toEqual({ left: 2, max: 3, absorbs: 1 });
  });

  it("предмет только с отдельным запасом или применениями тоже применяется", () => {
    const c = caster(10);
    const hair = carried(c, "Волосы");
    const sword = makeItem("shortsword");
    sword.magic.enchanted = true;
    sword.equipped = true;
    sword.magic.usesMax = 3;
    sword.magic.usesLeft = 1;
    c.items.push(sword);
    const entries = appliedItemProperties(c);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      itemId: hair.id,
      propertyName: "Отдельный запас Напряжения",
      pool: { used: 0, max: 2, available: 2 },
    });
    expect(entries[1]).toMatchObject({
      itemId: sword.id,
      propertyName: "Применения предмета",
      uses: { left: 1, max: 3, absorbs: sword.magic.absorbs },
    });
  });

  it("UI-блок показывает источник, запас и применения и скрывается без свойств", () => {
    const c = caster(10);
    c.mode = "campaign";
    const bull = carried(c, "Бык");
    bull.magic.activeMode = "strength";
    const yellow = carried(c, "Жёлтый");
    yellow.magic.activeMode = "yellow";
    yellow.magic.poolUsed = 1;
    const sword = makeItem("shortsword");
    sword.magic.enchanted = true;
    sword.equipped = true;
    sword.magic.usesMax = 3;
    sword.magic.usesLeft = 2;
    c.items.push(sword);
    const html = renderToStaticMarkup(
      createElement(AppliedItemProperties, {
        c,
        change: noChange,
        notice: noChange,
      }),
    );
    expect(html.match(/data-applied-item="/g)).toHaveLength(3);
    expect(html).toContain(`data-applied-item="${bull.id}"`);
    expect(html).toContain("Удвоение Силы");
    expect(html).toContain("Источник: Бык");
    expect(html).toContain(`data-applied-item="${yellow.id}"`);
    expect(html).toContain("Усиление Заклинателя");
    expect(html).toContain("Источник: Жёлтый");
    expect(html).toContain("Отдельный запас Напряжения: 1 / 3");
    expect(html).toContain("Доступно: 2");
    expect(html).toContain("Накоплено в предмете");
    expect(html).toContain(`data-applied-item="${sword.id}"`);
    expect(html).toContain("Применений с фиксированным поглощением: 2 / 3");
    expect(html).toContain("Осталось применений");
    expect(html).not.toContain("Мандрагора");
    const empty = renderToStaticMarkup(
      createElement(AppliedItemProperties, {
        c: person(),
        change: noChange,
        notice: noChange,
      }),
    );
    expect(empty).toBe("");
  });
});
