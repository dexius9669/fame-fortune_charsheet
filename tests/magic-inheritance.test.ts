import { describe, it, expect } from "vitest";
import { catalogs } from "../src/data";
import { makeItem, addWounds, healthStatus } from "../src/engine/equipment";
import {
  arts,
  addStrainIncrease,
  enchantmentUsage,
  faeSequence,
  formulaLearningErrors,
  starterFormulas,
  strainLimit,
  syncArts,
  traditionMultiplier,
} from "../src/engine/magic";
import { initialStrainLimit } from "../src/engine/core";
import {
  inheritanceSeven,
  rollInheritance,
  generateTrinket,
} from "../src/engine/inheritance";
import { finishCreation } from "../src/engine/character";
import { makeStudy } from "../src/engine/education";
import { formula, magician, person, randomDice } from "./helpers";

describe("Искусства и традиции", () => {
  it.each([
    [2, 0],
    [9, 0],
    [10, 3],
    [11, 4],
    [12, 5],
    [15, 5],
  ])("первоначальный предел при Уме %s", (m, n) =>
    expect(initialStrainLimit(m)).toBe(n),
  );
  it("сохраняет освоенную магию и предел при снижении Ума", () => {
    const c = magician(11);
    finishCreation(c);
    expect(strainLimit(c)).toBe(4);
    c.traits.permanent.mind = -5;
    expect(strainLimit(c)).toBe(4);
    expect(arts(c)).toHaveLength(1);
  });
  it("берёт наибольший первоначальный предел двух искусств и все повышения", () => {
    const c = magician(10);
    finishCreation(c);
    c.magic.arts.push({
      id: "fae",
      initialLimit: 5,
      acquiredMind: 12,
      at: "Тест",
    });
    c.magic.increases.push({
      id: "a",
      amount: 3,
      effective: true,
      reason: "Обучение",
      at: "Тест",
    });
    expect(strainLimit(c)).toBe(8);
  });
  it("повышение +3 учитывается только после ручной отметки о вступлении в силу", () => {
    const c = magician();
    addStrainIncrease(c, "Обучение");
    expect(strainLimit(c)).toBe(3);
    c.magic.increases[0].effective = true;
    expect(strainLimit(c)).toBe(6);
  });
  it.each([
    ["light", "common", 1],
    ["light", "special", 2],
    ["light", "light", 1],
    ["light", "dark", null],
    ["dark", "special", 2],
    ["dark", "light", null],
    ["independent", "special", 1],
    ["independent", "light", 2],
    ["independent", "dark", null],
  ])("матрица %s / %s", (path, group, m) => {
    const c = magician();
    c.magic.path = path as typeof c.magic.path;
    c.magic.additional = "light";
    expect(
      traditionMultiplier(
        c,
        group as (typeof catalogs.spells)[number]["group"],
      ),
    ).toBe(m);
  });
  it("соблюдает народные последовательности фэйри", () => {
    const c = person();
    c.magic.tradition = "фея";
    expect(faeSequence(c, "song")[0].name).toBe("Песня Коня");
    c.magic.tradition = "дварф";
    expect(faeSequence(c, "song")[2].name).toBe("Песня Стрелы");
    expect(
      faeSequence(c, "rune").some((x) => x.name === "Руна Подменыша"),
    ).toBe(false);
  });
  it("для обучения не учитывает дополнительный запас предметов", () => {
    const c = magician();
    c.magic.path = "independent";
    const item = makeItem("dagger");
    item.equipped = true;
    item.magic.poolKind = "fixed";
    item.magic.poolFixed = 100;
    c.items.push(item);
    expect(
      formulaLearningErrors(c, formula("Сила", "special")).join(" "),
    ).toContain("личный Предел");
  });
  it("люди осваивают фэйри после первой формулы без изменения природы народа", () => {
    const c = person();
    c.traits.base.mind = 10;
    const song = formula("Песня Щита", "song");
    const e = makeStudy(c, "formula:" + song.id);
    e.requirementsConfirmed = true;
    c.education.push(e);
    syncArts(c);
    expect(c.magic.arts[0].id).toBe("fae");
    expect(c.identity.people).toBe("Человек");
  });
});

