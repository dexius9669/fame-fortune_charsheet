import { describe, expect, it } from "vitest";
import {
  activeYellow,
  effectiveScores,
  woundLimit,
} from "../src/engine/core";
import { buyItem, defense, equip, transferItem } from "../src/engine/equipment";
import {
  normalizeEnchantedItems,
  savingBonus,
  setItemEnchanted,
} from "../src/engine/magic-items";
import { strainLimit } from "../src/engine/magic";
import { exportCharacter, parseCharacterJson } from "../src/storage";
import { charm, caster } from "./viii-1-helpers";
import { person } from "./helpers";

const roundtrip = (c: ReturnType<typeof person>) =>
  parseCharacterJson(exportCharacter(c)).character;

function carriedItem(c: ReturnType<typeof person>, name: string) {
  const item = charm(name);
  item.equipped = true;
  c.items.push(item);
  return item;
}

describe("M02: снятие зачарования очищает временное свойство", () => {
  it("Бык: Сила 7 → 14 → 7, после перезагрузки остаётся 7; имя и заметки сохраняются", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 7;
    const item = carriedItem(c, "Бык");
    item.notes = "Заметка игрока";
    item.magic.notes = "Полное описание свойства";
    expect(effectiveScores(c).strength).toBe(7);
    item.magic.activeMode = "strength";
    item.magic.remainingRounds = 3;
    expect(effectiveScores(c).strength).toBe(14);
    setItemEnchanted(item, false);
    expect(item.magic.enchanted).toBe(false);
    expect(item.magic.activeMode).toBe("");
    expect(item.magic).not.toHaveProperty("remainingRounds");
    expect(item.name).toBe("Бык");
    expect(item.notes).toBe("Заметка игрока");
    expect(item.magic.notes).toBe("Полное описание свойства");
    expect(effectiveScores(c).strength).toBe(7);
    const reloaded = roundtrip(c);
    const restored = reloaded.items.find((x) => x.id === item.id)!;
    expect(restored.magic.enchanted).toBe(false);
    expect(restored.magic.activeMode).toBe("");
    expect(restored.name).toBe("Бык");
    expect(restored.notes).toBe("Заметка игрока");
    expect(restored.magic.notes).toBe("Полное описание свойства");
    expect(effectiveScores(reloaded).strength).toBe(7);
    expect(effectiveScores(roundtrip(reloaded)).strength).toBe(7);
  });

  it("повторная установка отметки зачарования не включает старый режим", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 7;
    const item = carriedItem(c, "Бык");
    item.magic.activeMode = "strength";
    expect(effectiveScores(c).strength).toBe(14);
    setItemEnchanted(item, false);
    setItemEnchanted(item, true);
    expect(item.magic.enchanted).toBe(true);
    expect(item.magic.activeMode).toBe("");
    expect(effectiveScores(c).strength).toBe(7);
  });

  it("противоречивый старый JSON не даёт эффект и остаётся 7 после загрузки", () => {
    const c = person();
    c.mode = "campaign";
    c.traits.base.strength = 7;
    const item = carriedItem(c, "Бык");
    item.magic.enchanted = false;
    item.magic.activeMode = "strength";
    item.magic.remainingRounds = 3;
    expect(effectiveScores(c).strength).toBe(7);
    const raw = JSON.parse(exportCharacter(c));
    const rawItem = raw.character.items.find(
      (x: { id: string }) => x.id === item.id,
    );
    expect(rawItem.magic.enchanted).toBe(false);
    expect(rawItem.magic.activeMode).toBe("strength");
    const loaded = parseCharacterJson(JSON.stringify(raw)).character;
    const loadedItem = loaded.items.find((x) => x.id === item.id)!;
    expect(loadedItem.magic.enchanted).toBe(false);
    // Загрузка/валидация нормализует противоречивое состояние.
    expect(loadedItem.magic.activeMode).toBe("");
    expect(loadedItem.magic).not.toHaveProperty("remainingRounds");
    expect(effectiveScores(loaded).strength).toBe(7);
    const normalized = normalizeEnchantedItems(loaded);
    const restored = normalized.items.find((x) => x.id === item.id)!;
    expect(restored.magic.activeMode).toBe("");
    expect(restored.magic).not.toHaveProperty("remainingRounds");
    expect(effectiveScores(normalized).strength).toBe(7);
    // Повторная установка отметки зачарования после старого JSON не оживляет режим.
    setItemEnchanted(restored, true);
    expect(restored.magic.activeMode).toBe("");
    expect(effectiveScores(normalized).strength).toBe(7);
    expect(effectiveScores(roundtrip(normalized)).strength).toBe(7);
  });

  it("нормализация идемпотентна, не трогает действующее зачарованное свойство и заметки", () => {
    const c = person();
    c.mode = "campaign";
    const stale = charm("Бык");
    stale.magic.enchanted = false;
    stale.magic.activeMode = "strength";
    stale.magic.remainingRounds = 3;
    stale.notes = "Заметка игрока";
    stale.magic.notes = "Описание свойства";
    const live = charm("Изумруд");
    live.magic.enchanted = true;
    live.magic.activeMode = "mind";
    live.magic.remainingRounds = 2;
    live.magic.notes = "Живое описание";
    c.items.push(stale, live);
    const once = normalizeEnchantedItems(structuredClone(c));
    const [s, l] = once.items;
    expect(s.magic.activeMode).toBe("");
    expect(s.magic).not.toHaveProperty("remainingRounds");
    expect(s.name).toBe("Бык");
    expect(s.notes).toBe("Заметка игрока");
    expect(s.magic.notes).toBe("Описание свойства");
    expect(l.magic.activeMode).toBe("mind");
    expect(l.magic.remainingRounds).toBe(2);
    expect(l.magic.notes).toBe("Живое описание");
    expect(normalizeEnchantedItems(structuredClone(once))).toEqual(once);
  });
});

