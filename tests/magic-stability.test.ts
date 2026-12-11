import { describe, expect, it } from "vitest";
import { catalogs } from "../src/data";
import {
  activateTalisman,
  advancePreparation,
  assistanceAvailable,
  beginEncounter,
  endEncounter,
  interruptCast,
  makeEffect,
  normalizeMagicEffects,
  payMaintenance,
  startCast,
} from "../src/engine/magic";
import {
  buyItem,
  equip,
  sellItem,
  transferItem,
} from "../src/engine/equipment";
import { generateTrinket } from "../src/engine/inheritance";
import {
  companionAssignment,
  setCompanionAssignment,
} from "../src/engine/expedition";
import { exportCharacter, importJson } from "../src/storage";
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
const complete = (c: Character) => {
  for (let i = 0; i < 3; i++) advancePreparation(c);
};
function oneShot(name: string, propertyId: string, formulaId: string) {
  const c = caster(),
    item = trinket(name),
    f = catalogs.spells.find((x) => x.id === formulaId)!;
  c.items.push(item);
  c.magic.known.push(f.id);
  activateTalisman(c, item.id, propertyId);
  complete(c);
  const effect = c.magic.effects.find(
    (x) => x.sourceItemId === item.id && x.property === propertyId,
  )!;
  return { c, item, f, effect };
}

describe("израсходованное свойство не остаётся действующим", () => {
  it("Луна: скидка расходуется на одно сотворение и закрывает воздействие", () => {
    const { c, item, f, effect } = oneShot(
      "Луна",
      "discount",
      formula("Снятие чар").id,
    );
    expect(effect.status).toBe("active");
    startCast(c, f.id, 3, item.id);
    expect(item.magic.activeMode).toBe("");
    expect(effect.status).toBe("ended");
    expect(assistanceAvailable(c, item)).toBe(0);
    interruptCast(c);
    expect(() => startCast(c, f.id, 3, item.id)).toThrow(/израсходован/);
  });
  it("Жемчужина: запас расходуется и не предлагается повторно", () => {
    const { c, item, f, effect } = oneShot(
      "Жемчужина",
      "reserve",
      formula("Снятие чар").id,
    );
    expect(effect.status).toBe("active");
    startCast(c, f.id, 3, item.id);
    expect(item.magic.activeMode).toBe("");
    expect(effect.status).toBe("ended");
    expect(assistanceAvailable(c, item)).toBe(0);
    interruptCast(c);
    expect(() => startCast(c, f.id, 3, item.id)).toThrow(/израсходован/);
  });
});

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

describe("единый журнал воздействий", () => {
  it("старая запись поддержания получает срок, статус и цель без новых эффектов", () => {
    const c = magician(),
      f = formula("Создание плодов");
    c.magic.known.push(f.id);
    c.magic.effects.push({
      id: "legacy",
      name: "Запись прежней сессии",
      formulaId: f.id,
      baseCost: 1,
      nextDueHour: 24,
      active: true,
      notes: "",
    });
    const next = importJson(exportCharacter(c)).characters[0],
      effect = next.magic.effects.find((x) => x.id === "legacy")!;
    expect(effect.durationKind).toBeTruthy();
    expect(effect.status).toBe("active");
    expect(effect.target).toBe("Не указана");
    expect(next.magic.effects).toHaveLength(1);
    next.magic.adjustment = 10;
    next.magic.timeHours = 24;
    expect(() => payMaintenance(next, "legacy")).toThrow();
    expect(effect.nextDueHour).toBe(24);
    expect(effect.remaining).toBeUndefined();
    expect(effect.reviewRequired?.length).toBeGreaterThan(0);
  });
  it("нормализация идемпотентна", () => {
    const c = magician(),
      f = formula("Создание плодов");
    c.magic.effects.push({
      id: "legacy",
      name: "Запись",
      formulaId: f.id,
      baseCost: 1,
      nextDueHour: 24,
      active: false,
      notes: "",
    });
    const once = normalizeMagicEffects(structuredClone(c));
    const twice = normalizeMagicEffects(structuredClone(once));
    expect(twice).toEqual(once);
    expect(once.magic.effects[0].status).toBe("ended");
  });
});

describe("контекст схватки", () => {
  it("отмечается явно, а конец схватки завершает только её воздействия", () => {
    const c = person(),
      encounter = makeEffect(c, "До конца схватки", "", 0, "encounter"),
      lasting = makeEffect(c, "На сутки", "", 0, "days", 1);
    encounter.status = "active";
    encounter.active = true;
    lasting.status = "active";
    lasting.active = true;
    expect(c.combat.inEncounter).toBe(false);
    beginEncounter(c);
    expect(c.combat.inEncounter).toBe(true);
    endEncounter(c);
    expect(c.combat.inEncounter).toBe(false);
    expect(encounter.active).toBe(false);
    expect(lasting.active).toBe(true);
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
