import { describe, it, expect } from "vitest";
import { catalogs } from "../src/data";
import { makeItem, addWounds, healthStatus } from "../src/engine/equipment";
import {
  arts,
  addStrainIncrease,
  activateRenewable,
  advancePreparation,
  advanceTime,
  enchantmentUsage,
  faeSequence,
  formulaLearningErrors,
  interruptCast,
  payMaintenance,
  rest,
  starterFormulas,
  startCast,
  strainLimit,
  syncArts,
  traditionMultiplier,
  useScroll,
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
describe("Накопление, подготовка, отмена и отдых", () => {
  it("двойное Напряжение не изменяет базовую подготовку и спасбросок", () => {
    const c = magician();
    c.magic.increases.push({
      id: "a",
      amount: 3,
      effective: true,
      reason: "",
      at: "",
    });
    c.magic.path = "light";
    const f = formula("Беззаботность", "special");
    c.magic.known.push(f.id);
    startCast(c, f.id, 2);
    expect(c.magic.strain).toBe(4);
    expect(c.magic.preparation?.rounds).toBe(1);
    expect(f.modes[0].save).toBe(6);
    interruptCast(c);
    expect(c.magic.strain).toBe(4);
  });
  it("не начинает магию сверх личного предела и не возвращает отменённое", () => {
    const c = magician();
    const f = formula("Снятие чар");
    c.magic.known.push(f.id);
    startCast(c, f.id, 3);
    expect(c.magic.strain).toBe(3);
    interruptCast(c, "Отменено");
    expect(() => startCast(c, f.id, 3)).toThrow();
    expect(c.magic.strain).toBe(3);
  });
  it("один предмет поглощает полную стоимость при истощении", () => {
    const c = magician();
    c.magic.strain = 3;
    const i = makeItem("dagger");
    i.equipped = true;
    i.magic.usesMax = 1;
    i.magic.usesLeft = 1;
    i.magic.absorbs = 3;
    c.items.push(i);
    const f = formula("Снятие чар");
    c.magic.known.push(f.id);
    startCast(c, f.id, 3, i.id);
    expect(c.magic.strain).toBe(3);
    expect(i.magic.usesLeft).toBe(0);
    interruptCast(c);
    expect(i.magic.usesLeft).toBe(0);
  });
  it("после попадания прерывается подготовка, действующие воздействия сохраняются", () => {
    const c = magician();
    const f = formula("Создание плодов");
    c.magic.effects.push({
      id: "e",
      name: "Эффект",
      formulaId: f.id,
      baseCost: 1,
      nextDueHour: 24,
      active: true,
      notes: "",
    });
    startCast(c, f.id, 1);
    interruptCast(c);
    expect(c.magic.effects[0].active).toBe(true);
    expect(c.magic.strain).toBe(1);
  });
  it("снимает Напряжение только после 8 часов в безопасности и 24 с прошлого снятия", () => {
    const c = magician();
    c.magic.strain = 2;
    expect(rest(c, 8, false)).toBe(false);
    expect(c.magic.strain).toBe(2);
    expect(rest(c, 8, true)).toBe(true);
    c.magic.strain = 2;
    expect(rest(c, 8, true)).toBe(false);
    expect(c.magic.strain).toBe(2);
    expect(rest(c, 16, true)).toBe(true);
  });
  it("повышение +3 вступает в силу после полноценного отдыха", () => {
    const c = magician();
    addStrainIncrease(c, "Обучение");
    expect(strainLimit(c)).toBe(3);
    rest(c, 8, true);
    expect(strainLimit(c)).toBe(6);
  });
  it("Беззаботность не требует поддержания: стоимость сотворения не создаёт оплату", () => {
    const c = magician();
    c.magic.adjustment = 10;
    c.magic.path = "light";
    const f = formula("Беззаботность", "special");
    c.magic.effects.push({
      id: "e",
      name: "Эффект",
      formulaId: f.id,
      baseCost: 2,
      nextDueHour: 24,
      active: true,
      notes: "",
    });
    advanceTime(c, 24);
    expect(() => payMaintenance(c, "e")).toThrow();
    expect(c.magic.strain).toBe(0);
    expect(c.magic.effects[0].nextDueHour).toBe(24);
  });
  it("годовые записи не исчезают при уничтожении предмета", () => {
    const c = magician();
    c.magic.enchantments.push({
      id: "a",
      name: "Меч",
      kind: "item",
      cost: 3,
      completionDay: 0,
      active: false,
      notes: "",
      pattern: "ᛏ",
    });
    expect(enchantmentUsage(c, 364).annual).toBe(3);
    expect(enchantmentUsage(c, 365).annual).toBe(0);
  });
  it("суточный вред идёт до естественного заживления", () => {
    const c = person();
    c.vitals.initialWoundLimit = 2;
    c.vitals.wounds = 1;
    c.vitals.foodRate = "none";
    c.vitals.foodLackHours = 144;
    rest(c, 24, true);
    expect(healthStatus(c)).toBe("Погиб");
    expect(c.vitals.wounds).toBe(2);
  });
  it("свиток не расходует личного Напряжения, прерывание уничтожает его", () => {
    const c = magician();
    finishCreation(c);
    const i = makeItem("writing");
    i.magic.useKind = "scroll";
    c.items.push(i);
    const f = formula("Создание плодов");
    useScroll(c, i.id, f.id, 1);
    expect(c.magic.strain).toBe(0);
    interruptCast(c);
    expect(i.status).toBe("used");
  });
  it("завершение раунда подготовки включает эффект только после последнего раунда", () => {
    const c = magician();
    const f = formula("Создание плодов");
    startCast(c, f.id, 1);
    expect(c.magic.preparation?.state).toBe("preparing");
    advancePreparation(c);
    expect(c.magic.preparation?.state).toBe("completed");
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
    sword.magic.gift = "Спаситель жизни";
    c.items.push(sword);
    addWounds(c, 2);
    expect(healthStatus(c)).toContain("Жив");
    addWounds(c, 0.5);
    expect(healthStatus(c)).toBe("Погиб");
  });
});

describe("Фэйри, стартовые формулы и отдых", () => {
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

  it("отдых восстанавливает только предметы при персонаже", () => {
    const c = person();
    const item = makeItem("dagger");
    item.magic.usesMax = 2;
    item.magic.usesLeft = 0;
    item.magic.poolUsed = 5;
    item.location = "stashed";
    c.items.push(item);
    rest(c, 24, true);
    expect(item.magic.usesLeft).toBe(0);
    expect(item.magic.poolUsed).toBe(5);
    item.location = "self";
    rest(c, 24, true);
    expect(item.magic.usesLeft).toBe(2);
    expect(item.magic.poolUsed).toBe(0);
  });

  it.each([
    [false, false, 2],
    [true, false, 1],
    [false, true, 1],
    [true, true, 1],
  ])(
    "уход лекаря=%s и Спаситель жизни=%s не складываются: остаётся %s ранения из 3",
    (healer, gift, expected) => {
      const c = person();
      c.vitals.initialWoundLimit = 4;
      c.vitals.wounds = 3;
      if (gift) {
        const sword = makeItem("shortsword");
        sword.equipped = true;
        sword.magic.gift = "Спаситель жизни";
        c.items.push(sword);
      }
      rest(c, 24, true, healer);
      expect(c.vitals.wounds).toBe(expected);
    },
  );

  it("сообщение о ранней активации предупреждает о гибели", () => {
    const c = person();
    const item = makeItem("dagger");
    item.magic.formulaIds = [formula("Создание плодов").id];
    item.magic.lastUsedHour = 0;
    c.magic.timeHours = 1;
    c.items.push(item);
    expect(() =>
      activateRenewable(
        c,
        item.id,
        formula("Создание плодов").id,
        formula("Создание плодов").modes[0].cost,
      ),
    ).toThrow(/при провале — гибель/);
  });
});
