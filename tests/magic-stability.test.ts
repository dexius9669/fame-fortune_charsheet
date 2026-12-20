import { describe, expect, it } from "vitest";
import { catalogs } from "../src/data";
import { normalizeMagicEffects } from "../src/engine/magic";
import { buyItem, equip, sellItem, transferItem } from "../src/engine/equipment";
import { generateTrinket } from "../src/engine/inheritance";
import {
  companionAssignment,
  setCompanionAssignment,
} from "../src/engine/expedition";
import { magician, person, randomDice, formula } from "./helpers";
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
function caster() {
  const c = magician();
  c.mode = "campaign";
  c.magic.arts = [
    { id: "sorcery", initialLimit: 10, acquiredMind: 10, at: "Тест" },
  ];
  return c;
}

describe("Зелёный талисман удерживает носителя без колдовства", () => {
  it("не снимается через снаряжение или перенос в инвентаре", () => {
    const c = person();
    c.mode = "campaign";
    const item = trinket("Зелёный");
    c.items.push(item);
    equip(c, item.id, true);
    expect(() => equip(c, item.id, false)).toThrow(/Зелёный/);
    expect(() => transferItem(c, item.id, 1, "stashed")).toThrow(/Зелёный/);
    expect(() => sellItem(c, item.id, 10)).toThrow(/Зелёный/);
    expect(item.location).toBe("self");
    expect(item.equipped).toBe(true);
  });
  it("носитель с колдовством снимает талисман по общим правилам", () => {
    const c = caster();
    const item = trinket("Зелёный");
    c.items.push(item);
    equip(c, item.id, true);
    expect(() => equip(c, item.id, false)).not.toThrow();
    expect(item.equipped).toBe(false);
  });
});

describe("простой журнал воздействий", () => {
  it("старая механическая запись превращается в простую без запуска поддержания", () => {
    const c = magician(),
      f = formula("Создание плодов");
    const raw = structuredClone(c) as unknown as {
      magic: Record<string, unknown>;
    };
    raw.magic.effects = [
      {
        id: "legacy",
        name: "Запись прежней сессии",
        formulaId: f.id,
        baseCost: 1,
        nextDueHour: 24,
        active: true,
        notes: "Заметка",
        status: "active",
        maintenance: { cost: 1, intervalHours: 24, failure: "end" },
      },
    ];
    const next = normalizeMagicEffects(
      raw as unknown as Character,
    );
    expect(next.magic.effects).toEqual([
      {
        id: "legacy",
        name: "Запись прежней сессии",
        target: "",
        notes:
          "Заметка\nПоддержание: 1 ед. Напряжения каждые 24 часа.\nСледующая оплата: на 24-м часу.",
        active: true,
      },
    ]);
    expect(next.magic.effects[0]).not.toHaveProperty("maintenance");
  });
  it("нормализация идемпотентна", () => {
    const c = magician(),
      f = formula("Создание плодов");
    c.magic.effects.push({
      id: "legacy",
      name: "Запись",
      target: "",
      notes: "",
      active: false,
    });
    const raw = structuredClone(c);
    (raw.magic.effects[0] as unknown as Record<string, unknown>).formulaId =
      f.id;
    const once = normalizeMagicEffects(structuredClone(raw));
    const twice = normalizeMagicEffects(structuredClone(once));
    expect(twice).toEqual(once);
    expect(once.magic.effects[0].active).toBe(false);
  });
});

describe("назначение животного совпадает с упряжкой", () => {
  it("в упряжке только при наличии транспорта; снятие освобождает животное", () => {
    const c = person();
    c.money.gold = 100;
    buyItem(c, "cart");
    buyItem(c, "mule");
    const cart = c.companions.find((x) => x.kind === "transport")!,
      mule = c.companions.find((x) => x.kind === "animal")!;
    expect(companionAssignment(c, mule.id)).toBe("pack");
    setCompanionAssignment(c, mule.id, "draft");
    expect(mule.draftFor).toBe(cart.id);
    expect(companionAssignment(c, mule.id)).toBe("draft");
    setCompanionAssignment(c, mule.id, "mount");
    expect(mule.draftFor).toBe("");
    expect(mule.assignment).toBe("mount");
    expect(() =>
      setCompanionAssignment(c, mule.id, "draft", "missing"),
    ).toThrow(/транспорт/i);
  });
});
