import { describe, expect, it } from "vitest";
import { catalogs } from "../src/data";
import { generateTrinket } from "../src/engine/inheritance";
import { amuletProperties, itemProperties, magicDefinition, savingBonus, talismanProperties } from "../src/engine/magic-items";
import { defense, equip, makeItem, scores, transferItem } from "../src/engine/equipment";
import { effectiveScores, woundLimit } from "../src/engine/core";
import { magician, person, randomDice } from "./helpers";
import type { Character } from "../src/model/character";
function trinket(name: string) {
  const d = catalogs.magicItems.find((x) => x.name === name)!,
    same = catalogs.magicItems.filter((x) => x.category === d.category),
    n = same.findIndex((x) => x.name === name);
  return generateTrinket(
    d.category as "amulet" | "talisman",
    randomDice(Math.floor(n / 6) * 2 + 1, (n % 6) + 1, 1, 1),
  );
}
function bearer(name: string, c: Character = person()) {
  c.mode = "campaign";
  const item = trinket(name);
  c.items.push(item);
  return { c, item };
}
it("источник содержит 18 амулетов и 18 талисманов", () => {
  expect(
    catalogs.magicItems.filter((x) => x.category === "amulet"),
  ).toHaveLength(18);
  expect(
    catalogs.magicItems.filter((x) => x.category === "talisman"),
  ).toHaveLength(18);
  expect(Object.keys(talismanProperties)).toHaveLength(18);
});
describe.each(catalogs.magicItems)("$name: карта реализации", (d) => {
  it("сохраняет авторское имя, первоисточник и полные условия", () => {
    const item = trinket(d.name);
    expect(item.name).toBe(d.name);
    expect(magicDefinition(item)?.line).toBe(d.line);
    expect(item.magic.notes).toContain(d.body);
    expect(item.custom?.load).toBeNull();
  });
  if (d.category === "talisman")
    for (const caster of [false, true])
      it(`${caster ? "Заклинатель" : "обычный носитель"}: доступные свойства без автоматического разрешения`, () => {
        const base = caster ? magician() : person();
        if (caster)
          base.magic.arts = [
            { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
          ];
        base.mode = "campaign";
        const template = trinket(d.name),
          properties = itemProperties(base, template);
        for (const p of properties) {
          expect(p.id).toBeTruthy();
          expect(p.duration).toBeTruthy();
        }
        expect(base.magic.effects).toHaveLength(0);
      });
});
it("Колокольчики: условные спасброски и БЗ без нового права на защиту", () => {
  const { c, item } = bearer("Колокольчики");
  equip(c, item.id, true);
  expect(savingBonus(c, "magic").bonus).toBe(1);
  expect(savingBonus(c, "general").bonus).toBe(0);
  expect(savingBonus(c, "poison").bonus).toBe(0);
  expect(defense(c, "melee", "", true).right).toBe(false);
  const armor = makeItem("armor-medium");
  c.items.push(armor);
  equip(c, armor.id, true);
  expect(defense(c, "melee", "", false).modifier).toBe(2);
  expect(defense(c, "melee", "", true).modifier).toBe(4);
  expect(defense(c, "piercing-close", "", true).right).toBe(false);
});
it("известный предмет нельзя подменить совпадающим названием", () => {
  const x = makeItem("writing");
  x.name = "Бык";
  x.magic.enchanted = true;
  expect(magicDefinition(x)).toBeUndefined();
  const c = person();
  x.equipped = true;
  c.items.push(x);
  expect(effectiveScores(c).strength).toBe(c.traits.base.strength);
});
it("альтернативные свойства доступны без колдовства; особые способы ограничены", () => {
  for (const [name, modes] of [
    ["Изумруд", ["languages", "profit", "mind"]],
    ["Луна", ["water", "discount"]],
    ["Алмаз", ["poison", "protection"]],
    ["Кабан", ["death", "destruction"]],
    ["Жёлтый", ["hatred"]],
  ] as const) {
    expect(itemProperties(person(), trinket(name)).map((x) => x.id)).toEqual([
      ...modes,
    ]);
  }
});
it("Бык превышает естественный предел, не пересчитывая фиксированный предел ранений", () => {
  const { c, item } = bearer("Бык");
  c.traits.base.strength = 12;
  c.vitals.initialWoundLimit = 3;
  item.equipped = true;
  item.magic.activeMode = "strength";
  expect(scores(c).strength).toBe(24);
  expect(woundLimit(c)).toBe(3);
  item.magic.activeMode = "";
  expect(scores(c).strength).toBe(12);
});
it("снятие предмета не стирает ручную отметку воздействия; показатели зависят от ношения", () => {
  const { c, item } = bearer("Бык");
  item.equipped = true;
  item.magic.activeMode = "strength";
  const base = c.traits.base.strength;
  equip(c, item.id, false);
  expect(scores(c).strength).toBe(base);
  expect(item.magic.activeMode).toBe("strength");
  expect(c.magic.effects).toHaveLength(0);
});
it("магусс: старая подготовка не исполняется при импорте", async () => {
  const { readFileSync } = await import("node:fs");
  const { parseCharacterJson } = await import("../src/storage");
  const c = parseCharacterJson(
    readFileSync(new URL("./fixtures/maguss-v3.json", import.meta.url), "utf8"),
  ).character;
  expect(c.magic.effects).toHaveLength(0);
  expect(
    (c.magic as unknown as Record<string, unknown>).preparation,
  ).toBeUndefined();
});
describe("контекстные свойства всех амулетов", () => {
  it.each([
    ["Распятие", "magic", 1],
    ["Распятие", "general", 0],
    ["Жёлудь", "lightning", 3],
    ["Жёлудь", "general", 1],
    ["Агат", "weather", 2],
    ["Колокольчики", "weather", 0],
    ["Жабий камень", "magic", 1],
    ["Воздух", "magic", 1],
  ] as const)("%s: %s → %s", (name, context, bonus) => {
    const { c, item } = bearer(name);
    equip(c, item.id, true);
    expect(savingBonus(c, context).bonus).toBe(bonus);
  });
  it.each([
    ["Агат", "poison"],
    ["Жабий камень", "curse"],
    ["Воздух", "soul"],
    ["Топаз", "fear"],
  ] as const)("%s: иммунитет к %s только при ношении", (name, context) => {
    const { c, item } = bearer(name);
    equip(c, item.id, true);
    expect(savingBonus(c, context).immune).toBe(true);
    equip(c, item.id, false);
    expect(savingBonus(c, context).immune).toBe(false);
  });
});
it("Кристалл действует 24 часа, Синий описывает постоянное Безумие", () => {
  expect(itemProperties(person(), trinket("Кристалл"))[0]).toMatchObject({
    duration: "hours",
    amount: 24,
  });
  expect(itemProperties(person(), trinket("Синий"))[0]).toMatchObject({
    duration: "permanent",
  });
});
it("перенос талисмана не стирает ручную отметку; вне контакта она не применяется", () => {
  const { c, item } = bearer("Бык");
  item.equipped = true;
  item.magic.activeMode = "strength";
  const base = c.traits.base.strength;
  transferItem(c, item.id, 1, "stashed");
  expect(item.magic.activeMode).toBe("strength");
  expect(scores(c).strength).toBe(base);
});
it("невалидный activeMode не даёт скрытых бонусов спасбросков и Черт", () => {
  const { c, item } = bearer("Бык");
  equip(c, item.id, true);
  item.magic.activeMode = "darkness";
  expect(savingBonus(c, "weather").bonus).toBe(0);
  expect(savingBonus(c, "lightning").bonus).toBe(0);
  expect(effectiveScores(c).strength).toBe(c.traits.base.strength);
  const diamond = bearer("Алмаз");
  equip(diamond.c, diamond.item.id, true);
  diamond.item.magic.activeMode = "poison";
  expect(savingBonus(diamond.c, "madness").immune).toBe(false);
  expect(savingBonus(diamond.c, "illusion").immune).toBe(false);
});
it("описания свойств не хранят технические поля resolution и maintain", () => {
  for (const properties of [
    ...Object.values(talismanProperties),
    ...Object.values(amuletProperties),
  ])
    for (const property of properties) {
      expect(property).not.toHaveProperty("resolution");
      expect(property).not.toHaveProperty("maintain");
    }
});