describe("M02: Изумруд, Жёлтый и расчёт Черт", () => {
  it("Изумруд: удвоение Ума 10 → 20 → 10 и пересчёт Предела только у зачарованного", () => {
    const c = caster(40);
    const item = carriedItem(c, "Изумруд");
    item.magic.activeMode = "mind";
    expect(effectiveScores(c).mind).toBe(20);
    expect(strainLimit(c)).toBe(5);
    setItemEnchanted(item, false);
    expect(item.magic.activeMode).toBe("");
    expect(effectiveScores(c).mind).toBe(10);
    expect(strainLimit(c)).toBe(40);
    setItemEnchanted(item, true);
    expect(effectiveScores(c).mind).toBe(10);
    expect(strainLimit(c)).toBe(40);
    // Старый противоречивый JSON: enchanted=false + activeMode="mind".
    item.magic.enchanted = false;
    item.magic.activeMode = "mind";
    expect(effectiveScores(c).mind).toBe(10);
    expect(strainLimit(c)).toBe(40);
    const loaded = roundtrip(c);
    expect(effectiveScores(loaded).mind).toBe(10);
    expect(strainLimit(loaded)).toBe(40);
  });

  it("Жёлтый: все Черты 7 → 12 → 7, пересчёт ранений и Предела только у зачарованного", () => {
    const c = caster(3);
    c.vitals.initialWoundLimit = 2;
    c.vitals.naturalRaised = true;
    const item = carriedItem(c, "Жёлтый");
    expect(activeYellow(c)).toBe(false);
    expect(effectiveScores(c).strength).toBe(7);
    item.magic.activeMode = "yellow";
    expect(activeYellow(c)).toBe(true);
    expect(effectiveScores(c).strength).toBe(12);
    expect(effectiveScores(c).mind).toBe(12);
    expect(woundLimit(c)).toBe(5);
    expect(strainLimit(c)).toBe(5);
    setItemEnchanted(item, false);
    expect(item.magic.activeMode).toBe("");
    expect(activeYellow(c)).toBe(false);
    expect(effectiveScores(c).strength).toBe(7);
    expect(effectiveScores(c).mind).toBe(10);
    expect(woundLimit(c)).toBe(3);
    expect(strainLimit(c)).toBe(3);
    // Старый противоречивый JSON: enchanted=false + activeMode="yellow".
    item.magic.enchanted = false;
    item.magic.activeMode = "yellow";
    expect(activeYellow(c)).toBe(false);
    expect(effectiveScores(c).strength).toBe(7);
    expect(woundLimit(c)).toBe(3);
    expect(strainLimit(c)).toBe(3);
    const loaded = roundtrip(c);
    expect(activeYellow(loaded)).toBe(false);
    expect(effectiveScores(loaded).strength).toBe(7);
    expect(strainLimit(loaded)).toBe(3);
  });

  it("снятие вещи и перенос другому носильщику отключают временное свойство", () => {
    const c = person();
    c.mode = "campaign";
    c.money.gold = 100;
    c.traits.base.strength = 7;
    expect(buyItem(c, "mule")).toBeTruthy();
    const carrier = c.companions[0].id;
    const item = carriedItem(c, "Бык");
    item.magic.activeMode = "strength";
    expect(effectiveScores(c).strength).toBe(14);
    equip(c, item.id, false);
    expect(effectiveScores(c).strength).toBe(7);
    expect(item.magic.activeMode).toBe("strength");
    equip(c, item.id, true);
    expect(effectiveScores(c).strength).toBe(14);
    transferItem(c, item.id, 1, carrier);
    expect(item.location).toBe(carrier);
    expect(item.equipped).toBe(false);
    expect(effectiveScores(c).strength).toBe(7);
    expect(item.magic.activeMode).toBe("strength");
    // Возврат носителю и повторное надевание вновь включают ручной режим.
    transferItem(c, item.id, 1, "self");
    equip(c, item.id, true);
    expect(effectiveScores(c).strength).toBe(14);
  });

  it("Жёлтый и Изумруд без ношения не меняют Черты, ранения и Предел", () => {
    const c = caster(40);
    c.vitals.initialWoundLimit = 2;
    const mind = carriedItem(c, "Изумруд");
    mind.magic.activeMode = "mind";
    const yellow = carriedItem(c, "Жёлтый");
    yellow.magic.activeMode = "yellow";
    expect(effectiveScores(c).mind).toBe(20);
    expect(activeYellow(c)).toBe(true);
    expect(strainLimit(c)).toBe(5);
    equip(c, yellow.id, false);
    expect(activeYellow(c)).toBe(false);
    expect(effectiveScores(c).strength).toBe(7);
    expect(woundLimit(c)).toBe(2);
    equip(c, mind.id, false);
    expect(effectiveScores(c).mind).toBe(10);
    expect(strainLimit(c)).toBe(40);
  });
});