describe("Наследство", () => {
  it("не проверяется без удвоения и не проверяется второй раз", () => {
    const c = person();
    expect(() => rollInheritance(c)).toThrow();
    c.generation.doubled = true;
    c.age = 46;
    rollInheritance(c, randomDice(1, 1));
    expect(c.generation.inheritance.received).toBe(false);
    expect(() => rollInheritance(c)).toThrow();
    expect(() => rollInheritance(c)).toThrow();
  });
  it.each([
    [40, 0],
    [42, 0],
    [44, 1],
    [46, 2],
    [48, 2],
    [50, 3],
    [52, 4],
    [54, 4],
    [56, 5],
    [58, 6],
    [60, 6],
  ])("пограничный шанс в %s", (age, threshold) =>
    expect(inheritanceSeven(age)).toBe(threshold),
  );
  it.each([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])(
    "категория наследства %s сохраняет все броски и свойства",
    (category) => {
      const c = magician();
      c.generation.doubled = true;
      c.age = 46;
      const a = Math.max(1, category - 6),
        b = category - a;
      rollInheritance(c, randomDice(4, 4, a, b));
      expect(c.generation.inheritance.category).toBe(category);
      expect(c.generation.inheritance.rolls.length).toBeGreaterThan(2);
      for (const item of c.items) expect(item.magic.enchanted).toBe(true);
      if (category <= 4) expect(c.items[0].magic.ban).toBeTruthy();
    },
  );
  it("получает меч заклинаний на 12 до выбора образования (уточнение автора)", () => {
    const c = person();
    c.generation.doubled = true;
    c.age = 46;
    rollInheritance(c, randomDice(4, 4, 6, 6, 1, 1, 1, 1, 1));
    expect(c.generation.inheritance.pending).toBe("");
    expect(c.items).toHaveLength(3);
    expect(c.items.at(-1)!.magic.gift).toBe("Меч заклинаний");
  });
  it("редкий Лотос требует дополнительной единицы, иначе Распятие", () => {
    expect(generateTrinket("amulet", randomDice(5, 5, 1)).name).toBe("Лотос");
    expect(generateTrinket("amulet", randomDice(5, 5, 2)).name).toBe(
      "Распятие",
    );
  });
  it("амулет сохраняет полное описание и неизвестную Нагрузку", () => {
    const item = generateTrinket("amulet", randomDice(1, 3));
    expect(item.name).toBe("Жёлудь");
    expect(item.magic.grantsDefense).toBe(true);
    expect(item.magic.notes).toContain("молнии");
    expect(item.custom?.load).toBeNull();
  });
  it("свойство Спаситель жизни сохраняет жизнь один раз до нового ранения", () => {
    const c = person();
    c.vitals.initialWoundLimit = 2;
    const sword = makeItem("shortsword");
    sword.equipped = true;
    sword.magic.enchanted = true;
    sword.magic.gift = "Спаситель жизни";
    c.items.push(sword);
    addWounds(c, 2);
    expect(healthStatus(c)).toContain("Жив");
    addWounds(c, 0.5);
    expect(healthStatus(c)).toBe("Погиб");
  });
});

describe("Фэйри, стартовые формулы и ручной учёт", () => {
  it("без народной традиции репертуар пуст, обучение требует выбора", () => {
    const c = person();
    expect(faeSequence(c, "song")).toEqual([]);
    expect(faeSequence(c, "rune")).toEqual([]);
    const errors = formulaLearningErrors(c, formula("Песня Щита", "song"));
    expect(errors.join(" ")).toContain("Выберите народную традицию фэйри");
    c.magic.tradition = "дварф";
    expect(faeSequence(c, "song")).toHaveLength(10);
    expect(faeSequence(c, "rune")).toHaveLength(16);
  });
  it("стартовые формулы ограничены стоимостью 3 и постоянным Умом", () => {
    const c = person();
    c.traits.base.mind = 10;
    c.traits.temporary.mind = 2;
    const starters = starterFormulas(c);
    expect(starters.length).toBeGreaterThan(0);
    expect(
      starters.every((s) => Math.min(...s.modes.map((m) => m.cost)) <= 3),
    ).toBe(true);
    expect(starters.some((s) => s.name === "Полёт")).toBe(false);
  });
  it("временный Ум не отменяет требование Ума 10 для обучения", () => {
    const c = person();
    c.traits.base.mind = 8;
    c.traits.temporary.mind = 2;
    const errors = formulaLearningErrors(c, formula("Создание плодов"));
    expect(errors.join(" ")).toContain("Ум 10");
  });
  it("годовой учёт зачарований ведётся по оставленным записям вручную", () => {
    const c = magician();
    c.magic.enchantments.push({
      id: "a",
      name: "Меч",
      kind: "item",
      cost: 3,
      completionDay: 0,
      active: false,
      excluded: false,
      notes: "",
      pattern: "ᛏ",
    });
    expect(enchantmentUsage(c).annual).toBe(3);
    c.magic.enchantments = [];
    expect(enchantmentUsage(c).annual).toBe(0);
  });
});
