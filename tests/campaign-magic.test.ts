import { describe, expect, it } from "vitest";
import {
  advancePreparation,
  reconcileMagicItems,
  restoreMindControl,
  startCast,
  interruptCast,
  activateTalisman,
} from "../src/engine/magic";
import { caster, cast, charm } from "./viii-1-helpers";
import { formula } from "./helpers";
import { exportCharacter, importJson } from "../src/storage";
import type { Character } from "../src/model/character";
import { makeItem } from "../src/engine/equipment";
import { useScroll, activateRenewable } from "../src/engine/magic";

const block = (c: Character) =>
  c.vitals.conditions.push({
    id: "no-words",
    name: "Не может говорить",
    kind: "custom",
    notes: "Решение Рефери",
    action: 0,
    physical: 0,
    ranged: 0,
    defense: 0,
    speed: 1,
    active: true,
    blocksMagic: true,
  });
function prepare(c: Character) {
  const f = formula("Зрение Мага");
  c.magic.known.push(f.id);
  startCast(c, f.id, f.modes[0].cost);
}
describe("прерывание подготовки состоянием на границах движка и JSON", () => {
  it.each(["state", "advance", "import"])(
    "%s: паралич прерывает подготовку, сохраняет Напряжение и прежние Чары",
    (boundary) => {
      let c = caster();
      const active = cast(c, "Зрение Мага");
      prepare(c);
      const strain = c.magic.strain;
      c.combat.paralyzed = true;
      if (boundary === "state") reconcileMagicItems(c);
      if (boundary === "advance") advancePreparation(c);
      if (boundary === "import")
        c = importJson(exportCharacter(c)).characters[0];
      expect(c.magic.preparation!.status).toContain("Прервано");
      expect(c.magic.strain).toBe(strain);
      expect(c.magic.effects).toHaveLength(1);
      expect(c.magic.effects[0]).toEqual(active);
      c.combat.paralyzed = false;
      for (let i = 0; i < 10; i++) advancePreparation(c);
      expect(c.magic.effects).toHaveLength(1);
      expect(c.magic.preparation!.status).toContain("Прервано");
    },
  );
  it("особое запрещающее состояние прерывает, штраф или замедление сами по себе не прерывают", () => {
    const c = caster();
    prepare(c);
    block(c);
    c.vitals.conditions[0].blocksMagic = false;
    c.vitals.conditions[0].speed = 0.5;
    c.vitals.conditions[0].action = -2;
    reconcileMagicItems(c);
    expect(c.magic.preparation!.status).toBe("preparing");
    c.vitals.conditions[0].blocksMagic = true;
    reconcileMagicItems(c);
    expect(c.magic.preparation!.status).toContain("Прервано");
  });
  it("пробуждение талисмана также прерывается без появления свойства", () => {
    const c = caster(),
      item = charm("Алмаз");
    c.items.push(item);
    c.combat.inEncounter = false;
    activateTalisman(c, item.id, "protection");
    block(c);
    advancePreparation(c);
    expect(c.magic.preparation!.status).toContain("Прервано");
    expect(item.magic.activeMode).toBe("");
    expect(c.magic.effects).toHaveLength(0);
  });
  it("восстановление Подчинения разума нельзя завершить под Параличом", () => {
    const c = caster(100),
      effect = cast(c, "Подчинение разума");
    effect.active = false;
    effect.status = "suspended";
    effect.linkState = "suspended";
    restoreMindControl(c, effect.id, 10, true);
    const strain = c.magic.strain;
    c.combat.paralyzed = true;
    advancePreparation(c);
    expect(effect.linkState).toBe("suspended");
    expect(effect.active).toBe(false);
    expect(c.magic.strain).toBe(strain);
    expect(c.magic.preparation!.status).toContain("Прервано");
  });
  it("попадание без ранений прерывает отдельно от изменения числа ранений", () => {
    const c = caster();
    prepare(c);
    const wounds = c.vitals.wounds,
      strain = c.magic.strain;
    interruptCast(c);
    expect(c.vitals.wounds).toBe(wounds);
    expect(c.magic.strain).toBe(strain);
    expect(c.magic.effects).toHaveLength(0);
  });
  it("импорт прерванного свитка идемпотентен; Паралич запрещает начало чтения", () => {
    const c = caster(),
      item = makeItem("writing"),
      f = formula("Создание плодов");
    item.magic.useKind = "scroll";
    c.items.push(item);
    useScroll(c, item.id, f.id, 1);
    c.combat.paralyzed = true;
    const restored = importJson(exportCharacter(c)).characters[0];
    expect(restored.items[0].quantity).toBe(0);
    expect(restored.magic.effects).toHaveLength(0);
    expect(importJson(exportCharacter(restored)).characters[0]).toEqual(
      restored,
    );
    expect(() => useScroll(c, item.id, f.id, 1)).toThrow("состояние");
  });
  it("возобновляемая формула не завершает подготовку под запрещающим состоянием", () => {
    const c = caster(),
      item = makeItem("dagger"),
      f = formula("Создание плодов");
    item.magic.formulaIds = [f.id];
    c.items.push(item);
    activateRenewable(c, item.id, f.id, 1);
    block(c);
    advancePreparation(c);
    expect(c.magic.preparation!.status).toContain("Прервано");
    expect(c.magic.effects).toHaveLength(0);
    expect(item.magic.lastUsedHour).toBeNull();
  });
});