describe("M02: пассивные свойства требуют зачарования", () => {
  it("Бык: +1 к спасброскам против бурь только у зачарованного в активном режиме", () => {
    const c = person();
    c.mode = "campaign";
    const item = carriedItem(c, "Бык");
    item.magic.activeMode = "strength";
    expect(savingBonus(c, "weather").bonus).toBe(1);
    item.magic.enchanted = false;
    expect(savingBonus(c, "weather").bonus).toBe(0);
    expect(savingBonus(c, "lightning").bonus).toBe(0);
  });

  it("Алмаз: защита от Безумия и обмана только у зачарованного в режиме protection", () => {
    const c = person();
    c.mode = "campaign";
    const item = carriedItem(c, "Алмаз");
    item.magic.activeMode = "protection";
    expect(savingBonus(c, "madness").immune).toBe(true);
    expect(savingBonus(c, "illusion").immune).toBe(true);
    item.magic.enchanted = false;
    expect(savingBonus(c, "madness").immune).toBe(false);
    expect(savingBonus(c, "illusion").immune).toBe(false);
  });

  it("Колокольчики и право на БЗ не работают у незачарованного предмета", () => {
    const c = person();
    c.mode = "campaign";
    const bells = carriedItem(c, "Колокольчики");
    expect(defense(c, "melee", "", false).modifier).toBe(0);
    expect(defense(c, "melee", "", true).modifier).toBe(2);
    setItemEnchanted(bells, false);
    expect(defense(c, "melee", "", true).modifier).toBe(0);
    const acorn = carriedItem(c, "Жёлудь");
    expect(defense(c, "melee").right).toBe(true);
    setItemEnchanted(acorn, false);
    expect(defense(c, "melee").right).toBe(false);
  });
});
