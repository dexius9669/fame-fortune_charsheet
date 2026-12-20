import { modifiers } from "../src/engine/core";
import { movement } from "../src/engine/equipment";
import { describe, expect, it } from "vitest";
import { defense } from "../src/engine/equipment";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import { followupCharacter } from "./ux-followup-fixtures";

describe("IX.1: базовая и контекстная защита после импорта", () => {
  it.each([true, false, undefined])(
    "старый attackerHasMagic=%s не меняет базовый БЗ",
    (value) => {
      const c = followupCharacter();
      c.combat.attackerHasMagic = value;
      const copy = parseCharacterJson(exportCharacter(c)).character;
      expect(copy.combat.attackerHasMagic).toBe(value);
      expect(defense(copy).modifier).toBe(2);
      expect(defense(copy).magicSave).toBe(1);
      // The referee can still request the normative conditional calculation explicitly.
      expect(defense(copy, "melee", undefined, true).modifier).toBe(4);
      expect(defense(copy, "melee", undefined, false).modifier).toBe(2);
      expect(defense(copy, "ranged", undefined, true).modifier).toBe(4);
    },
  );
});

it("старый полный Паралич запрещает передвижение и магию, прекращение сохраняет прочие ограничения", () => {
  const c = followupCharacter();
  c.vitals.conditions.push({
    id: "leg",
    kind: "injury",
    name: "Повреждённая нога",
    notes: "",
    action: 0,
    physical: 0,
    ranged: 0,
    defense: 0,
    speed: 0.5,
    blocksMagic: false,
    active: true,
  });
  c.combat.paralyzed = true;
  const copy = parseCharacterJson(exportCharacter(c)).character;
  expect(movement(copy).round).toBe(0);
  expect(movement(copy).day).toBe(0);
  expect(movement(copy).run).toBeNull();
  expect(modifiers(copy).blocksMagic).toBe(true);
  copy.combat.paralyzed = false;
  expect(movement(copy).round).toBe(6);
  expect(modifiers(copy).blocksMagic).toBe(false);
});
