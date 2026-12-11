import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { catalogs } from "../src/data";
import { generateTrinket } from "../src/engine/inheritance";
import {
  activateTalisman,
  advancePreparation,
  tickMagicRound,
  advanceTime,
  arts,
  strainLimit,
  ensurePreparationEffect,
  reviewLegacyPreparation,
  resolveMagicEffect,
  reconcileMagicItems,
  endEncounter,
} from "../src/engine/magic";
import {
  hasSorcery,
  itemProperties,
  magicDefinition,
  savingBonus,
  talismanProperties,
} from "../src/engine/magic-items";
import { defense, equip, makeItem, scores } from "../src/engine/equipment";
import { effectiveScores, woundLimit } from "../src/engine/core";
import { magician, person, randomDice } from "./helpers";
import { exportCharacter, importJson } from "../src/storage";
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
function bearer(name: string, c = person()) {
  c.mode = "campaign";
  const item = trinket(name);
  c.items.push(item);
  return { c, item };
}
const complete = (c: Character) => {
  for (let i = 0; i < 3; i++) advancePreparation(c);
};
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
      it(`${caster ? "Заклинатель" : "обычный носитель"}: каждый доступный способ пробуждения`, () => {
        const base = caster ? magician() : person();
        if (caster)
          base.magic.arts = [
            { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
          ];
        base.mode = "campaign";
        const template = trinket(d.name),
          properties = itemProperties(base, template);
        for (const p of properties) {
          const c = structuredClone(base),
            item = structuredClone(template);
          c.items.push(item);
          activateTalisman(c, item.id, p.id, caster, "Цель определена");
          if (caster) advancePreparation(c);
          else complete(c);
          expect(c.magic.preparation?.status).toBe("Завершено");
          const effect = c.magic.effects.at(-1)!;
          expect(effect.property).toBe(p.id);
          expect(effect.durationKind).toBe(p.duration);
          expect(effect.remaining).toBe(p.amount);
          expect(effect.status).toBe(
            p.resolution
              ? "pending"
              : p.duration === "instant"
                ? "ended"
                : "active",
          );
          expect(c.magic.strain).toBe(caster ? 2 : 0);
          expect(c.magic.arts).toEqual(base.magic.arts);
          expect(importJson(exportCharacter(c)).characters[0]).toEqual(c);
        }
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
it("Альберт: Турмалин готовится 3 раунда и действует 3 раунда, без колдовства", () => {
  let c = importJson(
    readFileSync(new URL("./fixtures/albert-v3.json", import.meta.url), "utf8"),
  ).characters[0];
  const item = c.items.find((x) => x.name === "Турмалин")!;
  expect(arts(c)).toHaveLength(0);
  expect(() => activateTalisman(c, item.id, "darkness", true)).toThrow(
    "Заклинателю",
  );
  activateTalisman(c, item.id, "darkness");
  complete(c);
  expect(c.items.find((x) => x.id === item.id)!.magic.remainingRounds).toBe(3);
  tickMagicRound(c);
  c = importJson(exportCharacter(c)).characters[0];
  expect(
    c.items.find((x) => x.id === item.id)!.magic.remainingRounds,
  ).toBeCloseTo(2);
  tickMagicRound(c);
  tickMagicRound(c);
  expect(c.items.find((x) => x.id === item.id)!.magic.activeMode).toBe("");
  expect(c.magic.effects.at(-1)?.active).toBe(false);
  expect(c.combat.blind).toBe(false);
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
  activateTalisman(c, item.id, "strength");
  complete(c);
  expect(scores(c).strength).toBe(24);
  expect(woundLimit(c)).toBe(3);
  advanceTime(c, 3 / 600);
  expect(scores(c).strength).toBe(12);
});
it("утрата контакта не возвращает временный эффект после повторного ношения", () => {
  const { c, item } = bearer("Бык");
  activateTalisman(c, item.id, "strength");
  complete(c);
  const base = c.traits.base.strength;
  equip(c, item.id, false);
  reconcileMagicItems(c);
  equip(c, item.id, true);
  expect(scores(c).strength).toBe(base);
  expect(c.magic.effects.at(-1)?.active).toBe(false);
});
it("сложные воздействия ожидают решения; спасбросок не создаёт активное воздействие", () => {
  const { c, item } = bearer("Кабан");
  activateTalisman(c, item.id, "death");
  complete(c);
  const effect = c.magic.effects.at(-1)!;
  expect(effect.status).toBe("pending");
  tickMagicRound(c);
  expect(effect.status).toBe("pending");
  resolveMagicEffect(
    c,
    effect.id,
    false,
    "Цель навсегда невосприимчива к этому экземпляру",
  );
  expect(effect.status).toBe("resisted");
  expect(effect.active).toBe(false);
  expect(() => resolveMagicEffect(c, effect.id, true)).toThrow();
});
it("магусс: завершённое Зрение Мага требует подтверждения и получает 25 минут", () => {
  const c = importJson(
    readFileSync(new URL("./fixtures/maguss-v3.json", import.meta.url), "utf8"),
  ).characters[0];
  expect(c.magic.effects).toHaveLength(0);
  expect(ensurePreparationEffect(c)).toBeUndefined();
  reviewLegacyPreparation(
    c,
    "Рефери подтверждает обычное Зрение Мага; осталось 25 минут",
    25,
    "minutes",
  );
  const id = c.magic.effects[0].id;
  expect(id).toBeTruthy();
  ensurePreparationEffect(c);
  expect(c.magic.effects).toHaveLength(1);
  expect(c.magic.effects[0].status).toBe("pending");
  resolveMagicEffect(c, id, true);
  expect(c.magic.effects[0].remaining).toBe(25);
  advanceTime(c, 1 / 3);
  expect(c.magic.effects[0].remaining).toBeCloseTo(5);
  const next = importJson(exportCharacter(c)).characters[0];
  advanceTime(next, 5 / 60);
  expect(next.magic.effects[0].active).toBe(false);
});
it("один игровой раунд не списывается дважды, подготовка не двигает время эффектов", () => {
  const { c, item } = bearer("Турмалин");
  activateTalisman(c, item.id, "darkness");
  complete(c);
  const hours = c.magic.timeHours;
  expect(c.magic.effects.at(-1)?.remaining).toBe(3);
  expect(c.magic.timeHours).toBe(hours);
  tickMagicRound(c);
  expect(c.magic.effects.at(-1)?.remaining).toBeCloseTo(2);
  expect(c.magic.timeHours - hours).toBeCloseTo(1 / 600);
});
it("Луна: обычный носитель удерживает цель один раунд без личного Предела", () => {
  const { c, item } = bearer("Луна");
  activateTalisman(c, item.id, "water");
  complete(c);
  const e = c.magic.effects.at(-1)!;
  resolveMagicEffect(c, e.id, true);
  expect(strainLimit(c)).toBe(0);
  expect(hasSorcery(c)).toBe(false);
  tickMagicRound(c);
  expect(e.active).toBe(false);
  expect(c.magic.strain).toBe(0);
});
it("Жёлтый: конец схватки восстанавливает Черты, сохраняя ранения и Напряжение", () => {
  const base = magician();
  base.magic.arts = [
    { id: "sorcery", initialLimit: 3, acquiredMind: 10, at: "Тест" },
  ];
  const { c, item } = bearer("Жёлтый", base);
  c.vitals.initialWoundLimit = 2;
  c.vitals.wounds = 1;
  activateTalisman(c, item.id, "yellow", true);
  advancePreparation(c);
  expect(scores(c).strength).toBe(12);
  endEncounter(c);
  expect(scores(c).strength).toBe(c.traits.base.strength);
  expect(c.vitals.wounds).toBe(1);
  expect(c.magic.strain).toBe(2);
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
  it("необязательная причина ручного ввода не блокирует завершение", async () => {
    const { creationErrors } = await import("../src/engine/character");
    const c = person();
    c.generation.manualReason = "";
    expect(creationErrors(c).some((x) => x.includes("ручного ввода"))).toBe(
      false,
    );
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
  it("перенос активного талисмана прекращает его эффект и повторное ношение не включает его заново", async () => {
    const { transferItem } = await import("../src/engine/equipment");
    const { c, item } = bearer("Бык");
    activateTalisman(c, item.id, "strength");
    complete(c);
    transferItem(c, item.id, 1, "stashed");
    expect(item.magic.activeMode).toBe("");
    transferItem(c, item.id, 1, "self");
    equip(c, item.id, true);
    expect(scores(c).strength).toBe(c.traits.base.strength);
  });
});
